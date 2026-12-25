/* Primeiros passos: pede as informações da própria pessoa, uma de cada vez. */
import { closeModal, db, esc, go, habits, icon, isDemo, notice, render, today } from '../../core/app';
import { afterModal, modalOpen } from '../../ui/dom';
import { wellnessForm } from '../areas/areas';
import { Finance } from '../finance/finance';
import { Focus } from '../focus/focus';
import { Planner } from '../planner/planner';

const HIDDEN = 'monk:start-hidden';
const steps = [
  { label: 'Hábito', question: 'Qual hábito você quer manter?', done: () => db.habits.length > 0, ask: () => habits.form() },
  { label: 'Tarefa', question: 'O que você precisa fazer hoje ou nos próximos dias?', done: () => db.tasks.length > 0, ask: () => Planner.addTask() },
  { label: 'Orçamento', question: 'Quanto você quer gastar, no máximo, por mês?', done: () => db.financeBudget > 0, ask: () => Finance.budget() },
  { label: 'Meta', question: 'Qual objetivo você quer alcançar, e até quando?', done: () => db.goals.length > 0, ask: () => Focus.addGoal() },
  { label: 'Livro', question: 'Qual livro você está lendo? Séries e filmes ficam em Entretenimento.', done: () => db.media.length > 0, ask: () => Focus.addMedia('book') },
  { label: 'Passos e sono', question: 'Quantos passos você deu e quantas horas dormiu?', done: () => Object.keys(db.wellness).length > 0, ask: () => wellnessForm(today()) }
];

export function startCard() {
  if (isDemo || localStorage.getItem(HIDDEN) || steps.every(s => s.done())) return '';
  const done = steps.filter(s => s.done()).length;
  return `<section class="card start" aria-label="Primeiros passos">
    <div class="start-text"><h2>Vamos montar o seu painel, ${esc(db.name)}</h2><p>São ${steps.length} perguntas rápidas sobre você. Pule o que não quiser responder.</p></div>
    <div class="start-steps">${steps.map((s, i) => `<button type="button" data-start-step="${i}" class="${s.done() ? 'is-done' : ''}">${icon(s.done() ? 'check' : 'plus', 12)}${s.label}</button>`).join('')}</div>
    <div class="start-actions"><button type="button" class="hab-link" data-start-hide>Ocultar</button>
      <button type="button" class="primary" data-start-all>${done ? 'Continuar' : 'Começar'}</button></div>
  </section>`;
}

/** Abre a pergunta; no modo guiado, segue para a próxima que faltar. */
function ask(index, guided) {
  const step = steps[index], dialog = document.querySelector('dialog');
  step.ask();
  if (!modalOpen()) return;
  const hint = document.createElement('p');
  hint.className = 'start-question';
  hint.textContent = guided ? `${index + 1} de ${steps.length} · ${step.question}` : step.question;
  dialog.querySelector('.fields').prepend(hint);
  if (!guided) return;
  let skipped = false;
  const skip = document.createElement('button');
  Object.assign(skip, { type: 'button', className: 'secondary', textContent: 'Pular', onclick: () => { skipped = true; closeModal(); } });
  dialog.querySelector('.form-actions button').replaceWith(skip);
  // Um valor inválido reabre o mesmo formulário: o aviso só vem quando ele terminar.
  afterModal(() => {
    if (!skipped && !step.done()) return;
    const following = steps.findIndex((s, i) => i > index && !s.done());
    if (following >= 0) return ask(following, true);
    go('home');
    notice('Pronto! O painel está com as suas informações.');
  });
}

document.addEventListener('click', ({ target }) => {
  const button = target.closest('button');
  if (!button || !db) return;
  if (button.dataset.startStep !== undefined) {
    const step = steps[+button.dataset.startStep];
    if (step.done()) notice(`${step.label}: já respondido.`);
    else ask(+button.dataset.startStep, false);
  }
  if ('startAll' in button.dataset) ask(steps.findIndex(s => !s.done()), true);
  if ('startHide' in button.dataset) { localStorage.setItem(HIDDEN, '1'); render(); }
});
