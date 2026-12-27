(() => {
  'use strict';
  const prefix = '/api/account/v1';
  const nav = document.querySelector('#account-nav');
  const root = document.querySelector('#account-root');
  let me;
  let unavailable = '';
  const page = new URLSearchParams(location.search).get('view') || 'profile';
  const e = (tag, text, attrs = {}) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
    return node;
  };
  const link = (text, href) => e('a', text, {href});
  const button = (text, type = 'button') => e('button', text, {type});
  async function api(path, method = 'GET', body, extraHeaders = {}) {
    const headers = {...extraHeaders};
    if (body && !(body instanceof FormData)) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(body); }
    if (me?.csrf && method !== 'GET') headers['X-CSRF-Token'] = me.csrf;
    const res = await fetch(prefix + path, {method, headers, body, credentials: 'same-origin', cache: 'no-store'});
    if (res.status === 204) return null;
    if (!res.headers.get('content-type')?.includes('application/json')) {
      throw Object.assign(new Error('账号服务暂不可用'), {status: res.status});
    }
    const value = await res.json();
    if (!res.ok) throw Object.assign(new Error(value.message || '请求失败'), {status: res.status, code: value.code});
    return value;
  }
  const notice = e('div', null, {id:'account-toast', role:'status', 'aria-live':'polite', 'aria-atomic':'true'});
  notice.hidden = true;
  document.body.append(notice);
  let timer;
  function dismiss() {
    clearTimeout(timer);
    notice.hidden = true;
    notice.replaceChildren();
  }
  function scheduleDismiss() {
    clearTimeout(timer);
    if (!notice.hidden) timer = setTimeout(dismiss, 4200);
  }
  function toast(message, action) {
    dismiss();
    notice.hidden = false;
    notice.append(e('span', message || '请求失败'));
    if (action) notice.append(action);
    scheduleDismiss();
  }
  function loginPrompt() {
    toast('请登陆后使用', link('登录', '/account'));
  }
  notice.addEventListener('pointerenter', () => clearTimeout(timer));
  notice.addEventListener('pointerleave', () => { if (!notice.contains(document.activeElement)) scheduleDismiss(); });
  notice.addEventListener('focusin', () => clearTimeout(timer));
  notice.addEventListener('focusout', scheduleDismiss);
  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && !notice.hidden && !document.querySelector('dialog[open]')) {
      ev.stopPropagation();
      dismiss();
    }
  }, true);
  for (const event of ['pagehide','hashchange','popstate']) window.addEventListener(event, () => dismiss());
  function navView() {
    if (!nav) return;
    nav.replaceChildren();
    for (const [label, screen] of [['做题本','notebook'], ['错题本','wrong'], ['收藏','favorites']]) {
      const a = link(label, `/account?view=${screen}`);
      a.addEventListener('click', event => { if (!me) { event.preventDefault(); loginPrompt(); } });
      nav.append(a);
    }
    const a = link(me ? null : '登录', '/account');
    if (me) {
      const icon = me.avatar ? e('img', null, {src: me.avatar, alt: ''}) : e('span', null, {class: 'account-avatar', 'aria-hidden': 'true'});
      a.append(icon, e('span',me.nickname,{class:'account-nickname'}));
    }
    nav.append(a);
    if(!me)nav.append(link('注册','/account?view=register'));
  }
  function field(form, label, attrs) {
    const node = e('input', null, attrs), container = e('label', label);
    container.append(node); form.append(container);
    return node;
  }
  function phone(form, label = '手机号') { return field(form, label, {type:'tel', inputmode:'numeric', pattern:'1[0-9]{10}', required:'', autocomplete:'tel'}); }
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
  function password(form, label = '密码', mode = 'new-password', idSuffix = '') {
    const input=field(form,label,{type:'password',required:'',autocomplete:mode,maxlength:'128'});
    input.id=`pw-${form.querySelector('h2').textContent}${idSuffix}`;
    input.parentElement.htmlFor=input.id;
    return passwordEye(input);
  }
  function confirmedPassword(form, label) {
    const input = password(form, label);
    const confirmation = password(form, '确认密码', 'new-password', '-confirm');
    return () => {
      if (input.value !== confirmation.value) {
        confirmation.focus();
        throw new Error('两次输入的密码不一致');
      }
      return input.value;
    };
  }
  function form(title) {
    const f = e('form'), msg = e('p', null, {class:'account-message', role:'status'});
    f.append(e('h2', title)); root.append(f);
    return [f, msg];
  }
  function submit(f, msg, text, handler) {
    const b = button(text,'submit'); f.append(b,msg);
    f.addEventListener('submit', async ev => {
      ev.preventDefault(); if (b.disabled) return;
      b.disabled = true; msg.textContent = '';
      try { await handler(); } catch (err) { msg.textContent = err.message; }
      finally { b.disabled = false; }
    });
  }
  function otp(f, msg, number, purpose, label = '验证码') {
    const b = button('发送验证码'); f.append(b);
    const input = field(f,label,{inputmode:'numeric',pattern:'[0-9]{4,8}',required:'',autocomplete:'one-time-code'});
    let id, sentTo;
    b.addEventListener('click', async () => {
      if (!number()) { msg.textContent = '请先输入手机号'; return; }
      b.disabled = true; msg.textContent = '';
      try {
        const n = number();
        const data = await api('/sms/challenges','POST',{phone:n,purpose});
        id = data.challenge_id; sentTo = n;
        const deadline = Date.now() + data.retry_after*1000;
        b.textContent = `${data.retry_after}s`;
        const timer = setInterval(() => {
          const seconds = Math.ceil((deadline-Date.now())/1000);
          if (seconds<=0 || !b.isConnected) { clearInterval(timer); b.disabled=false; b.textContent='发送验证码'; }
          else b.textContent=`${seconds}s`;
        },250);
      } catch (err) { b.disabled = false; msg.textContent = err.message; }
    });
    return () => {
      if (!id || sentTo !== number()) throw new Error('请先用当前手机号获取验证码');
      return {challenge_id:id,code:input.value};
    };
  }
  const go = () => location.assign('/account');
  function authView(mode = 'password') {
    root.replaceChildren(e('h1','账号'));
    const tabs = e('div',null,{class:'account-tabs'});
    for (const [id, text] of [['password','密码登录'],['login','验证码登录'],['register','注册'],['reset-password','重置密码']]) {
      const b = button(text); b.disabled = mode === id; b.onclick = () => authView(id); tabs.append(b);
    }
    root.append(tabs);
    const [f,msg] = form(tabs.querySelector('button:disabled').textContent), n = phone(f);
    if (mode === 'password') {
      const pw = password(f,'密码','current-password');
      submit(f,msg,'登录',async () => { await api('/sessions','POST',{phone:n.value,password:pw.value}); go(); });
      return;
    }
    const verify = otp(f,msg,()=>n.value,mode);
    const nick = mode === 'register' ? field(f,'昵称',{required:'',maxlength:'40'}) : null;
    const readPassword = mode !== 'login' ? confirmedPassword(f, mode === 'register' ? '密码' : '新密码') : null;
    submit(f,msg,mode === 'register' ? '注册' : mode === 'login' ? '登录' : '重置密码',async () => {
      const password = readPassword?.();
      const value = verify();
      if (mode === 'login') await api('/sessions','POST',{phone:n.value,otp:value});
      else if (mode === 'register') await api('/accounts','POST',{phone:n.value,nickname:nick.value,password,...value});
      else await api('/password-resets','POST',{phone:n.value,password,...value});
      go();
    });
  }
  function profile() {
    root.replaceChildren(e('h1',me.nickname));
    const summary = e('section');
    summary.append(e('p',me.phone),e('p',`今日额度：试卷 ${me.grading.paper.used}/${me.grading.paper.max} · 单题 ${me.grading.question.used}/${me.grading.question.max}`),link('判卷历史','/account?view=jobs'));
    root.append(summary);
    {
      const [f,msg] = form('头像与昵称'), nick = field(f,'昵称',{required:'',maxlength:'40',value:me.nickname});
      const photo = field(f,'JPG 头像',{type:'file',accept:'image/jpeg,.jpg,.jpeg'});
      submit(f,msg,'保存',async () => {
        if(photo.files.length){const body=new FormData();body.set('avatar',photo.files[0]);await api('/me/avatar','PUT',body);}
        await api('/me','PATCH',{nickname:nick.value});go();
      });
    }
    for (const [title,purpose] of [['修改密码','change-password'],['修改手机号','old-phone'],['注销账号','delete-account']]) {
      const [f,msg] = form(title), old = phone(f,'当前绑定手机号'), proof = otp(f,msg,()=>old.value,purpose);
      if (purpose === 'old-phone') {
        const next = phone(f,'新手机号'), nextProof = otp(f,msg,()=>next.value,'new-phone','新手机号验证码');
        submit(f,msg,title,async()=>{await api('/me/phone','PUT',{phone:next.value,old:proof(),new:nextProof()});go();});
      } else if (purpose === 'change-password') {
        const readPassword = confirmedPassword(f,'新密码');
        submit(f,msg,title,async()=>{await api('/me/password','PUT',{password:readPassword(),...proof()});go();});
      } else {
        submit(f,msg,title,async()=>{if(window.confirm('注销后将删除账号数据，确定注销？')){await api('/me','DELETE',proof());go();}});
      }
    }
    const out = button('退出登录');out.onclick=async()=>{await api('/sessions/current','DELETE');go();};root.append(out);
  }
  const subjects = {math:'数学',geography:'地理',physics:'物理',politics:'政治',chemistry:'化学',biology:'生物',history:'历史'};
  function targetHref(item){
    const params=new URLSearchParams({view:item.kind==='question'?'questions':'papers',paper:item.locator.paper});
    if(item.kind==='question')params.set('q',item.locator.question);
    return `/${item.subject}.html#${params}`;
  }
  function renderReport(body,markdown){
    const lines=markdown.split('\n');body.replaceChildren();
    const cells=line=>line.slice(1,-1).split(/(?<!\\)\|/).map(x=>x.trim().replace(/\\\|/g,'|'));
    for(let i=0;i<lines.length;i++){
      const line=lines[i];if(!line.trim())continue;
      if(/^##\s/.test(line)){body.append(e('h3',line.slice(3)));continue;}
      if(line.startsWith('|')&&/^\|(?: *--- *\|)+$/.test(lines[i+1]||'')){
        const frame=e('div',null,{class:'account-report-table'}),tab=e('table'),head=e('thead'),row=e('tr'),tbody=e('tbody');
        for(const label of cells(line))row.append(e('th',label,{scope:'col'}));
        head.append(row);tab.append(head,tbody);frame.append(tab);body.append(frame);i++;
        while(lines[i+1]?.startsWith('|')){
          const tr=e('tr'),data=cells(lines[++i]);
          data.forEach((value,j)=>tr.append(e(j?'td':'th',value,j?{}:{scope:'row'})));tbody.append(tr);
        }
        continue;
      }
      body.append(e('p',line.trimStart()));
    }
  }
  function reportView(row, kind){
    const box=e('details'), body=e('div',null,{class:'account-report'});
    box.append(e('summary',row.mapped?'整卷题目报告':'判卷报告'));
    let pending;
    const load = () => pending ??= api(row.url.slice(prefix.length)).then(report => report.markdown).catch(err => {
      pending = undefined;
      throw err;
    });
    if (kind === 'paper' && !row.mapped) {
      const download = button('导出');
      download.className = 'small-button paper-report-export';
      download.onclick = async () => {
        if (download.disabled) return;
        download.disabled = true;
        try {
          const markdown = await load();
          const url = URL.createObjectURL(new Blob([markdown], {type:'text/markdown;charset=utf-8'}));
          const id = String(row.id).replace(/[^a-zA-Z0-9_-]/g, '_');
          const anchor = e('a', null, {href:url, download:`整卷判卷报告-${id}.md`, hidden:''});
          document.body.append(anchor);
          try { anchor.click(); }
          finally {
            anchor.remove();
            setTimeout(() => URL.revokeObjectURL(url), 30000);
          }
        } catch (err) { toast(err.message); }
        finally { download.disabled = false; }
      };
      box.append(download);
    }
    box.append(body);
    box.addEventListener('toggle',async()=>{if(!box.open||body.dataset.loaded)return;
      try{renderReport(body,await load());body.dataset.loaded='true';}catch(err){body.textContent=err.message;}
    });return box;
  }
  async function lists(screen){
    root.replaceChildren(e('h1',({notebook:'做题本',favorites:'收藏',wrong:'错题本'})[screen]));
    const filters=e('section',null,{class:'account-filters','aria-label':'筛选'}), kind=e('select',null,{'aria-label':'栏目'}), subject=e('select',null,{'aria-label':'科目'}), levels=[];
    for(const [v,t] of [['all','全部'],['paper','试卷'],['question','逐题']])kind.append(e('option',t,{value:v}));
    if(screen==='wrong')kind.value='question';
    kind.hidden=screen==='wrong';
    subject.append(e('option','全部',{value:'all'}));
    for(const [v,t] of Object.entries(subjects))subject.append(e('option',t,{value:v}));
    filters.append(kind,subject); root.append(filters);
    for(let n=1;n<=3;n++){const d=e('select',null,{'aria-label':`${n}级考点`});levels.push(d);filters.append(d);}
    const items=e('ol',null,{class:'account-list'}), status=e('p',null,{role:'status'}), next=button('更多');root.append(items,status,next);
    let epoch=0, cursor;
    async function load(reset,changedLevel=-1){
      const current=++epoch;const query=new URLSearchParams({targetType:kind.value,subject:subject.value});
      if(reset){items.replaceChildren();cursor=null;next.hidden=true;levels.forEach((l,i)=>{l.hidden=kind.value!=='question';if(i>changedLevel)l.replaceChildren();});}
      const path=levels.map(l=>l.value).filter(Boolean);
      if(kind.value==='question'&&path.length)query.set('tagPath',JSON.stringify(path));
      if(cursor)query.set('cursor',cursor);
      try{
        const result=await api(`/${screen}?${query}`);if(current!==epoch)return;
        levels.forEach((l,i)=>{
          if(l.hidden)return;
          const old=path[i]||'';l.replaceChildren(e('option',`${i+1}级考点`,{value:''}));
          const tags=new Set(result.paths.filter(parts=>i===0||path.length>=i).filter(parts=>path.slice(0,i).every((v,j)=>parts[j]===v)).map(parts=>parts[i]).filter(Boolean));
          for(const value of [...tags].sort())l.append(e('option',value,{value}));l.value=old;
        });
        for(const item of result.items){
          const li=e('li'), line=e('div',null,{class:'account-list-row'});
          line.append(link(item.title,targetHref(item)));
          if(item.score!=null)line.append(e('span',`${item.score}/${item.maximum}`,{class:'account-score'}));
          else if(item.done)line.append(e('span','已做',{class:'account-done'}));
          if(screen==='favorites'||(screen==='wrong'&&item.manualWrong)){
            const remove=button(screen==='favorites'?'取消收藏':'移除手动标记');
            remove.setAttribute('aria-label',`${remove.textContent}：${item.title}`);
            remove.onclick=async()=>{
              remove.disabled=true;
              const id=encodeURIComponent(item.id);
              try{
                await api(screen==='favorites'?`/favorites/${item.kind}/${id}`:`/notebook/question/${id}/wrong`,'DELETE');
                await load(true,2);
              }catch(err){status.textContent=err.message;remove.disabled=false;}
            };
            line.append(remove);
          }
          li.append(line);for(const report of item.reports)li.append(reportView(report,item.kind));items.append(li);
        }
        cursor=result.next;next.hidden=!cursor;status.textContent=items.children.length?'':'暂无记录';
      }catch(err){if(current===epoch)status.textContent=err.message;}
    }
    kind.onchange=subject.onchange=()=>load(true);levels.forEach((l,i)=>{l.onchange=()=>load(true,i);});next.onclick=()=>load(false);await load(true);
  }
  function upload(kind,id,retry){
    const file=e('input',null,{type:'file',accept:kind==='paper'?'application/pdf,.pdf':'image/jpeg,.jpg,.jpeg'});file.multiple=kind==='question';
    file.onchange=async()=>{
      if(!file.files.length)return;
      if(!confirm('答卷将通过本机代理交由上游模型判分。本站在处理后清除原件，上游留存规则由服务商决定。是否提交？'))return;
      const data=new FormData();data.set('targetType',kind);data.set('targetId',id);for(const item of file.files)data.append('files',item);
      try{await api(retry?`/grading/jobs/${encodeURIComponent(retry)}/retry`:'/grading/jobs','POST',data,{'Idempotency-Key':crypto.randomUUID()});location.assign('/account?view=jobs');}
      catch(err){toast(err.message);}
    };file.click();
  }
  async function jobs(){
    root.replaceChildren(e('h1','判卷历史'));const list=e('ol'),next=button('更多');let cursor;root.append(list,next);
    const labels={accepted:'等待中',running:'判卷中',succeeded:'已完成',needs_review:'待核对',failed:'失败'};
    async function load(){
      try{const out=await api('/grading/jobs'+(cursor?'?cursor='+encodeURIComponent(cursor):''));
        for(const item of out.items){const li=e('li',`${item.title} · ${labels[item.state]}`);
          if(item.error)li.append(` · ${item.error}`);
          if(item.state==='failed'){
            const b=button('重新上传');li.append(' ',b);
            b.onclick=async()=>{
              b.disabled=true;
              try{
                const path=`/${item.kind}/${encodeURIComponent(item.target)}`;
                let t=await api('/targets'+path);
                if(t.preparation==='pending'){
                  await api('/grading/criteria'+path,'POST',{});
                  t=await api('/targets'+path);
                }
                if(t.eligible)upload(item.kind,item.target,item.id);
                else toast(t.preparation==='working'?'正在核验评分标准，请稍后重试':t.reason);
              }catch(err){toast(err.message);}finally{b.disabled=false;}
            };
          }
          if(item.report)li.append(reportView(item.report,item.kind));list.append(li);}
        cursor=out.next;next.hidden=!cursor;
      }catch(err){next.hidden=true;list.append(e('li',err.message));}
    }
    next.onclick=load;await load();
  }
  function readerReports(anchor, kind, rows) {
    const body=anchor.closest('#reader')?.querySelector('.reader-body');
    if(!body)return;
    const existing=new Map(Array.from(body.querySelectorAll(`details.reader-report[data-kind="${kind}"]`),
      box=>[box.dataset.reportUrl,box]));
    const boxes=rows.map(row=>{
      const box=existing.get(row.url) || reportView(row,kind);
      existing.delete(row.url);
      box.classList.add('reader-report');
      box.dataset.reportUrl=row.url;
      box.dataset.kind=kind;
      return box;
    });
    for(const box of existing.values())box.remove();
    if(!boxes.length)return;
    const answer=kind==='question' && body.querySelector('.answer-details:not(.pm), .pending-key');
    const after=answer || Array.from(body.querySelectorAll('.attachments')).at(-1);
    if(after)after.after(...boxes);
    else body.append(...boxes);
  }
  const mounted = new WeakMap();
  window.PaperShoreAccount = {mount(anchor, kind, id){
    if(!anchor||!id)return;
    const previous=mounted.get(anchor);if(previous?.id===id&&previous.kind===kind)return;previous?.node.remove();
    const node=e('span',null,{class:'paper-account-tools'});if(anchor.classList.contains('reader-actions'))anchor.prepend(node);else anchor.before(node);mounted.set(anchor,{node,id,kind});
    const action=text=>{const b=button(text);b.className='small-button paper-account-action';return b;};
    const favorite=action('收藏'),done=action('做过');
    let updating = false;
    done.onclick=async()=>{
      if(!me){loginPrompt();return;}
      if(!state || updating || state.graded || (state.done && !state.manual))return;
      updating=true;
      try {
        await api('/notebook'+base+'/manual-done',state.manual?'DELETE':'PUT');
        await Promise.all([refresh(),reloadBadges()]);
      } catch(err) {
        toast(err.message);
        if(err.code==='GRADED_PROGRESS_LOCKED')await Promise.all([refresh(),reloadBadges()]);
      } finally { updating=false; }
    };
    const wrong=action('记为错题');
    wrong.onclick=async()=>{
      if(!me){loginPrompt();return;}
      if(!state||wrong.disabled)return;
      wrong.disabled=true;
      try{await api('/notebook'+base+'/wrong',state.manualWrong?'DELETE':'PUT');await refresh();}
      catch(err){toast(err.message);}finally{wrong.disabled=Boolean(state?.gradedWrong&&!state.manualWrong);}
    };
    const grade = action('AI判卷');
    grade.classList.add('paper-grading-action');
    if (!me) grade.onclick = loginPrompt;
    else grade.disabled = true;
    node.append(grade);
    const appendActions=()=>{node.append(favorite,done);if(kind==='question')node.append(wrong);};
    appendActions();
    let state;
    const base=`/${kind}/${encodeURIComponent(id)}`;
    let revision=0, polling, requested=false;
    const refresh=async()=>{
      if(!me)return;
      clearTimeout(polling);
      const current=++revision;
      try{
        const target=await api('/targets'+base);
        if(current!==revision || !node.isConnected)return;
        state=target;
        node.replaceChildren();favorite.textContent=state.favorite?'取消收藏':'收藏';
        const preparing=state.preparation==='working';
        const pending=state.preparation==='pending';
        const reason = state.preparation === 'not_short' ? '本题型暂不支持单题判卷' : state.reason;
        grade.textContent = preparing ? '核验中…' : 'AI判卷';
        grade.disabled = preparing;
        grade.setAttribute('aria-disabled', String(!pending && !state.eligible));
        if (preparing) {
          polling = setTimeout(() => { if (node.isConnected) refresh(); }, 3000);
        } else if (pending) {
          grade.onclick = async () => {
            grade.disabled = requested = true;
            try {
              await api('/grading/criteria'+base,'POST',{});
              if (node.isConnected) await refresh();
            } catch (err) {
              grade.disabled = requested = false;
              if (node.isConnected) toast(err.message);
            }
          };
        } else if (state.eligible) {
          grade.onclick = () => upload(kind, id);
        } else {
          grade.onclick = () => {
            toast(reason);
            if (['error','incomplete','ready'].includes(state.preparation)) refresh();
          };
        }
        node.append(grade);
        if (requested && !pending && !preparing) {
          requested = false;
          toast(state.eligible ? '评标已就绪，请点击 AI判卷 上传答卷' : reason);
        }
        done.textContent=state.done?'已做':'做过';
        done.setAttribute('aria-pressed',String(state.done));
        done.disabled=state.graded || (state.done && !state.manual);
        wrong.textContent=state.manualWrong?'取消错题标记':state.gradedWrong?'已入错题本':'记为错题';
        wrong.disabled=Boolean(state.gradedWrong&&!state.manualWrong);
        wrong.setAttribute('aria-pressed',String(Boolean(state.manualWrong||state.gradedWrong)));
        appendActions();
        readerReports(anchor,kind,state.reports);
      } catch (err) {
        if (current !== revision || !node.isConnected) return;
        if (err.status === 401) { me = null; navView(); }
        grade.disabled = false;
        grade.removeAttribute('aria-disabled');
        grade.textContent = me ? '重试判卷状态' : 'AI判卷';
        grade.onclick = me ? refresh : loginPrompt;
        if (requested) toast(err.message);
      }
    };
    favorite.onclick=async()=>{if(!me){loginPrompt();return;}if(!state){toast('当前题目不可收藏');return;}try{await api('/favorites'+base,state.favorite?'DELETE':'PUT');await refresh();}catch(err){toast(err.message);}};
    ready.then(refresh);
  }};
  const ready = api('/me').then(value => { me = value; }).catch(err => {
    me = null;
    if (err.status !== 401) unavailable = err.code === 'READER_ONLY' ? '本地题库未启用账号服务' : '账号服务暂不可用';
  });
  const subject = location.pathname.slice(1).replace(/\.html$/, '');
  let reloadBadges = async()=>{};
  if (subjects[subject]) {
    let queued=false, version=0, completed=new Set();
    const paperId = paper => subject==='politics' ? paper.replace(/^(exam|mock):/,'') : paper;
    const doneKey = (paper,q) => JSON.stringify([paperId(paper),q ?? null]);
    function questionNo(paper,key){
      if(key==null)return null;
      const prefix=paper+'::';
      if(key.startsWith(prefix))key=key.slice(prefix.length);
      return subject==='politics' ? key.replace(/::[0-9]+$/,'') : key;
    }
    function badge(container,show){
      if(!container)return;
      const tag=container.querySelector(':scope > .done-tag');
      if(show && !tag)container.append(e('span','已做',{class:'done-tag'}));
      else if(!show && tag)tag.remove();
    }
    function paintBadges(paper){
      for(const item of document.querySelectorAll('#content .result-item[data-paper]')){
        const id=item.dataset.paper, q=questionNo(id,item.dataset.question);
        badge(item.querySelector('.item-meta'),completed.has(doneKey(id,q)));
      }
      for(const row of document.querySelectorAll('#reader .question-list .question-row')){
        const q = questionNo(paper || '', row.dataset.jump);
        badge(row.querySelector('.question-kind') || row.querySelector('.question-topic'),
          Boolean(paper && q && completed.has(doneKey(paper,q))));
      }
    }
    reloadBadges=async()=>{
      const current=++version;
      if(!me)return;
      try{
        const data=await api('/notebook/done?subject='+encodeURIComponent(subject));
        if(current!==version)return;
        completed=new Set(data.map(([paper,q])=>doneKey(paper,q)));
      }catch(err){
        if(current!==version)return;
        if(err.status===401)me=null;
        completed.clear();
      }
      schedule();
    };
    async function locate() {
      queued = false;
      const actions = document.querySelector('#reader .reader-actions');
      const paper = actions?.dataset.paper;
      paintBadges(paper);
      if (!paper) return;
      // Only the rendered parent question is an account target, never its focus tab.
      const question = actions.dataset.question;
      const key = doneKey(paper, question);
      if (actions.dataset.accountTarget === key) return;
      actions.dataset.accountTarget = key;
      const current = () => actions.isConnected && actions.dataset.accountTarget === key;
      await ready;
      if (!current() || unavailable) return;
      const kind = question ? 'question' : 'paper';
      if (!me) return window.PaperShoreAccount.mount(actions, kind, 'anonymous');
      const query = new URLSearchParams({subject, paper:paperId(paper)});
      if (question) query.set('question', question);
      try {
        const target = await api(`/target-id?${query}`);
        if (current()) window.PaperShoreAccount.mount(actions, target.kind, target.id);
      } catch (err) {
        if (!current()) return;
        if (err.status === 401) {
          me = null;
          navView();
          return window.PaperShoreAccount.mount(actions, kind, 'anonymous');
        }
        const retry = button('重试账号操作');
        retry.className = 'small-button';
        retry.onclick = () => { retry.remove(); delete actions.dataset.accountTarget; schedule(); };
        actions.prepend(retry);
      }
    }
    function schedule(){if(!queued){queued=true;requestAnimationFrame(locate);}}
    ready.then(reloadBadges);
    window.addEventListener('pageshow',event=>{if(event.persisted)reloadBadges();});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)reloadBadges();});
    const observer = new MutationObserver(schedule);
    for (const host of document.querySelectorAll('#content, #reader')) observer.observe(host, {childList:true});
    window.addEventListener('hashchange',schedule);window.addEventListener('popstate',schedule);schedule();
  }
  ready.then(async()=>{
    if (unavailable) {
      nav?.replaceChildren();
      root?.replaceChildren(e('p', unavailable), link('返回题库', '/'));
      return;
    }
    navView(); if(!root)return;
    if(!me){authView(page==='register'?'register':'password');return;}
    if(['favorites','notebook','wrong'].includes(page))await lists(page);else if(page==='jobs')await jobs();else profile();
  });
})();
