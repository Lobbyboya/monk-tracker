/* Leitura das bibliotecas exportadas do Goodreads (CSV) e do Trakt (JSON). Port de src/library.rs. */
export interface Title {
  remote: string; kind: 'book' | 'series' | 'film'; title: string; creator: string; info: string;
  current: number; total: number; complete: boolean; year?: number; shelf?: string; dateRead?: string;
}
export interface Library { items: Title[]; skipped: number }

const LIMIT = 20000, MAX_COUNT = 9999999;
const TOO_MANY = 'Selecione até 20 mil títulos por importação.';

function finish(items: Title[], skipped: number): Library {
  if (items.length > LIMIT) throw new Error(TOO_MANY);
  if (!items.length && skipped) throw new Error('Nenhum título reconhecido. Verifique a origem e o formato do arquivo.');
  return { items, skipped };
}

/** CSV com aspas, vírgulas e quebras de linha dentro dos campos. */
function csv(raw: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  const endField = () => { row.push(field.trim()); field = ''; };
  const endRow = () => {
    if (row.length || field) { endField(); rows.push(row); }
    row = [];
  };
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]!;
    if (quoted) {
      if (c !== '"') field += c;
      else if (raw[i + 1] === '"') { field += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !field) quoted = true;
    else if (c === ',') endField();
    else if (c === '\n' || c === '\r') endRow();
    else field += c;
  }
  if (quoted) throw new Error('CSV inválido. Baixe a biblioteca novamente em UTF-8.');
  endRow();
  return rows;
}

const whole = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*\d+\s*$/.test(v) ? Number(v) : 0;
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

export function goodreads(raw: string): Library {
  const [headers = [], ...rows] = csv(raw.replace(/^\uFEFF+/, ''));
  const index = (name: string) => headers.findIndex(h => h.toLowerCase() === name.toLowerCase());
  if (['Book Id', 'Title', 'Exclusive Shelf'].some(name => index(name) < 0)) {
    throw new Error('Selecione o CSV original do Goodreads com Book Id, Title e Exclusive Shelf.');
  }
  const seen = new Set<number>(), items: Title[] = [];
  let skipped = 0;
  for (const row of rows) {
    if (row.length !== headers.length) throw new Error('CSV inválido. Baixe a biblioteca novamente em UTF-8.');
    const field = (name: string) => row[index(name)] ?? '';
    const id = whole(field('Book Id')), title = field('Title'), shelf = field('Exclusive Shelf');
    if (!id || !title || seen.has(id)) { skipped++; continue; }
    seen.add(id);
    const pages = Math.min(whole(field('Number of Pages')), MAX_COUNT), rating = whole(field('My Rating'));
    const label = ({ read: 'Lido', 'to-read': 'Quero ler', 'currently-reading': 'Lendo' } as { [s: string]: string })[shelf] ?? shelf;
    items.push({
      remote: `goodreads:${id}`, kind: 'book', title, creator: field('Author'), total: pages, current: shelf === 'read' ? pages : 0,
      complete: shelf === 'read', shelf, info: rating >= 1 && rating <= 5 ? `${label} · ${rating} ★` : label, dateRead: field('Date Read')
    });
    if (items.length > LIMIT) throw new Error(TOO_MANY);
  }
  const order = (t: Title) => t.shelf === 'currently-reading' ? 0 : t.shelf === 'to-read' ? 1 : 2;
  return finish(items.sort((a, b) => order(a) - order(b)), skipped);
}

const object = (v: unknown): { [k: string]: any } => v && typeof v === 'object' && !Array.isArray(v) ? v as { [k: string]: any } : {};
const list = (v: unknown): unknown[] => Array.isArray(v) ? v : [];

/** `watched`: a lista é o histórico de exibição; senão, é a lista "para assistir". */
export function traktFile(raw: string, watched: boolean): Library {
  let rows: unknown;
  try { rows = JSON.parse(raw.replace(/^\uFEFF+/, '')); }
  catch { throw new Error('JSON inválido. Selecione um arquivo extraído do Trakt.'); }
  if (!Array.isArray(rows)) throw new Error('O arquivo deve conter uma lista JSON do Trakt.');

  const titles = new Map<string, { kind: 'film' | 'series'; id: number; title: string; year: number; total: number; watched: boolean; episodes: Set<string> }>();
  let skipped = 0;
  for (const value of rows) {
    const row = object(value), film = Object.keys(object(row.movie)).length > 0;
    const kind = film ? 'film' : 'series', media = object(film ? row.movie : row.show);
    const id = whole(object(media.ids).trakt), title = typeof media.title === 'string' ? media.title.trim() : '';
    if (!id || !title) { skipped++; continue; }
    const key = `${kind}:${id}`;
    const entry = titles.get(key) ?? { kind, id, title, year: 0, total: 0, watched: false, episodes: new Set<string>() };
    titles.set(key, entry);
    entry.title = title;
    entry.year = Math.max(entry.year, whole(media.year));
    entry.total = Math.max(entry.total, Math.min(whole(media[film ? 'runtime' : 'aired_episodes']), MAX_COUNT));
    if (!watched) continue;
    entry.watched = true;
    const record = (season: unknown, episode: unknown) => {
      if (whole(season) && whole(episode)) entry.episodes.add(`${whole(season)}x${whole(episode)}`);
    };
    record(object(row.episode).season, object(row.episode).number);
    for (const season of list(row.seasons).map(object)) {
      for (const episode of list(season.episodes).map(object)) {
        if (episode.plays !== 0 && episode.completed !== false) record(season.number, episode.number);
      }
    }
  }

  const items = [...titles.values()].map((t): Title => {
    const film = t.kind === 'film', current = film ? t.watched ? t.total : 0 : t.episodes.size;
    const complete = film ? t.watched : t.total > 0 && current >= t.total;
    const label = !t.watched ? 'Para assistir' : complete ? 'Assistido' : current === 0 ? 'No histórico' : 'Assistindo';
    return {
      kind: t.kind, remote: `trakt:${t.kind}:${t.id}`, title: t.title, creator: '', year: t.year, current, total: t.total, complete,
      info: t.year ? `${t.year} · ${label}` : label
    };
  });
  return finish(items.sort((a, b) => Number(a.complete) - Number(b.complete) || Number(a.current === 0) - Number(b.current === 0)), skipped);
}

/** Junta um título importado ao que já existe: mantém o maior progresso e o tempo anotado. */
export function merge(existing: any, incoming: Title, newId: () => string) {
  const result: any = { ...existing, ...incoming, id: existing?.id ?? newId(), time: existing?.time || 0 };
  if (!result.total && existing?.total) result.total = existing.total;
  if (!result.creator && existing?.creator) result.creator = existing.creator;
  result.current = Math.max(existing?.current || 0, incoming.current);
  if (result.total) {
    result.total = Math.max(result.total, result.current);
    if (incoming.complete || (!existing?.total && existing?.complete)) result.current = result.total;
    result.complete = result.current >= result.total;
  } else result.complete = !!(incoming.complete || existing?.complete);
  return result;
}
