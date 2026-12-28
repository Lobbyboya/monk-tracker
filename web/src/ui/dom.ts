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

export function fromHtml(html: string): DocumentFragment {
  const template = document.createElement('template');
  template.innerHTML = html;
  return template.content;
}

/** Seletor do controle equivalente depois de redesenhar: data-key, ou todos os data-* dele. */
function signature(el: Element | null): string | null {
  const attributes = [...el?.attributes ?? []].filter(a => a.name.startsWith('data-'));
  const own = attributes.filter(a => a.name === 'data-key'), used = own.length ? own : attributes;
  return used.length ? used.map(a => `[${a.name}="${CSS.escape(a.value)}"]`).join('') : null;
}
/** Troca o conteúdo sem perder o foco nem a posição do cursor. */
export function redraw(root: Element, ...content: Node[]) {
  const active = root.contains(document.activeElement) ? document.activeElement : null, selector = signature(active);
  const caret = active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement && active.type === 'search' ? [active.selectionStart, active.selectionEnd] as const : null;
  root.replaceChildren(...content);
  if (!selector) return;
  const find = (s: string) => root.querySelector<HTMLInputElement>(`${s}:not(:disabled)`);
  // Na ponta da lista a seta usada fica desativada: o foco passa para a outra.
  const target = find(selector) ?? find(selector.replace(/"(up|down)\\:/, (_, d) => `"${d === 'up' ? 'down' : 'up'}\\:`));
  target?.focus({ preventScroll: true });
  if (caret) target?.setSelectionRange(caret[0], caret[1]);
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
/* O evento close do navegador só chega no próximo quadro, o que pode demorar em abas ocultas.
   Quem depende do fechamento é avisado logo depois do código que fechou o formulário. */
const waiting = new Set<() => void>();
let listening = false;
function closed() {
  if (dialog().open) return;
  const run = [...waiting];
  waiting.clear();
  for (const callback of run) callback();
}
/** Chama uma vez, quando não houver mais formulário aberto. */
export function afterModal(callback: () => void) {
  waiting.add(callback);
  // Esc fecha sem passar por closeModal.
  if (!listening) { listening = true; dialog().addEventListener('close', closed); }
}
export function closeModal() {
  dialog().close();
  queueMicrotask(closed);
}

export function modal(title: string, fields: Node[], onSubmit: (data: { [name: string]: string }) => void, label = 'Salvar', danger = false): HTMLFormElement {
  const box = dialog();
  if (box.open) box.close();
  const form = h('form', {
    onsubmit: (event: SubmitEvent) => {
      event.preventDefault();
      for (const input of form.querySelectorAll<HTMLInputElement>('input[type=text], input:not([type]), textarea')) input.value = input.value.trim();
      if (!form.reportValidity()) return;
      const data = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v)]));
      box.close();
      onSubmit(data);
      queueMicrotask(closed);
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
