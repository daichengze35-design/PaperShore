(() => {
  'use strict';

  const bank = window.BANK && Array.isArray(window.BANK.papers) ? window.BANK : { papers: [] };
  const papers = bank.papers;
  const byId = new Map(papers.map(paper => [String(paper.id), paper]));
  const state = { view: 'papers', page: 1, pageSize: 20, selectedPaper: null, selectedQuestion: null, readerPageStart: 1, query: '', kind: '', region: '', year: '', topic1: '', topic2: '', topic3: '', topic4: '', difficulty: '', palette: 'rococo', mode: 'auto' };
  const $ = id => document.getElementById(id);
  const controls = { search: $('searchInput'), kind: $('kindFilter'), region: $('regionFilter'), year: $('yearFilter'), topic1: $('topic1'), topic2: $('topic2'), topic3: $('topic3'), topic4: $('topic4'), difficulty: $('difficultyFilter') };
  const text = value => value == null ? '' : String(value);
  const esc = value => text(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const uniq = values => [...new Set(values.map(text).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }));
  const topicParts = question => Array.isArray(question.topic) ? question.topic.map(text) : text(question.topic).split('/').map(value => value.trim()).filter(Boolean);
  const paperQuestion = (paper, question) => `${text(paper.id)}::${text(question.n)}`;
  const getSelected = () => state.selectedPaper ? byId.get(String(state.selectedPaper)) : null;
  const getQuestion = paper => paper && state.selectedQuestion != null ? (paper.questions || []).find(question => paperQuestion(paper, question) === state.selectedQuestion) || null : null;
  const fileAt = (paper, index) => index !== null && index !== undefined && index !== '' && Number.isInteger(Number(index)) && Number(index) >= 0 ? (paper.files || [])[Number(index)] || null : null;
  const paperFile = paper => fileAt(paper, paper.file);
  const answerFile = paper => fileAt(paper, paper.answer);
  const formatSource = paper => [paper.region, paper.year, paper.kind].filter(value => value != null && value !== '').join(' · ');
  const fileUrl = file => file && file.url ? String(file.url) : '';
  const linkAttrs = url => `href="${esc(url)}" target="_blank" rel="noopener"`;
  const setOptions = (select, label, values, selected) => {
    select.innerHTML = `<option value="">${esc(label)}</option>` + values.map(value => `<option value="${esc(value)}">${esc(value)}</option>`).join('');
    select.value = values.includes(selected) ? selected : '';
  };

  const all = papers.flatMap(paper => {
    const header = [paper.title, paper.region, paper.year, paper.kind, ...paper.files.map(f => f.name)].join(' ').toLowerCase();
    paper.search = header;
    return paper.questions.map(question => {
      question.parts = [question.topic, ...question.extra].map(path => path.split('/'));
      question.search = [question.n, question.text, question.context, question.topic, ...question.extra].join(' ').toLowerCase();
      return { paper, question, key: paperQuestion(paper, question) };
    });
  });
  const eligiblePaper = p => (!state.kind || p.kind===state.kind) && (!state.region || p.region===state.region) && (!state.year || String(p.year)===state.year);
  const hasFilter = () => Boolean(state.topic1 || state.topic2 || state.topic3 || state.topic4 || state.difficulty);
  function hitsQuestion(q) {
    return (!state.difficulty || q.diff===state.difficulty) && q.parts.some(parts => (!state.topic1 || state.topic1===parts[0]) && (!state.topic2 || state.topic2===parts[1]) && (!state.topic3 || state.topic3===parts[2]) && (!state.topic4 || state.topic4===parts[3]));
  }
  function matchingEntries() {
    const words = state.query.toLowerCase().split(/\s+/).filter(Boolean);
    const matches = (p,q) => hitsQuestion(q) && words.every(w => p.search.includes(w) || q.search.includes(w));
    if(state.view==='questions') return all.filter(({paper,question}) => eligiblePaper(paper) && matches(paper,question));
    return papers.filter(p => eligiblePaper(p) && ((!hasFilter() && words.every(w => p.search.includes(w))) || p.questions.some(q => matches(p,q)))).map(paper=>({paper,question:null,key:paper.id}));
  }

  function renderList() {
    const entries = matchingEntries();
    const pages = Math.max(1, Math.ceil(entries.length / state.pageSize));
    state.page = Math.min(state.page, pages);
    const start = (state.page - 1) * state.pageSize;
    const slice = entries.slice(start, start + state.pageSize);
    $('resultCount').textContent = `${entries.length} ${state.view === 'questions' ? '道题' : '份试卷'}`;
    $('pageTitle').textContent = state.view === 'questions' ? '逐题' : '试卷';
    document.querySelectorAll('.view-tab').forEach(tab => {
      const active = tab.dataset.view === state.view;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    if (!slice.length) {
      $('content').innerHTML = '<div class="empty-state">没有符合条件的结果</div>';
    } else {
      $('content').innerHTML = `<div class="result-list">${slice.map(({ paper, question, key }) => {
        const active = question ? state.selectedQuestion===key : state.selectedPaper===paper.id;
        const title = question ? `${question.n} · ${question.text.split(/(?:[ABCD][.、]|任务[一二三四]|第\d+页)/)[0].slice(0,80) || paper.title}` : paper.title;
        const parts = question ? topicParts(question) : [];
        return `<button type="button" class="result-item${active ? ' selected' : ''}" data-paper="${esc(paper.id)}"${question ? ` data-question="${esc(key)}"` : ''}><span class="item-heading"><span class="item-title">${esc(title)}</span><span class="item-arrow" aria-hidden="true">›</span></span><span class="item-meta"><span class="type-tag">${esc(paper.kind || '试卷')}</span><span>${esc(question ? paper.title : paper.region || '')}</span>${question ? `<span>${esc(parts.join(' / '))}</span><span class="difficulty-tag">${esc(question.diff || '待核')}</span>` : `<span>${(paper.questions || []).length} 道题</span>`}</span></button>`;
      }).join('')}</div>`;
      $('content').querySelectorAll('.result-item').forEach(button => button.addEventListener('click', () => {
        state.selectedPaper = String(button.dataset.paper);
        state.selectedQuestion = button.dataset.question || null;
        writeUrl(); renderList(); renderReader();
        if (matchMedia('(max-width:760px)').matches) { document.body.classList.add('reading'); $('reader').focus(); }
      }));
    }
    renderPagination(pages);
  }

  function renderPagination(pages) {
    if (pages < 2) { $('pagination').innerHTML = ''; return; }
    const list = [];
    list.push(`<button class="page-button" data-page="${state.page - 1}"${state.page <= 1 ? ' disabled' : ''} aria-label="上一页">‹</button>`);
    const lower = Math.max(1, Math.min(state.page - 2, pages - 4));
    const upper = Math.min(pages, lower + 4);
    for (let n = lower; n <= upper; n += 1) list.push(`<button class="page-button${n === state.page ? ' active' : ''}" data-page="${n}"${n === state.page ? ' aria-current="page"' : ''}>${n}</button>`);
    list.push(`<button class="page-button" data-page="${state.page + 1}"${state.page >= pages ? ' disabled' : ''} aria-label="下一页">›</button>`);
    $('pagination').innerHTML = list.join('');
    $('pagination').querySelectorAll('button').forEach(button => button.addEventListener('click', () => { state.page = Number(button.dataset.page); writeUrl(); renderList(); window.scrollTo(0,0); }));
  }

  function matchingTopics() {
    const eligible = papers.filter(paper => (!state.kind || text(paper.kind) === state.kind) && (!state.region || text(paper.region) === state.region) && (!state.year || text(paper.year) === state.year));
    return eligible.flatMap(paper => paper.questions.flatMap(question => question.parts.map(parts => ({parts,question}))));
  }

  function refreshFilters() {
    setOptions(controls.region, '全部省份', uniq(papers.filter(paper => !state.kind || text(paper.kind) === state.kind).map(paper => paper.region)), state.region);
    setOptions(controls.year, '全部年份', uniq(papers.filter(paper => (!state.kind || text(paper.kind) === state.kind) && (!state.region || text(paper.region) === state.region)).map(paper => paper.year)).reverse(), state.year);
    const topics = matchingTopics();
    setOptions(controls.topic1, '一级考点', uniq(topics.map(item => item.parts[0])), state.topic1);
    const level2 = topics.filter(item => !state.topic1 || item.parts[0] === state.topic1);
    setOptions(controls.topic2, '二级考点', uniq(level2.map(item => item.parts[1])), state.topic2);
    const level3 = level2.filter(item => !state.topic2 || item.parts[1] === state.topic2);
    setOptions(controls.topic3, '三级考点', uniq(level3.map(item => item.parts[2])), state.topic3);
    const last = state.topic3 ? uniq(level3.filter(item=>item.parts[2]===state.topic3).map(item=>item.parts[3])) : [];
    controls.topic4.parentElement.hidden = !last.length;
    setOptions(controls.topic4, '四级考点', last, state.topic4);
  }

  function pdfUrl(file, page) {
    const url = fileUrl(file);
    if (!url) return '';
    return `${url}${url.includes('#') ? '&' : '#'}page=${Math.max(1, Number(page) || 1)}&view=FitH`;
  }

  function groupQuestions(paper, current) {
    const all = paper.questions || [];
    if (!current || current.group == null || current.group === '') return current ? [current] : all;
    return all.filter(question => text(question.group) === text(current.group));
  }

  function renderReader() {
    const reader=$('reader'), paper=getSelected();
    if (!paper) {reader.innerHTML='<div class="reader-empty">选择试卷或题目</div>';return;}
    const current=getQuestion(paper), main=paperFile(paper), questions=paper.questions;
    const group=groupQuestions(paper,current), marked=group.filter(q=>hasFilter()?hitsQuestion(q):q===current);
    const preview=q=>esc((q.text||'').split(/(?:[ABCD][.、]|任务[一二三四]|第\d+页)/)[0].slice(0,90));
    const index=questions.indexOf(current);
    const switcher=group.map(q=>`<button class="small-button${marked.includes(q)?' marked':''}${q===current?' here':''}" data-jump="${esc(q.n)}" title="${esc(q.topic)}" aria-pressed="${q===current}">${esc(q.n)}</button>`).join('');
    const head=`<div class="reader-head"><button class="small-button back-list">返回</button><div class="reader-title"><strong>${esc(paper.title)}</strong><small>${esc(formatSource(paper))}</small></div><div class="reader-actions">${current?'<button class="small-button" data-directory>题号目录</button>':''}${main?`<a class="small-button" ${linkAttrs(pdfUrl(main,current?.start||1))}>打开原卷 ↗</a>`:''}</div></div>`;
    const directory=()=>`<section class="question-list">${questions.map(q=>`<button class="question-row${hasFilter()&&hitsQuestion(q)?' hit':''}" data-jump="${esc(q.n)}"><span class="question-no">${esc(q.n)}</span> <span class="question-topic">${esc(q.topic.split('/').join(' › '))} · ${esc(q.diff)}</span></button>`).join('')}</section><div class="attachments">${paper.files.map(f=>`<a class="small-button" ${linkAttrs(f.url)}>${esc(f.name)}</a>`).join('')}</div>`;
    let body='',footer='';
    if(current){
      const q=current,clips=q.clips||[];
      const status=hasFilter()&&marked.length?`命中：${esc(marked.map(q=>q.n).join('、')||'无')}`:`预估难度 · ${esc(q.diff)}`;
      const focus=`<section class="question-focus"><div class="focus-top"><strong class="focus-title">第 ${esc(q.n)} 题</strong><span>${status}</span></div><div class="focus-topic">${esc(q.topic.split('/').join(' › '))}${q.review && q.topic!=='待核'?' · 待校读':''}</div>${group.length>1?`<div class="group-nav">${switcher}</div>`:''}</section>`;
      const fallback=`<div class="pending">${preview(q)}<p>题面边界待核</p></div>`;
      const source=clips.length?`<div class="cut-paper">${clips.map((rect,j)=>`<figure class="paper-page"><canvas data-cut="${j}" tabindex="0" role="button" aria-label="放大第 ${esc(q.n)} 题图文 ${j+1}"></canvas></figure>`).join('')}</div>`:fallback;
      const answer=(q.solution||q.solutionImage)?`<details class="answer-details"><summary>查看答案 · ${esc(q.n)}</summary><div class="solution">${esc(q.solution)}${q.solutionImage?`<img alt="答案配图" src="${esc(q.solutionImage)}">`:''}</div></details>`:'<div class="pending-key">本问答案待核</div>';
      body=focus+source+answer;
      footer=`<div class="reader-footer"><button class="small-button" data-step="-1" ${index<=0?'disabled':''}>上一题</button><span>${index+1} / ${questions.length}</span><button class="small-button" data-step="1" ${index+1>=questions.length?'disabled':''}>下一题</button></div>`;
    }else body=directory();
    reader.innerHTML=head+`<div class="reader-body">${body}</div>`+footer;
    const jump=q=>{
      state.selectedQuestion=q?paperQuestion(paper,q):null;
      if(q&&state.view==='questions'){
        const k=matchingEntries().findIndex(entry=>entry.key===state.selectedQuestion);
        if(k>=0)state.page=1+Math.floor(k/state.pageSize);
      }
      writeUrl();renderList();renderReader();
    };
    reader.querySelector('.back-list').onclick=()=>document.body.classList.remove('reading');
    reader.querySelector('[data-directory]')?.addEventListener('click',()=>jump(null));
    reader.querySelectorAll('[data-jump]').forEach(el=>el.onclick=()=>jump(questions.find(q=>q.n===el.dataset.jump)));
    reader.querySelectorAll('[data-step]').forEach(el=>el.onclick=()=>jump(questions[index+Number(el.dataset.step)]));
    const detail=reader.querySelector('details');
    if(detail)detail.ontoggle=()=>{if(detail.open)detail.scrollIntoView({block:'nearest'});};
    reader.querySelectorAll('[data-cut]').forEach(canvas=>{
      const [page,x,y,right,bottom]=current.clips[Number(canvas.dataset.cut)];
      const image=new Image();
      image.onload=()=>{
        if(!canvas.isConnected)return;
        const w=image.naturalWidth,h=image.naturalHeight,left=Math.floor(x*w),top=Math.floor(y*h);
        canvas.width=Math.ceil(right*w)-left;canvas.height=Math.ceil(bottom*h)-top;
        const ctx=canvas.getContext('2d');ctx.drawImage(image,left,top,canvas.width,canvas.height,0,0,canvas.width,canvas.height);
        for(const q of marked){
          if(!q.pin||q.pin[0]!==page||q.pin[1]!==x||q.pin[2]<y||q.pin[2]>=bottom)continue;
          const cy=Math.round((q.pin[2]-y)*h);ctx.fillStyle='#e6851d';ctx.fillRect(canvas.width*.016,cy,Math.max(5,canvas.width*.007),Math.max(12,h*.018));
        }
        canvas.onclick=()=>openZoom(canvas);
        canvas.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openZoom(canvas)}};
      };
      image.onerror=()=>{canvas.parentNode.textContent='题图加载失败'};
      image.src=`pages/${encodeURIComponent(paper.id)}/${page}.webp`;
    });
  }
  function openZoom(origin){
    const modal=document.createElement('dialog');modal.className='cut-zoom';modal.innerHTML='<button autofocus>关闭</button><canvas></canvas>';
    const c=modal.querySelector('canvas');c.width=origin.width;c.height=origin.height;c.getContext('2d').drawImage(origin,0,0);
    modal.onclick=()=>modal.close();modal.onclose=()=>{modal.remove();origin.focus({preventScroll:true})};document.body.append(modal);modal.showModal();
  }
  function writeUrl() {
    const params = new URLSearchParams();
    params.set('view', state.view);
    if (state.selectedPaper) params.set('paper', state.selectedPaper);
    if (state.selectedQuestion) params.set('q', state.selectedQuestion.split('::').slice(1).join('::'));
    if (state.query) params.set('s', state.query);
    if (state.kind) params.set('kind', state.kind);
    if (state.region) params.set('region', state.region);
    if (state.year) params.set('year', state.year);
    if (state.topic1) params.set('t1', state.topic1);
    if (state.topic2) params.set('t2', state.topic2);
    if (state.topic3) params.set('t3', state.topic3);
    if (state.topic4) params.set('t4', state.topic4);
    if (state.difficulty) params.set('diff', state.difficulty);
    if (state.page > 1) params.set('page', String(state.page));
    history.replaceState(null, '', '#' + params.toString());
  }

  function restoreUrl() {
    const params = new URLSearchParams(location.hash.slice(1) || location.search);
    state.view = params.get('view') === 'questions' ? 'questions' : 'papers';
    state.query = params.get('s') || ''; state.kind = params.get('kind') || ''; state.region = params.get('region') || ''; state.year = params.get('year') || '';
    state.topic1 = params.get('t1') || ''; state.topic2 = params.get('t2') || ''; state.topic3 = params.get('t3') || ''; state.topic4 = params.get('t4') || ''; state.difficulty = params.get('diff') || '';
    state.page = Math.max(1, Number(params.get('page')) || 1);
    state.selectedPaper = state.selectedQuestion = null; const paperId = params.get('paper');
    if (paperId && byId.has(paperId)) {
      state.selectedPaper = paperId;
      const q = params.get('q');
      const paper = byId.get(paperId);
      const question = q && (paper.questions || []).find(item => text(item.n) === q);
      if (question) state.selectedQuestion = paperQuestion(paper, question);
    }
    controls.search.value = state.query; controls.kind.value = state.kind; controls.difficulty.value = state.difficulty;
    refreshFilters();
  }

  function bind() {
    document.querySelectorAll('.view-tab').forEach(tab => tab.addEventListener('click', () => { state.view = tab.dataset.view; state.page = 1; writeUrl(); renderList(); }));
    controls.search.addEventListener('input', () => { state.query = controls.search.value; state.page = 1; writeUrl(); renderList(); });
    controls.kind.addEventListener('change', () => { state.kind = controls.kind.value; state.region = ''; state.year = ''; state.topic1 = ''; state.topic2 = ''; state.topic3 = ''; state.topic4 = ''; state.page = 1; refreshFilters(); writeUrl(); renderList(); });
    controls.region.addEventListener('change', () => { state.region = controls.region.value; state.year = ''; state.topic1 = ''; state.topic2 = ''; state.topic3 = ''; state.topic4 = ''; state.page = 1; refreshFilters(); writeUrl(); renderList(); });
    controls.year.addEventListener('change', () => { state.year = controls.year.value; state.topic1 = ''; state.topic2 = ''; state.topic3 = ''; state.topic4 = ''; state.page = 1; refreshFilters(); writeUrl(); renderList(); });
    controls.topic1.addEventListener('change', () => { state.topic1 = controls.topic1.value; state.topic2 = ''; state.topic3 = ''; state.topic4 = ''; state.page = 1; refreshFilters(); writeUrl(); renderList(); });
    controls.topic2.addEventListener('change', () => { state.topic2 = controls.topic2.value; state.topic3 = ''; state.topic4 = ''; state.page = 1; refreshFilters(); writeUrl(); renderList(); });
    controls.topic3.addEventListener('change', () => { state.topic3=controls.topic3.value; state.topic4='';state.page=1;refreshFilters(); });
    controls.topic4.addEventListener('change',()=>{state.topic4=controls.topic4.value;state.page=1;});
    controls.difficulty.addEventListener('change', () => { state.difficulty = controls.difficulty.value; state.page = 1; writeUrl(); renderList(); });
    $('resetButton').addEventListener('click', () => { state.query = ''; state.kind = ''; state.region = ''; state.year = ''; state.topic1 = ''; state.topic2 = ''; state.topic3 = ''; state.topic4 = ''; state.difficulty = ''; state.page = 1; Object.values(controls).forEach(control => { if (control !== controls.search) control.value = ''; }); controls.search.value = ''; refreshFilters(); writeUrl(); renderList(); });
    document.querySelector('.filter-row').addEventListener('change',e=>{
      if(e.target.tagName!=='SELECT')return;
      if(hasFilter())state.view='questions';
      const sel = matchingEntries()[0]; state.selectedPaper=sel?.paper.id||null;state.selectedQuestion=sel?.question?sel.key:null;
      writeUrl();renderList();renderReader();
    });
    $('resetButton').addEventListener('click',()=>{state.selectedPaper=null;state.selectedQuestion=null;writeUrl();renderList();renderReader()});
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!document.querySelector('.zoom-overlay, dialog[open]'))document.body.classList.remove('reading')});
    $('settingsButton').addEventListener('click', () => $('settingsDialog').showModal());
    $('settingsDialog').addEventListener('change', event => {
      if (event.target.name === 'palette') state.palette = event.target.value;
      if (event.target.name === 'mode') state.mode = event.target.value;
      applyAppearance();
    });
    $('settingsDialog').addEventListener('click', event => { if (event.target === $('settingsDialog')) $('settingsDialog').close(); });
    window.addEventListener('popstate', () => { restoreUrl(); renderList(); renderReader(); });
  }

  function applyAppearance() {
    const root = document.documentElement;
    root.dataset.palette = state.palette; root.dataset.mode = state.mode;
    root.classList.remove('theme-dunhuang', 'theme-morandi', 'theme-claude', 'theme-slate');
    if (state.palette !== 'rococo') root.classList.add(`theme-${state.palette}`);
    $('settingsDialog').querySelectorAll('input[name="palette"]').forEach(input => { input.checked = input.value === state.palette; });
    $('settingsDialog').querySelectorAll('input[name="mode"]').forEach(input => { input.checked = input.value === state.mode; });
    try { localStorage.setItem('geo-bank-appearance', JSON.stringify({ palette: state.palette, mode: state.mode })); } catch (_) { /* file:// privacy modes may disable storage */ }
  }

  function loadAppearance() {
    try {
      const saved = JSON.parse(localStorage.getItem('geo-bank-appearance') || 'null');
      const palette = saved?.palette === 'thunder' ? 'slate' : saved?.palette;
      if (['rococo', 'dunhuang', 'morandi', 'claude', 'slate'].includes(palette)) state.palette = palette;
      if (saved && ['auto', 'light', 'dark'].includes(saved.mode)) state.mode = saved.mode;
    } catch (_) { /* appearance remains at defaults when storage is unavailable */ }
    applyAppearance();
  }

  restoreUrl(); loadAppearance(); bind();
  if(!state.selectedPaper && !location.hash && !location.search){
    const first = all.find(e=>e.paper.title==='2025年北京卷' && e.question.n==='16(1)') || all[0];
    if(first){state.selectedPaper=first.paper.id;state.selectedQuestion=first.key;}
  }
  renderList(); renderReader();
})();
