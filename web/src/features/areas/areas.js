/* Seções que compartilham o registro por data, saúde e ajustes. Todo texto do usuário passa por esc(). */
import { confirmAction, db, esc, icon, isDemo, modal, notice, route, save, today, uid } from '../../core/app';
import { Activity } from '../activity/activity';
import { boardSettings } from '../home/board';
import { menu } from '../home/menu';

const areaTypes = {
  journal:['Nova entrada','Título'], fitness:['Novo treino','Atividade','Minutos'],
  food:['Nova refeição','Refeição','Calorias (opcional)'], house:['Nova tarefa doméstica','Tarefa'],
  study:['Nova sessão','Assunto','Minutos'], career:['Novo objetivo','Objetivo profissional']
};
export function preferences() {
  const row = (label, detail, action, button) => `<div class="setting"><div><h3>${label}</h3><p>${detail}</p></div><button class="secondary" data-do="${action}">${button}</button></div>`;
  return `<section class="card prefs"><div class="monk-signature">Monk Tracker · Monk Mode</div><h1>Ajustes</h1>
    ${row('Nome no painel', esc(db.name), 'rename', 'Editar')}
    <div class="setting">
      <div><h3 id="home-label">Tela inicial</h3>
        <p>Foco começa só com o essencial do dia. Cada tela guarda as suas posições.</p></div>
      <div class="home-options" role="group" aria-labelledby="home-label">
        <button data-layout="full" aria-pressed="${db.homeLayout !== 'focus'}">${icon('layout-grid', 14)} Completo</button>
        <button data-layout="focus" aria-pressed="${db.homeLayout === 'focus'}">${icon('compass', 14)} Foco</button>
      </div>
    </div>
    ${boardSettings()}
    ${Activity.settings()}
    ${row('Atalhos de teclado', 'Pressione ? para consultar os atalhos.', 'shortcuts', 'Ver atalhos')}
    <div class="setting"><div><h3>Importar</h3><p>Traga tarefas, gastos, livros, filmes e séries de um arquivo.</p></div><div class="connect-group">
      <button class="secondary" data-do="import-ticktick">TickTick</button><button class="secondary" data-do="import-bank">Extrato do banco</button>
      <button class="secondary" data-do="import-goodreads">Goodreads</button><button class="secondary" data-do="import-trakt">Trakt</button>
      <button class="secondary" data-do="import-backup">Backup do app antigo</button></div></div>
    ${row('Cópia dos seus dados', 'Baixe tudo em um arquivo JSON.', 'export', 'Baixar')}
    ${isDemo ? row('Demonstração', 'Estes são os exemplos da Sofia. Os seus dados ficam na sua conta.', 'leave-demo', 'Usar minha conta') + row('Recomeçar', 'Volte aos exemplos originais.', 'reset-demo', 'Reiniciar')
      : row('Demonstração', 'Veja o painel com exemplos. Nada é misturado com os seus dados.', 'open-demo', 'Ver demonstração') + row('Conta', 'Seus dados continuam salvos na sua conta.', 'logout', 'Sair')}
    </section>`;
}
document.addEventListener('click', event => {
  const choice = event.target.closest('button[data-layout]');
  if (!choice || choice.getAttribute('aria-pressed') === 'true') return;
  db.homeLayout = choice.dataset.layout;
  save();
});
function healthPage() {
  const records=Object.entries(db.wellness).sort(([a],[b])=>b.localeCompare(a));
  return `<section class="card area"><div class="area-top"><h1>Saúde</h1>
    <button class="primary" data-do="wellness">${icon('plus')} Registrar hoje</button></div>
    <div class="area-stat"><button class="secondary" data-go="habits">${icon('circle-check')} Hábitos</button><button class="secondary" data-go="mood">${icon('smile')} Humor</button></div>
    <h2>Passos e sono</h2>
    ${records.map(([day,item])=>`<div class="area-entry"><button data-well="${day}"><time>${day.split('-').reverse().join('/')}</time>
      <h3>${item.steps.toLocaleString('pt-BR')} passos · ${item.sleep.toLocaleString('pt-BR')} h de sono</h3></button>
      <button class="round" data-well-remove="${day}" aria-label="Excluir registro">${icon('trash-2',13)}</button></div>`).join('')||'<div class="empty">Registre seus passos e suas horas de sono.</div>'}
    </section>`;
}
export function wellnessForm(day) {
  const item=db.wellness[day];
  modal('Passos e sono',`<label>Data<input name="day" type="date" value="${day}" max="${today()}" required></label>
    <label>Passos<input type="number" min="0" max="999999" name="steps" required value="${item?.steps??''}"></label>
    <label>Horas de sono<input type="number" min="0" max="24" step=".01" name="sleep" required value="${item?.sleep??''}"></label>`,v=>{
      const write=()=>{
        if(item&&v.day!==day)delete db.wellness[day];
        db.wellness[v.day]={steps:+v.steps,sleep:+v.sleep};save();
      };
      if(v.day!==day&&db.wellness[v.day])confirmAction('Substituir registro?','Já há um registro nessa data.',write);
      else write();
    });
}
export function areaPage(key) {
  if(key==='health')return healthPage();
  const [label,,metric]=areaTypes[key];
  const items=db.entries.filter(x=>x.area===key).sort((a,b)=>b.day.localeCompare(a.day));
  const todo=key==='house'||key==='career', unit=key==='food'?'kcal':'min';
  const total=items.filter(x=>x.day===today()).reduce((sum,x)=>sum+x.quantity,0);
  return `<section class="card area"><div class="area-top"><h1>${menu.find(x=>x[0]===key)[1]}</h1>
    <button class="primary" data-area-new="${key}">${icon('plus')} ${label}</button></div>
    ${metric?`<div class="area-stat">Hoje <b>${total} ${unit}</b></div>`:''}
    ${items.map(item=>`<div class="area-entry">
      ${todo?`<button aria-label="Alternar conclusão" class="round ${item.done?'area-on':''}" data-entry-toggle="${item.id}">${item.done?icon('check'):''}</button>`:''}
      <button data-entry="${item.id}">
      <time>${item.day.split('-').reverse().join('/')}${item.quantity?' · '+item.quantity+' '+unit:''}</time>
      <h3 class="${item.done?'area-done':''}">${esc(item.title)}</h3><p>${esc(item.notes)}</p></button>
      <button aria-label="Excluir registro" data-entry-delete="${item.id}" class="round">${icon('trash-2',13)}</button>
    </div>`).join('')||'<div class="empty">Nenhum registro ainda.</div>'}
    </section>`;
}
export function entryForm(area,item) {
  const [title,label,metric]=areaTypes[area];
  modal(item?'Editar registro':title,`<label>${label}<input required maxlength="120" name="title" value="${esc(item?.title)}"></label>
    <label>Data<input required type="date" name="day" value="${item?.day||today()}"></label>
    ${metric?`<label>${metric}<input type="number" min="1" max="99999" name="quantity" ${area==='food'?'':'required'} value="${item?.quantity||''}"></label>`:''}
    <label>${area==='journal'?'Como foi o seu dia?':'Anotações'}<textarea name="notes" maxlength="20000">${esc(item?.notes)}</textarea></label>`,v=>{
      const data={area,title:v.title,day:v.day,quantity:Number(v.quantity||0),notes:v.notes};
      if(item)Object.assign(item,data);
      else db.entries.unshift({id:uid(),...data});
      save();
      if(route==='home')notice('Registro adicionado ao diário');
    });
}
document.addEventListener('click',e=>{
  const d=e.target.closest('button')?.dataset;
  if(!d||!db)return;
  if(d.well)wellnessForm(d.well);
  if(d.wellRemove)confirmAction('Excluir registro?','Os passos e o sono desta data serão removidos.',()=>{delete db.wellness[d.wellRemove];save()});
  if(d.areaNew)entryForm(d.areaNew);
  const item=db.entries.find(x=>x.id===(d.entry||d.entryDelete||d.entryToggle));
  if(!item)return;
  if(d.entry)entryForm(item.area,item);
  if(d.entryToggle){item.done=!item.done;save()}
  if(d.entryDelete)confirmAction('Excluir registro?',item.title,()=>{db.entries=db.entries.filter(x=>x!==item);save()});
});
