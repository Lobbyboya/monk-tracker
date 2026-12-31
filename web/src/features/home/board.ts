/* Painel com módulos que se movem: desenha o grid e cuida de arrastar, redimensionar, ocultar e teclado. */
import './board.css';
import { db, notice, render, save, store } from '../../core/app';
import { h } from '../../ui/dom';
import { icon } from '../../ui/icons';
import { add, COLUMNS, fit, order, place, read, rows, tile, write, type Layout, type Rect } from './grid';
import { LAYOUTS, MODULES } from './modules';

/** Altura de uma linha do grid, em pixels. */
const ROW = 20;
/** Abaixo desta largura os módulos ficam em uma coluna, na ordem do grid. */
const wide = matchMedia('(min-width: 850px)');
/** Áreas em que o clique já tem outro uso. */
const BUSY = 'button, a, input, select, textarea, label, summary, [role=slider], [data-dev-scroll]';

const view = (): 'full' | 'focus' => db.homeLayout === 'focus' ? 'focus' : 'full';
const current = (): Layout => read(LAYOUTS[view()], db.modules?.[view()]);
function keep(layout: Layout) {
  db.modules = { ...db.modules, [view()]: write(LAYOUTS[view()], layout) };
  void save();
}
function sameLayout(a: Layout, b: Layout) {
  if (a.size !== b.size) return false;
  for (const [id, left] of a) {
    const right = b.get(id);
    if (!right || left.x !== right.x || left.y !== right.y || left.w !== right.w || left.h !== right.h) return false;
  }
  return true;
}
function writable() {
  if (store.online) return true;
  notice('Sem internet: não dá para mudar os módulos agora.');
  return false;
}

const position = (el: HTMLElement, r: Rect) => {
  el.style.left = `${r.x / COLUMNS * 100}%`;
  el.style.top = `${r.y * ROW}px`;
  el.style.width = `${r.w / COLUMNS * 100}%`;
  el.style.height = `${r.h * ROW}px`;
};

/** `cards` devolve o conteúdo de cada módulo visível. */
export function board(cards: (id: string) => Node): HTMLElement {
  const layout = current(), root = h('div', { class: 'board', '--row': `${ROW}px`, '--columns': COLUMNS });
  root.style.height = `${rows(layout) * ROW}px`;
  // A ordem no documento é a de leitura, para o teclado e para telas estreitas.
  for (const id of order(layout)) {
    const { title } = MODULES[id]!;
    const el = h('div', { class: 'module', 'data-module': id }, cards(id),
      h('div', { class: 'module-tools' },
        h('button', {
          type: 'button', class: 'module-grip', 'data-key': `grip:${id}`, 'aria-label': `Mover ${title}. Use as setas; com Shift, mude o tamanho.`,
          title: 'Arraste para mover', onkeydown: (event: KeyboardEvent) => nudge(event, id)
        }, icon('grip-vertical', 14)),
        h('button', { type: 'button', 'data-key': `hide:${id}`, 'aria-label': `Ocultar ${title}`, title: 'Ocultar', onclick: () => hide(id) }, icon('x', 13))),
      h('div', { class: 'module-size', title: 'Arraste para mudar o tamanho', 'aria-hidden': 'true' }));
    position(el, layout.get(id)!);
    root.append(el);
  }
  if (!layout.size) root.append(h('p', { class: 'board-empty' }, 'Todos os módulos estão ocultos. Mostre-os em ', h('button', { type: 'button', 'data-go': 'settings' }, 'Ajustes'), '.'));
  return root;
}

function hide(id: string) {
  if (!writable()) return;
  const layout = current();
  layout.delete(id);
  keep(layout);
  notice(`${MODULES[id]!.title}: oculto. Mostre de novo em Ajustes.`);
}
function nudge(event: KeyboardEvent, id: string) {
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
  if (!step || event.ctrlKey || event.metaKey || event.altKey) return;
  event.preventDefault();
  if (!wide.matches || !writable()) return;
  const layout = current(), from = layout.get(id)!, [dx, dy] = step as [number, number];
  const to = fit(event.shiftKey ? { ...from, w: Math.min(from.w + dx, COLUMNS - from.x), h: from.h + dy } : { ...from, x: from.x + dx, y: from.y + dy }, LAYOUTS[view()][id]!.min);
  if (to.x !== from.x || to.y !== from.y || to.w !== from.w || to.h !== from.h) keep(place(layout, id, to));
}

/* ---------- arrastar ---------- */

interface Drag {
  id: string; el: HTMLElement; root: HTMLElement; resize: boolean; pointer: number; layout: Layout; next: Layout; from: Rect;
  /** Início em coordenadas da página, para a rolagem contar como movimento. */
  startX: number; startY: number; x: number; y: number; active: boolean; ghost: HTMLElement; frame: number;
}
let drag: Drag | null = null;
/** Redesenhar agora perderia o módulo que está na mão. */
export const boardDragging = () => !!drag?.active;

function begin() {
  const d = drag!;
  d.active = true;
  d.root.classList.add('is-moving');
  d.el.classList.add('is-held');
  d.root.append(d.ghost);
  getSelection()?.removeAllRanges();
  d.frame = requestAnimationFrame(scroll);
}
function update() {
  const d = drag!, column = d.root.clientWidth / COLUMNS, dx = d.x + scrollX - d.startX, dy = d.y + scrollY - d.startY;
  const cx = Math.round(dx / column), cy = Math.round(dy / ROW), { min } = LAYOUTS[view()][d.id]!;
  const to = fit(d.resize ? { ...d.from, w: Math.min(d.from.w + cx, COLUMNS - d.from.x), h: d.from.h + cy } : { ...d.from, x: d.from.x + cx, y: d.from.y + cy }, min);
  d.next = place(d.layout, d.id, to);
  position(d.ghost, to);
  if (d.resize) {
    d.el.style.width = `${Math.max(min[0] * column, d.from.w * column + dx)}px`;
    d.el.style.height = `${Math.max(min[1] * ROW, d.from.h * ROW + dy)}px`;
  } else d.el.style.translate = `${dx}px ${dy}px`;
  for (const [id, rect] of d.next) if (id !== d.id) position(d.root.querySelector<HTMLElement>(`[data-module="${id}"]`)!, rect);
  // Uma folga embaixo, para poder criar espaço no fim do painel.
  d.root.style.height = `${(Math.max(rows(d.next), rows(d.layout)) + 10) * ROW}px`;
}
/** Rola a página quando o módulo chega perto da borda da janela. */
function scroll() {
  const d = drag;
  if (!d?.active) return;
  const edge = 70, top = 53 + edge, speed = d.y < top ? (d.y - top) / 5 : d.y > innerHeight - edge ? (d.y - innerHeight + edge) / 5 : 0;
  if (speed) {
    const before = scrollY;
    scrollBy(0, Math.max(-22, Math.min(22, speed)));
    if (scrollY !== before) update();
  }
  d.frame = requestAnimationFrame(scroll);
}
function end(commit: boolean) {
  const d = drag;
  drag = null;
  if (!d?.active) return;
  cancelAnimationFrame(d.frame);
  const same = [...d.next].every(([id, r]) => { const o = d.layout.get(id)!; return o.x === r.x && o.y === r.y && o.w === r.w && o.h === r.h; });
  if (commit && !same && writable()) keep(d.next);
  else render();
}

document.addEventListener('pointerdown', event => {
  const target = event.target as Element, el = target.closest?.<HTMLElement>('.module');
  if (!el || event.button !== 0 || !wide.matches || drag) return;
  const grip = target.closest('.module-grip'), resize = !!target.closest('.module-size');
  // Com o mouse, qualquer área vazia do módulo serve; no toque, só a alça, para não atrapalhar a rolagem.
  if (!grip && !resize && (event.pointerType !== 'mouse' || target.closest(BUSY))) return;
  // A barra de rolagem do módulo também recebe o clique.
  if (!grip && !resize && target instanceof HTMLElement && (event.offsetX > target.clientWidth || event.offsetY > target.clientHeight) && target.scrollHeight > target.clientHeight) return;
  const layout = current(), id = el.dataset.module!, from = layout.get(id);
  if (!from) return;
  drag = {
    id, el, root: el.parentElement!, resize, pointer: event.pointerId, layout, next: layout, from, x: event.clientX, y: event.clientY,
    startX: event.clientX + scrollX, startY: event.clientY + scrollY, active: false, ghost: h('div', { class: 'module-ghost' }), frame: 0
  };
});
document.addEventListener('pointermove', event => {
  if (!drag || event.pointerId !== drag.pointer) return;
  // O botão foi solto fora da janela.
  if (event.pointerType === 'mouse' && !event.buttons) return end(false);
  drag.x = event.clientX;
  drag.y = event.clientY;
  if (!drag.active) {
    if (Math.hypot(drag.x + scrollX - drag.startX, drag.y + scrollY - drag.startY) < 5) return;
    // A tela foi redesenhada entre o clique e o primeiro movimento.
    if (!drag.el.isConnected) { drag = null; return; }
    begin();
  }
  update();
});
document.addEventListener('pointerup', event => { if (event.pointerId === drag?.pointer) end(true); });
document.addEventListener('pointercancel', event => { if (event.pointerId === drag?.pointer) end(false); });
document.addEventListener('selectstart', event => { if (drag) event.preventDefault(); });
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !drag?.active) return;
  event.stopImmediatePropagation();
  end(false);
}, true);

/* ---------- ajustes ---------- */

export function boardSettings(): string {
  const layout = current();
  return `<div class="setting board-setting"><div><h3>Módulos do painel</h3>
      <p>No Início, arraste um módulo para mover e puxe o canto de baixo para mudar o tamanho. Aqui você escolhe quais aparecem em ${view() === 'focus' ? 'Foco' : 'Completo'}.</p>
      <div class="module-list" role="group" aria-label="Módulos visíveis">${Object.entries(MODULES).map(([id, m]) =>
        `<button type="button" data-module-show="${id}" aria-pressed="${layout.has(id)}">${m.title}</button>`).join('')}</div></div>
    <div class="board-actions"><button type="button" class="secondary" data-key="module-tile" data-module-tile>Organizar automaticamente</button>
      <button type="button" class="secondary" data-module-reset${db.modules?.[view()] ? '' : ' disabled'}>Restaurar posições</button></div></div>`;
}
document.addEventListener('click', event => {
  const button = (event.target as Element).closest('button');
  if (!button || !db) return;
  const id = button.dataset.moduleShow;
  if (id) {
    if (!writable()) return;
    const layout = current();
    if (!layout.delete(id)) return keep(add(layout, id, LAYOUTS[view()][id]!.size));
    keep(layout);
  }
  if ('moduleTile' in button.dataset && writable()) {
    const layout = current(), next = tile(layout, LAYOUTS[view()]);
    if (sameLayout(layout, next)) return notice('Os módulos já estão organizados.');
    keep(next);
    notice('Módulos organizados automaticamente. Ctrl + Z desfaz.');
  }
  if ('moduleReset' in button.dataset && writable()) {
    const { [view()]: _, ...rest } = db.modules ?? {};
    if (Object.keys(rest).length) db.modules = rest; else delete db.modules;
    void save();
    notice('Posições restauradas. Ctrl + Z desfaz.');
  }
});
