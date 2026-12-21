'use strict';

let state, db, route = 'home';
const undoStack = [], redoStack = [];
let previous, noticeTimeout;
const editor = document.querySelector('#editor');
const main = document.querySelector('main');
const isoDate = d => [String(d.getFullYear()).padStart(4,'0'),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
function today() { return isoDate(new Date()); }
function shift(iso, delta) {
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate()+delta);
  return isoDate(d);
}
function uid() { return Array.from(crypto.getRandomValues(new Uint32Array(4)),x=>x.toString(16).padStart(8,'0')).join(''); }
function esc(value) {
  const entities = {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
  return String(value ?? '').replace(/[&<>"']/g, c=>entities[c]);
}
function icon(name, size=16) {
  if (!glyphs[name]) console.warn('Ícone ausente', name);
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${glyphs[name] || glyphs.circle}</svg>`;
}
function notice(message) {
  const box = document.querySelector('#notice');
  box.textContent=message;
  box.classList.add('show');
  clearTimeout(noticeTimeout);
  noticeTimeout=setTimeout(()=>box.classList.remove('show'),3000);
}
function closeModal() { editor.close(); }
function modal(title, fields, onSubmit, label='Salvar') {
  if (editor.open) closeModal();
  editor.innerHTML=`<form><div class="dialog-title"><h2 id="modal-title">${esc(title)}</h2><button class="round" type="button" aria-label="Fechar" data-close>${icon('x')}</button></div>
    <div class="fields">${fields}</div><div class="form-actions">
    <button type="button" class="secondary" data-close>Cancelar</button>
    <button class="primary" type="submit">${esc(label)}</button></div></form>`;
  editor.setAttribute('aria-labelledby','modal-title');
  const form=editor.querySelector('form');
  form.onsubmit=e=>{
    e.preventDefault();
    for(const input of form.querySelectorAll('input[type=text],input:not([type]),textarea')) {
      input.value=input.value.trim();
    }
    if(!form.reportValidity()) return;
    const fields=Object.fromEntries(new FormData(form));
    closeModal();
    onSubmit(fields);
  };
  editor.querySelectorAll('[data-close]').forEach(btn=>btn.onclick=closeModal);
  editor.showModal();
  const field=form.querySelector('[autofocus],input:not([type=hidden]),textarea,select');
  if (field) field.focus();
  return form;
}
function confirmAction(title, message, callback) {
  modal(title,`<p>${esc(message)}</p>`,callback,'Confirmar');
  editor.querySelector('[type=submit]').classList.add('danger');
}
function commit() {
  const reply=prompt('ritmo:save',JSON.stringify(state));
  if(reply==='ok') return true;
  state=JSON.parse(previous);
  db=state[state.active];
  render();
  modal('Não foi possível salvar',`<p>A alteração foi desfeita. ${esc(reply)}</p>`,()=>{},'Fechar');
  return false;
}
function save() {
  const next=JSON.stringify(state);
  if(next!==previous && commit()) {
    undoStack.push(previous);
    if(undoStack.length>30) undoStack.shift();
    redoStack.length=0;
    previous=next;
  }
  render();
}
function travel(back) {
  const from=back?undoStack:redoStack, to=back?redoStack:undoStack;
  if (!from.length) return notice(back?'Nada a desfazer':'Nada a refazer');
  state=JSON.parse(from.at(-1));
  db=state[state.active];
  if(!commit()) return;
  to.push(previous);
  previous=from.pop();
  render();
  notice(back?'Alteração desfeita':'Alteração refeita');
}
function go(destination) {
  if(editor.open) closeModal();
  route=destination;
  render();
  window.scrollTo(0,0);
}

const nativePending = new Map();
function native(service,request={}) {
  const id=uid();
  return new Promise((resolve,reject)=>{
    nativePending.set(id,{resolve,reject});
    if (prompt('ritmo:native',id+':'+JSON.stringify({service,request}))!=='ok') {
      nativePending.delete(id);
      reject(Error('Não foi possível iniciar a integração.'));
    }
  });
}
window.nativeReply=(id,reply)=>{
  const pending=nativePending.get(id);
  if(!pending)return;
  nativePending.delete(id);
  if(reply.error)pending.reject(Error(reply.error));
  else pending.resolve(reply.value);
};
