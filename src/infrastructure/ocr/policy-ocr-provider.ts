import { z } from 'zod';
import {
  DependentItemSchema,
  RamoSchema,
  type DependentItem,
  type ExclusionItem,
  type RamoType,
} from '../../shared/schemas';

export const PolicyOcrExtractionSchema = z.object({
  insurer: z.string().nullish().transform((v) => v?.trim() || 'Por asignar'),
  ramo: RamoSchema.nullish().transform((v) => v ?? 'Salud / HCM'),
  policyNumber: z.string().nullish().transform((v) => v?.trim() || undefined),
  insuredSumUsd: z.number().nonnegative().nullish().transform((v) => v ?? undefined),
  deductibleUsd: z.number().nonnegative().nullish().transform((v) => v ?? undefined),
  paymentFrequency: z
    .enum(['Anual', 'Semestral', 'Trimestral', 'Mensual'])
    .nullish()
    .transform((v) => v ?? 'Anual'),
  startDate: z.string().nullish().transform((v) => v?.trim() || undefined),
  renewalDate: z.string().nullish().transform((v) => v?.trim() || undefined),
  seniority: z.string().nullish().transform((v) => v?.trim() || undefined),
  previousInsurer: z.string().nullish().transform((v) => v?.trim() || undefined),
  coverages: z
    .array(z.string().nullish().transform((v) => v?.trim() || ''))
    .nullish()
    .transform((arr) => (arr ?? []).filter(Boolean)),
  exclusions: z
    .array(
      z.object({
        condition: z.string().nullish().transform((v) => v?.trim() || ''),
        type: z.enum(['Permanente', 'Temporal']).nullish().transform((v) => v ?? 'Temporal'),
        endDate: z.string().nullish().transform((v) => v?.trim() || undefined),
      }),
    )
    .nullish()
    .transform((arr) =>
      (arr ?? [])
        .filter((x) => x.condition)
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
    .array(
      z.object({
        fullName: z.string().nullish().transform((v) => v?.trim() || ''),
        cedulaRif: z.string().nullish().transform((v) => v?.trim() || undefined),
        relationship: DependentItemSchema.shape.relationship
          .nullish()
          .transform((v) => v ?? 'Otro'),
        birthDate: z.string().nullish().transform((v) => v?.trim() || undefined),
      }),
    )
    .nullish()
    .transform((arr) =>
      (arr ?? [])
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
  vehicleOrAssetInfo: z.string().nullish().transform((v) => v?.trim() || undefined),
  summaryNotes: z.string().nullish().transform((v) => v?.trim() || undefined),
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

function buildHeuristicPolicyFallback(text: string, filename: string): PolicyOcrExtraction {
  const sample = `${filename} ${text}`;
  const lower = sample.toLowerCase();
  let ramo: RamoType = 'Salud / HCM';
  if (lower.includes('placa') || lower.includes('vehiculo') || lower.includes('vehículo') || lower.includes('automovil') || lower.includes('automóvil')) {
    ramo = 'Automóvil';
  } else if (lower.includes('combinado') || lower.includes('patrimonial') || lower.includes('incendio')) {
    ramo = 'Patrimonial / Pólizas';
  }

  const polMatch = sample.match(/(?:p[oó]liza|pol\.?|nro\.?)\s*[:#-]?\s*([A-Z0-9-]{4,24})/i);
  const sumMatch = sample.match(/(?:suma\s+asegurada|cobertura)\s*[:$]?\s*(?:usd|\$)?\s*([\d.,]+)/i);
  const dedMatch = sample.match(/(?:deducible)\s*[:$]?\s*(?:usd|\$)?\s*([\d.,]+)/i);
  const parseNum = (raw?: string): number | undefined => {
    if (!raw) return undefined;
    const clean = raw.replace(/\./g, '').replace(',', '.');
    const n = Number.parseFloat(clean);
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  };

  return {
    insurer: 'Por asignar',
    ramo,
    policyNumber: polMatch?.[1],
    insuredSumUsd: parseNum(sumMatch?.[1]),
    deductibleUsd: parseNum(dedMatch?.[1]),
    paymentFrequency: 'Anual',
    startDate: undefined,
    renewalDate: undefined,
    seniority: undefined,
    previousInsurer: undefined,
    coverages: [],
    exclusions: [],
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

  const systemPrompt = `Eres un suscriptor y analista experto de pólizas de seguros en Venezuela (Salud/HCM, Automóvil, Patrimoniales).
Analiza este Cuadro de Póliza o Planilla de Suscripción y responde ÚNICAMENTE con un JSON válido con esta estructura:
{
  "insurer": "Nombre de la aseguradora (ej. Seguros Mercantil, Mapfre La Seguridad, Seguros La Internacional, Seguros Caracas)",
  "ramo": "Salud / HCM" | "Automóvil" | "Patrimonial / Pólizas",
  "policyNumber": "Número de póliza o certificado",
  "insuredSumUsd": 50000,
  "deductibleUsd": 500,
  "paymentFrequency": "Anual" | "Semestral" | "Trimestral" | "Mensual",
  "startDate": "DD/MM/YYYY inicio de vigencia",
  "renewalDate": "DD/MM/YYYY fin de vigencia o renovación",
  "seniority": "Antigüedad reconocida si aparece",
  "previousInsurer": "Compañía de procedencia si aparece",
  "coverages": ["Cobertura básica HCM", "Maternidad", "Pérdida total", "RCV", etc.],
  "exclusions": [
    { "condition": "Condición o diagnóstico excluido", "type": "Permanente" | "Temporal", "endDate": "DD/MM/YYYY si es temporal" }
  ],
  "dependents": [
    { "fullName": "Nombre del asegurado/dependiente", "cedulaRif": "V-...", "relationship": "Cónyuge" | "Hijo/a" | "Padre/Madre" | "Empleado" | "Otro", "birthDate": "DD/MM/YYYY" }
  ],
  "vehicleOrAssetInfo": "Si es Auto o Patrimonial: marca, modelo, año, placa, serial o dirección del riesgo",
  "summaryNotes": "Resumen útil de anexos, períodos de espera, coaseguros o condiciones especiales"
}
Reglas:
- Si algún campo no aparece en el documento, déjalo en null.
- No inventes exclusiones ni coberturas que no estén visibles.`;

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
          max_tokens: 1400,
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
