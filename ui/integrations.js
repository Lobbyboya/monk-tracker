'use strict';
window.Integrations=(()=>{
  const providers={goodreads:'Goodreads',trakt:'Trakt'};
  const alive=form=>editor.open&&form.isConnected;
  const open=(page,options={})=>native('open',{page,...options}).catch(e=>notice(e.message));
  const link=(page,label)=>`<button type="button" data-external="${page}" class="connect-link">${label} ${icon('arrow-up-right',13)}</button>`;
  function button(key) {
    return `<button class="secondary connect-button" data-connect="${key}">
      <span class="connect-mark ${key}">${key==='trakt'?icon('play',14):'g'}</span>${providers[key]}</button>`;
  }
  function settings(){
    return `<div class="setting"><div><h3>Integrações</h3><p>Livros, filmes e séries</p></div>
      <div class="connect-group">${button('goodreads')}${button('trakt')}</div></div>
      <div class="setting"><div><h3>Google Calendar</h3><p>Conecte sua conta na Agenda.</p></div><button class="secondary" ${state.active==='personal'?'data-go="agenda">Abrir Agenda':'data-do="switch">Usar meu perfil'}</button></div>`;
  }
  function message(title,description) {
    const form=modal(title,`<p class="connect-copy">${esc(description)}</p>`,()=>{},'Fechar');
    form.querySelector('.form-actions [data-close]').hidden=true;
    form.querySelector('.form-actions [data-close]').style.display='none';
  }
  function wait(title,description){
    const form=modal(title,`<p class="connect-copy" role="status">${esc(description)}</p>`,()=>{});
    form.querySelector('[type=submit]').remove();
    return form;
  }
  async function job(title,description,promise,onDone) {
    const form=wait(title,description);
    try {
      const data=await promise;
      if(alive(form))onDone(data);
    } catch(e) { if(alive(form))message(title,e.message); }
  }
  function byRemote(item) {
    const [service,,id]=item.remote.split(':');
    return `<button class="connect-link" data-library-page="${item.kind}" data-library-id="${id||item.remote.split(':')[1]}">${providers[service]} ${icon('arrow-up-right',12)}</button>`;
  }
  function merge(existing,incoming) {
    const result={...existing,...incoming,id:existing?.id||uid(),time:existing?.time||0};
    if(!result.total&&existing?.total)result.total=existing.total;
    if(!result.creator&&existing?.creator)result.creator=existing.creator;
    result.current=Math.max(existing?.current||0,incoming.current);
    if(result.total) {
      result.total=Math.max(result.total,result.current);
      if(incoming.complete||(!existing?.total&&existing?.complete))result.current=result.total;
      result.complete=result.current>=result.total;
    } else result.complete=!!(incoming.complete||existing?.complete);
    return result;
  }
  function preview(provider,data) {
    if(!data.items.length)return message(providers[provider],'Nenhum título encontrado.');
    const known=new Map(db.media.filter(x=>x.remote).map(m=>[m.remote,m]));
    const incoming=data.items;
    const count=kind=>incoming.filter(x=>x.kind===kind).length;
    const summary=provider==='goodreads'?`${count('book')} livros`:`${count('film')} filmes · ${count('series')} séries`;
    const updated=incoming.filter(x=>known.has(x.remote)).length;
    const form=modal(providers[provider],`<div class="connect-preview"><strong>${summary}</strong>
      <p>${incoming.length-updated} novos · ${updated} já importados · ${data.skipped} ignorados</p></div>
      <div class="connect-list">${incoming.slice(0,8).map(x=>`<div><b>${esc(x.title)}</b><small>${esc(x.info)}</small></div>`).join('')}
      ${incoming.length>8?`<small>e mais ${incoming.length-8} títulos</small>`:''}</div>
      <p class="connect-copy">A atualização mantém o maior progresso e não exclui títulos. Você pode desfazer com Ctrl + Z.</p>`,()=>{
        const fresh=[];
        for(const row of incoming) {
          const local=known.get(row.remote), merged=merge(local,row);
          if(local)Object.assign(local,merged);
          else fresh.push(merged);
        }
        db.media=fresh.concat(db.media);
        db.importedAt={...db.importedAt,[provider]:today()};
        save();
        if(!editor.open) {
          Focus.showLibrary(incoming[0].kind);
          notice(`${providers[provider]} · ${incoming.length} títulos processados`);
        }
      },'Importar');
    form.classList.add('connect-dialog');
  }
  function fromFile(provider){
    const books=provider==='goodreads';
    const form=modal(books?'Importar do Goodreads':'Importar do Trakt',`
      <p class="connect-copy">${books?'No Goodreads, escolha Export Library e baixe o CSV. O arquivo é lido neste computador. O progresso em páginas fica no Monk Tracker.':'Extraia o arquivo baixado do Trakt e escolha uma lista JSON de filmes ou séries. São aceitos registros com movie ou show e IDs do Trakt.'}</p>
      ${books?link('goodreads','Abrir exportação do Goodreads'):link('exports','Abrir dados do Trakt')}
      <label>${books?'Biblioteca CSV':'Arquivo JSON'}<input name="library" type="file" required accept="${books?'.csv,text/csv':'.json,application/json'}"></label>
      ${books?'':`<label>Tipo de lista<select name="mode"><option value="watched">Histórico de exibição</option><option value="watchlist">Para assistir</option></select></label>`}
      <p class="connect-copy">Até 25 MB por arquivo. Você poderá revisar antes de importar.</p>`,async values=>{
        const file=values.library;
        if(!file?.size||file.size>25*1024*1024)return message('Arquivo inválido','Escolha um arquivo preenchido de até 25 MB.');
        await job(providers[provider],'Lendo a biblioteca…',file.text().then(file=>native(books?'goodreads':'json',{file,watched:values.mode==='watched'})),data=>preview(provider,data));
      },'Revisar');
    form.classList.add('connect-dialog');
  }
  function sync(){
    job('Trakt','Consultando sua lista e o histórico de filmes e séries…',native('trakt',{action:'sync'}),data=>preview('trakt',data));
  }
  function activate(data){
    const form=wait('Ativar Trakt','Digite o código no Trakt e autorize o acesso. Esta janela aguarda sua confirmação.');
    form.querySelector('.fields').insertAdjacentHTML('beforeend',`<strong class="connect-code">${esc(data.code)}</strong><button type="button" class="primary" data-activate>Abrir ${esc(data.url)} ${icon('arrow-up-right',14)}</button>`);
    form.querySelector('[data-activate]').onclick=()=>open('activate',{url:data.url});
    const until=Date.now()+data.expires*1000;
    async function check(){
      if(!alive(form))return;
      if(Date.now()>=until)return message('Código expirado','Inicie uma nova conexão.');
      try {
        const reply=await native('trakt',{action:'poll'});
        if(!alive(form))return;
        if(reply.connected)sync();
        else setTimeout(check,reply.wait*1000);
      }catch(e){if(alive(form))message('Trakt',e.message)}
    }
    setTimeout(check,data.wait*1000);
  }
  function connect(){
    modal('Vincular Trakt',`<p class="connect-copy">Em My Apps, crie um aplicativo de desenvolvimento chamado Monk Tracker. Copie o Client ID e autorize a conexão na próxima etapa. Não é necessário informar o Client Secret.</p>
      ${link('apps','Abrir My Apps no Trakt')}
      <label>Client ID<input name="client" autocomplete="off" spellcheck="false" required maxlength="128" pattern="[a-zA-Z0-9_\\-]{10,128}"></label>
      <p class="connect-copy">A autorização fica no chaveiro do sistema. O Monk Tracker só consulta sua conta.</p>`,
      values=>job('Trakt','Solicitando código…',native('trakt',{action:'begin',client:values.client}),activate),'Gerar código');
  }
  function show(provider){
    if(state.active!=='personal'){
      const form=modal('Perfil pessoal','<p>Use seu perfil pessoal para importar títulos. Os exemplos da Sofia ficarão separados.</p>',switchProfile,'Usar meu perfil');
      return form;
    }
    if(provider==='goodreads')return fromFile(provider);
    const form=modal('Trakt',`<p class="connect-copy">Importe filmes e séries da sua lista e do histórico. A atualização não altera a conta no Trakt.</p>
      <button type="button" class="secondary" data-trakt="connect">Vincular conta</button>
      <button type="button" class="secondary" data-trakt="file">Importar JSON sem conectar</button>
      <button type="button" class="connect-link" data-trakt="disconnect">Desconectar conta</button>
      <small class="connect-copy">Monk Tracker usa o Trakt e não é endossado nem certificado pelo Trakt.</small>`,sync,'Atualizar do Trakt');
    form.querySelector('[data-trakt=connect]').onclick=connect;
    form.querySelector('[data-trakt=file]').onclick=()=>fromFile('trakt');
    form.querySelector('[data-trakt=disconnect]').onclick=()=>confirmAction('Desconectar Trakt?','Os títulos já salvos continuarão no seu perfil.',()=>{
      job('Trakt','Removendo a conexão…',native('trakt',{action:'disconnect'}),data=>message('Trakt',data.revoked?'Conta desconectada.':'Conexão removida deste computador. Confira a revogação no Trakt.'));
    });
  }
  document.addEventListener('click',event=>{
    const data=event.target.closest('button')?.dataset;
    if(!data)return;
    if(data.connect)show(data.connect);
    if(data.external)open(data.external);
    if(data.libraryPage)open(data.libraryPage,{id:Number(data.libraryId)});
  });
  return {button,settings,byRemote,preview,merge};
})();
