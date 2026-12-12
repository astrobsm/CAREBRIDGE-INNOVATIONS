/**
 * ScanToText Component
 * AstroHEALTH Innovations in Healthcare
 * 
 * A reusable component for OCR/handwriting recognition that can be integrated
 * into any form field across all modules. Supports:
 * - Camera capture
 * - File upload
 * - Image paste from clipboard
 * - Advanced handwriting recognition
 *
 * Offline-first (src/domains/scan-queue): "Read with Claude" saves the page
 * and a scan job on the device first (with a patient, it becomes one of their
 * document photos), then reads it.
 *   - Read now: the text is added to the field at once; the clinician's edit
 *     before saving the form is the confirmation.
 *   - Not read now: "Saved on this device". Each field has its own target
 *     (text:<form scope>:<field name>), so the "read and ready" banner appears
 *     under THIS field only, for this patient only; Review adds the text.
 *   - No patient on the form: still kept and read, in the header tray, but not
 *     offered back to the field (the user is told).
 * The form and patient come from a surrounding <ScanFieldScope> or the
 * scanScope / scanPatient props; the field name from scanField. Claude never
 * falls back to on-device OCR by itself; reading on this device is a separate,
 * explicit choice (its engine is loaded only then).
 */

import { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Camera,
  Upload,
  X,
  Scan,
  Check,
  RotateCcw,
  ZoomIn,
  ZoomOut,
  Loader2,
  Clipboard,
  FileText,
  ScanLine,
  Sparkles,
  Wand2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import type { OCRResult, OCROptions } from '../../services/ocrService';
import { Sheet } from '../motion';
import { useOptionalAuth } from '../../contexts/AuthContext';
import { useFieldScanJobs } from '../../domains/scan-queue/hooks';
import { captureDataUrl } from '../../domains/scan-queue/capture';
import { EarlierScans, SavedOnDevice } from '../../domains/scan-queue/components/ScanParts';
import { FieldScanBanner, useFieldScanSetup, type FieldScanProps } from '../../domains/scan-queue/components/FieldScan';
import type { ScanJob } from '../../domains/scan-queue/records';
import { applyTextJob, notOfferedBackText, resolveScanPatient, scanTextNow, settleReadNow } from '../../domains/scan-queue/textScan';

export interface ScanToTextProps extends FieldScanProps {
  /**
   * Show this field's "read and ready" banner beside the button (default on).
   * A field that draws the banner itself, under its text box, turns this off.
   */
  showFieldBanner?: boolean;
  /** Callback when text is recognized */
  onTextRecognized: (text: string) => void;
  /** Callback when OCR result with full details is available */
  onResultReceived?: (result: OCRResult) => void;
  /** Label for the button */
  buttonLabel?: string;
  /** Show as icon only */
  iconOnly?: boolean;
  /** Custom class name */
  className?: string;
  /** Disabled state */
  disabled?: boolean;
  /** OCR language */
  language?: string;
  /** Minimum confidence threshold (0-100) */
  minConfidence?: number;
  /** Show confidence score */
  showConfidence?: boolean;
  /** Allow camera capture */
  allowCamera?: boolean;
  /** Allow file upload */
  allowUpload?: boolean;
  /** Allow clipboard paste */
  allowPaste?: boolean;
  /** Custom button size */
  size?: 'sm' | 'md' | 'lg';
  /** Post-process for medical terms */
  medicalContext?: boolean;
}

export default function ScanToText({
  onTextRecognized,
  onResultReceived,
  buttonLabel = 'Scan Text',
  iconOnly = false,
  className = '',
  disabled = false,
  language = 'eng',
  minConfidence = 30,
  showConfidence = true,
  allowCamera = true,
  allowUpload = true,
  allowPaste = true,
  size = 'md',
  medicalContext = true,
  showFieldBanner = true,
  scanField,
  scanScope,
  scanPatient,
}: ScanToTextProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  // Advanced handwriting mode for poor quality handwriting
  const [aggressiveMode, setAggressiveMode] = useState(false);
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [recognizedText, setRecognizedText] = useState<string>('');
  const [confidence, setConfidence] = useState<number>(0);
  const [showCamera, setShowCamera] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [stream, setStream] = useState<MediaStream | null>(null);
  // Claude through the scan queue, or Tesseract on this device (explicit choice).
  const [engine, setEngine] = useState<'claude' | 'device' | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [deferred, setDeferred] = useState<{ reason: string | null; failed: boolean; offeredBack: boolean; hasPatient: boolean } | null>(null);
  const user = useOptionalAuth()?.user ?? null;
  // This field's own target and its patient (see FieldScan.tsx).
  const field = useFieldScanSetup({ scanField, scanScope, scanPatient });
  const earlier = useFieldScanJobs(isOpen ? field.target : null, field.patientId);
  const mounted = useRef(true);
  const unwatch = useRef<() => void>(() => {});
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; unwatch.current(); }; }, []);
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Cleanup camera stream on unmount
  useEffect(() => {
    return () => {
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
    };
  }, [stream]);

  // Attach stream to video element when stream is available
  useEffect(() => {
    if (stream && videoRef.current && showCamera) {
      videoRef.current.srcObject = stream;
      videoRef.current.play().catch(err => {
        console.error('Error playing video:', err);
      });
    }
  }, [stream, showCamera]);

  // Handle paste from clipboard
  useEffect(() => {
    if (!allowPaste || !isOpen) return;

    const handlePaste = async (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;

      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          e.preventDefault();
          const blob = item.getAsFile();
          if (blob) {
            await handleImageCapture(blob);
          }
          break;
        }
      }
    };

    document.addEventListener('paste', handlePaste);
    return () => document.removeEventListener('paste', handlePaste);
  }, [isOpen, allowPaste]);

  const startCamera = async () => {
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { 
          facingMode: 'environment',
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      });
      
      // Set state - useEffect will handle attaching to video element
      setShowCamera(true);
      setStream(mediaStream);
    } catch (error) {
      console.error('Camera access error:', error);
      toast.error('Could not access camera. Please check permissions.');
    }
  };

  const stopCamera = () => {
    if (stream) {
      stream.getTracks().forEach(track => track.stop());
      setStream(null);
    }
    setShowCamera(false);
  };

  const captureFromCamera = () => {
    if (!videoRef.current || !canvasRef.current) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0);
    const imageData = canvas.toDataURL('image/png');
    
    setCapturedImage(imageData);
    stopCamera();
  };

  const handleImageCapture = async (source: File | Blob | string) => {
    try {
      if (source instanceof File || source instanceof Blob) {
        const reader = new FileReader();
        reader.onload = (e) => {
          setCapturedImage(e.target?.result as string);
        };
        reader.readAsDataURL(source);
      } else {
        setCapturedImage(source);
      }
    } catch (error) {
      console.error('Error capturing image:', error);
      toast.error('Failed to capture image');
    }
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      handleImageCapture(file);
    }
    // Reset input
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  /**
   * Read with Claude through the scan queue: the page is saved on the device
   * first; a read that cannot happen now waits for the network.
   */
  const processImage = async () => {
    if (!capturedImage) return;
    if (!user) { await processOnDevice(); return; } // no account here (no AI either): this device only
    setIsProcessing(true); setDeferred(null);
    try {
      const page = await captureDataUrl(capturedImage);
      const patient = await resolveScanPatient(field.patient);
      const outcome = await scanTextNow({
        // A field whose form gives no scope keeps the generic target: kept and
        // read, in the tray, but offered back to no field.
        target: field.target ?? 'scan_to_text',
        patient, user, page,
        returnPath: window.location.pathname + window.location.search,
        label: buttonLabel && buttonLabel !== 'Scan Text' && buttonLabel !== 'Scan' ? `Scanned text: ${buttonLabel}` : 'Scanned text',
      });
      if (outcome.text !== null) {
        // Read now: straight into the field. The clinician's edit before
        // saving the form is the confirmation.
        if (outcome.text) onTextRecognized(outcome.text);
        await settleReadNow(outcome, user);
        if (!mounted.current) return;
        if (outcome.text) {
          toast.success('Scanned text added to the field. Check it before you save the form.');
          closeModal();
        } else {
          toast.error('Claude found no text on this page. Retake it closer and in good light.');
        }
        return;
      }
      if (!mounted.current) return;
      setJobId(outcome.job.id);
      setDeferred({ ...outcome.deferred!, offeredBack: outcome.offeredBack, hasPatient: !!patient });
    } catch (error) {
      toast.error(error instanceof Error && error.message ? error.message : 'The scan could not be saved');
    } finally {
      if (mounted.current) { unwatch.current(); setIsProcessing(false); }
    }
  };

  /** An earlier scan of this field, read meanwhile: into the field, applied. */
  const reviewJob = async (job: ScanJob) => {
    if (!user) return;
    const done = await applyTextJob(job, user, text => { if (text) onTextRecognized(text); });
    if (done) {
      toast.success('Scanned text added to the field. Check it before you save the form.');
      closeModal();
    }
  };

  /** Tesseract on this device: works offline, less accurate (chosen explicitly). */
  const processOnDevice = async () => {
    if (!capturedImage) return;

    setIsProcessing(true);
    try {
      // The OCR engine is loaded only when this is chosen, never with the form.
      const { default: ocrService } = await import('../../services/ocrService');
      const options: OCROptions = {
        language,
        enhanceHandwriting: true,
        preprocessImage: true,
        confidence_threshold: minConfidence,
        aggressiveHandwritingMode: aggressiveMode,
        multiPassOCR: true, // Enable multi-pass for better handwriting recognition
        useCloudOCR: false, // this device only: Claude is the other button
      };

      toast.loading('Recognizing text... This may take a moment for handwriting.', { id: 'ocr-processing' });
      
      const result = await ocrService.performOCR(capturedImage, options);
      
      toast.dismiss('ocr-processing');
      
      let processedText = result.text;
      
      // Post-process for medical context if enabled
      if (medicalContext) {
        processedText = postProcessMedicalText(processedText);
      }

      setRecognizedText(processedText);
      setConfidence(result.confidence);
      setEngine('device');
      setJobId(null);

      if (onResultReceived) {
        onResultReceived(result);
      }

      if (result.confidence < minConfidence) {
        toast.error(`Low confidence (${Math.round(result.confidence)}%). Try enabling "Aggressive Mode" for difficult handwriting.`);
      } else if (result.confidence >= 70) {
        toast.success(`Text recognized with ${Math.round(result.confidence)}% confidence!`);
      }
    } catch (error) {
      console.error('OCR processing error:', error);
      toast.dismiss('ocr-processing');
      toast.error('Failed to recognize text. Try enabling Aggressive Mode or use a clearer image.');
    } finally {
      setIsProcessing(false);
    }
  };

  const postProcessMedicalText = (text: string): string => {
    // Clean up common OCR errors for medical context
    let processed = text;

    // Clean up common OCR errors
    processed = processed
      .replace(/\|/g, 'l') // Pipe often misread as 'l'
      .replace(/0/g, 'o') // Zero often misread as 'o' in words
      .replace(/1(?=[a-zA-Z])/g, 'l') // 1 before letters often should be 'l'
      .replace(/\s+/g, ' ') // Normalize whitespace
      .trim();

    return processed;
  };

  const acceptText = () => {
    if (recognizedText) {
      onTextRecognized(recognizedText);
      toast.success('Text added to field');
      closeModal();
    }
  };

  const closeModal = () => {
    setIsOpen(false);
    setCapturedImage(null);
    setRecognizedText('');
    setConfidence(0);
    setZoom(1);
    setEngine(null);
    setJobId(null);
    setDeferred(null);
    stopCamera();
  };

  const retake = () => {
    setCapturedImage(null);
    setRecognizedText('');
    setConfidence(0);
    setEngine(null);
    setJobId(null);
    setDeferred(null);
  };

  const sizeClasses = {
    sm: 'p-1.5 text-xs',
    md: 'p-2 text-sm',
    lg: 'p-3 text-base',
  };

  const iconSizes = {
    sm: 14,
    md: 18,
    lg: 22,
  };

  return (
    <>
      {/* Trigger Button */}
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        disabled={disabled}
        className={`
          inline-flex items-center justify-center gap-1.5 rounded-lg
          bg-gradient-to-r from-purple-500 to-indigo-600 
          text-white font-medium shadow-sm
          hover:from-purple-600 hover:to-indigo-700
          focus:outline-none focus:ring-2 focus:ring-purple-500 focus:ring-offset-2
          disabled:opacity-50 disabled:cursor-not-allowed
          transition-all duration-200
          ${sizeClasses[size]}
          ${className}
        `}
        title="Scan handwritten or printed text"
      >
        <ScanLine size={iconSizes[size]} />
        {!iconOnly && <span>{buttonLabel}</span>}
      </button>
      {showFieldBanner && user && (
        <FieldScanBanner compact target={field.target} patientId={field.patientId} onApply={onTextRecognized} />
      )}

      {/* Modal */}
      <Sheet open={isOpen} onClose={() => closeModal()} label="Scan to Text" size="2xl">
        {() => (
            <div>
              {/* Header */}
              <div className="bg-gradient-to-r from-purple-600 to-indigo-600 text-white p-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-white/20 rounded-lg">
                    <Scan className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold">Scan to Text</h2>
                    <p className="text-purple-100 text-xs">Capture handwritten or printed text</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeModal}
                  title="Close scanner"
                  className="p-2 hover:bg-white/20 rounded-lg transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Content */}
              <div className="p-6 overflow-y-auto max-h-[calc(90vh-200px)]">
                {/* Camera View */}
                {showCamera && !capturedImage && (
                  <div className="relative rounded-xl overflow-hidden bg-black mb-4">
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      className="w-full h-64 object-cover"
                    />
                    <canvas ref={canvasRef} className="hidden" />
                    
                    {/* Camera overlay */}
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <div className="border-2 border-white/50 rounded-lg w-3/4 h-3/4 flex items-center justify-center">
                        <FileText className="w-12 h-12 text-white/30" />
                      </div>
                    </div>

                    {/* Capture button */}
                    <div className="absolute bottom-4 left-0 right-0 flex justify-center gap-4">
                      <button
                        type="button"
                        onClick={stopCamera}
                        title="Cancel camera"
                        className="p-3 bg-red-500 text-white rounded-full hover:bg-red-600 transition-colors"
                      >
                        <X className="w-6 h-6" />
                      </button>
                      <button
                        type="button"
                        onClick={captureFromCamera}
                        title="Capture image"
                        className="p-4 bg-white text-purple-600 rounded-full hover:bg-purple-50 transition-colors shadow-lg"
                      >
                        <Camera className="w-8 h-8" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Captured Image Preview */}
                {capturedImage && (
                  <div className="mb-4">
                    <div className="relative rounded-xl overflow-hidden bg-gray-100 border-2 border-gray-200">
                      <div 
                        className={`relative overflow-auto max-h-64 origin-top-left transition-transform ${
                          zoom === 1 ? '' : 
                          zoom === 0.5 ? 'scale-50' : 
                          zoom === 0.75 ? 'scale-75' : 
                          zoom === 1.25 ? 'scale-125' : 
                          zoom === 1.5 ? 'scale-150' : 
                          zoom === 1.75 ? 'scale-[1.75]' :
                          zoom === 2 ? 'scale-200' :
                          zoom === 2.25 ? 'scale-[2.25]' :
                          zoom === 2.5 ? 'scale-[2.5]' :
                          zoom === 2.75 ? 'scale-[2.75]' :
                          'scale-[3]'
                        }`}
                      >
                        <img
                          src={capturedImage}
                          alt="Captured"
                          className="w-full h-auto"
                        />
                      </div>

                      {/* Zoom controls */}
                      <div className="absolute bottom-2 right-2 flex gap-2">
                        <button
                          type="button"
                          onClick={() => setZoom(z => Math.max(0.5, z - 0.25))}
                          title="Zoom out"
                          className="p-2 bg-white/90 rounded-lg shadow hover:bg-white transition-colors"
                        >
                          <ZoomOut className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setZoom(z => Math.min(3, z + 0.25))}
                          title="Zoom in"
                          className="p-2 bg-white/90 rounded-lg shadow hover:bg-white transition-colors"
                        >
                          <ZoomIn className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Action buttons */}
                    <div className="flex gap-2 mt-3">
                      <button
                        type="button"
                        onClick={retake}
                        className="flex-1 flex items-center justify-center gap-2 py-2 px-4 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
                      >
                        <RotateCcw className="w-4 h-4" />
                        Retake
                      </button>
                      <button
                        type="button"
                        onClick={processImage}
                        disabled={isProcessing || !!deferred || !!recognizedText}
                        className="flex-1 flex items-center justify-center gap-2 py-2 px-4 bg-purple-600 text-white rounded-lg hover:bg-purple-700 transition-colors disabled:opacity-50"
                      >
                        {isProcessing ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            {user ? 'Claude is reading…' : 'Processing...'}
                          </>
                        ) : (
                          <>
                            <Scan className="w-4 h-4" />
                            {user ? 'Read with Claude' : 'Recognize Text'}
                          </>
                        )}
                      </button>
                    </div>
                    {user && !recognizedText && !deferred && (
                      <button type="button" onClick={() => void processOnDevice()} disabled={isProcessing}
                        className="mt-2 text-xs text-gray-600 underline disabled:opacity-50">
                        Read on this device instead (works offline, less accurate)
                      </button>
                    )}
                    {deferred && (
                      <div className="mt-3 space-y-2">
                        <SavedOnDevice reason={deferred.reason} failed={deferred.failed} onClose={closeModal} />
                        {deferred.offeredBack ? (
                          !deferred.failed && <p className="text-xs text-gray-600" data-testid="scan-offered-back-note">When it is read, it is offered under this field: press Review to add it.</p>
                        ) : (
                          <p className="text-xs rounded border border-amber-200 bg-amber-50 p-2 text-amber-900" data-testid="scan-not-offered-back">{notOfferedBackText(deferred.hasPatient)}</p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Earlier scans of this field for this patient, read meanwhile */}
                {user && !recognizedText && !isProcessing && (
                  <div className="mb-4">
                    <EarlierScans jobs={earlier} exceptId={jobId} onReview={j => void reviewJob(j)} reviewLabel="Add to the field" />
                  </div>
                )}

                {/* Handwriting Mode Toggle (on-device reading) */}
                <div className="mb-4 p-3 bg-gradient-to-r from-amber-50 to-orange-50 rounded-xl border border-amber-200">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Wand2 className="w-5 h-5 text-amber-600" />
                      <div>
                        <span className="font-medium text-gray-800">Aggressive Handwriting Mode</span>
                        <p className="text-xs text-gray-500">Enable for difficult/messy handwriting</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setAggressiveMode(!aggressiveMode)}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                        aggressiveMode ? 'bg-amber-500' : 'bg-gray-300'
                      }`}
                      title="Toggle aggressive handwriting mode"
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                          aggressiveMode ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                  {aggressiveMode && (
                    <div className="mt-2 flex items-center gap-2 text-xs text-amber-700">
                      <Sparkles className="w-4 h-4" />
                      <span>Multi-pass OCR with enhanced preprocessing enabled. Processing may take longer.</span>
                    </div>
                  )}
                </div>

                {/* Capture Options (when no image) */}
                {!capturedImage && !showCamera && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
                    {allowCamera && (
                      <button
                        type="button"
                        onClick={startCamera}
                        className="flex flex-col items-center gap-3 p-6 border-2 border-dashed border-gray-300 rounded-xl hover:border-purple-400 hover:bg-purple-50 transition-all"
                      >
                        <div className="p-4 bg-purple-100 rounded-full">
                          <Camera className="w-8 h-8 text-purple-600" />
                        </div>
                        <span className="font-medium text-gray-700">Camera</span>
                        <span className="text-xs text-gray-500">Capture from camera</span>
                      </button>
                    )}

                    {allowUpload && (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="flex flex-col items-center gap-3 p-6 border-2 border-dashed border-gray-300 rounded-xl hover:border-purple-400 hover:bg-purple-50 transition-all"
                      >
                        <div className="p-4 bg-indigo-100 rounded-full">
                          <Upload className="w-8 h-8 text-indigo-600" />
                        </div>
                        <span className="font-medium text-gray-700">Upload</span>
                        <span className="text-xs text-gray-500">Select an image</span>
                      </button>
                    )}

                    {allowPaste && (
                      <button
                        type="button"
                        onClick={() => toast('Press Ctrl+V to paste an image', { icon: '📋' })}
                        className="flex flex-col items-center gap-3 p-6 border-2 border-dashed border-gray-300 rounded-xl hover:border-purple-400 hover:bg-purple-50 transition-all"
                      >
                        <div className="p-4 bg-green-100 rounded-full">
                          <Clipboard className="w-8 h-8 text-green-600" />
                        </div>
                        <span className="font-medium text-gray-700">Paste</span>
                        <span className="text-xs text-gray-500">Ctrl+V to paste</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Tips for Better Recognition */}
                {!capturedImage && !showCamera && (
                  <div className="mb-4 p-3 bg-blue-50 rounded-lg border border-blue-200">
                    <h4 className="font-medium text-blue-800 mb-2 flex items-center gap-2">
                      <Sparkles className="w-4 h-4" />
                      Tips for Better Handwriting Recognition
                    </h4>
                    <ul className="text-xs text-blue-700 space-y-1 list-disc list-inside">
                      <li>Ensure good lighting with no shadows on the text</li>
                      <li>Hold camera steady and parallel to the paper</li>
                      <li>Fill the frame with the text area</li>
                      <li>Enable "Aggressive Mode" for messy or faded handwriting</li>
                      <li>Use high contrast paper (white paper, dark ink)</li>
                    </ul>
                  </div>
                )}

                {/* Recognized Text Result */}
                {recognizedText && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold text-gray-900">Recognized Text</h3>
                      {showConfidence && engine !== 'claude' && (
                        <span className={`text-sm px-2 py-1 rounded-full ${
                          confidence >= 80 ? 'bg-green-100 text-green-700' :
                          confidence >= 50 ? 'bg-yellow-100 text-yellow-700' :
                          'bg-red-100 text-red-700'
                        }`}>
                          {Math.round(confidence)}% confidence
                        </span>
                      )}
                    </div>
                    
                    <textarea
                      value={recognizedText}
                      onChange={(e) => setRecognizedText(e.target.value)}
                      className="w-full h-40 p-4 border border-gray-200 rounded-xl focus:ring-2 focus:ring-purple-500 focus:border-transparent resize-none"
                      placeholder="Recognized text will appear here..."
                    />

                    <div className="flex gap-3">
                      <button
                        type="button"
                        onClick={retake}
                        className="flex-1 flex items-center justify-center gap-2 py-3 px-4 border border-gray-300 rounded-xl hover:bg-gray-50 transition-colors"
                      >
                        <RotateCcw className="w-5 h-5" />
                        Scan Again
                      </button>
                      <button
                        type="button"
                        onClick={acceptText}
                        className="flex-1 flex items-center justify-center gap-2 py-3 px-4 bg-gradient-to-r from-purple-600 to-indigo-600 text-white rounded-xl hover:from-purple-700 hover:to-indigo-700 transition-all shadow-lg"
                      >
                        <Check className="w-5 h-5" />
                        Accept Text
                      </button>
                    </div>
                  </div>
                )}

                {/* Hidden file input */}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileSelect}
                  className="hidden"
                  title="Select image file"
                  aria-label="Select image file for OCR"
                />
              </div>

              {/* Tips */}
              {!capturedImage && !showCamera && !recognizedText && (
                <div className="px-6 pb-6">
                  <div className="bg-gradient-to-r from-purple-50 to-indigo-50 rounded-xl p-4 border border-purple-100">
                    <h4 className="font-medium text-purple-900 mb-2">Tips for best results:</h4>
                    <ul className="text-sm text-purple-700 space-y-1">
                      <li>• Ensure good lighting on the document</li>
                      <li>• Hold the camera steady and focus on the text</li>
                      <li>• Use high contrast (dark text on light background)</li>
                      <li>• Avoid shadows and glare</li>
                      <li>• For handwriting, write clearly with consistent spacing</li>
                    </ul>
                  </div>
                </div>
              )}
            </div>
        )}
      </Sheet>
    </>
  );
}
