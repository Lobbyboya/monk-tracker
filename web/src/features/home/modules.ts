/* Lista de módulos do painel, com tamanho mínimo e posição inicial em cada tela. Para criar um módulo,
   acrescente uma linha aqui e o desenho dele em home.js. */
import type { Rect, Spec, Specs } from './grid';

type Position = [x: number, y: number, w: number, h: number];
interface Module { title: string; min: [w: number, h: number]; full: Position; focus: Position | null }

export const MODULES: { [id: string]: Module } = {
  summary: { title: 'Resumo do dia', min: [6, 11], full: [0, 0, 10, 14], focus: [0, 0, 13, 14] },
  habits: { title: 'Hábitos', min: [6, 10], full: [10, 0, 8, 10], focus: [13, 0, 11, 10] },
  quick: { title: 'Atalhos rápidos', min: [5, 4], full: [10, 10, 8, 4], focus: [13, 10, 11, 4] },
  mood: { title: 'Humor', min: [5, 11], full: [18, 0, 6, 14], focus: null },
  finance: { title: 'Gastos do mês', min: [6, 12], full: [0, 14, 7, 12], focus: null },
  media: { title: 'Livros, séries e filmes', min: [6, 14], full: [0, 26, 7, 16], focus: null },
  tasks: { title: 'Tarefas', min: [6, 8], full: [7, 14, 17, 11], focus: [0, 14, 13, 16] },
  goals: { title: 'Metas', min: [6, 7], full: [7, 25, 9, 17], focus: null },
  agenda: { title: 'Agenda', min: [6, 14], full: [16, 25, 8, 17], focus: [13, 14, 11, 16] },
  github: { title: 'GitHub', min: [8, 9], full: [0, 42, 24, 15], focus: [0, 30, 24, 15] },
  tokens: { title: 'Gastos de tokens', min: [8, 9], full: [0, 57, 24, 15], focus: [0, 45, 24, 15] }
};

const rect = (p: Position | null): Rect | null => p && { x: p[0], y: p[1], w: p[2], h: p[3] };
const specs = (view: 'full' | 'focus'): Specs => Object.fromEntries(Object.entries(MODULES).map(([id, m]): [string, Spec] => {
  const [, , w, h] = m[view] ?? m.full;
  return [id, { min: m.min, at: rect(m[view]), size: [w, h] }];
}));
export const LAYOUTS = { full: specs('full'), focus: specs('focus') };
