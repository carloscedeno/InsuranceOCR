import type { DocumentCategory, ExpenseItem, ExtractedDocument } from '../shared/schemas';
import { convertUsdToBs, normalizeCedulaRif } from './venezuela-helpers';

function parseVenezuelanNumber(raw: string): number {
  const trimmed = raw.trim().replace(/[^\d.,]/g, '');
  if (!trimmed) return 0;

  const lastComma = trimmed.lastIndexOf(',');
  const lastDot = trimmed.lastIndexOf('.');

  if (lastComma > lastDot) {
    // Formato 1.290,50 -> 1290.50
    const normalized = trimmed.replace(/\./g, '').replace(',', '.');
    const val = Number.parseFloat(normalized);
    return Number.isFinite(val) ? val : 0;
  }

  if (lastDot > lastComma && lastComma !== -1) {
    // Formato 1,290.50 -> 1290.50
    const normalized = trimmed.replace(/,/g, '');
    const val = Number.parseFloat(normalized);
    return Number.isFinite(val) ? val : 0;
  }

  const val = Number.parseFloat(trimmed.replace(',', '.'));
  return Number.isFinite(val) ? val : 0;
}

export function classifyDocumentByText(text: string, filename: string): DocumentCategory {
  const sample = `${filename} ${text}`.toLowerCase();

  if (
    sample.includes('republica bolivariana') ||
    sample.includes('república bolivariana') ||
    sample.includes('cedula de identidad') ||
    sample.includes('cédula de identidad') ||
    (sample.includes('apellidos') && sample.includes('nombres') && sample.includes('director'))
  ) {
    return 'Cédula de Identidad';
  }

  if (
    sample.includes('carnet de circulacion') ||
    sample.includes('carnet de circulación') ||
    sample.includes('licencia para conducir') ||
    sample.includes('licencia de conducir') ||
    sample.includes('certificado de registro de vehiculo')
  ) {
    return 'Carnet / Licencia';
  }

  if (
    sample.includes('factura') ||
    sample.includes('recibo') ||
    sample.includes('total a pagar') ||
    sample.includes('total pagado') ||
    sample.includes('monto total') ||
    sample.includes('farmatodo') ||
    sample.includes('locatel')
  ) {
    return 'Factura / Recibo';
  }

  if (sample.includes('presupuesto') || sample.includes('cotizacion') || sample.includes('cotización')) {
    return 'Presupuesto / Cotización';
  }

  if (
    sample.includes('hematologia') ||
    sample.includes('hematología') ||
    sample.includes('laboratorio') ||
    sample.includes('resultado') ||
    sample.includes('rango de referencia') ||
    sample.includes('leucocitos') ||
    sample.includes('hemoglobina') ||
    sample.includes('biopsia')
  ) {
    return 'Análisis / Examen';
  }

  if (
    sample.includes('recipe') ||
    sample.includes('récipe') ||
    sample.includes('rp/') ||
    sample.includes('indicaciones') ||
    sample.includes('orden medica') ||
    sample.includes('orden médica')
  ) {
    return 'Récipe / Orden Médica';
  }

  if (
    sample.includes('informe medico') ||
    sample.includes('informe médico') ||
    sample.includes('diagnostico') ||
    sample.includes('diagnóstico') ||
    sample.includes('idx:') ||
    sample.includes('anamnesis') ||
    sample.includes('motivo de consulta')
  ) {
    return 'Informe Médico';
  }

  return 'Soporte General';
}

export function extractCedulaFromText(text: string): string {
  const rifMatch = text.match(/\b([JG])\s*[-.]?\s*(\d{7,9})\s*[-.]?\s*(\d)\b/i);
  if (rifMatch) {
    return normalizeCedulaRif(`${rifMatch[1]}-${rifMatch[2]}-${rifMatch[3]}`);
  }

  const taggedMatch = text.match(
    /(?:c\.?i\.?|c[eé]dula|rif|identidad|v-|e-)[:\s#.-]*([VE]?\s*[-.]?\s*[\d.]{6,11})/i,
  );
  if (taggedMatch) {
    return normalizeCedulaRif(taggedMatch[1]);
  }

  const explicitVe = text.match(/\b([VE])\s*[-.]\s*([\d.]{6,11})\b/i);
  if (explicitVe) {
    return normalizeCedulaRif(`${explicitVe[1]}-${explicitVe[2]}`);
  }

  return '';
}

export function extractDateFromText(text: string): string {
  const dmy = text.match(/\b(0?[1-9]|[12]\d|3[01])[/-](0?[1-9]|1[0-2])[/-](20\d{2}|19\d{2})\b/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    return `${day}/${month}/${dmy[3]}`;
  }
  return '';
}

export function extractPersonNameFromText(text: string): string {
  const labeled = text.match(
    /(?:paciente|nombre(?:s)? y apellido(?:s)?|asegurado|cliente|titular|propietario)\s*[:.-]\s*([^\r\n|]{3,60})/i,
  );
  if (labeled) {
    return labeled[1]
      .replace(/\b(?:c\.?i\.?|ci|rif|edad)\b.*$/i, '')
      .trim();
  }

  const apellidosMatch = text.match(/apellidos?\s*[:.-]?\s*([A-ZÁÉÍÓÚÑ ]{2,35})/i);
  const nombresMatch = text.match(/nombres?\s*[:.-]?\s*([A-ZÁÉÍÓÚÑ ]{2,35})/i);
  if (nombresMatch && apellidosMatch) {
    return `${nombresMatch[1].trim()} ${apellidosMatch[1].trim()}`.replace(/\s+/g, ' ');
  }

  return '';
}

export function extractDiagnosisOrDetail(text: string, category: DocumentCategory): string {
  const diagMatch = text.match(
    /(?:diagn[oó]stico(?:s)?|idx|impresi[oó]n diagn[oó]stica|conclusi[oó]n|motivo)\s*[:.-]\s*([^\n]{4,140})/i,
  );
  if (diagMatch) return diagMatch[1].trim();

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 5);

  if (category === 'Cédula de Identidad') {
    const nac = text.match(/(?:nacimiento|f\.?\s*nac)\s*[:.-]?\s*(\d{2}[/-]\d{2}[/-]\d{4})/i);
    return nac ? `Documento de identidad · Nac: ${nac[1]}` : 'Documento de identidad verificado';
  }

  return lines.slice(0, 2).join(' · ').slice(0, 140) || 'Texto extraído correctamente';
}

export function extractAmountsFromText(
  text: string,
  bcvRate: number,
): { totalBs: number; items: ExpenseItem[] } {
  let totalBs = 0;
  const items: ExpenseItem[] = [];

  const totalBsMatch = text.match(
    /(?:total(?:\s+a\s+pagar|\s+pagado|\s+factura|\s+presupuesto)?|monto\s+total)\s*[:.]?\s*(?:bs\.?|ves)?\s*([\d.,]{2,15})/i,
  );
  if (totalBsMatch) {
    totalBs = parseVenezuelanNumber(totalBsMatch[1]);
  }

  if (totalBs === 0) {
    const anyBs = text.match(/(?:bs\.?|bol[ií]vares)\s*([\d.,]{2,15})/i);
    if (anyBs) totalBs = parseVenezuelanNumber(anyBs[1]);
  }

  if (totalBs === 0) {
    const usdMatch = text.match(/(?:usd|\$|us\$)\s*([\d.,]{1,12})/i);
    if (usdMatch) {
      const usdVal = parseVenezuelanNumber(usdMatch[1]);
      totalBs = convertUsdToBs(usdVal, bcvRate);
    }
  }

  if (totalBs > 0) {
    items.push({
      id: `item-${Math.round(totalBs * 100)}`,
      concept: 'Monto detectado en documento',
      amountBs: totalBs,
      included: true,
    });
  }

  return { totalBs, items };
}

/**
 * Construye un ExtractedDocument estructurado a partir de texto OCR puro (ej. salida Markdown de Unlimited-OCR).
 */
export function buildStructuredDocFromRawOcr(params: {
  id: string;
  filename: string;
  mimeType: string;
  rawText: string;
  bcvRate: number;
  engineUsed: string;
}): ExtractedDocument {
  const category = classifyDocumentByText(params.rawText, params.filename);
  const cedulaRif = extractCedulaFromText(params.rawText);
  const personName = extractPersonNameFromText(params.rawText);
  const date = extractDateFromText(params.rawText);
  const diagnosisOrDetail = extractDiagnosisOrDetail(params.rawText, category);

  const isFinancial =
    category === 'Factura / Recibo' || category === 'Presupuesto / Cotización';
  const { totalBs, items } = isFinancial
    ? extractAmountsFromText(params.rawText, params.bcvRate)
    : { totalBs: 0, items: [] };

  const firstLine =
    params.rawText
      .split(/\r?\n/)
      .map((l) => l.replace(/^[#*-\s]+/, '').trim())
      .find((l) => l.length > 3) ?? '';

  return {
    id: params.id,
    filename: params.filename,
    mimeType: params.mimeType,
    category,
    personName,
    cedulaRif,
    date,
    providerOrCenter: firstLine.slice(0, 80),
    diagnosisOrDetail,
    rawOcrText: params.rawText,
    ocrEngineUsed: params.engineUsed,
    items,
    totalBs,
  };
}
