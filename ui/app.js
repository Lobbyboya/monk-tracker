'use strict';
const menu = [
  ['home','Início','house'],['agenda','Agenda','calendar'],['goals','Metas','compass'],
  ['tasks','Tarefas','square-check-big'],['health','Saúde','heart'],['fitness','Fitness','dumbbell'],
  ['food','Nutrição','utensils'],['finance','Finanças','wallet'],['house','Casa','armchair'],
  ['journal','Diário','book-open'],['study','Estudos','graduation-cap'],['career','Carreira','briefcase-business'],
  ['media','Entretenimento','clapperboard'],['settings','Ajustes','settings']
];
const quick = [
  ['task','Tarefa','list-checks','#396ee6'],['event','Evento','calendar-plus','#9139dc'],
  ['expense','Gasto','wallet','#dc3357'],['journal','Diário','feather','#de840a']
];
function initialState() {
  const sample = {name:'Sofia',...Habits.seed(),...Planner.seed(),...Finance.seed(),...Focus.seed(),entries:[],
    wellness:{[today()]:{steps:4600,sleep:7.5}}};
  const personal = {name:'Você', habits:[], moods:{}, tasks:[], events:[], expenses:[], goals:[], media:[],
    financeBudget:0, financeBudgets:{}, financeCategories:sample.financeCategories.map(c=>({...c,budget:0})),
    entries:[], wellness:{}};
  return {version:1, active:'demo', demo:sample, personal};
}
function summary() {
  const date=new Date(), hour=date.getHours(), stats=db.wellness[today()];
  const week=['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'];
  const month=date.toLocaleDateString('pt-BR',{month:'long'});
  const greeting=hour<12?'Bom dia':hour<18?'Boa tarde':'Boa noite';
  const {tasks,events}=Planner.counts(), habits=Habits.remaining();
  const count=(page,svg,n,word,many)=>`<button data-go="${page}">${icon(svg,16)} ${n} ${n===1?word:many}</button>`;
  const shortSteps=stats ? stats.steps>=1000 ? (stats.steps/1000).toLocaleString('pt-BR',{maximumFractionDigits:1})+'k':stats.steps:'–';
  const hours=stats?stats.sleep.toLocaleString('pt-BR'):'–';
  return `<section class="card summary">
    <div class="day"><h1>${week[date.getDay()]}</h1><button data-go="agenda">${month[0].toUpperCase()+month.slice(1)} ${date.getDate()}<span>${date.getFullYear()}</span></button></div>
    <p class="greeting">${greeting}, <button data-go="settings"><span class="avatar">${state.active==='demo'?sampleAvatar:esc(db.name[0])}</span>${esc(db.name)}.</button> Você tem
    ${count('agenda','calendar-days',events,'reunião','reuniões')}, ${count('tasks','square-check-big',tasks,'tarefa','tarefas')} e ${count('habits','habit',habits,'hábito','hábitos')} hoje. ${events?'Veja sua <button data-go="agenda">agenda</button>.':'Você está <b>com o dia livre</b> hoje.'}</p>
    <div class="summary-footer">
      <button data-do="wellness">${icon('walk',13)} ${shortSteps} passos</button>
      <button data-do="wellness">${icon('moon-star',13)} ${hours} horas</button>
      <button data-go="settings" title="Ajustes" aria-label="Ajustes">${icon('sliders-horizontal',13)}</button>
    </div>
  </section>`;
}
function home() {
  const shortcuts=quick.map(([key,title,symbol,color])=>`<button class="card" data-do="${key}" style="--ink:${color}">${icon(symbol,14)}${title}</button>`).join('');
  return `<div class="overview">${summary()}<div class="actions">${Habits.card()}<div class="quick">${shortcuts}</div></div>${Habits.moodCard()}</div>
    <div class="dashboard">
      <aside>${Finance.card()}${Focus.mediaCard()}</aside>
      <div class="wide">${Planner.tasksCard()}<div class="pair">${Focus.goalsCard()}${Planner.agendaCard()}</div></div>
    </div>`;
}
const pages={home,habits:Habits.page,mood:Habits.moodPage,tasks:Planner.tasksPage,agenda:Planner.agendaPage,goals:Focus.goalsPage,
  media:Focus.mediaPage,finance:Finance.page,settings:preferences};
function render() {
  const nav=document.querySelector('body>header nav');
  const key=['habits','mood'].includes(route)?'health':route;
  const changed=nav.dataset.active!==key;
  if(changed) {
    nav.dataset.active=key;
    nav.innerHTML=menu.map(([id,title,symbol])=>`<button data-go="${id}" ${id===key?'aria-current="page"':''}>${icon(symbol,12)}${title}</button>`).join('');
    nav.querySelector('[aria-current]')?.scrollIntoView({inline:'nearest',block:'nearest'});
  }
  main.className=route==='home'?'':'details';
  main.innerHTML=pages[route]?pages[route]():areaPage(route);
}
function switchProfile() {
  const next=state.active==='demo'?'personal':'demo';
  const activate=()=>{
    state.active=next;
    db=state[next];
    if(!commit())return;
    // Reload the embedded document to clear all transient filters and drafts.
    prompt('ritmo:restart','');
  };
  if(next==='personal' && state.personal.name==='Você') {
    modal('Meu perfil',`<p>Os exemplos da Sofia ficam separados dos seus dados.</p>
      <label>Como podemos chamar você?<input name="name" required maxlength="24" placeholder="Seu nome"></label>`,
      values=>{state.personal.name=values.name; activate()},'Começar');
  }else activate();
}
function shortcuts() {
  modal('Atalhos de teclado',`<p>Ctrl + N　 Nova tarefa</p><p>Ctrl + H　 Novo hábito</p><p>Ctrl + D　 Escrever no diário</p>
    <p>Ctrl + Z　 Desfazer</p><p>Ctrl + Shift + Z　 Refazer</p><p>Esc　 Voltar ou fechar</p><p>Ctrl + Q　 Sair</p>`,()=>{},'Entendi');
}
document.querySelector('.nav-all').innerHTML=icon('layout-grid');
function sections() {
  modal('Todas as seções', `<div class="menu-grid">${menu.map(([id,label,symbol])=>
    `<button type="button" data-go="${id}">${icon(symbol)} ${label}</button>`).join('')}</div>`,()=>{});
  editor.querySelector('.form-actions').style.display='none';
}
const actions = {sections,task:Planner.addTask,event:Planner.addEvent,expense:()=>Finance.add(), journal:()=>entryForm('journal'),
  switch:switchProfile,shortcuts,wellness:()=>wellnessForm(today()),rename:()=>modal('Editar perfil',
    `<label>Nome<input name="name" required maxlength="24" value="${esc(db.name)}"></label>`,v=>{db.name=v.name;save()})};
document.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b)return;
  if(b.dataset.go)go(b.dataset.go);
  if(b.dataset.do)actions[b.dataset.do]();
});
document.addEventListener('keydown',e=>{
  if(editor.open||e.target.matches('input,textarea,select,[contenteditable]'))return;
  const key=e.key.toLowerCase();
  const command=e.ctrlKey?{n:Planner.addTask,h:Habits.add,d:actions.journal,z:()=>travel(!e.shiftKey),q:()=>prompt('ritmo:quit',''),w:()=>prompt('ritmo:quit','')}[key]:
    {'?':shortcuts,f1:shortcuts,escape:()=>go('home')}[key];
  if(command){ e.preventDefault(); command(); }
});
const header=document.querySelector('body>header');
header.addEventListener('wheel',e=>{
  if(header.scrollWidth>header.clientWidth && e.deltaY){header.scrollLeft+=e.deltaY;e.preventDefault();}
},{passive:false});
let lastDay=today();
function refreshDate() {
  if(today()!==lastDay&&!editor.open) { lastDay=today(); render(); }
}
function watchDate() {
  const now=new Date();
  const midnight=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1);
  setTimeout(()=>{refreshDate();watchDate()},midnight-now+50);
}
window.addEventListener('focus',refreshDate);
editor.addEventListener('close',refreshDate);
try {
  const raw=prompt('ritmo:load','');
  if(!raw||raw.startsWith('erro:'))throw Error(raw||'O armazenamento local está indisponível.');
  state=JSON.parse(raw) || initialState();
  db=state[state.active];
  previous=JSON.stringify(state);
  render();
  watchDate();
} catch(err) {
  console.error(err.message,err.stack);
  main.innerHTML=`<section class="card prefs"><h1>Não foi possível abrir o Monk Tracker</h1><p>${esc(err.message)}</p></section>`;
}
