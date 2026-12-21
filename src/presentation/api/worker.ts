import { Hono } from 'hono';
import { OcrExtractRequestSchema } from '../../shared/schemas';
import {
  fetchBcvRateForDate,
  fetchCurrentBcvRate,
} from '../../infrastructure/ocr/bcv-service';
import { processDocumentWithFreeOcr } from '../../infrastructure/ocr/ocr-provider';
import { extractPolicyFromDocument } from '../../infrastructure/ocr/policy-ocr-provider';

const app = new Hono<{ Bindings: Env }>();

app.get('/api/health', (c) => {
  return c.json({
    status: 'ok',
    service: 'segurocr-venezuela',
    hasWorkersAi: Boolean(c.env?.AI),
    unlimitedOcrSpaceUrl: c.env?.UNLIMITED_OCR_SPACE_URL ?? null,
  });
});

app.get('/api/bcv-rate', async (c) => {
  const dateParam = c.req.query('date');
  const bcv = dateParam
    ? await fetchBcvRateForDate(dateParam)
    : await fetchCurrentBcvRate();
  return c.json(bcv);
});

app.post('/api/ocr/extract', async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Cuerpo JSON inválido' }, 400);
  }

  const parsed = OcrExtractRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json(
      {
        error: 'Datos de entrada inválidos para lectura OCR',
        issues: parsed.error.issues.map((i) => ({
          path: i.path.join('.'),
          message: i.message,
        })),
      },
      400,
    );
  }

  try {
    console.log(
      JSON.stringify({
        event: 'ocr_extract_start',
        filename: parsed.data.filename,
        mimeType: parsed.data.mimeType,
        engineMode: parsed.data.engineMode,
      }),
    );

    const extracted = await processDocumentWithFreeOcr(parsed.data, {
      ai: c.env?.AI,
      unlimitedOcrSpaceUrl: c.env?.UNLIMITED_OCR_SPACE_URL,
    });

    if (
      (extracted.category === 'Factura / Recibo' ||
        extracted.category === 'Presupuesto / Cotización') &&
      extracted.date
    ) {
      const hist = await fetchBcvRateForDate(extracted.date);
      if (hist.source === 'dolarapi-bcv-historical' || !extracted.bcvRateApplied) {
        extracted.bcvRateApplied = hist.rate;
      }
    }

    console.log(
      JSON.stringify({
        event: 'ocr_extract_done',
        filename: parsed.data.filename,
        category: extracted.category,
        engineUsed: extracted.ocrEngineUsed,
      }),
    );

    return c.json({ document: extracted });
  } catch (err) {
    console.error(
      JSON.stringify({
        event: 'ocr_extract_error',
        error: err instanceof Error ? err.message : 'unknown_error',
      }),
    );
    return c.json({ error: 'No se pudo procesar el documento en este momento' }, 500);
  }
});

app.post('/api/ocr/extract-policy', async (c) => {
  let body: {
    filename?: string;
    mimeType?: string;
    base64Data?: string;
    preExtractedText?: string;
  };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Cuerpo JSON inválido' }, 400);
  }

  if (!body.filename || !body.mimeType) {
    return c.json({ error: 'Se requiere filename y mimeType' }, 400);
  }

  try {
    const policy = await extractPolicyFromDocument(
      {
        filename: body.filename,
        mimeType: body.mimeType,
        base64Data: body.base64Data,
        preExtractedText: body.preExtractedText,
      },
      { ai: c.env?.AI },
    );
    return c.json({ policy });
  } catch (err) {
    console.error(
      JSON.stringify({
        event: 'policy_ocr_extract_error',
        error: err instanceof Error ? err.message : 'unknown_error',
      }),
    );
    return c.json({ error: 'No se pudo leer el cuadro de póliza' }, 500);
  }
});

app.all('*', async (c) => {
  if (c.env?.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.json({ error: 'Ruta no encontrada' }, 404);
});

export { app };

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> | Response {
    return app.fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
