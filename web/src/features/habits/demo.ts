import { shift, uid } from '../../core/dates';
import { toSnapshot } from '../../core/legacy';
import type { Stored } from '../../core/ops';

/** Perfil da Sofia, com 34 dias de histórico relativos a hoje. */
export function demoProfile(t: string): Stored {
  // [nome, emoji, cor, meta, unidade, feito hoje, intervalo de falhas no histórico]
  const list = [
    ['Beber água', '💧', '#5fb883', 8, 'copos', 1, 6], ['Ler', '📚', '#9685eb', 10, 'páginas', 1, 4], ['Estudar programação', '💻', '#69bfc5', 1, '', 0, 3],
    ['Correr', '🏃‍♀️', '#f490b1', 1, '', 0, 2], ['Tomar matcha', '🍵', '#ee8848', 1, '', 1, 9], ['Meditar', '🧘‍♀️', '#dcaa2f', 1, '', 1, 7],
    ['Escrever no diário', '📝', '#2fae9b', 1, '', 1, 5]
  ] as const;
  const { snapshot } = toSnapshot({
    name: 'Sofia',
    habits: list.map(([name, emoji, color, target, unit, now, gap]) => {
      const log: { [day: string]: { n: number; g: number } } = {};
      for (let i = 1; i <= 34; i++) {
        if (i % gap) log[shift(t, -i)] = { n: target, g: target };
        else if (target > 1) log[shift(t, -i)] = { n: Math.ceil(target / 2), g: target };
      }
      if (now) log[t] = { n: now, g: target };
      return { id: uid(), name, emoji, color, target, unit, created: shift(t, -34), log };
    })
  });
  return JSON.parse(JSON.stringify(snapshot), (_, v) => v && typeof v === 'object' && !Array.isArray(v) && ('position' in v || 'habit_id' in v || 'home_layout' in v) ? { ...v, version: 1 } : v);
}
