/* Ritmo: hábitos e humor. Script clássico; depende dos globais de app.js.
   db.habits: [{ id, name, emoji, color, target, unit, created, log: { iso: { n, g } } }]
              n = quantidade feita no dia, g = meta vigente naquele dia
   db.moods:  { iso: { v, note } }, com v de 0 (ótimo) a 100 (péssimo) */
(function () {
  'use strict';

  const EMOJIS = ['💧', '📚', '💻', '🏃‍♀️', '🍵', '🧘‍♀️', '📝', '💪', '🚶', '🚴', '🏊', '😴', '🥗', '🍎', '💊', '🦷', '🧴', '🧹', '🌱', '🐶', '🎸', '🎨', '🗣️', '🧠', '🙏', '💰', '📵', '☀️'];
  const COLORS = [['#5fb883', 'Verde'], ['#9685eb', 'Lilás'], ['#69bfc5', 'Ciano'], ['#f490b1', 'Rosa'], ['#ee8848', 'Laranja'], ['#dcaa2f', 'Dourado'], ['#2fae9b', 'Turquesa'], ['#2f7cf6', 'Azul'], ['#e0525f', 'Vermelho']];
  const MOODS = [['😊', 'Ótimo'], ['🙂', 'Bem'], ['😐', 'Neutro'], ['😕', 'Mal'], ['😣', 'Péssimo']];
  const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const WEEK = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

  // Estado de tela. null = acompanha o dia atual, inclusive após a meia-noite.
  let habitDate = null, habitMonth = null, habitId = null;
  let moodDate = null, moodMonth = null;
  const drafts = {};

  /* ---------- utilidades ---------- */
  const habits = () => db.habits || (db.habits = []);
  const moods = () => db.moods || (db.moods = {});
  const find = id => habits().find(h => h.id === id);
  const parse = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
  const pad = n => String(n).padStart(2, '0');
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  const cap = s => s[0].toUpperCase() + s.slice(1);
  const shortDate = iso => +iso.slice(8) + ' ' + MONTHS[+iso.slice(5, 7) - 1].slice(0, 3);
  const longDate = iso => iso === today() ? 'Hoje' : iso === shift(today(), -1) ? 'Ontem'
    : cap(WEEK[parse(iso).getDay()]) + ', ' + +iso.slice(8) + ' de ' + MONTHS[+iso.slice(5, 7) - 1];
  const monthTitle = ym => cap(MONTHS[+ym.slice(5) - 1]) + ' ' + ym.slice(0, 4);
  const moveMonth = (ym, d) => { const x = new Date(+ym.slice(0, 4), +ym.slice(5) - 1 + d, 1); return x.getFullYear() + '-' + pad(x.getMonth() + 1); };

  /** Células do mês, começando no domingo; null para posições fora do mês. */
  function monthCells(ym, minRows) {
    const y = +ym.slice(0, 4), m = +ym.slice(5);
    const lead = new Date(y, m - 1, 1).getDay(), days = new Date(y, m, 0).getDate();
    const total = Math.max(minRows || 0, Math.ceil((lead + days) / 7)) * 7;
    return Array.from({ length: total }, (_, i) => i < lead || i >= lead + days ? null : ym + '-' + pad(i - lead + 1));
  }

  /* ---------- hábitos: dados ---------- */
  const entry = (h, iso) => (h.log && h.log[iso]) || { n: 0, g: h.target };
  const done = (h, iso) => { const e = entry(h, iso); return e.n >= e.g; };
  const activeOn = iso => habits().filter(h => h.created <= iso);

  function setCount(h, iso, n) {
    if (iso > today()) return;
    const g = entry(h, iso).g;
    n = Math.max(0, Math.min(g, n));
    h.log = h.log || {};
    if (n) h.log[iso] = { n, g }; else delete h.log[iso];
    if (n && iso < h.created) h.created = iso;
    save();
  }

  function stats(h) {
    const t = today();
    const list = Object.keys(h.log || {}).filter(d => d <= t && done(h, d)).sort();
    let best = 0, run = 0, prev = null;
    list.forEach(d => { run = prev && shift(prev, 1) === d ? run + 1 : 1; best = Math.max(best, run); prev = d; });
    // O dia de hoje ainda em aberto não quebra a sequência.
    const current = prev === t || prev === shift(t, -1) ? run : 0;
    let span = 0, hit = 0;
    for (let i = 0; i < 30; i++) {
      const d = shift(t, -i);
      if (d < h.created) break;
      span++;
      if (done(h, d)) hit++;
    }
    return { best, current, rate: span ? Math.round(hit / span * 100) : 0, total: list.length };
  }

  /* ---------- hábitos: peças ---------- */
  function ring(h, iso) {
    const e = entry(h, iso), ok = e.n >= e.g, len = 2 * Math.PI * 24.5;
    const part = ok ? 0 : e.n / e.g * len;
    return `<span class="hab-ring${ok ? ' is-done' : ''}" style="--hab-c:${esc(h.color)}">
      <svg viewBox="0 0 55 55" aria-hidden="true"><circle class="hab-track" cx="27.5" cy="27.5" r="24.5"/>${part ? `<circle class="hab-arc" cx="27.5" cy="27.5" r="24.5" stroke-dasharray="${part.toFixed(2)} ${len.toFixed(2)}"/>` : ''}</svg>
      <span class="hab-emoji" aria-hidden="true">${habitIcon(h.emoji)}</span>
      ${ok ? `<span class="hab-check">${icon('check', 10)}</span>` : ''}</span>`;
  }

  function toggleButton(h, iso) {
    const e = entry(h, iso), ok = e.n >= e.g;
    const status = e.g > 1 ? `${e.n} de ${e.g}${h.unit ? ' ' + h.unit : ''}` : ok ? 'feito' : 'pendente';
    return `<button type="button" class="hab-toggle" data-hab-act="toggle" data-hab-id="${esc(h.id)}" data-hab-date="${iso}" aria-pressed="${ok}" aria-label="${esc(h.name)}: ${esc(status)}" title="${esc(h.name)} · ${esc(status)}">${ring(h, iso)}</button>`;
  }

  function card() {
    const t = today(), all = habits(), extra = all.length - 7;
    return `<section class="card hab-card" aria-label="Hábitos de hoje">
      <header class="hab-card-head"><h2>Hábitos</h2><span>${all.filter(h => done(h, t)).length}/${all.length} hoje</span>
        <button type="button" data-hab-act="open-habits">${extra > 0 ? `Ver mais ${extra}` : 'Ver tudo'}<i aria-hidden="true">→</i></button></header>
      <div class="hab-card-grid">${all.slice(0, 7).map(h => toggleButton(h, t)).join('')}
        <button type="button" class="hab-new" data-hab-act="new" aria-label="Novo hábito" title="Novo hábito">${icon('plus', 16)}</button></div>
    </section>`;
  }

  const stat = (value, label) => `<div class="hab-stat"><b>${value}</b><span>${label}</span></div>`;

  function monthNav(kind, ym) {
    const last = ym >= today().slice(0, 7);
    return `<div class="hab-nav"><button type="button" class="round" data-hab-act="${kind}-month" data-hab-step="-1" aria-label="Mês anterior">${icon('chevron-left', 15)}</button>
      <button type="button" class="round" data-hab-act="${kind}-month" data-hab-step="1" aria-label="Próximo mês"${last ? ' disabled' : ''}>${icon('chevron-right', 15)}</button></div>`;
  }

  const weekHead = () => WEEK.map(d => `<span class="hab-dow" aria-hidden="true">${d}</span>`).join('');

  /* ---------- hábitos: tela ---------- */
  function page() {
    const t = today(), sel = habitDate || t, all = habits();
    const active = activeOn(sel), ok = active.filter(h => done(h, sel)).length;
    const start = shift(sel, -parse(sel).getDay()), nextWeek = shift(start, 7);
    const week = Array.from({ length: 7 }, (_, i) => {
      const d = shift(start, i), list = activeOn(d), n = list.filter(h => done(h, d)).length, future = d > t;
      const pct = list.length && !future ? n / list.length * 100 : 0;
      return `<button type="button" class="hab-day${d === sel ? ' is-selected' : ''}" data-hab-act="habit-date" data-hab-date="${d}" aria-label="${longDate(d)}: ${n} de ${list.length} hábitos"${d === sel ? ' aria-current="date"' : ''}${future ? ' disabled' : ''}>
        <span>${WEEK[i]}</span><b>${+d.slice(8)}</b><i><em style="width:${pct}%"></em></i></button>`;
    }).join('');

    const current = find(habitId) || all[0];
    const rows = all.map(h => {
      const e = entry(h, sel), s = stats(h);
      const amount = e.g > 1 ? `${e.n} de ${e.g}${h.unit ? ' ' + esc(h.unit) : ''}` : e.n ? 'Feito' : 'Pendente';
      const controls = e.g > 1 ? `<div class="hab-stepper">
          <button type="button" class="round" data-hab-act="step" data-hab-step="-1" data-hab-id="${esc(h.id)}" data-hab-date="${sel}" aria-label="Diminuir ${esc(h.name)}"${e.n ? '' : ' disabled'}>${icon('minus', 14)}</button>
          <button type="button" class="round" data-hab-act="step" data-hab-step="1" data-hab-id="${esc(h.id)}" data-hab-date="${sel}" aria-label="Aumentar ${esc(h.name)}"${e.n >= e.g ? ' disabled' : ''}>${icon('plus', 14)}</button></div>` : '';
      return `<li class="hab-row${h === current ? ' is-selected' : ''}">${toggleButton(h, sel)}
        <button type="button" class="hab-row-main" data-hab-act="select" data-hab-id="${esc(h.id)}" aria-label="Ver histórico de ${esc(h.name)}"><b>${esc(h.name)}</b>
          <span>${amount}${s.current ? ` · ${plural(s.current, 'dia seguido', 'dias seguidos')}` : ''}</span></button>${controls}</li>`;
    });

    return `<div class="hab-page">
      <header class="hab-page-head"><div><h1>Hábitos</h1><p>${longDate(sel)} · ${ok} de ${active.length} concluídos</p></div>
        <button type="button" class="primary" data-hab-act="new">${icon('plus', 15)} Novo hábito</button></header>
      <section class="card hab-panel hab-week" aria-label="Escolher dia">
        <button type="button" class="round" data-hab-act="habit-date" data-hab-date="${shift(sel, -7)}" aria-label="Semana anterior">${icon('chevron-left', 15)}</button>
        <div class="hab-days">${week}</div>
        <button type="button" class="round" data-hab-act="habit-date" data-hab-date="${shift(sel, 7) > t ? t : shift(sel, 7)}" aria-label="Próxima semana"${nextWeek > t ? ' disabled' : ''}>${icon('chevron-right', 15)}</button>
      </section>
      ${all.length ? `<div class="hab-cols"><section class="card hab-panel"><div class="hab-panel-head"><h2>${longDate(sel)}</h2>${sel === t ? '' : '<button type="button" class="hab-link" data-hab-act="habit-date">Voltar para hoje</button>'}</div>
          <ul class="hab-list">${rows.join('')}</ul></section>${detail(current)}</div>`
        : `<section class="card hab-panel hab-empty"><h2>Nenhum hábito ainda</h2><p>Crie o primeiro e marque aqui cada dia em que ele acontecer.</p></section>`}
    </div>`;
  }

  function detail(h) {
    const t = today(), ym = habitMonth || t.slice(0, 7), s = stats(h);
    const cells = monthCells(ym).map(d => {
      if (!d) return '<span></span>';
      const e = entry(h, d), ok = e.n >= e.g;
      const state = d > t ? 'futuro' : ok ? 'feito' : e.n ? `${e.n} de ${e.g}` : 'não feito';
      return `<button type="button" class="hab-cell${ok ? ' is-done' : e.n ? ' is-partial' : ''}${d === t ? ' is-today' : ''}" data-hab-act="mark" data-hab-id="${esc(h.id)}" data-hab-date="${d}" aria-pressed="${ok}" aria-label="${longDate(d)}: ${state}" title="${shortDate(d)} · ${state}"${d > t ? ' disabled' : ''}>${+d.slice(8)}</button>`;
    }).join('');
    return `<section class="card hab-panel hab-detail" style="--hab-c:${esc(h.color)}" aria-label="Histórico de ${esc(h.name)}">
      <div class="hab-panel-head"><span class="hab-emoji" aria-hidden="true">${habitIcon(h.emoji)}</span><h2>${esc(h.name)}</h2>
        <button type="button" class="round" data-hab-act="edit" data-hab-id="${esc(h.id)}" aria-label="Editar hábito" title="Editar">${icon('pencil', 14)}</button>
        <button type="button" class="round" data-hab-act="delete" data-hab-id="${esc(h.id)}" aria-label="Excluir hábito" title="Excluir">${icon('trash-2', 14)}</button></div>
      <div class="hab-stats">${stat(s.current, 'sequência atual')}${stat(s.best, 'melhor sequência')}${stat(s.rate + '%', 'últimos 30 dias')}${stat(s.total, 'dias no total')}</div>
      <div class="hab-panel-head hab-month"><h3>${monthTitle(ym)}</h3>${monthNav('habit', ym)}</div>
      <div class="hab-calendar">${weekHead()}${cells}</div>
      <p class="hab-hint">Clique em um dia para marcar ou desmarcar.</p>
    </section>`;
  }

  /* ---------- hábitos: formulário ---------- */
  function habitForm(h) {
    const v = h || { name: '', emoji: EMOJIS[0], color: COLORS[habits().length % COLORS.length][0], target: 1, unit: '' };
    const pick = (value, on, body, label, style) => `<button type="button" data-hab-act="pick" data-hab-value="${esc(value)}" aria-pressed="${on}" aria-label="${esc(label)}"${style || ''}>${body}</button>`;
    modal(h ? 'Editar hábito' : 'Novo hábito', `<div class="hab-form">
      <label>Nome<input name="name" required maxlength="60" pattern=".*\\S.*" title="Dê um nome ao hábito" autocomplete="off" placeholder="Ex.: Beber água" value="${esc(v.name)}"></label>
      <div class="hab-field"><span>Ícone</span><div class="hab-picks hab-pick-emoji" role="group" aria-label="Ícone"><input type="hidden" name="emoji" value="${esc(v.emoji)}">
        ${EMOJIS.map(e => pick(e, e === v.emoji, habitIcon(e), 'Ícone ' + e)).join('')}</div></div>
      <div class="hab-field"><span>Cor</span><div class="hab-picks hab-pick-color" role="group" aria-label="Cor"><input type="hidden" name="color" value="${esc(v.color)}">
        ${COLORS.map(([c, n]) => pick(c, c === v.color, '', n, ` style="--hab-c:${c}" title="${n}"`)).join('')}</div></div>
      <div class="hab-form-row"><label>Meta por dia<input name="target" type="number" min="1" max="999" step="1" required value="${esc(v.target)}"></label>
        <label>Unidade (opcional)<input name="unit" maxlength="20" autocomplete="off" placeholder="copos, páginas, minutos" value="${esc(v.unit)}"></label></div>
    </div>`, data => {
      const name = String(data.name || '').trim();
      if (!name) return;
      const next = {
        name, emoji: data.emoji || EMOJIS[0], color: data.color || COLORS[0][0],
        target: Math.max(1, Math.min(999, Math.round(+data.target) || 1)), unit: String(data.unit || '').trim()
      };
      if (h) {
        // Busca de novo: db pode ter sido recarregado enquanto o formulário estava aberto.
        const live = find(h.id);
        if (!live) return;
        Object.assign(live, next);
        // A nova meta vale de hoje em diante; dias anteriores mantêm a meta da época.
        const e = live.log && live.log[today()];
        if (e) { e.g = next.target; e.n = Math.min(e.n, e.g); }
      } else {
        const created = Object.assign({ id: uid(), created: today(), log: {} }, next);
        habits().push(created);
        habitId = created.id;
      }
      save();
    }, h ? 'Salvar' : 'Criar hábito');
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
        return `<button type="button" class="hab-dot${d === t ? ' is-today' : ''}" data-hab-act="open-mood" data-hab-date="${d}" aria-label="${label}" title="${label}">${m ? MOODS[level(m.v)][0] : d === t ? +d.slice(8) : ''}</button>`;
      }).join('')}</div>
      <footer><button type="button" data-hab-act="open-mood">Ver tudo</button><span>${plural(days.length, 'dia', 'dias')}</span></footer>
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
      return `<button type="button" class="hab-cell hab-mood-cell${x ? ' has-mood' : ''}${d === t ? ' is-today' : ''}${d === sel ? ' is-selected' : ''}" data-hab-act="mood-date" data-hab-date="${d}" aria-label="${label}" title="${label}"${d === sel ? ' aria-current="date"' : ''}${d > t ? ' disabled' : ''}><span>${+d.slice(8)}</span>${x ? `<i>${MOODS[level(x.v)][0]}</i>` : ''}</button>`;
    }).join('');

    return `<div class="hab-page">
      <header class="hab-page-head"><div><h1>Humor</h1><p>${days.length ? `${plural(days.length, 'dia registrado', 'dias registrados')} em ${MONTHS[+ym.slice(5) - 1]} · em média, ${MOODS[level(avg)][1].toLowerCase()}` : `Nenhum registro em ${MONTHS[+ym.slice(5) - 1]}`}</p></div>
        ${sel === t ? '' : '<button type="button" class="hab-link" data-hab-act="mood-date">Voltar para hoje</button>'}</header>
      <div class="hab-cols">
        <div class="hab-stack"><section class="card hab-panel">
          <div class="hab-panel-head"><h2>${longDate(sel)}</h2><div class="hab-nav">
            <button type="button" class="round" data-hab-act="mood-date" data-hab-date="${shift(sel, -1)}" aria-label="Dia anterior">${icon('chevron-left', 15)}</button>
            <button type="button" class="round" data-hab-act="mood-date" data-hab-date="${shift(sel, 1)}" aria-label="Próximo dia"${sel >= t ? ' disabled' : ''}>${icon('chevron-right', 15)}</button></div></div>
          <p class="hab-question">${m ? (sel === t ? 'Você está se sentindo ' : 'Você se sentiu ') + `<b>${MOODS[level(m.v)][1].toLowerCase()}</b>.` : sel === t ? 'Como você está se sentindo?' : 'Como você se sentiu neste dia?'}</p>
          ${moodBar(sel, 50)}
          <div class="hab-faces">${MOODS.map(([e, n], i) => `<button type="button" data-hab-act="mood-level" data-hab-value="${levelValue(i)}" data-hab-date="${sel}" aria-pressed="${!!m && level(m.v) === i}"><i aria-hidden="true">${e}</i>${n}</button>`).join('')}</div>
          <label class="hab-note">Anotação<textarea rows="3" maxlength="1000" data-hab-note data-hab-date="${sel}" placeholder="O que influenciou seu dia?">${esc(note)}</textarea></label>
          <div class="hab-actions">${m ? `<button type="button" class="hab-link is-danger" data-hab-act="mood-delete" data-hab-date="${sel}">Excluir registro</button>` : '<span class="hab-hint">Escolha um humor para salvar o dia.</span>'}
            <button type="button" class="primary" data-hab-act="mood-note" data-hab-date="${sel}"${m ? '' : ' disabled'}>Salvar anotação</button></div>
        </section></div>
        <div class="hab-stack"><section class="card hab-panel">
          <div class="hab-panel-head"><h2>${monthTitle(ym)}</h2>${monthNav('mood', ym)}</div>
          <div class="hab-calendar">${weekHead()}${cells}</div>
          <div class="hab-dist">${MOODS.map(([e, n], i) => `<div><i aria-hidden="true">${e}</i><span>${n}</span><em><u style="width:${counts[i] / top * 100}%;background:rgb(${moodColor(levelValue(i))})"></u></em><b>${counts[i]}</b></div>`).join('')}</div>
        </section></div>
      </div>
      ${days.length ? `<section class="card hab-panel"><div class="hab-panel-head"><h2>Registros de ${MONTHS[+ym.slice(5) - 1]}</h2></div><ul class="hab-list">${days.slice().reverse().map(d => {
        const x = moods()[d];
        return `<li class="hab-row"><button type="button" class="hab-row-main hab-log" data-hab-act="mood-date" data-hab-date="${d}" aria-label="Editar registro: ${longDate(d)}"><i aria-hidden="true">${MOODS[level(x.v)][0]}</i><span class="hab-log-text"><b>${MOODS[level(x.v)][1]}</b><span>${x.note ? esc(x.note) : 'Sem anotação'}</span></span><time>${longDate(d)}</time></button></li>`;
      }).join('')}</ul></section>` : ''}
    </div>`;
  }

  /* ---------- eventos ---------- */
  const actions = {
    'open-habits'() { habitDate = habitMonth = null; go('habits'); },
    'open-mood'(d) { moodDate = d.habDate || null; moodMonth = null; go('mood'); },
    new() { habitForm(); },
    edit(d) { const h = find(d.habId); if (h) habitForm(h); },
    delete(d) {
      confirmAction('Excluir hábito', 'O hábito e todo o histórico dele serão apagados. Essa ação não pode ser desfeita.', () => {
        db.habits = habits().filter(h => h.id !== d.habId);
        save();
      });
    },
    toggle(d) {
      // Soma um até a meta; se já estava completo, desfaz a última marcação.
      const h = find(d.habId); if (!h) return;
      const e = entry(h, d.habDate);
      setCount(h, d.habDate, e.n >= e.g ? e.n - 1 : e.n + 1);
    },
    step(d) { const h = find(d.habId); if (h) setCount(h, d.habDate, entry(h, d.habDate).n + +d.habStep); },
    mark(d) { const h = find(d.habId); if (h) setCount(h, d.habDate, done(h, d.habDate) ? 0 : entry(h, d.habDate).g); },
    select(d) { habitId = d.habId; render(); },
    'habit-date'(d) { habitDate = d.habDate && d.habDate !== today() ? d.habDate : null; render(); },
    'habit-month'(d) { habitMonth = moveMonth(habitMonth || today().slice(0, 7), +d.habStep); render(); },
    'mood-date'(d) { moodDate = d.habDate && d.habDate !== today() ? d.habDate : null; moodMonth = null; render(); },
    'mood-month'(d) { moodMonth = moveMonth(moodMonth || (moodDate || today()).slice(0, 7), +d.habStep); render(); },
    'mood-level'(d) { setMood(d.habDate, +d.habValue); },
    'mood-note'(d) { const m = moods()[d.habDate]; if (m) setMood(d.habDate, m.v); },
    'mood-delete'(d) {
      confirmAction('Excluir registro', 'O humor e a anotação deste dia serão apagados.', () => {
        delete moods()[d.habDate]; delete drafts[d.habDate]; save();
      });
    },
    pick(d, el) {
      const group = el.closest('.hab-picks');
      group.querySelector('input').value = d.habValue;
      group.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b === el));
    }
  };

  // Redesenhar troca os nós; devolve o foco ao elemento equivalente para uso por teclado.
  function refocus(selector) {
    if (document.activeElement && document.activeElement !== document.body) return;
    const el = document.querySelector(selector);
    if (el) el.focus({ preventScroll: true });
  }

  document.addEventListener('click', ev => {
    const el = ev.target.closest && ev.target.closest('[data-hab-act]');
    if (!el || el.disabled) return;
    const selector = Array.from(el.attributes).filter(a => a.name.startsWith('data-hab-')).map(a => `[${a.name}="${CSS.escape(a.value)}"]`).join('');
    const act = actions[el.dataset.habAct];
    if (act) { act(el.dataset, el); refocus(selector); }
  });

  document.addEventListener('input', ev => {
    if (ev.target.matches && ev.target.matches('[data-hab-note]')) drafts[ev.target.dataset.habDate] = ev.target.value;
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
    refocus('[data-hab-bar]');
  });

  /* ---------- dados iniciais ---------- */
  function seed() {
    const t = today(), created = shift(t, -34);
    // [nome, emoji, cor, meta, unidade, feito hoje, intervalo de falhas no histórico]
    const list = [
      ['Beber água', '💧', 0, 8, 'copos', 1, 6], ['Ler', '📚', 1, 10, 'páginas', 1, 4],
      ['Estudar programação', '💻', 2, 1, '', 0, 3], ['Correr', '🏃‍♀️', 3, 1, '', 0, 2],
      ['Tomar matcha', '🍵', 4, 1, '', 1, 9], ['Meditar', '🧘‍♀️', 5, 1, '', 1, 7], ['Escrever no diário', '📝', 6, 1, '', 1, 5]
    ];
    return {
      habits: list.map(([name, emoji, c, target, unit, now, gap]) => {
        const log = {};
        for (let i = 1; i <= 34; i++) if (i % gap) log[shift(t, -i)] = { n: target, g: target };
          else if (target > 1) log[shift(t, -i)] = { n: Math.ceil(target / 2), g: target };
        if (now) log[t] = { n: now, g: target };
        return { id: uid(), name, emoji, color: COLORS[c][0], target, unit, created, log };
      }),
      moods: {
        [shift(t, -4)]: { v: 36, note: '' },
        [shift(t, -3)]: { v: 14, note: 'Dia leve, encontrei os amigos.' },
        [shift(t, -2)]: { v: 34, note: '' },
        [shift(t, -1)]: { v: 34, note: 'Dormi bem e rendi no trabalho.' }
      }
    };
  }

  window.Habits = { seed, card, moodCard, page, moodPage, remaining: () => habits().filter(h => !done(h, today())).length, add: () => habitForm() };
})();
