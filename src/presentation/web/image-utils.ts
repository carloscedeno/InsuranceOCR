import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PreparedOcrItem {
  filename: string;
  mimeType: string;
  base64Data?: string;
  previewDataUrl?: string;
  preExtractedText?: string;
}

const MAX_VISION_DIMENSION = 1600;
const JPEG_QUALITY = 0.86;
const MAX_SCANNED_PDF_PAGES = 10;

/**
 * Optimiza imágenes (máx 1600px, JPEG 0.86 para no borrar dígitos manuscritos ni capturas)
 * y extrae texto o páginas individuales de PDFs (hasta 10 páginas si es PDF escaneado).
 */
export async function prepareFileForOcr(file: File): Promise<PreparedOcrItem[]> {
  if (file.type.startsWith('image/')) {
    const dataUrl = await compressImageToJpegDataUrl(
      file,
      MAX_VISION_DIMENSION,
      JPEG_QUALITY,
    );
    return [
      {
        filename: file.name,
        mimeType: 'image/jpeg',
        base64Data: dataUrl,
        previewDataUrl: dataUrl,
      },
    ];
  }

  if (file.type === 'text/plain') {
    const txt = await file.text();
    return [
      {
        filename: file.name,
        mimeType: 'text/plain',
        preExtractedText: txt,
      },
    ];
  }

  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    return extractPdfItems(file);
  }

  return [
    {
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
    },
  ];
}

async function renderPdfPageToJpeg(
  pdf: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
): Promise<string | undefined> {
  const page = await pdf.getPage(pageNumber);
  const baseViewport = page.getViewport({ scale: 1 });
  const targetScale = Math.min(
    2.2,
    MAX_VISION_DIMENSION / Math.max(baseViewport.width, baseViewport.height),
  );
  const viewport = page.getViewport({ scale: Math.max(1.2, targetScale) });

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
}

async function extractPdfItems(file: File): Promise<PreparedOcrItem[]> {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;

  // 1. Intentar extraer texto Unicode limpio (si es PDF digital)
  const textParts: string[] = [];
  const maxTextPages = Math.min(pdf.numPages, 8);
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

  if (cleanText.length >= 80) {
    const previewDataUrl = await renderPdfPageToJpeg(pdf, 1);
    return [
      {
        filename: file.name,
        mimeType: 'text/plain',
        previewDataUrl,
        preExtractedText: cleanText,
      },
    ];
  }

  // 2. PDF escaneado: renderizar cada página (hasta 10) para leer informes y facturas completos
  const totalPagesToRender = Math.min(pdf.numPages, MAX_SCANNED_PDF_PAGES);
  const items: PreparedOcrItem[] = [];
  for (let p = 1; p <= totalPagesToRender; p += 1) {
    const pageJpeg = await renderPdfPageToJpeg(pdf, p);
    const label =
      pdf.numPages > 1 ? `${file.name} (Pág ${p}/${pdf.numPages})` : file.name;
    items.push({
      filename: label,
      mimeType: pageJpeg ? 'image/jpeg' : 'application/pdf',
      base64Data: pageJpeg,
      previewDataUrl: pageJpeg,
    });
  }

  return items;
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
