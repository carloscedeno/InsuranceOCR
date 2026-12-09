export interface BcvRateResult {
  rate: number;
  source: 'dolarapi-bcv' | 'dolarapi-bcv-historical' | 'fallback';
  updatedAt: string;
  rateDate?: string;
}

interface HistoricalBcvPoint {
  fecha: string;
  promedio: number;
}

const DEFAULT_FALLBACK_RATE = 937.35;
let cachedHistory: { fetchedAt: number; points: HistoricalBcvPoint[] } | null = null;
const HISTORY_CACHE_TTL_MS = 1000 * 60 * 60 * 3; // 3 horas

/**
 * Convierte DD/MM/YYYY o YYYY-MM-DD a YYYY-MM-DD comparable lexicográficamente.
 */
export function toIsoDateYmd(rawDate: string): string | null {
  const trimmed = rawDate.trim();
  if (!trimmed) return null;

  const dmy = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](20\d{2})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    return `${dmy[3]}-${month}-${day}`;
  }

  const ymd = trimmed.match(/^(20\d{2})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (ymd) {
    const month = ymd[2].padStart(2, '0');
    const day = ymd[3].padStart(2, '0');
    return `${ymd[1]}-${month}-${day}`;
  }

  return null;
}

/**
 * Busca la tasa oficial BCV vigente para una fecha dada (o el último día hábil BCV anterior).
 */
export function lookupBcvRateInHistory(
  points: HistoricalBcvPoint[],
  targetIsoDate: string,
): { rate: number; rateDate: string } | null {
  let best: HistoricalBcvPoint | null = null;
  for (const p of points) {
    if (!p.fecha || typeof p.promedio !== 'number' || p.promedio <= 0) continue;
    if (p.fecha <= targetIsoDate && (!best || p.fecha > best.fecha)) {
      best = p;
    }
  }
  if (!best) return null;
  return {
    rate: Math.round(best.promedio * 100) / 100,
    rateDate: best.fecha,
  };
}

async function loadHistoricalBcvSeries(): Promise<HistoricalBcvPoint[]> {
  if (
    cachedHistory &&
    Date.now() - cachedHistory.fetchedAt < HISTORY_CACHE_TTL_MS &&
    cachedHistory.points.length > 0
  ) {
    return cachedHistory.points;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch('https://ve.dolarapi.com/v1/historicos/dolares/oficial', {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data)) return [];
    const valid = data.filter(
      (x): x is HistoricalBcvPoint =>
        Boolean(x) &&
        typeof (x as HistoricalBcvPoint).fecha === 'string' &&
        typeof (x as HistoricalBcvPoint).promedio === 'number',
    );
    cachedHistory = { fetchedAt: Date.now(), points: valid };
    return valid;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchBcvRateForDate(rawDate?: string): Promise<BcvRateResult> {
  const isoDate = rawDate ? toIsoDateYmd(rawDate) : null;
  if (isoDate) {
    const history = await loadHistoricalBcvSeries();
    const match = lookupBcvRateInHistory(history, isoDate);
    if (match) {
      return {
        rate: match.rate,
        source: 'dolarapi-bcv-historical',
        updatedAt: new Date().toISOString(),
        rateDate: match.rateDate,
      };
    }
  }

  return fetchCurrentBcvRate();
}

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
