export interface BcvRateResult {
  rate: number;
  source: 'dolarapi-bcv' | 'fallback';
  updatedAt: string;
}

const DEFAULT_FALLBACK_RATE = 64.5;

export async function fetchCurrentBcvRate(): Promise<BcvRateResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);

  try {
    const res = await fetch('https://ve.dolarapi.com/v1/dolares/oficial', {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });

    if (!res.ok) {
      return {
        rate: DEFAULT_FALLBACK_RATE,
        source: 'fallback',
        updatedAt: new Date().toISOString(),
      };
    }

    const data = (await res.json()) as { promedio?: unknown; fechaActualizacion?: unknown };
    const rate = typeof data.promedio === 'number' && data.promedio > 0 ? data.promedio : 0;

    if (rate > 0) {
      return {
        rate: Math.round(rate * 100) / 100,
        source: 'dolarapi-bcv',
        updatedAt:
          typeof data.fechaActualizacion === 'string'
            ? data.fechaActualizacion
            : new Date().toISOString(),
      };
    }
  } catch {
    // Fallback limpio cuando el endpoint público externo no responde
  } finally {
    clearTimeout(timeout);
  }

  return {
    rate: DEFAULT_FALLBACK_RATE,
    source: 'fallback',
    updatedAt: new Date().toISOString(),
  };
}
