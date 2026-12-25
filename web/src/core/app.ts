/* O que as telas compartilham. `db` é uma cópia editável do perfil: a tela altera e chama save(),
   que descobre o que mudou e grava só isso. */
import type { Snapshot } from './model';
import { toLegacy, toSnapshot } from './legacy';
import { diff } from './diff';
import type { Stored } from './ops';
import type { Store } from './store';
import type { HabitsPage } from '../features/habits/page';
import * as dom from '../ui/dom';
import { iconHtml, type Glyph } from '../ui/icons';

export { shift, today, uid } from './dates';
export const { closeModal, confirmAction, notice } = dom;

export let db: any = null;
export let route = 'home';
export let isDemo = false;
export let store: Store;
export let habits: HabitsPage;
let base: Stored | null = null;
let draw = () => {};

export function attach(context: { store: Store; habits: HabitsPage; isDemo: boolean; draw(): void }) {
  ({ store, habits, isDemo, draw } = context);
  db = base = null;
  route = 'home';
}
/** Recebe os dados novos da gravação ou do servidor. Devolve se algo mudou. */
export function sync(): boolean {
  if (store.data === base) return false;
  base = store.data;
  db = base?.profile ? toLegacy(base as Snapshot) : null;
  return true;
}
/** A promessa termina quando a gravação termina, com ou sem sucesso. */
export function save(): Promise<void> {
  const change = base && diff(base, toSnapshot(db).snapshot);
  const saving = change ? store.dispatch(() => change) : Promise.resolve();
  // Sem internet ou sem mudança: descarta o que a tela tiver alterado na cópia.
  if (base === store.data) db = toLegacy(base as Snapshot);
  draw();
  return saving;
}
export const render = () => draw();
export function go(destination: string) {
  if (dom.modalOpen()) dom.closeModal();
  route = destination;
  draw();
  window.scrollTo(0, 0);
}

const ENTITIES: { [c: string]: string } = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => ENTITIES[c]!);
export const icon = (name: string, size?: number) => iconHtml(name as Glyph, size);
/** Formulário a partir de HTML montado com esc(). */
export const modal = (title: string, fields: string, onSubmit: (data: any) => void, label?: string) =>
  dom.modal(title, [...dom.fromHtml(fields).childNodes], onSubmit, label);
