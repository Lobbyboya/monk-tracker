/* Humor. As funções devolvem HTML; todo texto do usuário passa por esc(). db.moods: { dia: { v, note } }, com v de 0 (ótimo) a 100 (péssimo). */
import { confirmAction, db, esc, go, icon, render, save, shift, today } from '../../core/app';
import { longDate as longDateOf, MONTHS, monthCells, monthTitle, moveMonth, plural, shortDate, WEEK } from './format';
import './habits.css';

const MOODS = [['😊', 'Ótimo'], ['🙂', 'Bem'], ['😐', 'Neutro'], ['😕', 'Mal'], ['😣', 'Péssimo']];
// null = acompanha o dia atual, inclusive após a meia-noite.
let moodDate = null, moodMonth = null;
/** Anotações ainda não salvas, por dia. */
const drafts = {};

const moods = () => db.moods;
const longDate = iso => longDateOf(iso, today());
const weekHead = () => WEEK.map(d => `<span class="hab-dow" aria-hidden="true">${d}</span>`).join('');
function monthNav(ym) {
  const last = ym >= today().slice(0, 7);
  return `<div class="hab-nav"><button type="button" class="round" data-mood-act="mood-month" data-hab-step="-1" aria-label="Mês anterior">${icon('chevron-left', 15)}</button>
    <button type="button" class="round" data-mood-act="mood-month" data-hab-step="1" aria-label="Próximo mês"${last ? ' disabled' : ''}>${icon('chevron-right', 15)}</button></div>`;
}

/* ---------- humor: dados ---------- */
const level = v => Math.min(4, Math.floor(v / 20));
const levelValue = i => i * 20 + 10;
const monthMoods = ym => Object.keys(moods()).filter(d => d.startsWith(ym) && d <= today()).sort();
const average = days => days.length ? days.reduce((s, d) => s + moods()[d].v, 0) / days.length : null;

function moodColor(v) {
  const stops = [[0, 25, 255, 110], [52, 255, 214, 10], [80, 255, 141, 34], [100, 255, 38, 82]];
  const i = Math.max(1, stops.findIndex(s => s[0] >= v)), a = stops[i - 1], b = stops[i], k = (v - a[0]) / (b[0] - a[0]);
  return [1, 2, 3].map(j => Math.round(a[j] + (b[j] - a[j]) * k)).join(',');
}

function setMood(iso, v) {
  if (iso > today()) return;
  const old = moods()[iso];
  const note = iso in drafts ? drafts[iso].trim() : old ? old.note : '';
  delete drafts[iso];
  moods()[iso] = { v: Math.max(0, Math.min(100, Math.round(v))), note };
  save();
}

/* ---------- humor: peças ---------- */
function moodBar(iso, fallback) {
  const m = moods()[iso], v = m ? m.v : fallback == null ? 50 : fallback;
  return `<div class="hab-bar${m ? ' is-set' : ''}" role="slider" tabindex="0" data-hab-bar data-hab-date="${iso}" data-hab-value="${Math.round(v)}" aria-label="Humor: ${longDate(iso)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(v)}" aria-valuetext="${m ? MOODS[level(v)][1] : 'Sem registro'}" title="Clique ou arraste para registrar o humor"><span style="--hab-v:${v / 100}"><i>${MOODS[level(v)][0]}</i></span></div>`;
}

function moodCard() {
  const t = today(), days = monthMoods(t.slice(0, 7)), avg = average(days);
  const cells = monthCells(t.slice(0, 7), 5);
  const glow = moodColor(moods()[t] ? moods()[t].v : avg == null ? 50 : avg);
  return `<section class="card hab-mood" style="--hab-glow:${glow}" aria-label="Humor deste mês">
    <header><h2>Este mês</h2><span>${shortDate(t)}</span></header>
    ${moodBar(t, avg)}
    <div class="hab-dots" style="--hab-rows:${cells.length / 7}">${cells.map(d => {
      if (!d || d > t) return '<span class="hab-dot is-off"></span>';
      const m = moods()[d], label = longDate(d) + ': ' + (m ? MOODS[level(m.v)][1] : 'sem registro');
      return `<button type="button" class="hab-dot${d === t ? ' is-today' : ''}" data-mood-act="open-mood" data-hab-date="${d}" aria-label="${label}" title="${label}">${m ? MOODS[level(m.v)][0] : d === t ? +d.slice(8) : ''}</button>`;
    }).join('')}</div>
    <footer><button type="button" data-mood-act="open-mood">Ver tudo</button><span>${plural(days.length, 'dia', 'dias')}</span></footer>
  </section>`;
}

/* ---------- humor: tela ---------- */
function moodPage() {
  const t = today(), sel = moodDate || t, m = moods()[sel], ym = moodMonth || sel.slice(0, 7);
  const days = monthMoods(ym), avg = average(days);
  const note = sel in drafts ? drafts[sel] : m ? m.note : '';
  const counts = MOODS.map((_, i) => days.filter(d => level(moods()[d].v) === i).length), top = Math.max(1, ...counts);

  const cells = monthCells(ym).map(d => {
    if (!d) return '<span></span>';
    const x = moods()[d], label = longDate(d) + ': ' + (x ? MOODS[level(x.v)][1] : 'sem registro');
    return `<button type="button" class="hab-cell hab-mood-cell${x ? ' has-mood' : ''}${d === t ? ' is-today' : ''}${d === sel ? ' is-selected' : ''}" data-mood-act="mood-date" data-hab-date="${d}" aria-label="${label}" title="${label}"${d === sel ? ' aria-current="date"' : ''}${d > t ? ' disabled' : ''}><span>${+d.slice(8)}</span>${x ? `<i>${MOODS[level(x.v)][0]}</i>` : ''}</button>`;
  }).join('');

  return `<div class="hab-page">
    <header class="hab-page-head"><div><h1>Humor</h1><p>${days.length ? `${plural(days.length, 'dia registrado', 'dias registrados')} em ${MONTHS[+ym.slice(5) - 1]} · em média, ${MOODS[level(avg)][1].toLowerCase()}` : `Nenhum registro em ${MONTHS[+ym.slice(5) - 1]}`}</p></div>
      ${sel === t ? '' : '<button type="button" class="hab-link" data-mood-act="mood-date">Voltar para hoje</button>'}</header>
    <div class="hab-cols">
      <div class="hab-stack"><section class="card hab-panel">
        <div class="hab-panel-head"><h2>${longDate(sel)}</h2><div class="hab-nav">
          <button type="button" class="round" data-mood-act="mood-date" data-hab-date="${shift(sel, -1)}" aria-label="Dia anterior">${icon('chevron-left', 15)}</button>
          <button type="button" class="round" data-mood-act="mood-date" data-hab-date="${shift(sel, 1)}" aria-label="Próximo dia"${sel >= t ? ' disabled' : ''}>${icon('chevron-right', 15)}</button></div></div>
        <p class="hab-question">${m ? (sel === t ? 'Você está se sentindo ' : 'Você se sentiu ') + `<b>${MOODS[level(m.v)][1].toLowerCase()}</b>.` : sel === t ? 'Como você está se sentindo?' : 'Como você se sentiu neste dia?'}</p>
        ${moodBar(sel, 50)}
        <div class="hab-faces">${MOODS.map(([e, n], i) => `<button type="button" data-mood-act="mood-level" data-hab-value="${levelValue(i)}" data-hab-date="${sel}" aria-pressed="${!!m && level(m.v) === i}"><i aria-hidden="true">${e}</i>${n}</button>`).join('')}</div>
        <label class="hab-note">Anotação<textarea rows="3" maxlength="1000" data-hab-note data-hab-date="${sel}" placeholder="O que influenciou seu dia?">${esc(note)}</textarea></label>
        <div class="hab-actions">${m ? `<button type="button" class="hab-link is-danger" data-mood-act="mood-delete" data-hab-date="${sel}">Excluir registro</button>` : '<span class="hab-hint">Escolha um humor para salvar o dia.</span>'}
          <button type="button" class="primary" data-mood-act="mood-note" data-hab-date="${sel}"${m ? '' : ' disabled'}>Salvar anotação</button></div>
      </section></div>
      <div class="hab-stack"><section class="card hab-panel">
        <div class="hab-panel-head"><h2>${monthTitle(ym)}</h2>${monthNav(ym)}</div>
        <div class="hab-calendar">${weekHead()}${cells}</div>
        <div class="hab-dist">${MOODS.map(([e, n], i) => `<div><i aria-hidden="true">${e}</i><span>${n}</span><em><u style="width:${counts[i] / top * 100}%;background:rgb(${moodColor(levelValue(i))})"></u></em><b>${counts[i]}</b></div>`).join('')}</div>
      </section></div>
    </div>
    ${days.length ? `<section class="card hab-panel"><div class="hab-panel-head"><h2>Registros de ${MONTHS[+ym.slice(5) - 1]}</h2></div><ul class="hab-list">${days.slice().reverse().map(d => {
      const x = moods()[d];
      return `<li class="hab-row"><button type="button" class="hab-row-main hab-log" data-mood-act="mood-date" data-hab-date="${d}" aria-label="Editar registro: ${longDate(d)}"><i aria-hidden="true">${MOODS[level(x.v)][0]}</i><span class="hab-log-text"><b>${MOODS[level(x.v)][1]}</b><span>${x.note ? esc(x.note) : 'Sem anotação'}</span></span><time>${longDate(d)}</time></button></li>`;
    }).join('')}</ul></section>` : ''}
  </div>`;
}

/* ---------- eventos ---------- */
const actions = {
  'open-mood'(d) { moodDate = d.habDate || null; moodMonth = null; go('mood'); },
  'mood-date'(d) { moodDate = d.habDate && d.habDate !== today() ? d.habDate : null; moodMonth = null; render(); },
  'mood-month'(d) { moodMonth = moveMonth(moodMonth || (moodDate || today()).slice(0, 7), +d.habStep); render(); },
  'mood-level'(d) { setMood(d.habDate, +d.habValue); },
  'mood-note'(d) { const m = moods()[d.habDate]; if (m) setMood(d.habDate, m.v); },
  'mood-delete'(d) {
    confirmAction('Excluir registro', 'O humor e a anotação deste dia serão apagados.', () => {
      delete moods()[d.habDate];
      delete drafts[d.habDate];
      save();
    });
  }
};
document.addEventListener('click', ev => {
  const el = ev.target.closest?.('[data-mood-act]');
  if (el && !el.disabled) actions[el.dataset.moodAct]?.(el.dataset);
});
document.addEventListener('input', ev => {
  if (ev.target.matches?.('[data-hab-note]')) drafts[ev.target.dataset.habDate] = ev.target.value;
});

let drag = null;
function moveBar(x) {
  const r = drag.el.getBoundingClientRect();
  drag.v = Math.max(0, Math.min(100, (x - r.left) / r.width * 100));
  drag.el.classList.add('is-set');
  drag.el.firstElementChild.style.setProperty('--hab-v', drag.v / 100);
  drag.el.querySelector('i').textContent = MOODS[level(drag.v)][0];
}
document.addEventListener('pointerdown', ev => {
  const el = ev.button === 0 && ev.target.closest && ev.target.closest('[data-hab-bar]');
  if (!el) return;
  drag = { el, id: ev.pointerId, date: el.dataset.habDate, v: 0 };
  moveBar(ev.clientX);
});
document.addEventListener('pointermove', ev => { if (drag && ev.pointerId === drag.id) moveBar(ev.clientX); });
document.addEventListener('pointerup', ev => {
  if (!drag || ev.pointerId !== drag.id) return;
  const { date, v } = drag;
  drag = null;
  setMood(date, v);
});
document.addEventListener('pointercancel', ev => { if (drag && ev.pointerId === drag.id) { drag = null; render(); } });

document.addEventListener('keydown', ev => {
  const el = ev.target.closest && ev.target.closest('[data-hab-bar]');
  if (!el) return;
  const v = +el.dataset.habValue;
  const next = { ArrowLeft: v - 5, ArrowDown: v - 5, ArrowRight: v + 5, ArrowUp: v + 5, Home: 0, End: 100, Enter: v, ' ': v }[ev.key];
  if (next === undefined) return;
  ev.preventDefault();
  setMood(el.dataset.habDate, next);
});

/** O dedo está na barra: redesenhar agora perderia o gesto. */
export const dragging = () => drag !== null;
export function clearDrafts() { for (const day of Object.keys(drafts)) delete drafts[day]; }
export function seed() {
  const t = today();
  return {
    [shift(t, -4)]: { v: 36, note: '' }, [shift(t, -3)]: { v: 14, note: 'Dia leve, encontrei os amigos.' },
    [shift(t, -2)]: { v: 34, note: '' }, [shift(t, -1)]: { v: 34, note: 'Dormi bem e rendi no trabalho.' }
  };
}
export const Mood = { card: moodCard, page: moodPage };
