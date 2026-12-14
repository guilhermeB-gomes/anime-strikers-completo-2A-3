import { ProviderError, type FetchLike } from './types';

export type Sleep = (ms: number) => Promise<void>;
export const realSleep: Sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Garante um intervalo mínimo entre requisições (respeita os limites de taxa das APIs públicas). */
export class RateGate {
  private nextAt = 0;
  constructor(
    private readonly minIntervalMs: number,
    private readonly sleep: Sleep = realSleep,
    private readonly now: () => number = Date.now,
  ) {}

  async wait(): Promise<void> {
    const t = this.now();
    const at = Math.max(t, this.nextAt);
    this.nextAt = at + this.minIntervalMs;
    if (at > t) await this.sleep(at - t);
  }
}

interface RequestOptions {
  fetchFn: FetchLike;
  gate: RateGate;
  sleep?: Sleep;
  retries?: number;
  timeoutMs?: number;
}

/** GET/POST JSON com limite de taxa, timeout e novas tentativas em 429/5xx. */
export async function requestJson(url: string, init: RequestInit, opts: RequestOptions): Promise<unknown> {
  const sleep = opts.sleep ?? realSleep;
  const retries = opts.retries ?? 3;
  let lastError: ProviderError | null = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    await opts.gate.wait();
    let res: Response;
    try {
      res = await opts.fetchFn(url, { ...init, signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000) });
    } catch (error) {
      lastError = new ProviderError(`Falha de rede: ${error instanceof Error ? error.message : String(error)}`);
      await sleep(500 * (attempt + 1));
      continue;
    }
    if (res.ok) return res.json();
    if (res.status === 429 || res.status >= 500) {
      const retryAfter = Number(res.headers.get('retry-after'));
      lastError = new ProviderError(`HTTP ${res.status}`, res.status);
      await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 60) * 1000 : 1000 * (attempt + 1));
      continue;
    }
    throw new ProviderError(`HTTP ${res.status} em ${new URL(url).host}`, res.status);
  }
  throw lastError ?? new ProviderError('Falha desconhecida');
}
