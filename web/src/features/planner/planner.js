/* Tarefas e agenda. As funções devolvem HTML; todo texto do usuário passa por esc(). */
import { closeModal, confirmAction, db, esc, go, icon, modal, notice, render, save, shift, today, uid } from '../../core/app';
import { nextRepeatDate } from '../../core/dates';
import './planner.css';

const priorities = ['Alta', 'Média', 'Baixa'];
const repeats = {
  '': 'Não repete',
  daily: 'Diária',
  weekdays: 'Dias úteis (seg–sex)',
  weekly: 'Semanal',
  monthly: 'Mensal'
};
const colors = { blue: 'Azul', purple: 'Roxo', green: 'Verde', orange: 'Laranja', pink: 'Rosa' };
const week = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
let allTasks = false;
let selectedDay = null;
let timeline = true;

function seed() {
  const day = today();
  const task = (offset, priority, title) => ({
    id: uid(), title, date: shift(day, offset), priority, done: false
  });
  const event = (offset, start, end, title, color) => ({
    id: uid(), title, date: shift(day, offset), start, end, color
  });
  return {
    tasks: [
      task(-3, 'Alta', 'Revisar esboço do estudo de caso editorial'),
      task(-2, 'Alta', 'Enviar artigo de revisão para orientadora'),
      task(-1, 'Média', 'Separar receitas e lista de feira da semana'),
      task(0, 'Média', 'Preparar plano de rodagem leve de 6 km'),
      task(0, 'Baixa', 'Escolher luminária de leitura'),
      task(1, 'Média', 'Organizar as anotações do curso')
    ],
    events: [
      event(-1, '08:00', '09:00', 'Caminhada', 'blue'),
      event(-1, '14:00', '15:00', 'Estudo de caso', 'purple'),
      event(-1, '18:00', '18:30', 'Feira', 'green'),
      event(1, '09:00', '10:00', 'Revisão do projeto', 'orange'),
      event(3, '16:00', '17:00', 'Clube do livro', 'pink')
    ]
  };
}

function counts() {
  const day = today();
  return {
    tasks: db.tasks.filter(t => !t.done && t.date <= day).length,
    events: eventsOn(day).length
  };
}

function eventsOn(day) {
  return db.events.filter(e => e.date === day).sort((a, b) => a.start.localeCompare(b.start));
}

const localDate = iso => new Date(iso + 'T12:00:00');
const fullDate = iso => localDate(iso).toLocaleDateString('pt-BR', { dateStyle: 'full' });
const shortDate = iso => iso.split('-').reverse().join('/');
const qty = (n, name) => n + ' ' + name + (n === 1 ? '' : 's');
const validRepeat = value => value && Object.hasOwn(repeats, value) ? value : '';
const button = (action, label, name, size = 13, cls = 'round') =>
  `<button class="${cls}" data-plan-action="${action}" aria-label="${label}" title="${label}">${icon(name, size)}</button>`;
const segmented = (action, label, first, second, useFirst) =>
  `<div class="pl-segment" role="group" aria-label="${label}">
    <button data-plan-action="${action}-first" aria-pressed="${useFirst}">${first}</button>
    <button data-plan-action="${action}-second" aria-pressed="${!useFirst}">${second}</button>
  </div>`;

function moveOverdue() {
  const day = today();
  const overdue = db.tasks.filter(t => !t.done && t.date < day);
  if (!overdue.length) return;
  const msg = overdue.length === 1
    ? '1 tarefa atrasada será movida para hoje.'
    : `${overdue.length} tarefas atrasadas serão movidas para hoje.`;
  confirmAction('Mover atrasadas para hoje?', msg, () => {
    const target = today();
    const late = db.tasks.filter(t => !t.done && t.date < target);
    if (!late.length) return;
    for (const task of late) task.date = target;
    save();
    notice(late.length === 1 ? '1 tarefa movida para hoje' : `${late.length} tarefas movidas para hoje`);
  });
}

function taskRow(task, compact) {
  const { id, title, priority, date, done } = task;
  const repeat = validRepeat(task.repeat);
  const repeatLabel = repeat ? repeats[repeat] : '';
  const late = !done && date < today();
  const due = date === today() ? 'Hoje' : late && compact ? 'Atrasada' : shortDate(date);
  const label = done ? 'Reabrir' : 'Concluir';
  const repeatTag = repeat
    ? `<span class="pl-repeat" role="img" aria-label="Repetição: ${esc(repeatLabel)}" title="Repetição: ${esc(repeatLabel)}">${icon('repeat', compact ? 11 : 12)}</span>`
    : '';
  return `<div class="pl-row${done ? ' pl-done' : ''}">
    <button class="pl-check" data-plan-toggle="${esc(id)}" aria-label="${label} ${esc(title)}" title="${label}">
      ${done ? icon('check', 14) : ''}
    </button>
    <button class="pl-edit-task" data-plan-task="${esc(id)}" title="Editar · ${esc(title)} · ${shortDate(date)}${repeatLabel ? ' · ' + repeatLabel : ''}">
      <span class="pl-priority pl-level-${priorities.indexOf(priority)}">${icon('flag', 10)}${esc(priority)}</span>
      <span class="pl-title">${esc(title)}</span>
      <span class="pl-meta">${!compact && task.list ? `<span class="pl-listname">${esc(task.list)}</span>` : ''}${repeatTag}<span class="pl-due${late ? ' pl-late' : ''}">${due}</span></span>
    </button>
  </div>`;
}

function tasksView(compact) {
  const day = today();
  const tasks = db.tasks.filter(t => allTasks || t.date <= day)
    .sort((a, b) => a.date.localeCompare(b.date) || priorities.indexOf(a.priority) - priorities.indexOf(b.priority));
  const pending = tasks.filter(t => !t.done);
  const overdue = db.tasks.filter(t => !t.done && t.date < day);
  const done = tasks.filter(t => t.done);
  const tabs = segmented('tasks', 'Filtrar tarefas', 'Hoje', 'Todas', !allTasks);
  const rows = pending.map(t => taskRow(t, compact)).join('') ||
    `<div class="pl-empty">${icon('check', 20)} Sem tarefas pendentes${allTasks ? '' : ' para hoje'}.</div>`;
  if (compact) {
    return `<section class="card pl pl-task-card" aria-label="Tarefas">
      <div class="pl-task-intro">
        <div class="pl-actions">
          ${button('tasks', 'Ver tarefas', 'list', 19, 'pl-list-icon')}
          ${button('add-task', 'Nova tarefa', 'plus')}
          ${button('tasks', 'Abrir tarefas', 'arrow-up-right')}
        </div>
        <button class="pl-total" data-plan-action="tasks"><strong>${pending.length}</strong>Tarefas</button>
        ${tabs}
      </div>
      <div class="pl-preview-rows">${rows}</div>
    </section>`;
  }
  return `<section class="card pl pl-page">
    <div class="pl-head">
      <div><h2>Tarefas</h2><p>${qty(pending.length, 'tarefa')} pendente${pending.length === 1 ? '' : 's'}${allTasks ? '' : ' até hoje'}</p></div>
      <div class="connect-group"><button class="secondary" data-do="import-ticktick">Importar do TickTick</button>
      <button class="primary" data-plan-action="add-task">${icon('plus')} Nova tarefa</button></div>
    </div>
    <div class="pl-tasks-bar">
      ${tabs}
      ${overdue.length ? `<button class="secondary pl-move-overdue" data-plan-action="move-overdue">${icon('calendar-check', 14)} Mover atrasadas para hoje (${overdue.length})</button>` : ''}
    </div>
    <div class="pl-rows">${rows}</div>
    ${done.length ? `<h3>Concluídas · ${done.length}</h3>${done.map(t => taskRow(t, false)).join('')}` : ''}
  </section>`;
}

function weekView(day) {
  const start = shift(day, -localDate(day).getDay());
  return `<div class="pl-week">${week.map((name, i) => {
    const date = shift(start, i);
    const obj = localDate(date);
    const events = eventsOn(date);
    return `<button data-plan-day="${date}" aria-pressed="${day === date}"
        aria-label="${fullDate(date)}, ${qty(events.length, 'bloco')}" title="${fullDate(date)}">
      <span>${months[obj.getMonth()]}</span>
      <b>${obj.getDate()}</b>
      <span>${name}</span>
      <span class="pl-dots">${events.slice(0, 3).map(e => `<i class="pl-color-${esc(e.color)}"></i>`).join('')}</span>
    </button>`;
  }).join('')}</div>`;
}

function agendaView(compact) {
  const day = selectedDay || today();
  const events = eventsOn(day);
  const nav = `<div class="pl-week-nav">
    ${day !== today() ? '<button data-plan-action="today">Hoje</button>' : ''}
    ${button('prev', 'Semana anterior', 'chevron-left')}
    ${button('next', 'Próxima semana', 'chevron-right')}
  </div>`;
  const mode = segmented('layout', 'Visualização',
    icon('clock', 12) + '<span class="pl-sr">Horários</span>',
    icon('list', 12) + '<span class="pl-sr">Lista</span>', timeline);
  const heading = compact
    ? `<b>${day === today() ? 'Hoje' : shortDate(day).slice(0, 5)}</b>`
    : `<b>${fullDate(day)}</b>`;
  return `<section class="card pl ${compact ? 'pl-agenda-card' : 'pl-page pl-agenda-page'}" aria-label="Agenda">
    ${compact ? nav : `<div class="pl-head">
      <h2>Agenda</h2>
      <input aria-label="Ir para a data" data-plan-jump type="date" min="0001-01-01" max="9999-12-31" value="${day}">
      ${nav}
    </div>`}
    ${weekView(day)}
    <div class="pl-agenda-tools">
      <div>${heading}<p>${qty(events.length, 'bloco')}</p></div>
      ${mode}
      <button data-plan-action="add-event" class="${compact ? 'pl-add-block' : 'primary'}">${icon('plus', compact ? 11 : 16)} Bloco</button>
      ${compact ? `<button data-plan-action="agenda">Agenda ${icon('arrow-right', 12)}</button>` : ''}
    </div>
    <div class="pl-blocks${timeline ? ' pl-timeline' : ''}">
      ${events.map(e => `<button class="pl-event pl-color-${esc(e.color)}" data-plan-event="${esc(e.id)}" title="Editar · ${esc(e.title)}">
        <span class="pl-time">${esc(e.start)}${timeline ? ' – ' + esc(e.end) : ''}</span>
        <span class="pl-title">${esc(e.title)}</span>${icon('pencil', 13)}
      </button>`).join('') || `<div class="pl-empty">Dia livre</div>`}
    </div>
  </section>`;
}

function options(entries, selected) {
  return Object.entries(entries).map(([value, label]) =>
    `<option value="${value}"${value === selected ? ' selected' : ''}>${label}</option>`).join('');
}

function editItem(kind, item) {
  const task = kind === 'tasks';
  const noun = task ? 'tarefa' : 'evento';
  const title = item ? 'Editar ' + noun : task ? 'Nova tarefa' : 'Novo evento';
  const date = item?.date || (task ? today() : selectedDay || today());
  const before = { date: item?.date, repeat: validRepeat(item?.repeat) };
  modal(title, `
    <label>Título<input name="title" required pattern=".*\\S.*" maxlength="160" value="${esc(item?.title || '')}" autofocus></label>
    <label>Data<input name="date" type="date" required min="0001-01-01" max="9999-12-31" value="${date}"></label>
    ${task ? `<label>Prioridade<select name="priority">
      ${options(Object.fromEntries(priorities.map(p => [p,p])), item?.priority || 'Média')}
    </select></label>
    <label>Repetir<select name="repeat">
      ${options(repeats, validRepeat(item?.repeat))}
    </select></label>` : `
      <div class="pl-times">
        <label>Início<input data-plan-start name="start" type="time" required max="23:58" value="${item?.start || '09:00'}"></label>
        <label>Fim<input data-plan-end name="end" type="time" required value="${item?.end || '10:00'}"></label>
      </div>
      <label>Cor<select name="color">${options(colors, item?.color || 'blue')}</select></label>`}
    ${task && (item?.notes || item?.time) ? `<div class="pl-notes">${esc([item.time && 'Horário: ' + item.time, item.notes].filter(Boolean).join('\n\n'))}</div>` : ''}
    ${item ? `<button type="button" class="pl-remove" data-plan-remove="${kind}" data-plan-id="${esc(item.id)}">
      ${icon('trash-2', 15)} Excluir ${noun}</button>` : ''}`, values => {
      const record = item || { id: uid() };
      record.title = values.title.trim();
      record.date = values.date;
      if (task) {
        record.priority = values.priority;
        record.done = item?.done || false;
        const repeat = validRepeat(values.repeat);
        if (repeat) record.repeat = repeat;
        else delete record.repeat;
        // Editar a data ou a regra recomeça a série a partir do novo dia.
        if (before.date !== record.date || before.repeat !== repeat) delete record.repeatDay;
        if (record.date > today()) allTasks = true;
      } else {
        record.start = values.start;
        record.end = values.end;
        record.color = values.color;
        selectedDay = record.date;
      }
      if (!item) db[kind].push(record);
      save();
    });
}

document.addEventListener('input', ({target}) => {
  if (!target.matches('[data-plan-start], [data-plan-end]')) return;
  const { start, end } = target.form.elements;
  end.setCustomValidity(start.value && end.value && end.value <= start.value ?
    'O horário de fim deve ser depois do início.' : '');
});

document.addEventListener('change', ({target}) => {
  if (target.matches('[data-plan-jump]') && target.value && target.validity.valid) {
    selectedDay = target.value;
    render();
  }
});

const actions = {
  tasks: () => go('tasks'),
  agenda: () => go('agenda'),
  'add-task': () => editItem('tasks'),
  'add-event': () => editItem('events'),
  'move-overdue': moveOverdue,
  'tasks-first': () => { allTasks = false; render(); },
  'tasks-second': () => { allTasks = true; render(); },
  'layout-first': () => { timeline = true; render(); },
  'layout-second': () => { timeline = false; render(); },
  today: () => { selectedDay = null; render(); },
  prev: () => moveWeek(-7),
  next: () => moveWeek(7)
};

function moveWeek(offset) {
  const day = shift(selectedDay || today(), offset);
  if (day < '0001-01-01' || day > '9999-12-31') return;
  selectedDay = day;
  render();
}

document.addEventListener('click', ({target}) => {
  const data = target.closest('button')?.dataset;
  if (!data) return;
  if (data.planAction) actions[data.planAction]();
  if (data.planDay) {
    selectedDay = data.planDay;
    render();
  }
  if (data.planToggle) {
    const task = db.tasks.find(t => t.id === data.planToggle);
    if (!task) return;
    task.done = !task.done;
    let spawned = null;
    const repeat = validRepeat(task.repeat);
    if (task.done && repeat && !task.nextId) {
      const anchor = repeat === 'monthly' ? task.repeatDay || +task.date.slice(8) : undefined;
      const nextDate = nextRepeatDate(task.date, repeat, today(), anchor);
      if (nextDate) {
        spawned = {
          id: uid(),
          title: task.title,
          date: nextDate,
          priority: task.priority,
          repeat,
          done: false
        };
        if (anchor) spawned.repeatDay = anchor;
        task.nextId = spawned.id;
        db.tasks.push(spawned);
      }
    }
    save();
    if (spawned) {
      notice(`Próxima ocorrência criada para ${spawned.date === today() ? 'hoje' : shortDate(spawned.date)}`);
    }
  }
  if (data.planTask) editItem('tasks', db.tasks.find(t => t.id === data.planTask));
  if (data.planEvent) editItem('events', db.events.find(e => e.id === data.planEvent));
  if (data.planRemove) {
    const kind = data.planRemove;
    const item = db[kind].find(i => i.id === data.planId);
    closeModal();
    confirmAction(kind === 'tasks' ? 'Excluir tarefa?' : 'Excluir evento?', 'Você pode desfazer enquanto esta página estiver aberta.', () => {
      db[kind] = db[kind].filter(i => i !== item);
      save();
    });
  }
});

export const Planner = {
  seed, counts,
  tasksCard: () => tasksView(true), tasksPage: () => tasksView(false),
  agendaCard: () => agendaView(true), agendaPage: () => agendaView(false),
  showAll: () => { allTasks = true; go('tasks'); },
  addTask: actions['add-task'], addEvent: actions['add-event']
};
