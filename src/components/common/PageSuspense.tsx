// Every page of the EMR is its own chunk, loaded when it is first opened
// (src/App.tsx). This wraps a layout's <Outlet /> so that, while a page's code
// loads, only the page area shows "Loading…" (the sidebar and header stay),
// and so that a page whose code cannot be fetched says so instead of blanking
// the whole app.
//
// When can a page's code fail to load? All chunks are in the offline precache,
// so normally never. The one case: a second window still runs the previous
// release after the update was applied in another window; the old chunks are
// gone from the cache and the server. The fix is a reload, offered with a
// button and never done automatically (a reload loses unsaved typing).
import { Component, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { isChunkLoadError } from './chunkLoadError';

function PageLoading() {
  return (
    <div className="flex items-center justify-center py-16" role="status" aria-live="polite" data-testid="page-loading">
      <div className="flex items-center gap-3 text-sm text-gray-500">
        <span className="h-5 w-5 animate-spin rounded-full border-2 border-gray-300 border-t-indigo-600" aria-hidden="true" />
        Loading…
      </div>
    </div>
  );
}

interface BoundaryState { error: Error | null }

class PageLoadBoundary extends Component<{ children: ReactNode }, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (isChunkLoadError(error)) console.warn('[PageSuspense] page code could not be loaded', error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    // Any other error belongs to the app's own error screen.
    if (!isChunkLoadError(error)) throw error;
    return (
      <div className="mx-auto my-10 max-w-md rounded-xl border border-amber-200 bg-amber-50 p-6 text-center" data-testid="page-load-failed">
        <p className="font-semibold text-amber-900">This page could not be opened</p>
        <p className="mt-2 text-sm text-amber-800">
          A newer version of AstroHEALTH is probably installed in another window, or the connection dropped.
          Save anything you are typing elsewhere, then reload.
        </p>
        <div className="mt-4 flex justify-center gap-3">
          <button type="button" className="rounded-lg border border-amber-300 bg-white px-4 py-2 text-sm text-amber-900" onClick={() => this.setState({ error: null })}>
            Try again
          </button>
          <button type="button" className="rounded-lg bg-amber-600 px-4 py-2 text-sm text-white" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </div>
    );
  }
}

/** Wrap a layout's <Outlet /> (or the whole <Routes>). */
export default function PageSuspense({ children }: { children: ReactNode }) {
  // A new path gets a fresh boundary, so a failed page does not stick.
  const { pathname } = useLocation();
  return (
    <PageLoadBoundary key={pathname}>
      <Suspense fallback={<PageLoading />}>{children}</Suspense>
    </PageLoadBoundary>
  );
}
