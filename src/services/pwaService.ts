// PWA Service - Install prompt, Service Worker registration, and update handling
import { useState, useEffect, useCallback } from 'react';
import {
  mayReloadForUpdate, reloadOnControllerChange, UPDATE_CHECK_EVERY_MS, UPDATE_RELOAD_KEY,
} from './pwaUpdateRules';

// Types
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface PWAState {
  isInstallable: boolean;
  isInstalled: boolean;
  isUpdateAvailable: boolean;
  isOffline: boolean;
  registration: ServiceWorkerRegistration | null;
}

// Global state
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let swRegistration: ServiceWorkerRegistration | null = null;
let updateAvailable = false;
// A new version never reloads the page by itself: only a tap on "Reload now"
// does (a reload loses anything typed or scanned but not yet saved). The
// start-up auto-apply made the app reload in a loop on slow networks; see
// pwaUpdateRules.ts.
let reloadRequested = false;
let reloading = false;
let lastUpdateCheck = Date.now();

function lastUpdateReloadAt(): number | null {
  try { const v = sessionStorage.getItem(UPDATE_RELOAD_KEY); return v ? Number(v) : null; } catch { return null; }
}

function reloadOnce(): void {
  if (reloading) return;
  // Loop breaker: never two update reloads in a row within the cooldown.
  if (!mayReloadForUpdate({ lastReloadAt: lastUpdateReloadAt(), now: Date.now() })) {
    console.warn('[PWA] Update reload refused: this tab reloaded for an update moments ago');
    return;
  }
  reloading = true;
  try { sessionStorage.setItem(UPDATE_RELOAD_KEY, String(Date.now())); } catch { /* private mode */ }
  window.location.reload();
}

/** After a tap: ask the waiting version to take over, then reload this page once it has. */
function activateWaiting(registration: ServiceWorkerRegistration): void {
  if (!registration.waiting) {
    reloadOnce();
    return;
  }
  reloadRequested = true;
  registration.waiting.postMessage({ type: 'SKIP_WAITING' });
  // The user asked for it: if the hand-over is slow, reload anyway (once).
  setTimeout(reloadOnce, 4000);
}

/** A new version has finished downloading and is waiting: offer it, never apply it. */
function onVersionWaiting(_registration: ServiceWorkerRegistration): void {
  updateAvailable = true;
  window.dispatchEvent(new CustomEvent('pwa-update-available'));
}

// Register Service Worker
export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) {
    console.log('[PWA] Service Workers not supported');
    return null;
  }

  try {
    // Wait for VitePWA to register the service worker automatically
    // Check if already registered
    const registration = await navigator.serviceWorker.getRegistration();
    
    if (registration) {
      swRegistration = registration;
      console.log('[PWA] Service Worker already registered:', registration.scope);

      // A version downloaded earlier may already be waiting.
      if (registration.waiting && navigator.serviceWorker.controller) {
        onVersionWaiting(registration);
      }

      // Check for updates
      registration.addEventListener('updatefound', () => {
        const newWorker = registration.installing;
        if (newWorker) {
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              onVersionWaiting(registration);
            }
          });
        }
      });

      // Controller change: reload only if this page asked for the update.
      // (Another tab may have applied it; this page then just offers the bar.)
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloadOnControllerChange({ reloadRequested, alreadyReloading: reloading })) {
          reloadOnce();
        } else {
          updateAvailable = true;
          window.dispatchEvent(new CustomEvent('pwa-update-available'));
        }
      });

      // Look for a new version when the user comes back to the app (it is
      // downloaded quietly; nothing reloads).
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        if (Date.now() - lastUpdateCheck < UPDATE_CHECK_EVERY_MS) return;
        lastUpdateCheck = Date.now();
        registration.update().catch(() => { /* offline */ });
      });

      // Register for background sync
      await registerBackgroundSync(registration);
      
      // Register for periodic background sync (if available)
      await registerPeriodicSync(registration);

      return registration;
    }

    console.log('[PWA] No service worker registered yet, VitePWA will handle registration');
    return null;
  } catch (error) {
    console.error('[PWA] Service Worker registration check failed:', error);
    return null;
  }
}

// Register for Background Sync
async function registerBackgroundSync(registration: ServiceWorkerRegistration): Promise<void> {
  if ('sync' in registration) {
    try {
      await (registration as any).sync.register('astrohealth-sync');
      console.log('[PWA] Background sync registered');
    } catch (error) {
      console.log('[PWA] Background sync not available:', error);
    }
  }
}

// Register for Periodic Background Sync
async function registerPeriodicSync(registration: ServiceWorkerRegistration): Promise<void> {
  if ('periodicSync' in registration) {
    try {
      // Check permission
      const status = await navigator.permissions.query({
        name: 'periodic-background-sync' as PermissionName,
      });
      
      if (status.state === 'granted') {
        await (registration as any).periodicSync.register('astrohealth-periodic-sync', {
          minInterval: 15 * 60 * 1000, // 15 minutes
        });
        console.log('[PWA] Periodic background sync registered');
      }
    } catch (error) {
      console.log('[PWA] Periodic background sync not available:', error);
    }
  }
}

// Request background sync (call this when you have pending data)
export async function requestBackgroundSync(): Promise<boolean> {
  if (!swRegistration) {
    console.log('[PWA] No service worker registration');
    return false;
  }
  
  if (!('sync' in swRegistration)) {
    console.log('[PWA] Background sync not supported');
    return false;
  }
  
  try {
    await (swRegistration as any).sync.register('astrohealth-sync');
    console.log('[PWA] Background sync requested');
    return true;
  } catch (error) {
    console.error('[PWA] Failed to request background sync:', error);
    return false;
  }
}

// Trigger immediate sync via service worker message
export function triggerServiceWorkerSync(): void {
  if (navigator.serviceWorker.controller) {
    navigator.serviceWorker.controller.postMessage({ type: 'TRIGGER_SYNC' });
  }
}

// Get offline queue status from service worker
export async function getOfflineQueueStatus(): Promise<number> {
  return new Promise((resolve) => {
    if (!navigator.serviceWorker.controller) {
      resolve(0);
      return;
    }
    
    const messageHandler = (event: MessageEvent) => {
      if (event.data?.type === 'QUEUE_STATUS') {
        navigator.serviceWorker.removeEventListener('message', messageHandler);
        resolve(event.data.pendingCount || 0);
      }
    };
    
    navigator.serviceWorker.addEventListener('message', messageHandler);
    navigator.serviceWorker.controller.postMessage({ type: 'GET_QUEUE_STATUS' });
    
    // Timeout after 2 seconds
    setTimeout(() => {
      navigator.serviceWorker.removeEventListener('message', messageHandler);
      resolve(0);
    }, 2000);
  });
}

// Clear service worker caches
export function clearServiceWorkerCache(): void {
  if (navigator.serviceWorker.controller) {
    navigator.serviceWorker.controller.postMessage({ type: 'CLEAR_CACHE' });
  }
}

// Apply pending update
export async function applyUpdate(): Promise<void> {
  if (swRegistration?.waiting) {
    reloadRequested = true;
    swRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
  }
}

// Check for updates manually
export async function checkForAppUpdate(): Promise<{ available: boolean; message: string }> {
  if (!('serviceWorker' in navigator)) {
    return { available: false, message: 'Service Workers not supported in this browser' };
  }

  try {
    // Get or wait for registration
    let registration = swRegistration || await navigator.serviceWorker.getRegistration();
    
    if (!registration) {
      return { available: false, message: 'No service worker registered' };
    }

    // Store reference
    swRegistration = registration;

    // Force update check
    console.log('[PWA] Checking for updates...');
    await registration.update();

    // Check if there's a waiting worker (update ready to apply)
    if (registration.waiting) {
      updateAvailable = true;
      window.dispatchEvent(new CustomEvent('pwa-update-available'));
      return { available: true, message: 'Update available! Click to install.' };
    }

    // Check if there's an installing worker (update in progress)
    if (registration.installing) {
      return { available: true, message: 'Update downloading...' };
    }

    return { available: false, message: 'App is up to date' };
  } catch (error) {
    console.error('[PWA] Update check failed:', error);
    return { available: false, message: `Update check failed: ${error instanceof Error ? error.message : 'Unknown error'}` };
  }
}

// Get current app version from service worker
export function getAppVersion(): string {
  return '2.0.0'; // Should match CACHE_VERSION in sw.js
}

// Force reload to apply update
export function forceReloadForUpdate(): void {
  // Only ever called from a tap on "Reload now" / "Install Update".
  if (swRegistration) activateWaiting(swRegistration);
  else reloadOnce();
}

// Check if app is installed
export function isAppInstalled(): boolean {
  // Check display-mode
  if (window.matchMedia('(display-mode: standalone)').matches) {
    return true;
  }
  
  // Check iOS standalone
  if ((navigator as Navigator & { standalone?: boolean }).standalone) {
    return true;
  }

  // Check if launched from installed app
  if (document.referrer.includes('android-app://')) {
    return true;
  }

  return false;
}

// Prompt install
export async function promptInstall(): Promise<boolean> {
  if (!deferredPrompt) {
    console.log('[PWA] No install prompt available');
    return false;
  }

  try {
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    
    console.log('[PWA] Install prompt outcome:', outcome);
    
    if (outcome === 'accepted') {
      deferredPrompt = null;
      return true;
    }
    
    return false;
  } catch (error) {
    console.error('[PWA] Install prompt error:', error);
    return false;
  }
}

// Initialize PWA
export function initPWA(): void {
  // Listen for install prompt
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    window.dispatchEvent(new CustomEvent('pwa-installable'));
    console.log('[PWA] Install prompt captured');
  });

  // Listen for successful install
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    window.dispatchEvent(new CustomEvent('pwa-installed'));
    console.log('[PWA] App installed');
  });

  // Register service worker
  if (document.readyState === 'complete') {
    registerServiceWorker();
  } else {
    window.addEventListener('load', () => {
      registerServiceWorker();
    });
  }
}

// React Hook for PWA state
export function usePWA(): PWAState & {
  install: () => Promise<boolean>;
  update: () => Promise<void>;
  checkForUpdates: () => Promise<void>;
} {
  const [state, setState] = useState<PWAState>({
    isInstallable: !!deferredPrompt,
    isInstalled: isAppInstalled(),
    isUpdateAvailable: updateAvailable,
    isOffline: !navigator.onLine,
    registration: swRegistration
  });

  useEffect(() => {
    const handleInstallable = () => {
      setState((prev) => ({ ...prev, isInstallable: true }));
    };

    const handleInstalled = () => {
      setState((prev) => ({ ...prev, isInstalled: true, isInstallable: false }));
    };

    const handleUpdateAvailable = () => {
      setState((prev) => ({ ...prev, isUpdateAvailable: true }));
    };

    const handleOnline = () => {
      setState((prev) => ({ ...prev, isOffline: false }));
    };

    const handleOffline = () => {
      setState((prev) => ({ ...prev, isOffline: true }));
    };

    window.addEventListener('pwa-installable', handleInstallable);
    window.addEventListener('pwa-installed', handleInstalled);
    window.addEventListener('pwa-update-available', handleUpdateAvailable);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('pwa-installable', handleInstallable);
      window.removeEventListener('pwa-installed', handleInstalled);
      window.removeEventListener('pwa-update-available', handleUpdateAvailable);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const install = useCallback(async () => {
    const result = await promptInstall();
    if (result) {
      setState((prev) => ({ ...prev, isInstalled: true, isInstallable: false }));
    }
    return result;
  }, []);

  const update = useCallback(async () => {
    await applyUpdate();
  }, []);

  const checkForUpdates = useCallback(async () => {
    if (swRegistration) {
      await swRegistration.update();
    }
  }, []);

  return {
    ...state,
    install,
    update,
    checkForUpdates
  };
}

// Export for initialization
export default initPWA;
