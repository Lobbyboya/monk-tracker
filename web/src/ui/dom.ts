import { icon } from './icons';

type Child = Node | string | number | null | undefined | false;
type Props = { [name: string]: string | number | boolean | null | undefined | ((event: any) => void) };

/** Cria um elemento. Textos entram como texto, nunca como HTML. on* são eventos e --x são variáveis CSS. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props ?? {})) {
    if (typeof value === 'function') el.addEventListener(name.slice(2), value);
    else if (name.startsWith('--')) el.style.setProperty(name, String(value));
    else if (value === true) el.setAttribute(name, '');
    else if (value !== false && value !== null && value !== undefined) el.setAttribute(name, String(value));
  }
  el.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false).map(c => typeof c === 'number' ? String(c) : c as Node | string));
  return el;
}

const NS = 'http://www.w3.org/2000/svg';
export function circle(className: string, dash?: string): SVGElement {
  const el = document.createElementNS(NS, 'circle');
  for (const [k, v] of Object.entries({ class: className, cx: 27.5, cy: 27.5, r: 24.5 })) el.setAttribute(k, String(v));
  if (dash) el.setAttribute('stroke-dasharray', dash);
  return el;
}

/** Troca o conteúdo e devolve o foco ao controle equivalente, marcado com data-key. */
export function redraw(root: Element, ...content: Node[]) {
  const key = root.contains(document.activeElement) ? document.activeElement?.getAttribute('data-key') : null;
  root.replaceChildren(...content);
  if (!key) return;
  const find = (k: string) => root.querySelector<HTMLElement>(`[data-key="${CSS.escape(k)}"]:not(:disabled)`);
  // Na ponta da lista a seta usada fica desativada: o foco passa para a outra.
  (find(key) ?? find(key.replace(/^(up|down):/, (_, d) => d === 'up' ? 'down:' : 'up:')))?.focus({ preventScroll: true });
}

let noticeTimer = 0;
export function notice(message: string) {
  const box = document.querySelector('#notice')!;
  box.textContent = message;
  box.classList.add('show');
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => box.classList.remove('show'), 4000);
}

const dialog = () => document.querySelector('dialog')!;
export const modalOpen = () => dialog().open;
export const closeModal = () => dialog().close();

export function modal(title: string, fields: Node[], onSubmit: (data: { [name: string]: string }) => void, label = 'Salvar', danger = false): HTMLFormElement {
  const box = dialog();
  if (box.open) box.close();
  const form = h('form', {
    onsubmit: (event: SubmitEvent) => {
      event.preventDefault();
      for (const input of form.querySelectorAll<HTMLInputElement>('input[type=text]')) input.value = input.value.trim();
      if (!form.reportValidity()) return;
      const data = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v)]));
      box.close();
      onSubmit(data);
    }
  },
    h('div', { class: 'dialog-title' }, h('h2', { id: 'modal-title' }, title),
      h('button', { type: 'button', class: 'round', 'aria-label': 'Fechar', onclick: closeModal }, icon('x'))),
    h('div', { class: 'fields' }, fields),
    h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'secondary', onclick: closeModal }, 'Cancelar'),
      h('button', { type: 'submit', class: danger ? 'primary danger' : 'primary' }, label)));
  box.replaceChildren(form);
  box.setAttribute('aria-labelledby', 'modal-title');
  box.showModal();
  form.querySelector<HTMLElement>('.fields :is(input:not([type=hidden]), select, textarea)')?.focus();
  return form;
}

export const confirmAction = (title: string, message: string, onConfirm: () => void) =>
  modal(title, [h('p', null, message)], onConfirm, 'Confirmar', true);
