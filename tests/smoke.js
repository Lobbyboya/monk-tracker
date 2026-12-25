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

  // Tarefas recorrentes e atrasadas: roda já, antes do timer acima, e devolve os dados.
  if(state.active==='demo') {
    const snapshot=JSON.stringify(state);
    try {
      const t=today(), yesterday=shift(t,-1);
      db.tasks=[];
      go('tasks');
      click('[data-plan-action="add-task"]');
      submit({title:'Revisão semanal',date:t,repeat:'weekly'});
      const first=db.tasks[0];
      assert(first.repeat==='weekly','Salvar recorrência');
      assert(main.querySelector('.pl-repeat'),'Indicador de recorrência');
      click(`[data-plan-toggle="${first.id}"]`);
      assert(db.tasks.length===2 && first.done && first.nextId,'Gerar próxima ocorrência');
      const next=db.tasks.find(x=>x.id===first.nextId);
      assert(next.date===shift(t,7) && !next.done && next.repeat==='weekly' && next.title===first.title,'Data da próxima ocorrência');
      click(`[data-plan-toggle="${first.id}"]`);
      click(`[data-plan-toggle="${first.id}"]`);
      assert(db.tasks.length===2,'Não duplicar ao reabrir');
      travel(true);
      assert(!state[state.active].tasks.find(x=>x.id===first.id).done,'Desfazer conclusão');
      db.tasks=[{id:'a',title:'Antiga',date:shift(t,-3),priority:'Média',done:false},
        {id:'b',title:'Ontem',date:yesterday,priority:'Alta',done:false},
        {id:'c',title:'Feita',date:yesterday,priority:'Baixa',done:true}];
      save();
      go('tasks');
      click('[data-plan-action="move-overdue"]');
      editor.querySelector('form').requestSubmit();
      assert(db.tasks.filter(x=>x.date===t).length===2 && db.tasks.find(x=>x.id==='c').date===yesterday,'Mover atrasadas');
      assert(!main.querySelector('[data-plan-action="move-overdue"]'),'Botão some sem atrasadas');
      travel(true);
      assert(db.tasks.find(x=>x.id==='a').date===shift(t,-3),'Desfazer em um passo');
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
