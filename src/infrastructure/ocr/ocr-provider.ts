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
  personName: z.string().nullish().transform((v) => v ?? ''),
  cedulaRif: z.string().nullish().transform((v) => v ?? ''),
  birthDate: z.string().nullish().transform((v) => v ?? undefined),
  date: z.string().nullish().transform((v) => v ?? ''),
  providerOrCenter: z.string().nullish().transform((v) => v ?? ''),
  diagnosisOrDetail: z.string().nullish().transform((v) => v ?? ''),
  rawOcrText: z.string().nullish().transform((v) => v ?? ''),
  printedBcvRate: z.number().positive().nullish().catch(undefined),
  currency: z.enum(['VES', 'USD']).nullish().catch('VES'),
  hasWetPaidStamp: z.boolean().nullish().catch(undefined),
  hasFiscalMachineNumber: z.boolean().nullish().catch(undefined),
  issuerRif: z.string().nullish().transform((v) => v ?? undefined),
  invoiceNumber: z.string().nullish().transform((v) => v ?? undefined),
  controlNumber: z.string().nullish().transform((v) => v ?? undefined),
  hasFiscalAddress: z.boolean().nullish().catch(undefined),
  isDeliveryNoteOrNonFiscal: z.boolean().nullish().catch(undefined),
  isLegible: z.boolean().nullish().catch(undefined),
  legibilityNote: z.string().nullish().transform((v) => v ?? undefined),
  addressedToInsurer: z.boolean().nullish().catch(undefined),
  hasPaymentSupport: z.boolean().nullish().catch(undefined),
  items: z
    .array(
      z.object({
        concept: z.string().nullish().transform((v) => v ?? 'Concepto'),
        amount: z.number().nonnegative().nullish().transform((v) => v ?? 0),
        currency: z.enum(['VES', 'USD']).nullish().catch('VES'),
      }),
    )
    .nullish()
    .transform((v) => v ?? []),
});

const WORKERS_AI_TEXT_FAST_MODELS = [
  '@cf/meta/llama-3.1-8b-instruct-fast',
  '@cf/meta/llama-4-scout-17b-16e-instruct',
] as const;

const WORKERS_AI_VISION_MODELS = [
  '@cf/meta/llama-4-scout-17b-16e-instruct',
  '@cf/mistralai/mistral-small-3.1-24b-instruct',
] as const;

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.includes(',') ? base64.split(',')[1] ?? '' : base64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function refineDocumentCategory(
  aiCategory: ExtractedDocument['category'],
  filename: string,
  diagnosisOrDetail: string,
  rawOcrText: string,
): ExtractedDocument['category'] {
  const sample = `${filename} ${diagnosisOrDetail} ${rawOcrText}`.toLowerCase();

  if (
    sample.includes('orden de estudios') ||
    sample.includes('orden medica') ||
    sample.includes('orden médica') ||
    sample.includes('favor realizar')
  ) {
    return 'Récipe / Orden Médica';
  }

  if (
    aiCategory !== 'Factura / Recibo' &&
    aiCategory !== 'Presupuesto / Cotización' &&
    (sample.includes('resonancia') ||
      sample.includes('rmn') ||
      sample.includes('estudio radiologico') ||
      sample.includes('estudio radiológico') ||
      sample.includes('calcaneo') ||
      sample.includes('calcáneo') ||
      sample.includes('tobillo') ||
      sample.includes('grupo oseo') ||
      sample.includes('grupo óseo') ||
      sample.includes('rayos x') ||
      sample.includes('ecografia') ||
      sample.includes('ecografía') ||
      sample.includes('tomografia') ||
      sample.includes('tomografía') ||
      sample.includes('laboratorio cl') ||
      sample.includes('hematologia') ||
      sample.includes('hematología'))
  ) {
    return 'Análisis / Examen';
  }

  if (
    sample.includes('informe medico') ||
    sample.includes('informe médico') ||
    sample.includes('impresion diagnostica') ||
    sample.includes('impresión diagnóstica') ||
    sample.includes('conducta medica') ||
    sample.includes('conducta médica')
  ) {
    return 'Informe Médico';
  }

  return aiCategory;
}

function extractFirstJsonObject(raw: string): string | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  return raw.slice(start, end + 1);
}

function extractTextFromWorkersAiResult(aiResult: unknown): string {
  if (!aiResult || typeof aiResult !== 'object') return '';
  const obj = aiResult as {
    choices?: Array<{ message?: { content?: unknown } }>;
    response?: unknown;
  };

  const choiceContent = obj.choices?.[0]?.message?.content;
  if (typeof choiceContent === 'string' && choiceContent.trim()) {
    return choiceContent;
  }

  if (typeof obj.response === 'string' && obj.response.trim()) {
    return obj.response;
  }

  if (obj.response && typeof obj.response === 'object') {
    return JSON.stringify(obj.response);
  }

  return '';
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
  const timer = setTimeout(() => controller.abort(), 7_000);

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
        // Ignorar líneas SSE intermedias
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
 * Extrae OCR + JSON estructurado con Cloudflare Workers AI Vision (Llama 4 Scout / Mistral Small 3.1).
 */
async function tryWorkersAiVision(
  ai: Ai | undefined,
  req: OcrExtractRequest,
  supplementaryOcrText?: string,
): Promise<ExtractedDocument | null> {
  if (!ai) return null;
  if (!req.base64Data && !supplementaryOcrText) return null;

  const systemPrompt = `Eres un analista experto en documentos de seguros y médicos en Venezuela (Cédulas de Identidad, Informes Médicos, Exámenes de Laboratorio, Récipes, Facturas, Presupuestos).
Lee cuidadosamente la imagen y/o el texto adjunto y responde ÚNICAMENTE con un objeto JSON válido (sin markdown extra si es posible) con esta estructura:
{
  "category": "Cédula de Identidad" | "Informe Médico" | "Récipe / Orden Médica" | "Análisis / Examen" | "Factura / Recibo" | "Carnet / Licencia" | "Presupuesto / Cotización" | "Soporte General",
  "personName": "Nombre completo del paciente o titular",
  "cedulaRif": "Número de cédula o RIF (ej. V-3854530 o V-36689637; vacío si no aparece)",
  "birthDate": "DD/MM/YYYY si aparece",
  "date": "DD/MM/YYYY de consulta, ingreso, examen o emisión",
  "providerOrCenter": "Nombre del laboratorio, clínica, médico, farmacia o SAIME",
  "diagnosisOrDetail": "Diagnóstico médico, resultado del examen (ej. Inmunoglobulina E: 23.0 UI/ml) o resumen clave",
  "rawOcrText": "Resumen textual breve de los puntos clave visibles (máximo 5 líneas para no truncar el JSON)",
  "printedBcvRate": 917.78,
  "currency": "VES" | "USD",
  "hasWetPaidStamp": true,
  "hasFiscalMachineNumber": true,
  "issuerRif": "J-29823705-8",
  "invoiceNumber": "0000282736",
  "controlNumber": "00-00016622",
  "hasFiscalAddress": true,
  "isDeliveryNoteOrNonFiscal": false,
  "isLegible": true,
  "legibilityNote": "Opcional: motivo si está borroso, cortado o ilegible",
  "addressedToInsurer": true,
  "hasPaymentSupport": false,
  "items": [
    { "concept": "Concepto o medicamento cobrado", "amount": 1250.50, "currency": "VES" | "USD" }
  ]
}
Reglas de alta precisión:
- Presta EXTREMA atención dígito por dígito a la Cédula/RIF (no confundas 3 con 8, 9 o 5; ni 5 con 6) y copia los dígitos exactos visibles.
- Si el campo dice RIF/C.I. con 7 u 8 dígitos de una persona (ej. 13833845), usa V-13833845 (NO uses J- salvo que sea una empresa con 9 dígitos).
- Si es Cédula de Identidad venezolana, combina NOMBRES + APELLIDOS en "personName" y pon el número con V- o E- en "cedulaRif".
- Si es Resonancia Magnética (RMN), Rayos X (RX), Ecografía, Tomografía o Laboratorio, clasifícalo como "Análisis / Examen" (no "Informe Médico").
- Si la factura tiene precios en Bolívares (ej. Precio Unit Bs., Total Bs.), pon "currency": "VES" en todos los items aunque muestre un subtotal referencial en USD. Solo usa "USD" si los precios unitarios de los items están únicamente en dólares.
- Solo llena "items" si es una Factura, Recibo o Presupuesto con montos monetarios explícitos. Respeta los montos exactos impresos o manuscritos.
- Si la foto está borrosa, cortada, oscura o con texto imposible de leer, marca "isLegible": false y explica brevemente en "legibilityNote".
- Si es un Presupuesto / Cotización, marca "addressedToInsurer": true solo si está dirigido explícitamente a la compañía de seguros (ej. Seguros Mercantil, Caracas, Pirámide, etc.).
- Si es una Factura / Recibo y además se ve soporte de pago (voucher de punto de venta, transferencia, o billetes USD adjuntos), marca "hasPaymentSupport": true.`;

  const cleanBase64 = req.base64Data?.includes(',')
    ? req.base64Data.split(',')[1] ?? ''
    : req.base64Data ?? '';

  const userContent: Array<{ type: string; text?: string; image_url?: { url: string } }> = [
    {
      type: 'text',
      text: supplementaryOcrText
        ? `Archivo: ${req.filename}\nTexto extraído del documento:\n${supplementaryOcrText}\nAnaliza también la imagen si está adjunta y devuelve el JSON.`
        : `Archivo: ${req.filename}. Lee la imagen completa y devuelve el JSON estructurado.`,
    },
  ];

  const hasImage = Boolean(cleanBase64 && req.mimeType.startsWith('image/'));
  if (hasImage) {
    userContent.push({
      type: 'image_url',
      image_url: { url: `data:${req.mimeType};base64,${cleanBase64}` },
    });
  }

  // Si solo tenemos texto (ej. PDF digital), usar Llama 3.1 8B Fast (~0.6s) antes que Visión
  const candidateModels = hasImage ? WORKERS_AI_VISION_MODELS : WORKERS_AI_TEXT_FAST_MODELS;

  for (const modelName of candidateModels) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const aiResult = await ai.run(
          modelName as keyof AiModels,
          {
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userContent },
            ],
            max_tokens: 1000,
            temperature: 0.1,
          } as never,
        );

        const rawResponse = extractTextFromWorkersAiResult(aiResult);
        const jsonSlice = extractFirstJsonObject(rawResponse);
        if (!jsonSlice) continue;

        const validated = AiStructuredResponseSchema.safeParse(JSON.parse(jsonSlice));
        if (!validated.success) continue;

        const v = validated.data;
        const mappedItems = v.items.map((it, idx) => {
          // Guardia: si el ítem ya es un monto grande (> 20.000) marcado erróneamente como USD
          // en una factura que también tiene Bolívares, tratarlo como VES para no multiplicarlo doble.
          const treatAsUsd = it.currency === 'USD' && it.amount < 20_000;
          return {
            id: `${crypto.randomUUID().slice(0, 8)}-${idx}`,
            concept: it.concept,
            amountBs: treatAsUsd
              ? convertUsdToBs(it.amount, req.bcvRate)
              : Math.round(it.amount * 100) / 100,
            included: true,
          };
        });

        const totalBs = mappedItems.reduce((acc, cur) => acc + cur.amountBs, 0);
        const finalRawText = supplementaryOcrText || v.rawOcrText.trim();
        const finalCategory = refineDocumentCategory(
          v.category,
          req.filename,
          v.diagnosisOrDetail,
          finalRawText,
        );
        const fallbackConceptDetail =
          mappedItems.length > 0 ? mappedItems.map((m) => m.concept).join(', ') : '';

        return {
          id: crypto.randomUUID(),
          filename: req.filename,
          mimeType: req.mimeType,
          category: finalCategory,
          personName: v.personName.trim(),
          cedulaRif: normalizeCedulaRif(v.cedulaRif),
          birthDate: v.birthDate,
          date: v.date.trim(),
          providerOrCenter: v.providerOrCenter.trim(),
          diagnosisOrDetail: v.diagnosisOrDetail.trim() || fallbackConceptDetail,
          rawOcrText: finalRawText,
          ocrEngineUsed: `${modelName.split('/').pop()}`,
          items: mappedItems,
          totalBs: Math.round(totalBs * 100) / 100,
          bcvRateApplied: v.printedBcvRate ?? undefined,
          currency: v.currency ?? 'VES',
          hasWetPaidStamp: v.hasWetPaidStamp ?? undefined,
          hasFiscalMachineNumber: v.hasFiscalMachineNumber ?? undefined,
          issuerRif: v.issuerRif?.trim() || undefined,
          invoiceNumber: v.invoiceNumber?.trim() || undefined,
          controlNumber: v.controlNumber?.trim() || undefined,
          hasFiscalAddress: v.hasFiscalAddress ?? undefined,
          isDeliveryNoteOrNonFiscal: v.isDeliveryNoteOrNonFiscal ?? undefined,
          isLegible: v.isLegible ?? undefined,
          legibilityNote: v.legibilityNote?.trim() || undefined,
          addressedToInsurer: v.addressedToInsurer ?? undefined,
          hasPaymentSupport: v.hasPaymentSupport ?? undefined,
        };
      } catch {
        if (attempt === 0) {
          await sleep(650);
        }
      }
    }
  }

  return null;
}

export async function processDocumentWithFreeOcr(
  req: OcrExtractRequest,
  options: { ai?: Ai; unlimitedOcrSpaceUrl?: string },
): Promise<ExtractedDocument> {
  const docId = crypto.randomUUID();
  let rawUnlimitedText: string | null = req.preExtractedText?.trim() || null;

  // 1. Intentar Unlimited-OCR Space si aplica y aún no tenemos texto limpio
  if (
    !rawUnlimitedText &&
    req.base64Data &&
    req.engineMode === 'unlimited-ocr' &&
    options.unlimitedOcrSpaceUrl
  ) {
    rawUnlimitedText = await tryUnlimitedOcrSpace(
      options.unlimitedOcrSpaceUrl,
      req.base64Data,
      req.mimeType,
      req.filename,
    );
  }

  // 2. Estructurar con Cloudflare Workers AI Vision (Llama 4 Scout / Mistral Small 3.1)
  if (req.engineMode !== 'heuristic') {
    const aiDoc = await tryWorkersAiVision(options.ai, req, rawUnlimitedText ?? undefined);
    if (aiDoc) return aiDoc;
  }

  // 3. Fallback determinista sobre el texto OCR disponible
  const fallbackText =
    rawUnlimitedText ||
    `Archivo recibido: ${req.filename}. No se pudo extraer texto automático en este intento.`;

  return buildStructuredDocFromRawOcr({
    id: docId,
    filename: req.filename,
    mimeType: req.mimeType,
    rawText: fallbackText,
    bcvRate: req.bcvRate,
    engineUsed: rawUnlimitedText ? 'pdf-text-parser' : 'heuristic-fallback',
  });
}
