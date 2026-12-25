import './habits.css';
import { shift, today, uid, weekday } from '../../core/dates';
import type { Schedule } from '../../core/model';
import type { Store } from '../../core/store';
import { circle, confirmAction, h, modal } from '../../ui/dom';
import { habitIcon, icon } from '../../ui/icons';
import { cap, longDate, month, monthCells, moveMonth, plural, shortDate, WEEK } from './format';
import {
  activeOn, archiveHabit, createHabit, deleteHabit, done, due, editHabit, entry, mark, moveHabit, scheduled, setCount, stats, times, toggle,
  weekCount, withLogs, type Habit, type HabitForm
} from './logic';

const EMOJIS = ['💧', '📚', '💻', '🏃‍♀️', '🍵', '🧘‍♀️', '📝', '💪', '🚶', '🚴', '🏊', '😴', '🥗', '🍎', '💊', '🦷', '🧴', '🧹', '🌱', '🐶', '🎸', '🎨', '🗣️', '🧠', '🙏', '💰', '📵', '☀️'];
export const COLORS = [['#5fb883', 'Verde'], ['#9685eb', 'Lilás'], ['#69bfc5', 'Ciano'], ['#f490b1', 'Rosa'], ['#ee8848', 'Laranja'], ['#dcaa2f', 'Dourado'], ['#2fae9b', 'Turquesa'], ['#2f7cf6', 'Azul'], ['#e0525f', 'Vermelho']] as const;
const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const FROM_MONDAY = [1, 2, 3, 4, 5, 6, 0];

function describe(habit: Habit): string {
  const s = habit.schedule;
  if (s?.type === 'weekly') return `${s.times}x por semana`;
  if (s?.type === 'weekdays') return cap(FROM_MONDAY.filter(d => s.days.includes(d)).map(d => WEEK[d]).join(', '));
  return 'Todos os dias';
}

export class HabitsPage {
  // null = acompanha o dia atual, inclusive após a meia-noite.
  private date: string | null = null;
  private month: string | null = null;
  private selected: string | null = null;
  private showArchived = false;
  private readonly = false;

  constructor(private store: Store, private render: () => void, private open: () => void) {}

  private dueToday() { const t = today(); return withLogs(this.store.data!).filter(x => !x.archived && due(x, t)); }
  /** Quantos faltam hoje. */
  remaining() { return this.dueToday().filter(x => !done(x, today())).length; }

  /** Cartão do painel inicial, com até sete hábitos de hoje. */
  card(): HTMLElement {
    const t = today(), list = this.dueToday(), extra = list.length - 7;
    this.readonly = !this.store.online;
    return h('section', { class: 'card hab-card', 'aria-label': 'Hábitos de hoje' },
      h('header', { class: 'hab-card-head' }, h('h2', null, 'Hábitos'), h('span', null, `${list.filter(x => done(x, t)).length}/${list.length} hoje`),
        h('button', { type: 'button', 'data-key': 'open-habits', onclick: () => { this.date = this.month = null; this.open(); } }, extra > 0 ? `Ver mais ${extra}` : 'Ver tudo', h('i', { 'aria-hidden': 'true' }, '→'))),
      h('div', { class: 'hab-card-grid' }, list.slice(0, 7).map(x => this.toggle(x, t)),
        h('button', { type: 'button', class: 'hab-new', 'data-key': 'new', 'aria-label': 'Novo hábito', title: 'Novo hábito', disabled: this.readonly, onclick: () => this.form() }, icon('plus'))));
  }
  private toggle(habit: Habit, day: string) {
    const e = entry(habit, day), ok = e.n >= e.g, status = e.g > 1 ? `${e.n} de ${e.g}${habit.unit ? ` ${habit.unit}` : ''}` : ok ? 'feito' : 'pendente';
    return h('button', {
      type: 'button', class: 'hab-toggle', 'data-key': `toggle:${habit.id}`, 'aria-pressed': String(ok), 'aria-label': `${habit.name}: ${status}`,
      title: `${habit.name} · ${status}`, disabled: this.readonly, onclick: () => this.count(habit, day, toggle)
    }, this.ring(habit, day));
  }

  draw(): HTMLElement {
    const t = today(), day = this.date ?? t, all = withLogs(this.store.data!), visible = all.filter(x => !x.archived);
    this.readonly = !this.store.online;
    const active = activeOn(all, day), shown = all.find(x => x.id === this.selected) ?? visible[0];
    return h('div', { class: 'hab-page' },
      h('header', { class: 'hab-page-head' },
        h('div', null, h('h1', null, 'Hábitos'), h('p', null, `${longDate(day, t)} · ${active.filter(x => done(x, day)).length} de ${active.length} concluídos`)),
        h('button', { type: 'button', class: 'primary', 'data-key': 'new', disabled: this.readonly, onclick: () => this.form() }, icon('plus'), 'Novo hábito')),
      this.week(all, day, t),
      all.length ? h('div', { class: 'hab-cols' },
        h('div', { class: 'hab-stack' },
          h('section', { class: 'card hab-panel' },
            h('div', { class: 'hab-panel-head' }, h('h2', null, longDate(day, t)), day !== t && this.link('today', 'Voltar para hoje', () => this.goTo(null))),
            visible.length ? h('ul', { class: 'hab-list' }, visible.map((x, i) => this.row(x, day, t, x === shown, i, visible.length)))
              : h('p', { class: 'hab-hint' }, 'Nenhum hábito ativo.')),
          this.archived(all.filter(x => x.archived), shown)),
        shown && this.detail(shown, t))
        : h('section', { class: 'card hab-panel hab-empty' }, h('h2', null, 'Nenhum hábito ainda'), h('p', null, 'Crie o primeiro e marque aqui cada dia em que ele acontecer.')));
  }

  private goTo(day: string | null) { this.date = day === today() ? null : day; this.render(); }
  private select(id: string) { this.selected = id; this.render(); }
  private count(habit: Habit, day: string, next: (n: number, g: number) => number) { void this.store.dispatch(s => setCount(s, habit.id, day, today(), next)); }

  private link(key: string, label: string, onclick: () => void, props = {}) {
    return h('button', { type: 'button', class: 'hab-link', 'data-key': key, onclick, ...props }, label);
  }
  private round(key: string, label: string, glyph: Parameters<typeof icon>[0], disabled: boolean, onclick: () => void) {
    return h('button', { type: 'button', class: 'round', 'data-key': key, 'aria-label': label, title: label, disabled, onclick }, icon(glyph, 15));
  }

  private week(all: Habit[], day: string, t: string) {
    const start = shift(day, -weekday(day)), next = shift(day, 7);
    return h('section', { class: 'card hab-week', 'aria-label': 'Semana' },
      this.round('week-prev', 'Semana anterior', 'chevron-left', false, () => this.goTo(shift(day, -7))),
      h('div', { class: 'hab-days' }, WEEK.map((name, i) => {
        const d = shift(start, i), active = activeOn(all, d), ok = active.filter(x => done(x, d)).length;
        return h('button', {
          type: 'button', class: `hab-day${d === day ? ' is-selected' : ''}`, 'data-key': `day:${i}`, disabled: d > t, 'aria-pressed': String(d === day),
          'aria-label': `${longDate(d, t)}: ${ok} de ${active.length} concluídos`, onclick: () => this.goTo(d)
        }, h('span', null, name), h('b', null, +d.slice(8)), h('i', null, h('em', { style: `width:${active.length ? ok / active.length * 100 : 0}%` })));
      })),
      this.round('week-next', 'Próxima semana', 'chevron-right', shift(start, 7) > t, () => this.goTo(next > t ? t : next)));
  }

  private ring(habit: Habit, day: string) {
    const e = entry(habit, day), ok = e.n >= e.g, length = 2 * Math.PI * 24.5;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 55 55');
    svg.setAttribute('aria-hidden', 'true');
    svg.append(circle('hab-track'));
    if (!ok && e.n) svg.append(circle('hab-arc', `${(e.n / e.g * length).toFixed(2)} ${length.toFixed(2)}`));
    return h('span', { class: `hab-ring${ok ? ' is-done' : ''}`, '--hab-c': habit.color }, svg,
      h('span', { class: 'hab-emoji', 'aria-hidden': 'true' }, habitIcon(habit.emoji)), ok && h('span', { class: 'hab-check' }, icon('check', 10)));
  }

  private row(habit: Habit, day: string, t: string, selected: boolean, index: number, count: number) {
    const e = entry(habit, day), ok = e.n >= e.g, s = stats(habit, t), weekly = times(habit), unit = habit.unit ? ` ${habit.unit}` : '';
    const status = e.g > 1 ? `${e.n} de ${e.g}${unit}` : ok ? 'feito' : 'pendente';
    let amount = e.g > 1 ? status : e.n ? 'Feito' : 'Pendente';
    if (!e.n && !due(habit, day)) amount = weekly ? 'Meta da semana batida' : 'Não programado';
    const parts = [amount];
    if (weekly) parts.push(`${weekCount(habit, day, t)} de ${weekly} na semana`);
    if (s.current) parts.push(weekly ? plural(s.current, 'semana seguida', 'semanas seguidas') : plural(s.current, 'dia seguido', 'dias seguidos'));
    const arrow = (dir: 'up' | 'down', step: number, label: string, off: boolean) => h('button', {
      type: 'button', 'data-key': `${dir}:${habit.id}`, 'aria-label': `${label} ${habit.name}`, title: label, disabled: off || this.readonly,
      onclick: () => void this.store.dispatch(x => moveHabit(x, habit.id, step))
    }, icon(`chevron-${dir}`, 14));
    return h('li', { class: `hab-row${selected ? ' is-selected' : ''}` },
      this.toggle(habit, day),
      h('button', { type: 'button', class: 'hab-row-main', 'data-key': `select:${habit.id}`, 'aria-label': `Ver histórico de ${habit.name}`, onclick: () => this.select(habit.id) },
        h('b', null, habit.name), h('span', null, parts.join(' · '))),
      e.g > 1 && h('div', { class: 'hab-stepper' },
        this.round(`minus:${habit.id}`, `Diminuir ${habit.name}`, 'minus', this.readonly || !e.n, () => this.count(habit, day, n => n - 1)),
        this.round(`plus:${habit.id}`, `Aumentar ${habit.name}`, 'plus', this.readonly || ok, () => this.count(habit, day, n => n + 1))),
      h('div', { class: 'hab-order' }, arrow('up', -1, 'Mover para cima', index === 0), arrow('down', 1, 'Mover para baixo', index === count - 1)));
  }

  private archived(list: Habit[], shown: Habit | undefined) {
    if (!list.length) return null;
    return h('section', { class: 'card hab-panel hab-archived' },
      this.link('archived', `${this.showArchived ? 'Ocultar' : 'Mostrar'} arquivados (${list.length})`, () => { this.showArchived = !this.showArchived; this.render(); },
        { 'aria-expanded': String(this.showArchived) }),
      this.showArchived && h('ul', { class: 'hab-list' }, list.map(x => h('li', { class: `hab-row${x === shown ? ' is-selected' : ''}` },
        h('button', { type: 'button', class: 'hab-row-main', 'data-key': `select:${x.id}`, 'aria-label': `Ver histórico de ${x.name}`, onclick: () => this.select(x.id) },
          h('b', null, x.name), h('span', null, `Arquivado em ${shortDate(x.archived!)}`))))));
  }

  private detail(habit: Habit, t: string) {
    const ym = this.month ?? t.slice(0, 7), s = stats(habit, t), weekly = times(habit), edit = this.readonly;
    const about = [describe(habit)];
    if (weekly) about.push(`${weekCount(habit, t, t)} de ${weekly} nesta semana`);
    if (habit.archived) about.push(`Arquivado em ${shortDate(habit.archived)}`);
    const stat = (value: string | number, label: string) => h('div', { class: 'hab-stat' }, h('b', null, value), h('span', null, label));
    const goMonth = (step: number) => { this.month = moveMonth(ym, step); this.render(); };
    return h('section', { class: 'card hab-panel hab-detail', '--hab-c': habit.color, 'aria-label': `Histórico de ${habit.name}` },
      h('div', { class: 'hab-panel-head' }, h('span', { class: 'hab-emoji', 'aria-hidden': 'true' }, habitIcon(habit.emoji)), h('h2', null, habit.name),
        this.round('edit', 'Editar hábito', 'pencil', edit, () => this.form(habit)),
        this.round('delete', 'Excluir hábito', 'trash-2', edit, () => confirmAction('Excluir hábito',
          `“${habit.name}” e todo o histórico dele serão apagados. Você pode desfazer enquanto esta página estiver aberta.`,
          () => void this.store.dispatch(x => deleteHabit(x, habit.id))))),
      h('p', { class: 'hab-about' }, about.join(' · ')),
      h('div', { class: 'hab-stats' },
        weekly ? stat(s.current, s.current === 1 ? 'semana seguida' : 'semanas seguidas') : stat(s.current, 'sequência atual'),
        stat(s.best, weekly ? 'recorde de semanas' : 'melhor sequência'), stat(`${s.rate}%`, 'últimos 30 dias'), stat(s.total, 'dias no total')),
      h('div', { class: 'hab-panel-head' }, h('h3', null, `${cap(month(ym))} ${ym.slice(0, 4)}`),
        h('div', { class: 'hab-nav' }, this.round('month-prev', 'Mês anterior', 'chevron-left', false, () => goMonth(-1)),
          this.round('month-next', 'Próximo mês', 'chevron-right', ym >= t.slice(0, 7), () => goMonth(1)))),
      h('div', { class: 'hab-calendar' }, WEEK.map(d => h('span', { class: 'hab-dow', 'aria-hidden': 'true' }, d)), monthCells(ym).map(d => {
        if (!d) return h('span');
        const e = entry(habit, d), ok = e.n >= e.g, off = !e.n && !scheduled(habit, d);
        const state = d > t ? 'futuro' : ok ? 'feito' : e.n ? `${e.n} de ${e.g}` : off ? 'não programado' : 'não feito';
        return h('button', {
          type: 'button', class: `hab-cell${ok ? ' is-done' : e.n ? ' is-partial' : off ? ' is-off-day' : ''}${d === t ? ' is-today' : ''}`, 'data-key': `cell:${d}`,
          'aria-pressed': String(ok), 'aria-label': `${longDate(d, t)}: ${state}`, title: `${shortDate(d)} · ${state}`, disabled: d > t || edit,
          onclick: () => this.count(habit, d, mark)
        }, +d.slice(8));
      })),
      h('div', { class: 'hab-actions' }, h('span', { class: 'hab-hint' }, 'Clique em um dia para marcar ou desmarcar.'),
        this.link('archive', habit.archived ? 'Desarquivar' : 'Arquivar', () => { this.selected = habit.id; void this.store.dispatch(x => archiveHabit(x, habit.id, today())); }, { disabled: edit })));
  }

  /** Formulário de criação ou edição. */
  form(habit?: Habit) {
    if (!this.store.online || !this.store.data) return;
    const color = COLORS[this.store.data.habits.length % COLORS.length]![0];
    const v: HabitForm = habit ?? { name: '', emoji: EMOJIS[0]!, color, target: 1, unit: '', schedule: null };
    const days = new Set(v.schedule?.type === 'weekdays' ? v.schedule.days : [1, 2, 3, 4, 5]), type = v.schedule?.type ?? 'daily';
    const input = (props: Parameters<typeof h>[1]) => h('input', { type: 'text', autocomplete: 'off', ...props });
    const picks = (name: string, label: string, className: string, value: string, options: { value: string; label: string; body?: Node | string; color?: string }[]) => {
      const hidden = h('input', { type: 'hidden', name, value });
      const buttons = options.map(o => h('button', {
        type: 'button', 'aria-pressed': String(o.value === value), 'aria-label': o.label, title: o.label, '--hab-c': o.color ?? '',
        onclick: (e: Event) => { hidden.value = o.value; buttons.forEach(b => b.setAttribute('aria-pressed', String(b === e.currentTarget))); }
      }, o.body));
      return h('div', { class: 'hab-field' }, h('span', null, label), h('div', { class: `hab-picks ${className}`, role: 'group', 'aria-label': label }, hidden, buttons));
    };
    const frequency = h('select', { name: 'frequency' }, [['daily', 'Todos os dias'], ['weekdays', 'Dias da semana'], ['weekly', 'Vezes por semana']]
      .map(([value, label]) => h('option', { value, selected: value === type }, label!)));
    const dayField = h('div', { class: 'hab-field' }, h('span', null, 'Dias'), h('div', { class: 'hab-picks hab-pick-days', role: 'group', 'aria-label': 'Dias da semana' },
      FROM_MONDAY.map(d => h('button', {
        type: 'button', 'aria-pressed': String(days.has(d)), 'aria-label': WEEKDAYS[d],
        onclick: (e: Event) => { if (!days.delete(d)) days.add(d); (e.currentTarget as Element).setAttribute('aria-pressed', String(days.has(d))); sync(); }
      }, WEEK[d]))));
    const timesInput = h('input', { name: 'times', type: 'number', min: 1, max: 6, step: 1, required: true, value: times(habit ?? { schedule: null } as Habit) || 3 });
    const timesField = h('label', null, 'Vezes por semana (1 a 6)', timesInput);
    // Mostra só os controles da frequência escolhida; os ocultos ficam fora da validação.
    const sync = () => {
      dayField.hidden = frequency.value !== 'weekdays';
      timesField.hidden = timesInput.disabled = frequency.value !== 'weekly';
      frequency.setCustomValidity(frequency.value === 'weekdays' && !days.size ? 'Escolha pelo menos um dia.' : '');
    };
    frequency.addEventListener('change', sync);
    sync();
    const id = habit?.id ?? uid();
    // Um emoji vindo de importação pode não estar na lista: continua disponível.
    const emojis = EMOJIS.includes(v.emoji) || !v.emoji ? EMOJIS : [v.emoji, ...EMOJIS];
    modal(habit ? 'Editar hábito' : 'Novo hábito', [h('div', { class: 'hab-form' },
      h('label', null, 'Nome', input({ name: 'name', required: true, maxlength: 60, pattern: '.*\\S.*', title: 'Dê um nome ao hábito', placeholder: 'Ex.: Beber água', value: v.name })),
      picks('emoji', 'Ícone', 'hab-pick-emoji', v.emoji, emojis.map(e => ({ value: e, label: `Ícone ${e}`, body: habitIcon(e) }))),
      picks('color', 'Cor', 'hab-pick-color', v.color, COLORS.map(([value, label]) => ({ value, label, color: value }))),
      h('label', null, 'Frequência', frequency), dayField, timesField,
      h('div', { class: 'hab-form-row' },
        h('label', null, 'Meta por dia', h('input', { name: 'target', type: 'number', min: 1, max: 999, step: 1, required: true, value: v.target })),
        h('label', null, 'Unidade (opcional)', input({ name: 'unit', maxlength: 20, placeholder: 'copos, páginas, minutos', value: v.unit }))))],
      data => {
        const schedule: Schedule | null = data.frequency === 'weekdays' ? { type: 'weekdays', days: FROM_MONDAY.filter(d => days.has(d)) }
          : data.frequency === 'weekly' ? { type: 'weekly', times: +data.times! } : null;
        const form: HabitForm = { name: data.name!, emoji: data.emoji!, color: data.color!, target: +data.target!, unit: data.unit!, schedule };
        this.selected = id;
        void this.store.dispatch(s => habit ? editHabit(s, id, today(), form) : createHabit(s, id, today(), form));
      }, habit ? 'Salvar' : 'Criar hábito');
  }
}
