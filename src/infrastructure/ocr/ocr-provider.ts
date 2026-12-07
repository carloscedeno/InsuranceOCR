import { z } from 'zod';
import {
  DocumentCategorySchema,
  type ExtractedDocument,
  type OcrExtractRequest,
} from '../../shared/schemas';
import { buildStructuredDocFromRawOcr } from '../../core/parser-fallback';
import { convertUsdToBs, normalizeCedulaRif } from '../../core/venezuela-helpers';

const AiStructuredResponseSchema = z.object({
  category: DocumentCategorySchema.catch('Soporte General'),
  personName: z.string().default(''),
  cedulaRif: z.string().default(''),
  birthDate: z.string().optional(),
  date: z.string().default(''),
  providerOrCenter: z.string().default(''),
  diagnosisOrDetail: z.string().default(''),
  rawOcrText: z.string().default(''),
  items: z
    .array(
      z.object({
        concept: z.string(),
        amount: z.number().nonnegative(),
        currency: z.enum(['VES', 'USD']).catch('VES'),
      }),
    )
    .default([]),
});

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',')[1] ?? '' : base64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function extractFirstJsonObject(raw: string): string | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  return raw.slice(start, end + 1);
}

/**
 * Intenta leer el documento mediante el Space gratuito oficial de Unlimited-OCR (Gradio HTTP API).
 */
async function tryUnlimitedOcrSpace(
  spaceBaseUrl: string,
  base64Data: string,
  mimeType: string,
  filename: string,
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 14_000);

  try {
    const cleanUrl = spaceBaseUrl.replace(/\/+$/, '');
    const bytes = base64ToUint8Array(base64Data);
    const form = new FormData();
    const safeBytes = new Uint8Array(bytes.byteLength);
    safeBytes.set(bytes);
    form.append('files', new Blob([safeBytes], { type: mimeType }), filename);

    const uploadRes = await fetch(`${cleanUrl}/gradio_api/upload`, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });
    if (!uploadRes.ok) return null;

    const uploadedPaths = (await uploadRes.json()) as unknown;
    if (!Array.isArray(uploadedPaths) || typeof uploadedPaths[0] !== 'string') {
      return null;
    }

    const callRes = await fetch(`${cleanUrl}/gradio_api/call/predict`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: [{ path: uploadedPaths[0], meta: { _type: 'gradio.FileData' } }],
      }),
      signal: controller.signal,
    });
    if (!callRes.ok) return null;

    const callJson = (await callRes.json()) as { event_id?: string };
    if (!callJson.event_id) return null;

    const streamRes = await fetch(
      `${cleanUrl}/gradio_api/call/predict/${callJson.event_id}`,
      { signal: controller.signal },
    );
    if (!streamRes.ok) return null;

    const sseText = await streamRes.text();
    const dataLines = sseText
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim());

    for (let i = dataLines.length - 1; i >= 0; i -= 1) {
      try {
        const parsed = JSON.parse(dataLines[i]) as unknown;
        if (Array.isArray(parsed) && typeof parsed[0] === 'string' && parsed[0].trim()) {
          return parsed[0].trim();
        }
      } catch {
        // Ignorar líneas SSE intermedias que no contengan el arreglo final
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Extrae OCR + JSON estructurado con Cloudflare Workers AI Vision (cuota gratuita integrada en el Worker).
 */
async function tryWorkersAiVision(
  ai: Ai | undefined,
  req: OcrExtractRequest,
  supplementaryOcrText?: string,
): Promise<ExtractedDocument | null> {
  if (!ai) return null;
  if (!req.base64Data && !supplementaryOcrText) return null;

  const systemPrompt = `Eres un analista experto en documentos de seguros en Venezuela (Salud/HCM, Automóvil, Pólizas).
Extrae la información del documento y responde ÚNICAMENTE con un objeto JSON válido con esta estructura exacta:
{
  "category": "Cédula de Identidad" | "Informe Médico" | "Récipe / Orden Médica" | "Análisis / Examen" | "Factura / Recibo" | "Carnet / Licencia" | "Presupuesto / Cotización" | "Soporte General",
  "personName": "Nombre del paciente o titular",
  "cedulaRif": "Ej. V-18452910 o J-40129384-1 (vacío si no aparece)",
  "birthDate": "DD/MM/YYYY si aparece",
  "date": "DD/MM/YYYY del documento/consulta/examen",
  "providerOrCenter": "Nombre de clínica, médico, laboratorio, farmacia o taller",
  "diagnosisOrDetail": "Diagnóstico médico, exámenes realizados o resumen claro del documento",
  "rawOcrText": "Transcripción limpia del texto y tablas visibles en el documento",
  "items": [
    { "concept": "Nombre del medicamento, consulta o servicio cobrado", "amount": 1250.50, "currency": "VES" | "USD" }
  ]
}
Nota: Solo incluye elementos en "items" si el documento es Factura / Recibo o Presupuesto / Cotización con precios explícitos.`;

  try {
    const cleanBase64 = req.base64Data?.includes(',')
      ? req.base64Data.split(',')[1] ?? ''
      : req.base64Data ?? '';

    const userContent: Array<{ type: string; text?: string; image_url?: { url: string } }> = [
      {
        type: 'text',
        text: supplementaryOcrText
          ? `Archivo: ${req.filename}\nTexto previo extraído por Unlimited-OCR:\n${supplementaryOcrText}\nDevuelve el JSON estructurado.`
          : `Archivo: ${req.filename}. Lee la imagen completa y devuelve el JSON estructurado.`,
      },
    ];

    if (cleanBase64 && req.mimeType.startsWith('image/')) {
      userContent.push({
        type: 'image_url',
        image_url: { url: `data:${req.mimeType};base64,${cleanBase64}` },
      });
    }

    const aiResult = (await ai.run(
      '@cf/meta/llama-3.2-11b-vision-instruct' as keyof AiModels,
      {
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userContent },
        ],
        max_tokens: 1200,
        temperature: 0.1,
      } as never,
    )) as { response?: unknown };

    const rawResponse =
      typeof aiResult?.response === 'string'
        ? aiResult.response
        : JSON.stringify(aiResult?.response ?? '');

    const jsonSlice = extractFirstJsonObject(rawResponse);
    if (!jsonSlice) return null;

    const validated = AiStructuredResponseSchema.safeParse(JSON.parse(jsonSlice));
    if (!validated.success) return null;

    const v = validated.data;
    const mappedItems = v.items.map((it, idx) => ({
      id: `${crypto.randomUUID().slice(0, 8)}-${idx}`,
      concept: it.concept,
      amountBs:
        it.currency === 'USD'
          ? convertUsdToBs(it.amount, req.bcvRate)
          : Math.round(it.amount * 100) / 100,
      included: true,
    }));

    const totalBs = mappedItems.reduce((acc, cur) => acc + cur.amountBs, 0);

    return {
      id: crypto.randomUUID(),
      filename: req.filename,
      mimeType: req.mimeType,
      category: v.category,
      personName: v.personName.trim(),
      cedulaRif: normalizeCedulaRif(v.cedulaRif),
      birthDate: v.birthDate,
      date: v.date.trim(),
      providerOrCenter: v.providerOrCenter.trim(),
      diagnosisOrDetail: v.diagnosisOrDetail.trim(),
      rawOcrText: supplementaryOcrText || v.rawOcrText.trim(),
      ocrEngineUsed: supplementaryOcrText ? 'unlimited-ocr + workers-ai' : 'workers-ai-vision',
      items: mappedItems,
      totalBs: Math.round(totalBs * 100) / 100,
    };
  } catch {
    return null;
  }
}

export async function processDocumentWithFreeOcr(
  req: OcrExtractRequest,
  options: { ai?: Ai; unlimitedOcrSpaceUrl?: string },
): Promise<ExtractedDocument> {
  const docId = crypto.randomUUID();
  let rawUnlimitedText: string | null = req.preExtractedText?.trim() || null;

  // 1. Intentar Unlimited-OCR Space si aplica
  if (
    !rawUnlimitedText &&
    req.base64Data &&
    (req.engineMode === 'auto' || req.engineMode === 'unlimited-ocr') &&
    options.unlimitedOcrSpaceUrl
  ) {
    rawUnlimitedText = await tryUnlimitedOcrSpace(
      options.unlimitedOcrSpaceUrl,
      req.base64Data,
      req.mimeType,
      req.filename,
    );
  }

  // 2. Estructurar con Workers AI Vision (o leer directo la foto de WhatsApp si Unlimited-OCR Space estuvo ocupado)
  if (req.engineMode !== 'heuristic') {
    const aiDoc = await tryWorkersAiVision(options.ai, req, rawUnlimitedText ?? undefined);
    if (aiDoc) return aiDoc;
  }

  // 3. Fallback determinista sobre el texto OCR disponible
  const fallbackText =
    rawUnlimitedText ||
    `Archivo recibido: ${req.filename}. Ejecuta en Cloudflare con Workers AI o adjunta texto legible para extracción completa.`;

  return buildStructuredDocFromRawOcr({
    id: docId,
    filename: req.filename,
    mimeType: req.mimeType,
    rawText: fallbackText,
    bcvRate: req.bcvRate,
    engineUsed: rawUnlimitedText ? 'unlimited-ocr' : 'heuristic-fallback',
  });
}
