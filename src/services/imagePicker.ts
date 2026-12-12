/**
 * Picking an image: the camera (back camera on a phone), the gallery, or
 * several files at once, as data URLs. Moved out of ocrService so that a
 * scanner that only needs a picker does not load the OCR engine (tesseract.js)
 * with the app: on-device OCR is now loaded only when someone chooses it.
 */

// Capture image from camera
export async function captureFromCamera(): Promise<string> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.capture = 'environment'; // Use back camera

    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) {
        reject(new Error('No file selected'));
        return;
      }

      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    };

    input.click();
  });
}

// Select image from gallery
export async function selectFromGallery(): Promise<string> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';

    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) {
        reject(new Error('No file selected'));
        return;
      }

      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    };

    input.click();
  });
}

// Read a File/Blob as a data URL
function fileToDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

// Select multiple images from the gallery/file picker at once.
// Returns the selected images as data URLs (empty array if the user cancels).
export async function selectFromGalleryMultiple(): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.multiple = true;

    input.onchange = async (e) => {
      const files = Array.from((e.target as HTMLInputElement).files || []);
      if (files.length === 0) {
        resolve([]);
        return;
      }
      try {
        const dataUrls = await Promise.all(files.map((f) => fileToDataUrl(f)));
        resolve(dataUrls);
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Failed to read files'));
      }
    };

    input.click();
  });
}
