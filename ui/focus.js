(() => {
  const kinds = {
    book: { label: 'Livro', unit: 'páginas', by: 'Autor ou autora', icon: 'book-open', color: '#bb1d2c' },
    series: { label: 'Série', unit: 'episódios', by: 'Criação', icon: 'tv', color: '#654ab5' },
    film: { label: 'Filme', unit: 'minutos', by: 'Direção', icon: 'clapperboard', color: '#087569' }
  };
  let selectedKind = 'book';
  let query = '', limit = 36;
  const selectedIds = {};
  let goalFilter = 'all';
  let expanded = true;

  function seed() {
    const now = today();
    const target = shift(now, 11);
    const deadline = target.slice(0, 7) === now.slice(0, 7) ? target : shift(target.slice(0, 8) + '01', -1);
    return {
      goals: [
        { id: uid(), title: 'Ler 24 livros de literatura e ensaio', category: 'Crescimento',
          current: 12, total: 24, deadline, next: 'Escolher luminária de leitura para o quarto' }
      ],
      media: [
        { id: uid(), kind: 'book', title: 'Pachinko', creator: 'Min Jin Lee', current: 200, total: 528, time: 525, info: 'Físico · Ficção' },
        { id: uid(), kind: 'series', title: 'O Urso', creator: 'Christopher Storer', current: 3, total: 8, time: 84, info: 'Temporada 1 · Drama' },
        { id: uid(), kind: 'film', title: 'Vidas Passadas', creator: 'Celine Song', current: 42, total: 105, info: 'Romance · Drama' }
      ]
    };
  }

  const done = item => item.total ? item.current >= item.total : !!item.complete;
  const percent = item => done(item) ? 100 : Math.min(99, Math.round(item.current * 100 / item.total));
  const duration = mins => (mins >= 60 ? Math.floor(mins / 60) + 'h ' : '') + (mins % 60) + 'm';
  const shortDate = date => date.split('-').reverse().join('/');
  const action = (name, id = '') => `data-focus-action="${name}" data-focus-id="${esc(id)}"`;
  const meter = item => `<span class="fx-track" role="progressbar" aria-label="Progresso" aria-valuemin="0" aria-valuemax="${item.total}" aria-valuenow="${item.current}"><span style="width:${percent(item)}%"></span></span>`;

  function deadlineText(goal) {
    if (done(goal)) return 'Concluída';
    const n = (Date.parse(goal.deadline) - Date.parse(today())) / 86400000;
    if (n < 0) return 'Prazo vencido';
    if (n === 0) return 'Termina hoje';
    return n === 1 ? 'Falta 1 dia' : `Faltam ${n} dias`;
  }

  // The artwork is bundled inline so the dashboard also works offline.
  function desk() {
    return `<svg class="fx-desk" aria-hidden="true" viewBox="0 0 100 100">
      <defs>
        <radialGradient id="fx-wood" cx=".35" cy=".52" r=".75"><stop stop-color="#795136"/><stop offset=".68" stop-color="#2b170e"/><stop offset="1" stop-color="#100805"/></radialGradient>
        <radialGradient id="fx-candle"><stop stop-color="#fffacf"/><stop offset=".18" stop-color="#ffbb54" stop-opacity=".8"/><stop offset="1" stop-color="#f49449" stop-opacity="0"/></radialGradient>
        <linearGradient id="fx-pc" x2=".2" y2="1"><stop stop-color="#1f1915"/><stop offset="1" stop-color="#534743"/></linearGradient>
        <pattern id="fx-keys" width="3" height="2" patternUnits="userSpaceOnUse"><rect width="2.6" height="1.6" rx=".4" fill="#100f10"/></pattern>
        <pattern id="fx-lines" width="22" height="2" patternUnits="userSpaceOnUse"><path d="M1 0H21" stroke="#483322" stroke-width=".55"/></pattern>
        <filter id="fx-grain"><feTurbulence type="fractalNoise" baseFrequency=".7" numOctaves="3"/></filter>
      </defs>
      <path fill="url(#fx-wood)" d="M0 0H100V100H0z"/>
      <g transform="rotate(-2 40 40)">
        <rect x="25" y="15" width="53" height="35" rx="2" opacity=".75"/>
        <rect x="27" y="13" width="51" height="33" rx="2" fill="url(#fx-pc)"/>
        <path d="M28 25H77M29 26H76" stroke="#090708"/><path d="M30 27H75V34H30Z" fill="url(#fx-keys)"/>
        <rect x="45" y="35" width="15" height="10" rx="1" fill="none" stroke="#302823" stroke-width=".5"/>
        <ellipse cx="52" cy="18" rx="2" ry="1.3" fill="#130e0b"/>
      </g>
      <path d="M-5 48L10 41 23 74 0 84Z" fill="#130d09"/><path d="M0 55L9 51 15 70 2 75" fill="#34261c"/>
      <g transform="rotate(-9 48 73)">
        <rect x="21" y="54" width="55" height="38" rx="2" fill="#120803"/>
        <path fill="#b09572" d="M23 53Q38 50 48 54Q60 51 73 53V89Q59 86 48 90Q35 86 23 89Z"/>
        <path fill="url(#fx-lines)" d="M25 56H46V85H25ZM50 56H71V85H50Z"/>
        <path d="M48 54V90" stroke="#302318" stroke-width="2"/>
        <path d="M42 55L32 82M36 55L41 56L39 64L33 63Z M33 65L38 66L35 74L30 73Z" stroke="#1e100b" fill="none" stroke-width="1.5"/>
      </g>
      <circle cx="88" cy="71" r="11" fill="#170b04"/><circle cx="87" cy="69" r="10" fill="#95816b"/><circle cx="87" cy="68" r="7" fill="#1a0a05"/>
      <circle cx="4" cy="30" r="8" fill="#3d220f"/><circle cx="4" cy="30" r="25" fill="url(#fx-candle)"/>
      <circle cx="86" cy="47" r="6" fill="#503014"/><circle cx="86" cy="47" r="15" fill="url(#fx-candle)"/>
      <path d="M0 0H100V100H0Z" filter="url(#fx-grain)" opacity=".14"/>
    </svg>`;
  }

  function cover(item) {
    if (item.kind !== 'book' || item.title.toLowerCase() !== 'pachinko') {
      return `<span class="fx-cover fx-generic fx-${item.kind}" aria-hidden="true">${icon(kinds[item.kind].icon, 33)}<b>${esc(item.title)}</b></span>`;
    }
    return `<svg class="fx-cover" viewBox="0 0 112 162" aria-hidden="true">
      <rect width="112" height="162" fill="#6f9ead"/>
      <text x="-9" y="28" font-size="8" fill="white" font-weight="800">Min Jin Lee</text>
      <g fill="#241e23" font-size="30" font-weight="1000" letter-spacing="-2"><text x="-14" y="58">PA</text><text x="-31" y="82">CHIN</text><text x="-3" y="106">KO</text></g>
      <path fill="#292933" d="M83 28Q73 13 85 6Q96 2 98 17L102 20L102 33L94 41Z"/>
      <path fill="#efdfdc" d="M83 15Q87 21 93 23L91 35L85 31L86 27L82 25Z"/>
      <path fill="#fcfbfd" d="M85 30Q68 36 67 54L61 78Q83 86 100 90L113 67L101 33L94 30L90 37Z"/>
      <path fill="#bec2ca" d="M99 33L110 55L109 86L86 77L94 44Z"/>
      <path fill="#24232c" d="M78 32L90 46L97 31L94 30L89 41L82 30ZM95 20Q100 21 96 31L92 45L89 56L84 61L84 50L89 40Z"/>
      <path fill="#585b68" d="M85 50L97 46L106 80L81 82Z"/>
      <path fill="#e7e8ef" d="M71 49L85 75L101 84L96 88L79 82Z"/>
      <path fill="#f5f3f7" d="M63 75L80 82L112 83V162H16Z"/>
      <path fill="#999dae" d="M57 87L77 90L67 94L47 107L91 96L107 104L66 107L36 121L99 111L112 114V127L53 137L41 130L21 153L29 132Z"/>
      <path fill="#d2343d" d="M58 84L65 76L74 82ZM46 104L52 93L69 100L91 98L73 104ZM84 119L111 111V121L93 129Z"/>
      <path fill="#fdfbfa" d="M66 55Q74 61 79 74L99 91L90 104L70 89L61 75Z"/>
      <rect x="2" width="3" height="162" fill="#1a3642" opacity=".23"/>
    </svg>`;
  }

  function goalSummary(goal, compact) {
    const late = !done(goal) && goal.deadline < today();
    return `<div class="fx-summary">
      <div class="fx-line"><span class="fx-tag">${icon('book-open', 10)}${esc(goal.category)}</span><span class="${late ? 'fx-late' : ''}">${deadlineText(goal)}</span></div>
      <button ${action('goal-edit', goal.id)} class="fx-title">${esc(goal.title)}</button>
      <div class="fx-progress">${meter(goal)}${percent(goal)}%</div>
      ${compact ? '' : `<div class="fx-line">${goal.current} de ${goal.total} · Prazo em ${shortDate(goal.deadline)}</div>`}
      ${done(goal) ? '' : `<button class="fx-next" ${action('goal-edit', goal.id)}>${icon('play', 10)}Próxima ação <b>${esc(goal.next || 'Definir agora')}</b></button>`}
    </div>`;
  }

  function controls(item, type) {
    const statusOnly=type==='media'&&!item.total;
    return `<div class="fx-controls">
      ${item.remote?Integrations.byRemote(item):''}
      ${statusOnly?'':`
      <button class="round" ${action(type + '-less', item.id)} aria-label="Diminuir progresso" ${item.current === 0 ? 'disabled' : ''}>${icon('minus', 14)}</button>
      <button class="round" ${action(type + '-more', item.id)} aria-label="Avançar progresso" ${done(item) ? 'disabled' : ''}>${icon('plus', 14)}</button>
      `}
      <button ${action(type + '-edit', item.id)}>Editar</button>
      ${done(item) ? (statusOnly?`<button ${action(type+'-reopen',item.id)}>Reabrir</button>`:'') : `<button ${action(type + '-finish', item.id)}>Concluir</button>`}
      <button ${action(type + '-delete', item.id)} aria-label="Excluir ${esc(item.title)}">${icon('trash-2', 15)}</button>
    </div>`;
  }

  function goalsCard() {
    const now = today();
    const month = new Date(now + 'T12:00:00').toLocaleString('pt-BR', {month: 'long'});
    const list = db.goals.filter(g => g.deadline.slice(0,7) === now.slice(0,7));
    const completed = list.filter(done).length;
    // Keep the next active goal visible when the month has no deadlines yet.
    const item = list.find(g => !done(g)) || list[0] || db.goals.filter(g => !done(g)).sort((a,b) => a.deadline.localeCompare(b.deadline))[0];
    const upcoming = item && !list.length;
    return `<section class="card fx-goals">
      <div class="fx-heading">
        <span>${upcoming ? 'Em andamento' : 'Foco do mês'}</span>
        <small>${upcoming ? '' : `${completed}/${list.length} concluída${list.length > 1 ? 's' : ''}`}</small>
        <button ${action('goals')}>Ver metas ${icon('arrow-right', 11)}</button>
      </div>
      <div class="fx-goal-head"><button ${action('goals')}>${upcoming ? 'Próxima meta' : `Metas de <em>${month}</em>`}</button>
        <button class="round" aria-label="${expanded ? 'Recolher' : 'Expandir'} metas" aria-expanded="${expanded}" ${action('expand')}>${icon(expanded ? 'chevron-up' : 'chevron-down', 13)}</button>
      </div>
      ${expanded ? item ? `<div class="fx-highlight"><button class="fx-art" ${action('goals')} aria-label="Ver metas">${desk()}</button>${goalSummary(item,true)}</div>` : empty('goal') : ''}
    </section>`;
  }

  function empty(type) {
    return `<div class="fx-empty"><button class="primary" ${action(type + '-add')}>${icon('plus', 15)} ${type === 'goal' ? 'Nova meta' : 'Adicionar ' + kinds[selectedKind].label.toLowerCase()}</button></div>`;
  }

  function tabs() {
    return `<div class="fx-tabs">${Object.entries(kinds).map(([key, kind]) =>
      `<button aria-pressed="${key === selectedKind}" ${action('kind', key)}>${kind.label}</button>`).join('')}</div>`;
  }

  const items = () => db.media.filter(m => m.kind === selectedKind);
  function mediaSummary(item, compact) {
    const spec = kinds[item.kind];
    const time = item.kind === 'film' ? item.current : item.time;
    const status = done(item) ? 'Concluído' : item.current ? item.current+' '+spec.unit : 'Total a definir';
    return `<div class="fx-media-box" style="--fx-accent:${spec.color}">
      <button class="fx-meta" ${action(compact ? 'media' : 'media-edit',item.id)}>
        <strong>${esc(item.title)}</strong>
        <span>${item.creator ? 'Por ' + esc(item.creator) : spec.label}</span>
        ${item.total?`${meter(item)}
        <span class="fx-count"><b>${item.current}/${item.total}${compact ? '' : ' ' + spec.unit}</b><b>${percent(item)}%</b>${time ? `<b>${duration(time)}</b>` : ''}</span>`:`<span class="fx-count"><b>${status}</b></span>`}
        <span class="fx-info">${esc(item.info || (done(item) ? 'Concluído' : 'Em andamento'))}</span>
      </button>
      <button class="fx-art" ${action('media-edit',item.id)} aria-label="Editar ${esc(item.title)}">${cover(item)}</button>
    </div>`;
  }

  function mediaCard() {
    const list = items();
    const item = list.find(m => m.id === selectedIds[selectedKind]) || list[0];
    return `<section class="card fx-media">
      <div class="fx-media-head">${tabs()}
        <div class="fx-switch">
          <button aria-label="Anterior" ${action('prev')}>${icon('chevron-left', 12)}</button>
          ${Object.keys(kinds).map(k => `<span class="${k === selectedKind ? 'fx-active' : ''}"></span>`).join('')}
          <button aria-label="Próximo" ${action('next')}>${icon('chevron-right', 12)}</button>
        </div>
      </div>
      ${item ? mediaSummary(item, true) : empty('media')}
      <div class="fx-foot">
        ${item ? `<button ${action('media-edit',item.id)}>${icon('pencil', 12)} Atualizar</button>` : ''}
        <button ${action('media')}>Ver tudo ${icon('arrow-right', 12)}</button>
      </div>
    </section>`;
  }

  function goalsPage() {
    const list = db.goals.filter(g => goalFilter === 'all' || (goalFilter === 'done') === done(g));
    return `<section class="card fx-page">
      <div class="fx-page-head"><h1>Metas</h1>
        <button class="primary" ${action('goal-add')}>${icon('plus', 16)} Nova meta</button></div>
      <div class="fx-tabs">${[['all','Todas'], ['active','Em andamento'], ['done','Concluídas']].map(([key, label]) =>
        `<button ${action('filter', key)} aria-pressed="${key === goalFilter}">${label}</button>`).join('')}</div>
      <div class="fx-list">${list.map(g => `<article>${goalSummary(g,false)}${controls(g,'goal')}</article>`).join('') || '<p>Nenhuma meta nesta lista.</p>'}</div>
    </section>`;
  }

  function showLibrary(kind) {
    selectedKind=kind;
    query='';
    limit=36;
    go('media');
  }

  function results() {
    const filtered=items().filter(m=>[m.title,m.creator,m.info].join(' ').toLocaleLowerCase('pt-BR').includes(query.toLocaleLowerCase('pt-BR')));
    const provider=selectedKind==='book'?'goodreads':'trakt';
    const last=db.importedAt?.[provider];
    return `<div class="library-info"><span>${filtered.length} ${filtered.length===1?'título':'títulos'}</span>${last?'Importado em '+shortDate(last):''}</div>
      <div class="fx-list">${filtered.slice(0,limit).map(m=>`<article>${mediaSummary(m,false)}${controls(m,'media')}</article>`).join('')||'<p>Nenhum título encontrado.</p>'}</div>
      ${filtered.length>limit?`<button class="secondary library-more" ${action('more-items')}>Mostrar mais</button>`:''}`;
  }

  function mediaPage() {
    return `<section class="card fx-page">
      <div class="fx-page-head"><h1>Entretenimento</h1>
        <div class="connect-group">${Integrations.button(selectedKind==='book'?'goodreads':'trakt')}
        <button class="primary" ${action('media-add')}>${icon('plus', 16)} Adicionar ${kinds[selectedKind].label.toLowerCase()}</button></div></div>
      <div class="library-toolbar">${tabs()}<input type="search" aria-label="Buscar na biblioteca" placeholder="Buscar na biblioteca" value="${esc(query)}" data-library-search></div>
      <div id="library-results">${results()}</div>
    </section>`;
  }
  document.addEventListener('input',event=>{
    if(!event.target.matches('[data-library-search]'))return;
    query=event.target.value;
    limit=36;
    document.getElementById('library-results').innerHTML=results();
  });

  function edit(type, item) {
    const goal = type === 'goal';
    const kind = item?.kind || selectedKind;
    const spec = kinds[kind];
    const title = goal ? 'meta' : spec.label.toLowerCase();
    const field = (label, name, attrs = '', fallback = '') =>
      `<label>${label}<input name="${name}" value="${esc(name==='total'&&!item?.total?fallback:item?.[name]??fallback)}" ${attrs}></label>`;
    const numbers = 'type="number" required step="1" max="9999999"';
    const fields = field('Título', 'title', 'required maxlength="120" pattern=".*\\S.*"') +
      (goal ? field('Categoria', 'category', 'maxlength="32"', 'Pessoal') :
        field(spec.by, 'creator', 'maxlength="80"')) +
      `<div class="fx-pair">
        ${field(goal ? 'Progresso atual' : 'Progresso (' + spec.unit + ')', 'current', numbers + ' min="0" id="fx-current"', 0)}
        ${field(goal ? 'Objetivo' : 'Total de ' + spec.unit, 'total', numbers + ' min="1" id="fx-total"', goal ? 100 : '')}
      </div>` +
      (goal ? field('Prazo', 'deadline', 'type="date" required min="0001-01-01" max="9999-12-31"', shift(today(), 30)) +
              field('Próxima ação', 'next', 'maxlength="180"') :
        (kind === 'film' ? '' : field('Tempo acumulado (minutos)', 'time', 'type="number" step="1" min="0" max="9999999"', 0)) +
        field('Detalhes', 'info', 'maxlength="100" placeholder="Gênero, formato ou temporada"'));
    modal((item ? 'Editar ' : 'Adicionar ') + title, fields, values => {
      const entry = {
        id: item?.id || uid(),
        title: values.title.trim(),
        current: Number(values.current),
        total: Number(values.total)
      };
      if (goal) {
        Object.assign(entry, {category: values.category.trim() || 'Pessoal', deadline: values.deadline, next: values.next.trim()});
        if (!item) goalFilter = 'all';
      } else {
        Object.assign(entry, {kind, creator: values.creator.trim(), info: values.info.trim(), time: Number(values.time || 0)});
        selectedIds[kind] = entry.id;
      }
      if(item && !goal && !item.total && item.complete && !entry.current)entry.current=entry.total;
      if(!goal){query='';limit=36;}
      if (item) Object.assign(item, entry);
      else (goal ? db.goals : db.media).unshift(entry);
      save();
    });
    const current = document.getElementById('fx-current');
    const total = document.getElementById('fx-total');
    const validate = () => current.setCustomValidity(current.valueAsNumber > total.valueAsNumber ?
      'O progresso não pode ultrapassar o total.' : '');
    current.addEventListener('input', validate);
    total.addEventListener('input', validate);
  }

  document.addEventListener('click', event => {
    const button = event.target.closest('[data-focus-action]');
    if (!button) return;
    const {focusAction: name, focusId: id} = button.dataset;
    switch (name) {
      case 'goals': return go(name);
      case 'media': return showLibrary(selectedKind);
      case 'expand': expanded = !expanded; return render();
      case 'filter': goalFilter = id; return render();
      case 'kind': selectedKind = id; query = ''; limit = 36; return render();
      case 'more-items':
        limit += 36;
        document.getElementById('library-results').innerHTML = results();
        return;
      case 'prev': case 'next': {
        const keys = Object.keys(kinds);
        const offset = name === 'next' ? 1 : -1;
        selectedKind = keys[(keys.indexOf(selectedKind) + offset + keys.length) % keys.length];
        return render();
      }
    }
    const [type, cmd] = name.split('-');
    const list = type === 'goal' ? db.goals : db.media;
    if (cmd === 'add') return edit(type);
    const item = list.find(i => i.id === id);
    if (!item) return;
    if (cmd === 'edit') return edit(type, item);
    if (cmd === 'delete') {
      return confirmAction(type === 'goal' ? 'Excluir meta?' : 'Excluir título?',
        `O progresso de “${item.title}” também será excluído.`, () => {
          const index = list.indexOf(item);
          if (index >= 0) list.splice(index, 1);
          save();
        });
    }
    if (cmd === 'finish') {
      if(item.total)item.current=item.total;
      else item.complete=true;
    }
    if(cmd==='reopen')item.complete=false;
    if (cmd === 'more') item.current = Math.min(item.total, item.current + 1);
    if (cmd === 'less') item.current = Math.max(0, item.current - 1);
    if (type === 'media') selectedIds[item.kind] = item.id;
    save();
  });

  window.Focus = {seed,goalsCard,mediaCard,goalsPage,mediaPage,showLibrary};
})();
