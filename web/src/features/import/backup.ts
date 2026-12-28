/* Backup do app antigo (~/.local/share/ritmo/dados.json) ou um arquivo baixado em Ajustes.
   Só acrescenta: o que já existe na conta (mesmo id, mesmo dia) nunca é alterado. */
import { importFile, toLegacy } from '../../core/legacy';
import { isSystemCategory } from '../../core/model';

type Obj = { [key: string]: any };

/** Listas com id, na ordem em que aparecem na prévia. */
export const KINDS = [
  ['habits', 'hábito', 'hábitos'], ['goals', 'meta', 'metas'], ['tasks', 'tarefa', 'tarefas'], ['events', 'bloco da agenda', 'blocos da agenda'],
  ['entries', 'registro', 'registros'], ['media', 'livro, filme ou série', 'livros, filmes e séries'], ['expenses', 'gasto', 'gastos'],
  ['financeCategories', 'categoria de gasto', 'categorias de gasto']
] as const;
export type Kind = typeof KINDS[number][0];
/** Mapas por dia ou por mês: só entram as chaves que a conta ainda não tem. */
const DAYS = [['moods', 'humor'], ['wellness', 'bem-estar'], ['financeBudgets', 'orçamento mensal']] as const;

export interface Preview {
  name: string;
  fresh: { [K in Kind]: Obj[] };
  /** Dias de hábito que faltam em hábitos que já estão na conta. */
  logs: number;
  days: { [key: string]: number };
  issues: number;
  /** O perfil do arquivo, já validado e no formato das telas. */
  old: Obj;
}

/** Lê o arquivo e compara com a conta, sem alterar nada. */
export function readBackup(raw: string, db: Obj): Preview {
  const { snapshot, issues } = importFile(raw);
  const old = toLegacy(snapshot) as Obj;
  const fresh = {} as Preview['fresh'];
  for (const [kind] of KINDS) {
    const known = new Set((db[kind] ?? []).map((item: Obj) => item.id));
    fresh[kind] = (old[kind] ?? []).filter((item: Obj) => !known.has(item.id) && !(kind === 'financeCategories' && isSystemCategory(item.id)));
  }
  let logs = 0;
  for (const habit of old.habits ?? []) {
    const mine = (db.habits ?? []).find((h: Obj) => h.id === habit.id);
    if (mine) logs += Object.keys(habit.log ?? {}).filter(day => !(day in (mine.log ?? {}))).length;
  }
  const days: Preview['days'] = {};
  for (const [key] of DAYS) days[key] = Object.keys(old[key] ?? {}).filter(day => !(day in (db[key] ?? {}))).length;
  return { name: old.name, fresh, logs, days, issues: issues.length, old };
}

/** Acrescenta ao `db` as listas escolhidas (e o que elas exigem). Devolve quantos itens entraram. */
export function applyBackup(db: Obj, preview: Preview, chosen: Set<Kind>, extras: { logs: boolean; days: boolean }): number {
  const { old } = preview;
  let added = 0;
  const take = (kind: Kind, items: Obj[]) => {
    const known = new Set((db[kind] ??= []).map((item: Obj) => item.id));
    const fresh = items.filter(item => !known.has(item.id));
    db[kind].push(...fresh);
    added += fresh.length;
  };
  // Um gasto precisa da categoria dele; sem ela, o banco recusaria o gasto.
  if (chosen.has('expenses')) {
    const needed = new Set(preview.fresh.expenses.map(e => e.category));
    take('financeCategories', preview.fresh.financeCategories.filter(c => chosen.has('financeCategories') || needed.has(c.id)));
  } else if (chosen.has('financeCategories')) take('financeCategories', preview.fresh.financeCategories);
  for (const [kind] of KINDS) if (kind !== 'financeCategories' && chosen.has(kind)) take(kind, preview.fresh[kind]);
  if (extras.logs) {
    for (const habit of old.habits ?? []) {
      const mine = (db.habits ?? []).find((h: Obj) => h.id === habit.id);
      if (!mine || preview.fresh.habits.includes(habit)) continue;
      for (const [day, value] of Object.entries(habit.log ?? {})) if (!(day in (mine.log ??= {}))) { mine.log[day] = value; added++; }
    }
  }
  if (extras.days) {
    for (const [key] of DAYS) {
      for (const [day, value] of Object.entries(old[key] ?? {})) if (!(day in (db[key] ??= {}))) { db[key][day] = value; added++; }
    }
  }
  return added;
}

export const DAY_LABELS = Object.fromEntries(DAYS);
