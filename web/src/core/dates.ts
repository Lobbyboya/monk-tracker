export type Repeat = 'daily' | 'weekdays' | 'weekly' | 'monthly';

const pad = (n: number, size = 2) => String(n).padStart(size, '0');

export function isoDate(d: Date): string {
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const today = () => isoDate(new Date());

/* Datas civis são calculadas em UTC para não depender do fuso nem do horário de verão. */
function civil(iso: string): Date {
  return new Date(iso + 'T00:00:00Z');
}

export function uid(): string {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), x => x.toString(16).padStart(8, '0')).join('');
}

/** Data AAAA-MM-DD que existe no calendário, do ano 1 ao 9999. */
export function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '0001-01-01') return false;
  const d = civil(value);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function shift(iso: string, days: number): string {
  const d = civil(iso);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** 0 = domingo. */
export const weekday = (iso: string) => civil(iso).getUTCDay();

function daysInMonth(year: number, month: number): number {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function addMonths(year: number, month: number, day: number, offset: number): string | null {
  const total = year * 12 + month - 1 + offset;
  const y = Math.floor(total / 12), m = (total % 12) + 1;
  return y > 9999 ? null : `${pad(y, 4)}-${pad(m)}-${pad(Math.min(day, daysInMonth(y, m)))}`;
}

/**
 * Próxima ocorrência de uma tarefa, nunca antes de `min`.
 * `anchor` é o dia original da série mensal, para 31/01 → 28/02 → 31/03.
 */
export function nextRepeatDate(iso: string, repeat: Repeat, min: string, anchor?: number | null): string | null {
  let next: string | null;
  if (repeat === 'monthly') {
    const [y, m, own] = iso.split('-').map(Number) as [number, number, number];
    const day = anchor && anchor >= 1 && anchor <= 31 ? anchor : own;
    next = addMonths(y, m, day, 1);
    if (next && next < min) {
      const [ty, tm] = min.split('-').map(Number) as [number, number];
      const offset = (ty - y) * 12 + tm - m;
      next = addMonths(y, m, day, offset);
      if (next && next < min) next = addMonths(y, m, day, offset + 1);
    }
  } else if (repeat === 'weekly') {
    next = shift(iso, 7);
    if (isDate(next) && next < min) next = shift(min, (weekday(iso) - weekday(min) + 7) % 7);
  } else {
    next = shift(iso, 1);
    if (isDate(next) && next < min) next = min;
    if (repeat === 'weekdays') while (isDate(next) && weekday(next) % 6 === 0) next = shift(next, 1);
  }
  return isDate(next) ? next : null;
}
