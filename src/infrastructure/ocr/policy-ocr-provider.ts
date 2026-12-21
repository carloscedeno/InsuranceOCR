import { z } from 'zod';
import {
  type DependentItem,
  type ExclusionItem,
  type PolicyRecord,
  type RamoType,
} from '../../shared/schemas';

/**
 * Parsea montos en formato numérico o string USD ("100,000.00") o VE ("100.000,00").
 */
export function parseFlexibleUsdAmount(val: unknown): number | undefined {
  if (typeof val === 'number') {
    return Number.isFinite(val) && val >= 0 ? Math.round(val * 100) / 100 : undefined;
  }
  if (typeof val !== 'string') return undefined;
  const cleaned = val.replace(/[^0-9.,]/g, '').trim();
  if (!cleaned) return undefined;

  const lastDot = cleaned.lastIndexOf('.');
  const lastComma = cleaned.lastIndexOf(',');
  let normalized = cleaned;

  if (lastDot > lastComma) {
    // Formato US: 100,000.00
    normalized = cleaned.replace(/,/g, '');
  } else if (lastComma > lastDot) {
    // Formato VE: 100.000,00
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (lastComma !== -1) {
    const afterComma = cleaned.length - lastComma - 1;
    normalized = afterComma === 3 ? cleaned.replace(/,/g, '') : cleaned.replace(',', '.');
  }

  const n = Number.parseFloat(normalized);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined;
}

function normalizeRamo(val: unknown): RamoType {
  const s = String(val ?? '').toLowerCase();
  if (s.includes('auto') || s.includes('veh')) return 'Automóvil';
  if (s.includes('patrim') || s.includes('fianz') || s.includes('incend')) {
    return 'Patrimonial / Pólizas';
  }
  return 'Salud / HCM';
}

function normalizePaymentFreq(
  val: unknown,
): NonNullable<PolicyRecord['paymentFrequency']> {
  const s = String(val ?? '').toLowerCase();
  if (s.includes('trim')) return 'Trimestral';
  if (s.includes('sem')) return 'Semestral';
  if (s.includes('mens')) return 'Mensual';
  return 'Anual';
}

function normalizeRelationship(val: unknown): DependentItem['relationship'] {
  const s = String(val ?? '').toLowerCase();
  if (s.includes('conyug') || s.includes('cónyu') || s.includes('espos')) return 'Cónyuge';
  if (s.includes('hij')) return 'Hijo/a';
  if (s.includes('padr') || s.includes('madr')) return 'Padre/Madre';
  if (s.includes('empl')) return 'Empleado';
  return 'Otro';
}

function normalizeExclusionType(val: unknown): 'Permanente' | 'Temporal' {
  const s = String(val ?? '').toLowerCase();
  return s.includes('perm') ? 'Permanente' : 'Temporal';
}

export const PolicyOcrExtractionSchema = z.object({
  insurer: z
    .unknown()
    .nullish()
    .transform((v) => (typeof v === 'string' && v.trim() ? v.trim() : 'Por asignar')),
  ramo: z.unknown().nullish().transform(normalizeRamo),
  policyNumber: z
    .unknown()
    .nullish()
    .transform((v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)),
  insuredSumUsd: z.unknown().nullish().transform(parseFlexibleUsdAmount),
  deductibleUsd: z.unknown().nullish().transform(parseFlexibleUsdAmount),
  paymentFrequency: z.unknown().nullish().transform(normalizePaymentFreq),
  startDate: z
    .unknown()
    .nullish()
    .transform((v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)),
  renewalDate: z
    .unknown()
    .nullish()
    .transform((v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)),
  seniority: z
    .unknown()
    .nullish()
    .transform((v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)),
  previousInsurer: z
    .unknown()
    .nullish()
    .transform((v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)),
  coverages: z
    .array(z.unknown())
    .nullish()
    .catch([])
    .transform((arr) =>
      (arr ?? [])
        .map((v) => (typeof v === 'string' ? v.trim() : ''))
        .filter(Boolean),
    ),
  exclusions: z
    .array(z.record(z.unknown()))
    .nullish()
    .catch([])
    .transform((arr) =>
      (arr ?? [])
        .map((x) => ({
          condition: typeof x.condition === 'string' ? x.condition.trim() : '',
          type: normalizeExclusionType(x.type),
          endDate:
            typeof x.endDate === 'string' && x.endDate.trim() ? x.endDate.trim() : undefined,
        }))
        .filter((x) => x.condition.length > 0)
        .map(
          (x): ExclusionItem => ({
            id: crypto.randomUUID().slice(0, 8),
            condition: x.condition,
            type: x.type,
            endDate: x.endDate,
          }),
        ),
    ),
  dependents: z
    .array(z.record(z.unknown()))
    .nullish()
    .catch([])
    .transform((arr) =>
      (arr ?? [])
        .map((d) => ({
          fullName: typeof d.fullName === 'string' ? d.fullName.trim() : '',
          cedulaRif:
            typeof d.cedulaRif === 'string' && d.cedulaRif.trim()
              ? d.cedulaRif.trim()
              : undefined,
          relationship: normalizeRelationship(d.relationship),
          birthDate:
            typeof d.birthDate === 'string' && d.birthDate.trim()
              ? d.birthDate.trim()
              : undefined,
        }))
        .filter((d) => d.fullName.length >= 2)
        .map(
          (d): DependentItem => ({
            id: crypto.randomUUID().slice(0, 8),
            fullName: d.fullName,
            cedulaRif: d.cedulaRif,
            relationship: d.relationship,
            birthDate: d.birthDate,
          }),
        ),
    ),
  vehicleOrAssetInfo: z
    .unknown()
    .nullish()
    .transform((v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)),
  summaryNotes: z
    .unknown()
    .nullish()
    .transform((v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)),
});

export type PolicyOcrExtraction = z.infer<typeof PolicyOcrExtractionSchema>;

export interface PolicyExtractRequest {
  filename: string;
  mimeType: string;
  base64Data?: string;
  preExtractedText?: string;
}

const TEXT_MODEL = '@cf/meta/llama-3.1-8b-instruct-fast';
const VISION_MODELS = [
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
] as const;

function extractJsonSlice(raw: string): string | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  return raw.slice(start, end + 1);
}

function extractAiText(aiResult: unknown): string {
  if (!aiResult || typeof aiResult !== 'object') return '';
  const obj = aiResult as {
    choices?: Array<{ message?: { content?: unknown } }>;
    response?: unknown;
  };
  const content = obj.choices?.[0]?.message?.content;
  if (typeof content === 'string' && content.trim()) return content;
  if (typeof obj.response === 'string' && obj.response.trim()) return obj.response;
  if (obj.response && typeof obj.response === 'object') return JSON.stringify(obj.response);
  return '';
}

/**
 * Fallback heurístico para Cuadros de Póliza venezolanos cuando no hay Workers AI o falla el JSON.
 */
export function buildHeuristicPolicyFallback(
  text: string,
  filename: string,
): PolicyOcrExtraction {
  const sample = `${filename}\n${text}`;
  const lower = sample.toLowerCase();
  const ramo = normalizeRamo(sample);

  let insurer = 'Por asignar';
  if (lower.includes('la internacional') || lower.includes('internacional de seguros')) {
    insurer = 'Seguros La Internacional';
  } else if (lower.includes('mercantil')) {
    insurer = 'Seguros Mercantil';
  } else if (lower.includes('mapfre')) {
    insurer = 'Mapfre La Seguridad';
  } else if (lower.includes('caracas')) {
    insurer = 'Seguros Caracas';
  } else if (lower.includes('piramide') || lower.includes('pirámide')) {
    insurer = 'Seguros Pirámide';
  }

  // N° de Póliza: evitar capturar palabras comunes como "Desde", "Recibo", "Vigencia"
  const polCodeMatch =
    sample.match(/\b([A-Z]{2,6}-\d{4,10}(?:-\d{2,8})?)\b/) ??
    sample.match(/N[°ºª]?\s*de\s*P[oó]liza\s*[:#-]?\s*([A-Z0-9-]{5,28})/i);
  const policyNumber = polCodeMatch?.[1]?.trim();

  // Vigencia Desde DD/MM/YYYY ... Hasta DD/MM/YYYY
  const vigMatch = sample.match(
    /Desde\s+(\d{2}\/\d{2}\/\d{4})[\s\S]{0,60}?Hasta\s*[:.]?\s*(\d{2}\/\d{2}\/\d{4})/i,
  );
  const startDate = vigMatch?.[1];
  const renewalDate = vigMatch?.[2];

  // Forma de pago
  const freqMatch = sample.match(/Forma\s+Pago\s+de\s+Prima\s*[:-]?\s*([A-ZÁÉÍÓÚ]+)/i);
  const paymentFrequency = normalizePaymentFreq(freqMatch?.[1]);

  // Suma asegurada principal (ej. 100,000.00 en coberturas)
  const moneyMatches = Array.from(sample.matchAll(/\b(\d{1,3}(?:,\d{3})+\.\d{2})\b/g))
    .map((m) => parseFlexibleUsdAmount(m[1]))
    .filter((n): n is number => n !== undefined && n > 0);
  const insuredSumUsd = moneyMatches.length > 0 ? Math.max(...moneyMatches) : undefined;

  // Deducible > 0
  const dedMatches = Array.from(
    sample.matchAll(/(?:deducible[^0-9\n]{0,20}|2,500\.00)\b(\d{1,3}(?:,\d{3})*\.\d{2})?/gi),
  );
  let deductibleUsd: number | undefined;
  for (const m of dedMatches) {
    const val = parseFlexibleUsdAmount(m[1] || m[0]);
    if (val && val > 0 && val < (insuredSumUsd ?? Infinity)) {
      deductibleUsd = val;
      break;
    }
  }

  // Anexos de exclusiones o plazos de espera declarados en el cuadro
  const exclusions: ExclusionItem[] = [];
  if (lower.includes('anexo de exclusion') || lower.includes('anexo de exclusión')) {
    exclusions.push({
      id: crypto.randomUUID().slice(0, 8),
      condition: 'Anexo de Exclusión en Cuadro de Póliza (revisar anexo adjunto)',
      type: 'Permanente',
    });
  }
  if (lower.includes('exclusiones temporales')) {
    exclusions.push({
      id: crypto.randomUUID().slice(0, 8),
      condition: 'Exclusiones Temporales declaradas en Cuadro (revisar anexo)',
      type: 'Temporal',
    });
  }
  if (lower.includes('plazo de espera')) {
    exclusions.push({
      id: crypto.randomUUID().slice(0, 8),
      condition: 'Plazo de Espera activo según anexo de póliza',
      type: 'Temporal',
    });
  }

  return {
    insurer,
    ramo,
    policyNumber,
    insuredSumUsd,
    deductibleUsd,
    paymentFrequency,
    startDate,
    renewalDate,
    seniority: undefined,
    previousInsurer: undefined,
    coverages: [],
    exclusions,
    dependents: [],
    vehicleOrAssetInfo: undefined,
    summaryNotes: text.trim().slice(0, 400) || `Cuadro cargado desde ${filename}`,
  };
}

/**
 * Extrae datos estructurados de un Cuadro de Póliza venezolano (HCM, Auto o Patrimonial) usando Workers AI.
 */
export async function extractPolicyFromDocument(
  req: PolicyExtractRequest,
  options: { ai?: Ai },
): Promise<PolicyOcrExtraction> {
  const cleanText = req.preExtractedText?.trim() || '';
  const cleanBase64 = req.base64Data?.includes(',')
    ? req.base64Data.split(',')[1] ?? ''
    : req.base64Data ?? '';
  const hasImage = Boolean(cleanBase64 && req.mimeType.startsWith('image/'));

  if (!options.ai || (!cleanText && !hasImage)) {
    return buildHeuristicPolicyFallback(cleanText, req.filename);
  }

  const systemPrompt = `Eres un suscriptor y analista experto de cuadros de pólizas de seguros en Venezuela (Salud/HCM, Automóvil, Patrimoniales).
Analiza cuidadosamente este Cuadro Póliza / Recibo y responde ÚNICAMENTE con un objeto JSON válido (sin markdown extra) con esta estructura:
{
  "insurer": "Nombre exacto de la aseguradora (ej. Seguros La Internacional, Seguros Mercantil, Mapfre La Seguridad, Seguros Caracas)",
  "ramo": "Salud / HCM" | "Automóvil" | "Patrimonial / Pólizas",
  "policyNumber": "Código exacto de N° de Póliza (ej. HCAP-150102-23015; NUNCA pongas palabras como Desde o Recibo)",
  "insuredSumUsd": 100000,
  "deductibleUsd": 2500,
  "paymentFrequency": "Anual" | "Semestral" | "Trimestral" | "Mensual",
  "startDate": "DD/MM/YYYY de VIGENCIA DE LA PÓLIZA (Desde)",
  "renewalDate": "DD/MM/YYYY de VIGENCIA DE LA PÓLIZA (Hasta)",
  "seniority": "Fecha de inclusión o antigüedad si aparece",
  "previousInsurer": "Compañía de procedencia si aparece",
  "coverages": ["Hospitalización y Cirugía ($100,000)", "Asistencia al Viajero ($30,000)", "Servicios Funerarios ($1,000)"],
  "exclusions": [
    { "condition": "Nombre de exclusión, anexo de exclusión o plazo de espera visible (ej. Anexo de Exclusión A-950146 / Exclusiones Temporales A-95249 / Plazo de Espera A-925248)", "type": "Permanente" | "Temporal", "endDate": "DD/MM/YYYY si aplica" }
  ],
  "dependents": [
    { "fullName": "Nombre de beneficiario o asegurado adicional", "cedulaRif": "V-...", "relationship": "Cónyuge" | "Hijo/a" | "Padre/Madre" | "Empleado" | "Otro", "birthDate": "DD/MM/YYYY si aparece" }
  ],
  "vehicleOrAssetInfo": "Si es Auto o Patrimonial: marca, modelo, placa o dirección",
  "summaryNotes": "Resumen breve con N° de Recibo, Prima Anual, Total a Cobrar, Intermediario y anexos importantes"
}
Reglas críticas:
- Los montos como 100,000.00 son cien mil dólares (100000), NO 100.
- Si en los anexos del cuadro aparecen mencionados anexos de exclusión, exclusiones temporales o plazos de espera, inclúyelos en "exclusions".
- Incluye beneficiarios o dependientes distintos al titular en "dependents".
- Si un campo no aparece, déjalo en null.`;

  const userContent: Array<{ type: string; text?: string; image_url?: { url: string } }> = [
    {
      type: 'text',
      text: cleanText
        ? `Archivo: ${req.filename}\nTexto del Cuadro de Póliza:\n${cleanText.slice(0, 14000)}\nExtrae el JSON completo.`
        : `Archivo: ${req.filename}. Lee la imagen del Cuadro de Póliza y extrae el JSON completo.`,
    },
  ];
  if (hasImage) {
    userContent.push({
      type: 'image_url',
      image_url: { url: `data:${req.mimeType};base64,${cleanBase64}` },
    });
  }

  const models = hasImage ? VISION_MODELS : ([TEXT_MODEL, ...VISION_MODELS] as const);

  for (const modelName of models) {
    try {
      const aiResult = await options.ai.run(
        modelName as keyof AiModels,
        {
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userContent },
          ],
          max_tokens: 1600,
          temperature: 0.1,
        } as never,
      );
      const raw = extractAiText(aiResult);
      const slice = extractJsonSlice(raw);
      if (!slice) continue;
      const parsed = PolicyOcrExtractionSchema.safeParse(JSON.parse(slice));
      if (parsed.success) {
        return parsed.data;
      }
    } catch {
      // Intentar con el siguiente modelo de respaldo
    }
  }

  return buildHeuristicPolicyFallback(cleanText, req.filename);
}
