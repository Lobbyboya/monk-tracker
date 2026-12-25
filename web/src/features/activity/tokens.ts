/* Sincronização e leitura local de gastos de tokens de agentes de IA. */
import { normalizeTokenUsage, type TokenUsageData } from './model';

export const LOCAL_DAEMON_URL = 'http://127.0.0.1:47821/tokens.json';
const BUNDLED_URL = './tokens-local.json';

async function fetchJson(url: string, timeoutMs: number): Promise<TokenUsageData | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { cache: 'no-store', signal: controller.signal });
    if (!res.ok) return null;
    return normalizeTokenUsage(await res.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Tenta ler do servidor local (`pnpm sync:tokens:serve` / `bin/sync-tokens --serve`). */
export const fetchLocalDaemonTokens = () => fetchJson(LOCAL_DAEMON_URL, 1500);

/** Tenta ler o snapshot gerado localmente junto ao build/dev (`web/public/tokens-local.json`). */
export const fetchBundledTokens = () => fetchJson(BUNDLED_URL, 1500);

/** Busca a fonte local mais recente disponível (daemon local primeiro, depois snapshot empacotado). */
export async function fetchLatestLocalTokens(): Promise<{ data: TokenUsageData; origin: 'daemon' | 'bundled' } | null> {
  const live = await fetchLocalDaemonTokens();
  if (live) return { data: live, origin: 'daemon' };
  const bundled = await fetchBundledTokens();
  if (bundled) return { data: bundled, origin: 'bundled' };
  return null;
}
