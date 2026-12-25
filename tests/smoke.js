(() => {
  const assert = (test,msg) => { if(!test) throw Error(msg) };
  const click = selector => {
    const button=document.querySelector(selector);
    assert(button,'Botão ausente '+selector);
    button.click();
  };
  const submit = fields => {
    assert(editor.open,'Formulário fechado');
    const form = editor.querySelector('form');
    for(const [key,value] of Object.entries(fields)) {
      const field=form.elements.namedItem(key);
      field.value=value;
      field.dispatchEvent(new Event('input',{bubbles:true}));
    }
    assert(form.checkValidity(),'Dados recusados '+JSON.stringify(fields));
    form.requestSubmit();
    assert(!editor.open,'Formulário não foi salvo');
  };
  const visitAll = () => {
    for(const key of [...menu.map(item=>item[0]),'habits','mood']) {
      go(key);
      assert(main.querySelector('.card'),'Seção vazia '+key);
      if(document.documentElement.scrollWidth>innerWidth+1)throw Error('Largura excedida em '+key);
    }
    go('home');
  };
  window.addEventListener('error',e=>console.error('RITMO_FAIL',e.message));
  setTimeout(async ()=>{
    try {
      visitAll();
      if(state.active==='personal'){
        assert(db.habits.length===0 && db.tasks.length===0 && db.name==='Teste','Perfil pessoal');
        assert(state.demo.homeLayout==='focus' && !db.homeLayout && main.querySelector('.dashboard'),'Painel por perfil');
        assert(state.demo.tasks.length===7 && state.demo.habits.length===8,'Dados da demonstração');
        click('[data-hab-act="new"]');
        submit({name:'Alongamento'});
        click('.hab-toggle');
        assert(Habits.remaining()===0,'Hábito pessoal');
        const csv='Book Id,Title,Author,Number of Pages,Exclusive Shelf,My Rating\n11,"Dois, livros",Sofia,356,currently-reading,4\n23,Teste,John,,read,0';
        const parsed=await native('goodreads',{file:csv});
        go('media');
        click('[data-connect=goodreads]');
        assert(editor.querySelector('[type=file]'),'Seletor de CSV');
        closeModal();
        Integrations.preview('goodreads',parsed);
        submit({});
        assert(db.media.length===2 && db.media[0].title==='Dois, livros','Importação Goodreads');
        click('[data-focus-action=media-more]');
        Integrations.preview('goodreads',parsed);
        submit({});
        assert(db.media.length===2 && db.media[0].current===1,'Reimportação preserva progresso');
        const batch=Array.from({length:40},(_,i)=>(`${100+i},Volume ${i},Autor,100,to-read,0`));
        const books=await native('goodreads',{file:csv+'\n'+batch.join('\n')});
        Integrations.preview('goodreads',books);
        submit({});
        const countBooks=()=>main.querySelectorAll('#library-results article').length;
        assert(countBooks()===36,'Primeira página da biblioteca');
        click('[data-focus-action=more-items]');
        assert(countBooks()===42,'Mostrar mais títulos');
        const search=main.querySelector('[data-library-search]');
        search.value='volume 38';
        search.dispatchEvent(new Event('input',{bubbles:true}));
        assert(countBooks()===1,'Busca na biblioteca');
        travel(true);
        assert(db.media.length===2,'Desfazer importação');
        const trakt=await native('json',{watched:true,file:JSON.stringify([
          {movie:{title:'Um filme',ids:{trakt:14},runtime:90}},
          {episode:{season:1,number:3},show:{title:'Série',ids:{trakt:13},aired_episodes:10}}
        ])});
        Integrations.preview('trakt',trakt);
        submit({});
        assert(db.media.find(m=>m.kind==='film').current===90,'Filme assistido');
        assert(db.media.find(m=>m.kind==='series').current===1,'Episódios assistidos');
        click('[data-connect=trakt]');
        click('[data-trakt=connect]');
        assert(editor.querySelector('[name=client]'),'Configuração Trakt');
        closeModal();
        go('agenda');
        await new Promise(resolve=>setTimeout(resolve,150));
        click('[data-plan-action=google-connect]');
        assert(editor.querySelector('[data-plan-action=google-console]'),'Configuração Google');
        closeModal();
        visitAll();
        console.log('RITMO_OK');
        prompt('ritmo:quit','');
        return;
      }
      assert(Habits.remaining()===4 && Planner.counts().tasks===5,'Totais de exemplo');
      assert(document.querySelector('.fin-card-spent').textContent.includes('3.559'),'Soma de gastos');
      click('[data-plan-toggle]');
      assert(Planner.counts().tasks===4,'Tarefa concluída');
      travel(true); assert(Planner.counts().tasks===5,'Desfazer');
      travel(false);assert(Planner.counts().tasks===4,'Refazer');
      click('[data-do="task"]');submit({title:'Teste <&>'});
      assert(Planner.counts().tasks===5,'Nova tarefa');
      click('[data-do="event"]');submit({title:'Entrega'});
      assert(Planner.counts().events===1,'Novo evento');
      click('[data-do="journal"]');submit({title:'Ação',notes:'<teste>'});
      assert(db.entries[0].notes==='<teste>','Diário');
      click('[data-do="expense"]');submit({title:'Almoço', amount:'30,50'});
      assert(db.expenses[0].amount===30.5,'Centavos');
      click('[data-hab-act="new"]');submit({name:'Teste'});
      click('[data-hab-act="open-habits"]');
      assert(db.habits.length===8 && route==='habits','Incluir hábito');
      go('mood');click('[data-hab-act="mood-level"]');
      assert(db.moods[today()],'Registrar humor');
      go('goals');click('[data-focus-action="goal-more"]');
      assert(db.goals[0].current===13,'Avançar meta');
      go('media');click('[data-focus-action="media-more"]');
      assert(db.media[0].current===201,'Avançar leitura');
      go('settings'); click('[data-layout=focus]');
      go('home');
      assert(main.querySelector('.day-grid .pl-agenda-card') && main.querySelector('.hab-card') && !main.querySelector('.fin-card'),'Painel Foco');
      assert(document.documentElement.scrollWidth<=innerWidth+1,'Largura do painel Foco');
      const pending=Planner.counts().tasks;
      click('[data-plan-toggle]');
      assert(Planner.counts().tasks===pending-1,'Tarefas em Foco');
      travel(true);
      travel(true);
      assert(main.querySelector('.dashboard .fin-card') && main.querySelector('.hab-mood'),'Desfazer painel');
      travel(false);
      go('settings'); click('[data-do="switch"]'); submit({name:'Teste'});
    } catch(error) {
      console.error('RITMO_FAIL',error.message,error.stack);
      prompt('ritmo:quit','');
    }
  },100);

  // Hábitos v2: roda já, antes do timer acima, e devolve os dados como estavam.
  if(state.active==='demo') {
    const snapshot=JSON.stringify(state);
    try {
      const t=today(), monday=shift(t,-((new Date(t+'T12:00:00').getDay()+6)%7));
      const weekday=iso=>new Date(iso+'T12:00:00').getDay();
      const mark={n:1,g:1};
      const stats=()=>Array.from(main.querySelectorAll('.hab-detail .hab-stat'),el=>[el.querySelector('b').textContent,el.querySelector('span').textContent]);
      const cardIds=()=>Array.from(main.querySelectorAll('.hab-card .hab-toggle'),el=>el.dataset.habId);
      db.habits=[];
      go('habits');

      // Dias da semana: ontem não é programado e não quebra a sequência.
      click('[data-hab-act="new"]');
      submit({name:'Dias',frequency:'weekdays',days:[weekday(shift(t,-2)),weekday(t)].join(',')});
      const fixed=db.habits[0];
      assert(fixed.schedule.type==='weekdays' && fixed.schedule.days.length===2,'Salvar dias da semana');
      fixed.created=shift(t,-2);
      fixed.log={[shift(t,-2)]:mark};
      save();
      assert(stats()[0][0]==='1' && stats()[2][0]==='50%','Sequência em dias da semana');
      assert(Habits.remaining()===1,'Pendente em dia programado');
      fixed.schedule={type:'weekdays',days:[weekday(shift(t,-2))]};
      save();
      assert(stats()[0][0]==='1' && Habits.remaining()===0,'Dia não programado');
      fixed.schedule.days.push(weekday(t));
      save();

      click('[data-hab-act="edit"]');
      for(const button of editor.querySelectorAll('[data-hab-act="day"][aria-pressed="true"]')) button.click();
      assert(!editor.querySelector('form').checkValidity(),'Exigir um dia');
      closeModal();

      // Meta semanal: três semanas cumpridas; a atual, em aberto, não quebra.
      click('[data-hab-act="new"]');
      submit({name:'Semanal',frequency:'weekly',times:'2'});
      const weekly=db.habits[1];
      assert(weekly.schedule.type==='weekly' && weekly.schedule.times===2,'Salvar meta semanal');
      weekly.created=shift(monday,-21);
      for(const week of [1,2,3]) for(const day of [0,1]) weekly.log[shift(monday,day-7*week)]={n:1,g:1};
      save();
      assert(stats()[0].join(' ')==='3 semanas seguidas','Sequência semanal');
      assert(Habits.remaining()===2,'Pendente na semana');
      const history=JSON.stringify(weekly.log);
      click('[data-hab-act="edit"]');submit({times:'1'});
      assert(JSON.stringify(db.habits[1].log)===history,'Frequência não altera o histórico');
      go('home');
      click(`.hab-card [data-hab-id="${weekly.id}"]`);
      assert(Habits.remaining()===1 && cardIds().includes(weekly.id),'Meta semanal batida hoje');
      go('habits');
      assert(stats()[0].join(' ')==='4 semanas seguidas','Semana atual cumprida');

      // Ordem do cartão.
      go('home');
      assert(cardIds().join()===[fixed.id,weekly.id].join(),'Ordem inicial');
      go('habits');
      click(`[data-hab-act="move"][data-hab-id="${weekly.id}"][data-hab-step="-1"]`);
      go('home');
      assert(cardIds().join()===[weekly.id,fixed.id].join(),'Reordenar');

      // Arquivar tira do painel e preserva o log.
      go('habits');
      click(`[data-hab-act="select"][data-hab-id="${fixed.id}"]`);
      const log=JSON.stringify(fixed.log);
      click('.hab-detail [data-hab-act="archive"]');
      assert(fixed.archived===t && JSON.stringify(fixed.log)===log,'Arquivar');
      assert(Habits.remaining()===0,'Arquivado não fica pendente');
      assert(!main.querySelector(`.hab-list [data-hab-id="${fixed.id}"]`),'Fora da lista principal');
      click('[data-hab-act="toggle-archived"]');
      assert(main.querySelector(`.hab-archived [data-hab-id="${fixed.id}"]`),'Seção Arquivados');
      click('[data-hab-act="toggle-archived"]');
      go('home');
      assert(!cardIds().includes(fixed.id),'Arquivado fora do painel');
      go('habits');
      click('.hab-detail [data-hab-act="archive"]');
      assert(!('archived' in fixed),'Desarquivar');
    } catch(error) {
      console.error('RITMO_FAIL',error.message,error.stack);
    } finally {
      if(editor.open) closeModal();
      state=JSON.parse(snapshot);
      db=state[state.active];
      save();
      undoStack.length=redoStack.length=0;
      go('home');
    }
  }
})();
