import { describe, expect, it } from 'vitest';
import { toLegacy, toSnapshot } from '../../core/legacy';
import { profile } from '../../core/fixture';
import { applyBackup, readBackup } from './backup';

const file = (p: object) => JSON.stringify({ version: 1, active: 'personal', demo: { name: 'Sofia' }, personal: p });
const empty = () => toLegacy(toSnapshot({ name: 'Renan' }).snapshot) as any;

describe('backup do app antigo', () => {
  it('numa conta vazia, oferece tudo e grava sem problemas', () => {
    const db = empty(), preview = readBackup(file(profile()), db);
    expect(preview.fresh.habits.map(h => h.id)).toEqual(['h2', 'h1', 'h3']);
    expect(preview.fresh.financeCategories.map(c => c.id)).toEqual(['cat-1']); // as do sistema já existem
    const added = applyBackup(db, preview, new Set(['habits', 'tasks', 'expenses']), { logs: true, days: true });
    expect(added).toBeGreaterThan(0);
    expect(db.habits).toHaveLength(3);
    expect(db.financeCategories.map((c: any) => c.id)).toContain('cat-1'); // veio junto com o gasto que a usa
    expect(db.goals ?? []).toHaveLength(0); // não escolhida
    expect(toSnapshot(db).issues).toEqual([]);
  });

  it('nunca altera o que já está na conta e completa só os dias que faltam', () => {
    const db = empty();
    db.habits.push({ ...profile().habits[0], name: 'Minha água', log: { '2026-02-01': { n: 1, g: 6 } } });
    db.moods['2026-12-24'] = { v: 50, note: 'meu' };
    const preview = readBackup(file(profile()), db);
    expect(preview.fresh.habits.map(h => h.id)).toEqual(['h1', 'h3']);
    expect(preview.logs).toBe(1);
    applyBackup(db, preview, new Set(['habits']), { logs: true, days: true });
    const mine = db.habits.find((h: any) => h.id === 'h2');
    expect(mine.name).toBe('Minha água');
    expect(mine.log).toEqual({ '2026-02-01': { n: 1, g: 6 }, '2026-02-02': { n: 8, g: 8 } });
    expect(db.moods['2026-12-24']).toEqual({ v: 50, note: 'meu' });
    expect(db.moods['2024-02-29']).toEqual({ v: 100, note: 'Péssimo' });
  });

  it('importar o mesmo arquivo duas vezes não duplica', () => {
    const db = empty(), all = new Set(['habits', 'goals', 'tasks', 'events', 'entries', 'media', 'expenses', 'financeCategories'] as const);
    applyBackup(db, readBackup(file(profile()), db), all, { logs: true, days: true });
    const again = readBackup(file(profile()), db);
    expect(applyBackup(db, again, all, { logs: true, days: true })).toBe(0);
  });

  it('recusa o que não é backup', () => {
    expect(() => readBackup('{"version":3}', empty())).toThrow();
  });
});
