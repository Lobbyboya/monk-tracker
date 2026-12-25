/* Integração com o GitHub via API GraphQL oficial (PAT fica somente neste navegador). */
import { shift } from '../../core/dates';
import type { GitHubCalendar, GitHubDay, Level } from './model';

const PAT_KEY = 'monk:github-pat';
const CACHE_KEY = 'monk:github-cache';
const CACHE_TTL_MS = 15 * 60_000;
const GRAPHQL_URL = 'https://api.github.com/graphql';

const LEVEL_MAP: Record<string, Level> = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4
};

const FIELDS = `
  login
  name
  avatarUrl
  contributionsCollection(from: $from, to: $to) {
    totalCommitContributions
    totalPullRequestContributions
    totalIssueContributions
    totalPullRequestReviewContributions
    restrictedContributionsCount
    contributionCalendar {
      totalContributions
      weeks {
        contributionDays {
          date
          contributionCount
          contributionLevel
        }
      }
    }
  }
`;

const USER_QUERY = `query($login: String!, $from: DateTime!, $to: DateTime!) { user(login: $login) { ${FIELDS} } }`;
const VIEWER_QUERY = `query($from: DateTime!, $to: DateTime!) { viewer { ${FIELDS} } }`;

export function getGitHubToken(): string {
  try { return localStorage.getItem(PAT_KEY) || ''; } catch { return ''; }
}

export function setGitHubToken(token: string) {
  const clean = token.trim();
  if (clean) localStorage.setItem(PAT_KEY, clean);
  else localStorage.removeItem(PAT_KEY);
}

export function readGitHubCache(login?: string): GitHubCalendar | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GitHubCalendar;
    if (!parsed?.login || !parsed?.days) return null;
    if (login && parsed.login.toLowerCase() !== login.toLowerCase()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeGitHubCache(calendar: GitHubCalendar | null) {
  if (!calendar) localStorage.removeItem(CACHE_KEY);
  else localStorage.setItem(CACHE_KEY, JSON.stringify(calendar));
}

export function clearGitHubLocal() {
  localStorage.removeItem(PAT_KEY);
  localStorage.removeItem(CACHE_KEY);
}

export function isGitHubCacheStale(calendar: GitHubCalendar | null, ttlMs = CACHE_TTL_MS): boolean {
  if (!calendar?.fetchedAt) return true;
  return Date.now() - new Date(calendar.fetchedAt).getTime() > ttlMs;
}

/** Busca o calendário de contribuições dos últimos 365 dias via GitHub GraphQL API. */
export async function fetchGitHubCalendar(login: string, pat: string, endDay: string): Promise<GitHubCalendar> {
  const token = pat.trim();
  if (!token) throw new Error('Informe um token pessoal (PAT) do GitHub.');

  const cleanLogin = login.trim().replace(/^@/, '');
  const from = `${shift(endDay, -365)}T00:00:00Z`;
  const to = `${endDay}T23:59:59Z`;

  let response: Response;
  try {
    response = await fetch(GRAPHQL_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        query: cleanLogin ? USER_QUERY : VIEWER_QUERY,
        variables: cleanLogin ? { login: cleanLogin, from, to } : { from, to }
      })
    });
  } catch {
    throw new Error('Não foi possível conectar ao GitHub. Verifique sua internet.');
  }

  if (response.status === 401) throw new Error('Token do GitHub inválido ou expirado.');
  if (response.status === 403) throw new Error('Permissão insuficiente ou limite da API do GitHub atingido.');
  if (!response.ok) throw new Error(`GitHub respondeu com erro ${response.status}.`);

  const json = await response.json() as {
    data?: { user?: any; viewer?: any };
    errors?: { message: string; type?: string }[];
  };

  if (json.errors?.length) {
    const first = json.errors[0]!;
    if (first.type === 'NOT_FOUND') throw new Error(`Usuário “${cleanLogin}” não encontrado no GitHub.`);
    throw new Error(first.message || 'Erro ao consultar a API do GitHub.');
  }

  const account = cleanLogin ? json.data?.user : json.data?.viewer;
  if (!account?.contributionsCollection?.contributionCalendar) {
    throw new Error(cleanLogin ? `Usuário “${cleanLogin}” não encontrado no GitHub.` : 'Não foi possível ler as contribuições da conta.');
  }

  const col = account.contributionsCollection;
  const cal = col.contributionCalendar;
  const days: Record<string, GitHubDay> = {};
  for (const week of cal.weeks || []) {
    for (const d of week.contributionDays || []) {
      days[d.date] = {
        date: d.date,
        count: Number(d.contributionCount) || 0,
        level: LEVEL_MAP[d.contributionLevel] ?? 0
      };
    }
  }

  const result: GitHubCalendar = {
    login: String(account.login),
    name: account.name ? String(account.name) : undefined,
    avatarUrl: account.avatarUrl ? String(account.avatarUrl) : undefined,
    total: Number(cal.totalContributions) || 0,
    commits: Number(col.totalCommitContributions) || 0,
    prs: Number(col.totalPullRequestContributions) || 0,
    issues: Number(col.totalIssueContributions) || 0,
    reviews: Number(col.totalPullRequestReviewContributions) || 0,
    restricted: Number(col.restrictedContributionsCount) || 0,
    fetchedAt: new Date().toISOString(),
    days
  };

  writeGitHubCache(result);
  return result;
}
