import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

/**
 * Optimiza imágenes de cámara/WhatsApp (máx 1150px) y extrae texto + vista previa de PDFs.
 * Si un PDF es digital (texto >= 80 caracteres), evita enviar la imagen al servidor para
 * responder en <1s con el modelo rápido de texto, conservando la vista previa en el navegador.
 */
export async function prepareFileForOcr(file: File): Promise<{
  mimeType: string;
  base64Data?: string;
  previewDataUrl?: string;
  preExtractedText?: string;
}> {
  if (file.type.startsWith('image/')) {
    const dataUrl = await compressImageToJpegDataUrl(file, 1150, 0.8);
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

  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    return extractPdfImageAndText(file);
  }

  return {
    mimeType: file.type || 'application/octet-stream',
  };
}

async function extractPdfImageAndText(file: File): Promise<{
  mimeType: string;
  base64Data?: string;
  previewDataUrl?: string;
  preExtractedText?: string;
}> {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;

  // 1. Extraer texto Unicode real de hasta las primeras 5 páginas (si es PDF digital)
  const textParts: string[] = [];
  const maxTextPages = Math.min(pdf.numPages, 5);
  for (let p = 1; p <= maxTextPages; p += 1) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const pageStrings = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .filter(Boolean);
    if (pageStrings.length > 0) {
      textParts.push(pageStrings.join(' '));
    }
  }
  const cleanText = textParts.join('\n').trim();

  // 2. Renderizar página 1 para vista previa en el Visor (y para Visión IA si es PDF escaneado)
  const firstPage = await pdf.getPage(1);
  const baseViewport = firstPage.getViewport({ scale: 1 });
  const targetScale = Math.min(1.8, 1150 / Math.max(baseViewport.width, baseViewport.height));
  const viewport = firstPage.getViewport({ scale: Math.max(1.0, targetScale) });

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d');

  let previewDataUrl: string | undefined;
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await firstPage.render({ canvasContext: ctx, viewport, canvas }).promise;
    previewDataUrl = canvas.toDataURL('image/jpeg', 0.8);
  }

  const isDigitalPdf = cleanText.length >= 80;
  return {
    mimeType: isDigitalPdf ? 'text/plain' : previewDataUrl ? 'image/jpeg' : 'application/pdf',
    base64Data: isDigitalPdf ? undefined : previewDataUrl,
    previewDataUrl,
    preExtractedText: isDigitalPdf ? cleanText : undefined,
  };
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
