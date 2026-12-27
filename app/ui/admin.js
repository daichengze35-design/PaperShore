(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const login=$('login'), settings=$('settings'), detail=$('account-detail'), message=$('message');
  let csrf, cursor, selected, epoch=0;
  function passwordEye(input) {
    const frame=document.createElement('span');frame.className='password-field';
    const toggle=document.createElement('button');toggle.type='button';toggle.className='password-eye';
    toggle.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.8-7 10-7 10 7 10 7-3.8 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path class="eye-slash" d="M4 4l16 16"/></svg>';
    input.before(frame);frame.append(input,toggle);
    function show(visible){
      input.type=visible?'text':'password';
      toggle.setAttribute('aria-label',visible?'隐藏密码':'显示密码');
      toggle.setAttribute('aria-pressed',String(visible));
    }
    toggle.addEventListener('mousedown',ev=>ev.preventDefault());
    toggle.onclick=()=>show(input.type==='password');
    input.form?.addEventListener('reset',()=>show(false));
    input.form?.addEventListener('submit',()=>show(false));
    show(false);
    return input;
  }
  function maskPasswords(){
    document.querySelectorAll('.password-eye[aria-pressed="true"]').forEach(b=>b.click());
  }
  window.addEventListener('pagehide',maskPasswords);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)maskPasswords();});
  const removal=$('remove-account');
  passwordEye(login.elements.password);
  passwordEye(removal.elements.password);
  removal.addEventListener('submit',event=>{
    event.preventDefault();
    const account=selected;
    if(!account)return;
    const password=removal.elements.password.value;
    removal.reset();
    if(!window.confirm(`确定注销 ${account.nickname}（${account.phone}）？该账号及全部网站数据将被删除，无法撤销。`))return;
    const submit=removal.querySelector('button[type="submit"]');
    submit.disabled=true;
    handle(async()=>{
      await api(`/accounts/${encodeURIComponent(account.id)}/remove`,'POST',{password,confirm_id:account.id});
      if(selected===account){++epoch;selected=null;detail.hidden=true;$('phone').textContent='';$('progress').replaceChildren();}
      cursor=null;$('accounts').replaceChildren();await accounts();message.textContent='账号已注销';
    }).finally(()=>{submit.disabled=false;});
  });
  async function api(path,method='GET',body){
    const headers={};
    if(csrf&&method!=='GET')headers['X-Admin-CSRF']=csrf;
    if(body){headers['Content-Type']='application/json';body=JSON.stringify(body);}
    const r=await fetch('/api/admin'+path,{method,headers,body,cache:'no-store',credentials:'same-origin'});
    if(r.status===204)return null;
    const data=await r.json();
    if(!r.ok)throw Object.assign(new Error(data.message||'操作失败'),{status:r.status});return data;
  }
  function clearPassword(){
    const button=$('reveal-password'), output=$('revealed-password');
    button.textContent='查看密码';button.removeAttribute('aria-label');output.textContent='';output.hidden=true;
  }
  function screen(signed){
    ++epoch; login.hidden=signed;$('workspace').hidden=!signed;$('leave').hidden=!signed;
    detail.hidden=true;$('phone').textContent='';$('progress').replaceChildren();$('accounts').replaceChildren();$('more').hidden=true;
    clearPassword();removal.reset();settings.reset();cursor=null;selected=null;
  }
  async function handle(work){
    message.textContent='';
    try{await work();}catch(error){if(error.status===401&&csrf){csrf=null;screen(false);}message.textContent=error.message;}
  }
  function element(tag,text){const node=document.createElement(tag);node.textContent=text;return node;}
  async function config(){
    const data=await api('/settings');settings.elements.model.value=data.model;settings.elements.effort.value=data.effort;
    $('config-status').textContent=(data.has_api_key?'已保存 API Key':'未保存 API Key');
  }
  async function select(account){
    clearPassword();removal.reset();const token=++epoch;selected=account;detail.hidden=false;$('selected').textContent=account.nickname;
    $('phone').textContent=account.phone;$('progress').replaceChildren();$('progress-note').textContent='';
    const out=await api(`/accounts/${encodeURIComponent(account.id)}/progress`);
    if(token!==epoch)return;
    for(const item of out.items)$('progress').append(element('li',`${item.title} · ${item.graded?'已判卷':'手动已做'}`));
    if(!out.items.length)$('progress-note').textContent='暂无做题记录';
    if(out.more)$('progress-note').textContent='显示最近 100 条记录';
  }
  async function accounts(){
    const query=cursor?'?after='+encodeURIComponent(cursor):'';
    const out=await api('/accounts/list'+query,'POST',{});
    for(const row of out.items){const li=element('li',''),b=element('button',`${row.nickname} · ${row.phone}`);b.type='button';b.onclick=()=>handle(()=>select(row));li.append(b);$('accounts').append(li);}
    cursor=out.next;$('more').hidden=!cursor;
  }
  async function entered(session){csrf=session.csrf;screen(true);await config();await accounts();}
  login.addEventListener('submit',event=>{event.preventDefault();handle(async()=>{
    const username=login.elements.username.value,password=login.elements.password.value;login.elements.password.value='';
    await entered(await api('/session/login','POST',{username,password}));
  });});
  settings.addEventListener('submit',event=>{event.preventDefault();handle(async()=>{
    const form=settings.elements,payload={model:form.model.value,effort:form.effort.value};
    if(form.api_key.value)payload.api_key=form.api_key.value;
    form.api_key.value='';await api('/settings','PUT',payload);await config();message.textContent='已保存';
  });});
  $('reveal-password').onclick=()=>handle(async()=>{
    const account=selected;if(!account)return;
    const button=$('reveal-password'),output=$('revealed-password');
    if(!output.hidden){clearPassword();return;}
    const data=await api(`/accounts/${encodeURIComponent(account.id)}/password/reveal`,'POST',{});
    if(selected!==account)return;
    output.textContent=data.password;output.hidden=false;button.textContent='隐藏密码';
  });
  $('leave').onclick=()=>handle(async()=>{await api('/session','DELETE');csrf=null;screen(false);});
  $('more').onclick=()=>handle(accounts);
  api('/session').then(entered).catch(error=>{screen(false);if(error.status!==401)message.textContent=error.message;});
})();
