/* Listas em JSON exportadas do Trakt. Port de src/library.rs. */
export interface Title {
  remote: string; kind: 'series' | 'film'; title: string; creator: string; info: string; current: number; total: number; complete: boolean; year: number;
}
const MAX_COUNT = 9_999_999;

const whole = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\s*\d+\s*$/.test(v) ? Number(v) : 0;
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

const object = (v: unknown): { [k: string]: any } => v && typeof v === 'object' && !Array.isArray(v) ? v as { [k: string]: any } : {};
const list = (v: unknown): unknown[] => Array.isArray(v) ? v : [];

/** `watched`: a lista é o histórico de exibição; senão, é a lista "para assistir". */
export function readTrakt(raw: string, watched: boolean): { titles: Title[]; skipped: number } {
  let rows: unknown;
  try { rows = JSON.parse(raw.replace(/^\uFEFF+/, '')); }
  catch { throw new Error('JSON inválido. Selecione um arquivo extraído do Trakt.'); }
  if (!Array.isArray(rows)) throw new Error('O arquivo deve conter uma lista JSON do Trakt.');

  const found = new Map<string, { kind: 'film' | 'series'; id: number; title: string; year: number; total: number; watched: boolean; episodes: Set<string> }>();
  let skipped = 0;
  for (const value of rows) {
    const row = object(value), film = Object.keys(object(row.movie)).length > 0;
    const kind = film ? 'film' : 'series', media = object(film ? row.movie : row.show);
    const id = whole(object(media.ids).trakt), title = typeof media.title === 'string' ? media.title.trim() : '';
    if (!id || !title) { skipped++; continue; }
    const key = `${kind}:${id}`;
    const entry = found.get(key) ?? { kind, id, title, year: 0, total: 0, watched: false, episodes: new Set<string>() };
    found.set(key, entry);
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

  const titles = [...found.values()].map((t): Title => {
    const film = t.kind === 'film', current = film ? t.watched ? t.total : 0 : t.episodes.size;
    const complete = film ? t.watched : t.total > 0 && current >= t.total;
    const label = !t.watched ? 'Para assistir' : complete ? 'Assistido' : current === 0 ? 'No histórico' : 'Assistindo';
    return {
      kind: t.kind, remote: `trakt:${t.kind}:${t.id}`, title: t.title, creator: '', year: t.year, current, total: t.total, complete,
      info: t.year ? `${t.year} · ${label}` : label
    };
  });
  titles.sort((a, b) => Number(a.complete) - Number(b.complete) || Number(a.current === 0) - Number(b.current === 0));
  return { titles, skipped };
}
