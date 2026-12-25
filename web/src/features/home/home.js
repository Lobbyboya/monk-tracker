/* Painel inicial. As funções devolvem HTML; todo texto do usuário passa por esc(). */
import { db, esc, habits, icon, isDemo, today } from '../../core/app';
import { fromHtml } from '../../ui/dom';
import { sampleAvatar } from '../../ui/icons';
import { Activity } from '../activity/activity';
import { Finance } from '../finance/finance';
import { Focus } from '../focus/focus';
import { Mood } from '../habits/mood';
import { Planner } from '../planner/planner';
import { startCard } from './start';

const quick = [
  ['task','Tarefa','list-checks','#396ee6'],['event','Evento','calendar-plus','#9139dc'],
  ['expense','Gasto','wallet','#dc3357'],['journal','Diário','feather','#de840a']
];
function summary() {
  const date=new Date(), hour=date.getHours(), stats=db.wellness[today()];
  const week=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
  const month=date.toLocaleDateString('pt-BR',{month:'long'});
  const greeting=hour<12?'Bom dia':hour<18?'Boa tarde':'Boa noite';
  const {tasks,events}=Planner.counts(), pending=habits.remaining();
  const count=(page,svg,n,word,many)=>`<button data-go="${page}">${icon(svg,16)} ${n} ${n===1?word:many}</button>`;
  const shortSteps=stats ? stats.steps>=1000 ? (stats.steps/1000).toLocaleString('pt-BR',{maximumFractionDigits:1})+'k':stats.steps:'–';
  const hours=stats?stats.sleep.toLocaleString('pt-BR'):'–';
  return `<section class="card summary">
    <div class="day"><h1>${week[date.getDay()]}</h1><button data-go="agenda">${month[0].toUpperCase()+month.slice(1)} ${date.getDate()}<span>${date.getFullYear()}</span></button></div>
    <p class="greeting">${greeting}, <button data-go="settings"><span class="avatar">${isDemo?sampleAvatar:esc(db.name[0])}</span>${esc(db.name)}.</button> Você tem
    <span class="nowrap">${count('agenda','calendar-days',events,'reunião','reuniões')},</span> ${count('tasks','square-check-big',tasks,'tarefa','tarefas')} e ${count('habits','habit',pending,'hábito','hábitos')} hoje. ${events?'Veja sua <button data-go="agenda">agenda</button>.':'Você está <b>com o dia livre</b> hoje.'}</p>
    <div class="summary-footer">
      <button data-do="wellness">${icon('walk',13)} ${shortSteps} passos</button>
      <button data-do="wellness">${icon('moon-star',13)} ${hours} horas</button>
      <button data-go="settings" title="Ajustes" aria-label="Ajustes">${icon('sliders-horizontal',13)}</button>
    </div>
  </section>`;
}
function quickActions() {
  const shortcuts=quick.map(([key,title,symbol,color])=>`<button class="card" data-do="${key}" style="--ink:${color}">${icon(symbol,14)}${title}</button>`).join('');
  return `<div class="quick">${shortcuts}</div>`;
}

const HABITS = '<div data-slot="habits"></div>';
const overview = mood => `${startCard()}<div class="overview">${summary()}<div class="actions">${HABITS}${quickActions()}</div>${mood ? Mood.card() : ''}</div>`;
const layouts = {
  full: () => `${overview(true)}<div class="dashboard"><aside>${Finance.card()}${Focus.mediaCard()}</aside>
    <div class="wide">${Planner.tasksCard()}<div class="pair">${Focus.goalsCard()}${Planner.agendaCard()}</div></div></div>${Activity.section()}`,
  focus: () => `${overview(false)}<div class="day-grid">${Planner.tasksCard()}${Planner.agendaCard()}</div>${Activity.section()}`
};
export function home() {
  const page = fromHtml(layouts[db.homeLayout === 'focus' ? 'focus' : 'full']());
  page.querySelector('[data-slot=habits]').replaceWith(habits.card());
  return page;
}
