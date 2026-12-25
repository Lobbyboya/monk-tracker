import { shift, weekday } from '../../core/dates';

export const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const WEEK = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
export const month = (iso: string) => MONTHS[+iso.slice(5, 7) - 1]!;
export const shortDate = (iso: string) => `${+iso.slice(8)} ${month(iso).slice(0, 3)}`;
export const longDate = (iso: string, t: string) => iso === t ? 'Hoje' : iso === shift(t, -1) ? 'Ontem'
  : `${cap(WEEK[weekday(iso)]!)}, ${+iso.slice(8)} de ${month(iso)}`;
export const moveMonth = (ym: string, step: number) => shift(ym + (step > 0 ? '-28' : '-01'), step > 0 ? 4 : -1).slice(0, 7);

/** Células do mês começando no domingo; null fora do mês. */
export function monthCells(ym: string): (string | null)[] {
  const first = ym + '-01', days = +shift(moveMonth(ym, 1) + '-01', -1).slice(8), lead = weekday(first);
  return Array.from({ length: Math.ceil((lead + days) / 7) * 7 }, (_, i) => i < lead || i >= lead + days ? null : shift(first, i - lead));
}
export const monthTitle = (ym: string) => `${cap(month(ym))} ${ym.slice(0, 4)}`;
