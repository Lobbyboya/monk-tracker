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
  setTimeout(()=>{
    try {
      visitAll();
      if(state.active==='personal'){
        assert(db.habits.length===0 && db.tasks.length===0 && db.name==='Teste','Perfil pessoal');
        assert(state.demo.tasks.length===7 && state.demo.habits.length===8,'Dados da demonstração');
        click('[data-hab-act="new"]');
        submit({name:'Alongamento'});
        click('.hab-toggle');
        assert(Habits.remaining()===0,'Hábito pessoal');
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
      go('settings'); click('[data-do="switch"]'); submit({name:'Teste'});
    } catch(error) {
      console.error('RITMO_FAIL',error.message,error.stack);
      prompt('ritmo:quit','');
    }
  },100);
})();
