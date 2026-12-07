/**
 * Optimiza imágenes de cámara/WhatsApp en el navegador (máx 1600px, JPEG 0.82)
 * para lectura rápida en OCR y para que el PDF final quede por debajo de 2 MB.
 */
export async function prepareFileForOcr(file: File): Promise<{
  mimeType: string;
  base64Data?: string;
  previewDataUrl?: string;
  preExtractedText?: string;
}> {
  if (file.type.startsWith('image/')) {
    const dataUrl = await compressImageToJpegDataUrl(file, 1600, 0.82);
    return {
      mimeType: 'image/jpeg',
      base64Data: dataUrl,
      previewDataUrl: dataUrl,
    };
  }

  if (file.type === 'text/plain') {
    const txt = await file.text();
    return {
      mimeType: 'text/plain',
      preExtractedText: txt,
    };
  }

  // PDF u otros formatos: extraemos cadenas legibles rápidas si es PDF digital + base64 si cabe
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const extractedPdfText = extractReadableStringsFromPdfBytes(bytes);
  const base64Data = bytes.byteLength <= 4_500_000 ? uint8ToBase64(bytes) : undefined;

  return {
    mimeType: file.type || 'application/pdf',
    base64Data,
    preExtractedText: extractedPdfText.length > 40 ? extractedPdfText : undefined,
  };
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function extractReadableStringsFromPdfBytes(bytes: Uint8Array): string {
  const decoder = new TextDecoder('latin1');
  const raw = decoder.decode(bytes.subarray(0, Math.min(bytes.length, 350_000)));
  const matches = raw.match(/\(([^()]{3,160})\)/g);
  if (!matches) return '';

  const cleaned = matches
    .map((m) => m.slice(1, -1).replace(/\\[nrt]/g, ' ').trim())
    .filter((s) => /[a-zA-ZÁÉÍÓÚáéíóúñÑ0-9]{3,}/.test(s));

  return cleaned.slice(0, 120).join('\n');
}

function compressImageToJpegDataUrl(
  file: File,
  maxDimension: number,
  quality: number,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagen no soportado'));
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
