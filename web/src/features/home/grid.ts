/* Encaixe dos módulos no grid do painel. Só contas, sem tela. */
export const COLUMNS = 24;
const MAX_ROWS = 60, MAX_Y = 2000;

export interface Rect { x: number; y: number; w: number; h: number }
export type Layout = Map<string, Rect>;
/** Tamanho mínimo e posição inicial; `at` nulo = começa oculto. */
export interface Spec { min: [w: number, h: number]; at: Rect | null; size: [w: number, h: number] }
export type Specs = { [id: string]: Spec };
/** Como fica gravado no perfil: null = oculto. */
export type Saved = { [id: string]: [x: number, y: number, w: number, h: number] | null };

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(n)));
export const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
export const rows = (layout: Layout) => Math.max(0, ...[...layout.values()].map(r => r.y + r.h));
const reading = (a: [string, Rect], b: [string, Rect]) => a[1].y - b[1].y || a[1].x - b[1].x;
/** Ordem de leitura: de cima para baixo, da esquerda para a direita. */
export const order = (layout: Layout) => [...layout].sort(reading).map(([id]) => id);

/** Ajusta às colunas e ao tamanho mínimo do módulo. */
export function fit(rect: Rect, [minW, minH]: Spec['min']): Rect {
  const w = clamp(rect.w, minW, COLUMNS), h = clamp(rect.h, minH, MAX_ROWS);
  return { x: clamp(rect.x, 0, COLUMNS - w), y: clamp(rect.y, 0, MAX_Y), w, h };
}

const free = (rect: Rect, others: Iterable<Rect>) => { for (const o of others) if (overlaps(rect, o)) return false; return true; };
/** Desce até não encostar em nenhum outro. */
function drop(rect: Rect, placed: Rect[]): Rect {
  let y = rect.y;
  for (let hit; (hit = placed.find(p => overlaps({ ...rect, y }, p)));) y = hit.y + hit.h;
  return { ...rect, y };
}
/** O módulo cobre mais da metade do outro: a intenção é trocar de lugar. */
function covers(a: Rect, b: Rect) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 && w * h * 2 >= Math.min(a.w * a.h, b.w * b.h);
}

/**
 * Coloca um módulo onde foi pedido. Os que estavam ali vão para o lugar que ele deixou, se couberem;
 * se não, descem. Espaços vazios continuam vazios.
 */
export function place(layout: Layout, id: string, to: Rect): Layout {
  const from = layout.get(id), others = [...layout].filter(([key]) => key !== id).sort(reading);
  const next: Layout = new Map([[id, to]]);
  if (from) {
    for (const [key, rect] of others) {
      if (!covers(to, rect)) continue;
      const rest = [...next.values(), ...others.filter(([k]) => k !== key && !next.has(k)).map(([, r]) => r)];
      // Subindo, o outro encosta logo abaixo; de lado, fica com o lugar que sobrou.
      const below = from.y > to.y ? [{ ...rect, y: to.y + to.h }] : [];
      const spot = [...below, { ...rect, x: from.x, y: from.y }, { ...rect, y: from.y }, { ...rect, y: to.y - rect.h }]
        .find(s => s.y >= 0 && s.x + s.w <= COLUMNS && free(s, rest));
      if (spot) next.set(key, spot);
    }
  }
  for (const [key, rect] of others) if (!next.has(key)) next.set(key, drop(rect, [...next.values()]));
  return next;
}

/** Primeiro espaço livre em que o módulo cabe. */
export function add(layout: Layout, id: string, [w, h]: Spec['size']): Layout {
  const taken = [...layout.values()];
  for (let y = 0; ; y++) {
    for (let x = 0; x + w <= COLUMNS; x++) if (free({ x, y, w, h }, taken)) return new Map([...layout, [id, { x, y, w, h }]]);
  }
}

/**
 * Reorganiza os módulos visíveis em um tiling determinístico, sem sobreposição.
 * Mantém as alturas e tamanhos como preferência; expande módulos para fechar vãos horizontais.
 */
export function tile(layout: Layout, specs?: Specs): Layout {
  const next: Layout = new Map();
  for (const id of order(layout)) {
    const original = layout.get(id)!;
    const min = specs?.[id]?.min ?? [1, 1];
    const normalized = fit(original, min);
    const rect = { ...normalized, x: 0, y: 0 };
    let placed: Rect | null = null;
    for (let y = 0; y <= MAX_Y && !placed; y++) {
      for (let x = 0; x + rect.w <= COLUMNS; x++) {
        const candidate = { ...rect, x, y };
        if (free(candidate, next.values())) { placed = candidate; break; }
      }
    }
    if (!placed) throw new Error(`Não foi possível organizar o módulo ${id}`);
    next.set(id, placed);
  }
  const packed = [...next].map(([id, rect]) => [id, { ...rect }] as [string, Rect]);
  for (const [id, rect] of packed) {
    const limit = packed
      .filter(([other, candidate]) => other !== id && candidate.x >= rect.x + rect.w && candidate.y < rect.y + rect.h && rect.y < candidate.y + candidate.h)
      .reduce((edge, [, candidate]) => Math.min(edge, candidate.x), COLUMNS);
    rect.w = Math.max(rect.w, limit - rect.x);
  }
  return new Map(packed);
}

/** Lê o que está no perfil. Valores estranhos, sobrepostos ou de módulos que não existem mais são corrigidos. */
export function read(specs: Specs, saved: unknown): Layout {
  const source = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved as { [id: string]: unknown } : null;
  const found: [string, Rect][] = [], missing: string[] = [];
  for (const [id, spec] of Object.entries(specs)) {
    const v = source && Object.hasOwn(source, id) ? source[id] : undefined;
    if (!source) { if (spec.at) found.push([id, spec.at]); }
    else if (Array.isArray(v) && v.length === 4 && v.every(Number.isFinite)) found.push([id, fit({ x: v[0], y: v[1], w: v[2], h: v[3] }, spec.min)]);
    // Um módulo criado depois que a pessoa arrumou o painel entra no primeiro espaço livre.
    else if (v !== null && spec.at) missing.push(id);
  }
  let layout: Layout = new Map();
  for (const [id, rect] of found.sort(reading)) layout.set(id, drop(rect, [...layout.values()]));
  for (const id of missing) layout = add(layout, id, specs[id]!.size);
  return layout;
}
export const write = (specs: Specs, layout: Layout): Saved =>
  Object.fromEntries(Object.keys(specs).map(id => { const r = layout.get(id); return [id, r ? [r.x, r.y, r.w, r.h] : null]; }));
