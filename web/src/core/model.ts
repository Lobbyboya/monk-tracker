import type { Repeat } from './dates';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Extra = { [key: string]: Json };
export type Schedule = { type: 'weekdays'; days: number[] } | { type: 'weekly'; times: number };
export type Priority = 'Alta' | 'Média' | 'Baixa';

/* Linhas como no Postgres. `extra` guarda campos que esta versão não conhece. */
interface Item { id: string; position: number; extra: Extra }

export interface ProfileRow {
  name: string;
  home_layout: 'full' | 'focus' | null;
  /** null = nunca definido; 0 = orçamento zero. */
  finance_budget: number | null;
  imported_at: { [provider: string]: string };
  extra: Extra;
}
export interface HabitRow extends Item {
  name: string; emoji: string; color: string; target: number; unit: string; created: string;
  /** null = todos os dias. */
  schedule: Schedule | null;
  archived: string | null;
}
/** n = quantidade feita; g = meta vigente naquele dia. */
export interface HabitLogRow { habit_id: string; day: string; n: number; g: number }
/** v vai de 0 (ótimo) a 100 (péssimo). */
export interface MoodRow { day: string; v: number; note: string }
export interface TaskRow extends Item {
  title: string; date: string; priority: Priority; done: boolean;
  repeat: Repeat | null; repeat_day: number | null;
  /** Sucessora já criada. Continua preenchido se ela for excluída, para não ser recriada. */
  next_id: string | null;
}
export interface EventRow extends Item { title: string; date: string; start: string; end: string; color: string }
export interface CategoryRow extends Item { name: string; color: string; stripe: string; dot: string; budget: number; light: boolean }
export interface MonthlyBudgetRow { month: string; amount: number }
export interface ExpenseRow extends Item {
  title: string; amount: number; category_id: string; expense_date: string; payment: string | null; note: string | null;
}
export interface GoalRow extends Item {
  title: string; category: string; current: number; total: number; deadline: string; next_action: string | null;
}
export interface MediaRow extends Item {
  kind: 'book' | 'series' | 'film'; title: string; creator: string | null; info: string | null;
  current: number; total: number; minutes: number | null; complete: boolean | null; remote: string | null;
}
export interface EntryRow extends Item { area: string; title: string; day: string; quantity: number; notes: string; done: boolean | null }
export interface WellnessRow { day: string; steps: number; sleep: number }

/** Perfil inteiro, no formato de get_profile() e import_profile(). */
export interface Snapshot {
  profile: ProfileRow;
  habits: HabitRow[];
  habit_logs: HabitLogRow[];
  moods: MoodRow[];
  tasks: TaskRow[];
  events: EventRow[];
  finance_categories: CategoryRow[];
  finance_monthly_budgets: MonthlyBudgetRow[];
  expenses: ExpenseRow[];
  goals: GoalRow[];
  media: MediaRow[];
  entries: EntryRow[];
  wellness: WellnessRow[];
}

export const SYSTEM_CATEGORIES: CategoryRow[] = [
  { id: 'fixed', name: 'Contas Fixas', color: '#e45824', stripe: '#d04b19', dot: '#ea5822', light: false },
  { id: 'market', name: 'Mercado', color: '#256ef0', stripe: '#1a5cd8', dot: '#256ef0', light: false },
  { id: 'health', name: 'Saúde', color: '#f0bc41', stripe: '#dea82d', dot: '#f0bc41', light: false },
  { id: 'other', name: 'Outros', color: '#f6f7f9', stripe: '#e2e4ea', dot: '#cfd2d8', light: true }
].map((c, position) => ({ ...c, position, budget: 0, extra: {} }));

export const isSystemCategory = (id: string) => SYSTEM_CATEGORIES.some(c => c.id === id);
