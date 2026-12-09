import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { CaseRecord, DocumentCategory } from '../../shared/schemas';
import { computeCaseTotals, formatBs, formatUsd } from '../../core/venezuela-helpers';

const CATEGORY_ORDER: Record<DocumentCategory, number> = {
  'Cédula de Identidad': 1,
  'Carnet / Licencia': 2,
  'Informe Médico': 3,
  'Récipe / Orden Médica': 4,
  'Análisis / Examen': 5,
  'Presupuesto / Cotización': 6,
  'Factura / Recibo': 7,
  'Soporte General': 8,
};

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] ?? '' : dataUrl;
  const bin = atob(base64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    arr[i] = bin.charCodeAt(i);
  }
  return arr;
}

/**
 * Genera un PDF único ordenado con carátula resumen + imágenes comprimidas de cada recaudo.
 */
export async function generateUnifiedExpedientePdf(
  caseRecord: CaseRecord,
  mode: 'all' | 'medical_only' = 'all',
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

  // Página 1: Carátula Resumen del Expediente
  const cover = pdfDoc.addPage([595.28, 841.89]); // A4
  const totals = computeCaseTotals(caseRecord.documents, caseRecord.bcvRate);

  cover.drawText('EXPEDIENTE DIGITAL DE RECAUDOS — SEGUROCR', {
    x: 45,
    y: 785,
    size: 15,
    font: fontBold,
    color: rgb(0.08, 0.25, 0.55),
  });

  const summaryLines = [
    `Asegurado / Paciente: ${caseRecord.patientName}`,
    `Cédula / RIF: ${caseRecord.cedulaRif || 'Por asignar'}`,
    `Ramo y Aseguradora: ${caseRecord.ramo} — ${caseRecord.insurer}`,
    `Fecha del Evento: ${caseRecord.eventDate}`,
    `Centro / Médico / Taller: ${caseRecord.centerOrDoctor}`,
    `Diagnóstico / Motivo: ${caseRecord.diagnosisOrReason.slice(0, 85)}`,
    `Tasa BCV aplicada: Bs. ${caseRecord.bcvRate.toFixed(2)} / USD`,
    `Total Reconocido: ${formatUsd(totals.totalUsd)} (${formatBs(totals.totalBs)})`,
    `Estatus del Caso: ${caseRecord.status}`,
  ];

  let cursorY = 745;
  for (const line of summaryLines) {
    cover.drawText(line, {
      x: 45,
      y: cursorY,
      size: 11,
      font: fontRegular,
      color: rgb(0.15, 0.15, 0.15),
    });
    cursorY -= 22;
  }

  cursorY -= 15;
  cover.drawText('ÍNDICE ORDENADO DE SOPORTES INCLUIDOS:', {
    x: 45,
    y: cursorY,
    size: 12,
    font: fontBold,
    color: rgb(0.1, 0.1, 0.1),
  });
  cursorY -= 20;

  const filteredDocs =
    mode === 'medical_only'
      ? caseRecord.documents.filter(
          (d) =>
            d.category !== 'Factura / Recibo' &&
            d.category !== 'Presupuesto / Cotización',
        )
      : caseRecord.documents;

  const sortedDocs = [...filteredDocs].sort(
    (a, b) => (CATEGORY_ORDER[a.category] ?? 99) - (CATEGORY_ORDER[b.category] ?? 99),
  );

  sortedDocs.forEach((doc, idx) => {
    if (cursorY < 70) return;
    cover.drawText(
      `${idx + 1}. [${doc.category}] ${doc.filename} — ${doc.date || 'S/F'}`,
      {
        x: 50,
        y: cursorY,
        size: 10,
        font: fontRegular,
        color: rgb(0.25, 0.25, 0.25),
      },
    );
    cursorY -= 18;
  });

  // Páginas siguientes: Cada documento cargado (imagen optimizada o respaldo textual OCR)
  for (const doc of sortedDocs) {
    const page = pdfDoc.addPage([595.28, 841.89]);
    page.drawText(`${doc.category} — ${doc.filename}`, {
      x: 40,
      y: 812,
      size: 10,
      font: fontBold,
      color: rgb(0.2, 0.2, 0.2),
    });

    let embeddedImage = null;
    if (doc.previewDataUrl) {
      try {
        const imgBytes = dataUrlToBytes(doc.previewDataUrl);
        embeddedImage = doc.previewDataUrl.startsWith('data:image/png')
          ? await pdfDoc.embedPng(imgBytes)
          : await pdfDoc.embedJpg(imgBytes);
      } catch {
        embeddedImage = null;
      }
    }

    if (embeddedImage) {
      const maxW = 515;
      const maxH = 740;
      const scale = Math.min(maxW / embeddedImage.width, maxH / embeddedImage.height, 1);
      const drawW = embeddedImage.width * scale;
      const drawH = embeddedImage.height * scale;

      page.drawImage(embeddedImage, {
        x: (595.28 - drawW) / 2,
        y: 800 - drawH,
        width: drawW,
        height: drawH,
      });
    } else {
      const textLines = (doc.rawOcrText || doc.diagnosisOrDetail)
        .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, ' ')
        .split('\n')
        .slice(0, 38);

      let y = 780;
      for (const tl of textLines) {
        page.drawText(tl.slice(0, 90), {
          x: 45,
          y,
          size: 9.5,
          font: fontRegular,
          color: rgb(0.15, 0.15, 0.15),
        });
        y -= 17;
      }
    }
  }

  return pdfDoc.save();
}
