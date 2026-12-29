import {startReader, resolveItem, difficulty} from './bank.js';
import {esc, fileAt, fileUrl, linkAttrs, pdfUrl} from './common.js';
import {createFilters} from './filters.js';
import {pictures, prompt, solution, mountPictures, drawPrompt, zoom} from './media.js';
import {clearMotion, mountMotion} from './motion.js';

const $ = id => document.getElementById(id);
const reader = $('reader');
const tabs = [...document.querySelectorAll('.view-tab')];
const mobile = matchMedia('(max-width:760px)');
const pageSize = 20;
const params = {query:'s', kind:'kind', region:'region', year:'year', diff:'diff'};
const source = paper => [paper.region, paper.year, paper.kind].filter(Boolean).join(' · ');
const label = item => item.q.displayNumber ? `${item.q.displayNumber} · ${item.label}` : item.label;
const topic = item => item.paths[0].join(' › ');

function heading(paper, item, q) {
  const original = pdfUrl(fileAt(paper, paper.file), q?.start || 1);
  return `<div class="reader-head">
    <button class="small-button back-list" type="button">返回</button>
    <div class="reader-title"><strong>${esc(paper.title)}</strong><small>${esc(source(paper))}</small></div>
    <div class="reader-actions" data-paper="${esc(paper.id)}"${item ? ` data-question="${esc(item.n)}"` : ''}>
      ${item ? '<button type="button" class="small-button" data-directory aria-label="题号目录"><span class="wide-label">题号</span>目录</button>' : ''}
      ${original ? `<a class="small-button" ${linkAttrs(original)}>打开原卷<span class="wide-label" aria-hidden="true"> ↗</span></a>` : ''}
    </div></div>`;
}

function historyDownloads(paper) {
  const exam = fileUrl(fileAt(paper, paper.file));
  const answer = fileUrl(fileAt(paper, paper.answer));
  const link = (url, name) => url ? `<a class="small-button" href="${esc(url)}" download="${name}">${name}</a>` : '';
  if (exam === answer) return link(exam, '试题（含解答）.pdf');
  return link(exam, '试题.pdf') + link(answer, '解答.pdf');
}

function directory(paper, filters) {
  const rows = paper.items.map(item => {
    const hit = filters.active() && filters.matches(item);
    return `<button type="button" class="question-row${hit ? ' hit' : ''}" data-jump="${esc(item.n)}" data-index="${item.position}">
      <span class="question-no">${esc(label(item))}</span><span class="question-topic">${esc(topic(item))} · ${esc(item.diff)}</span></button>`;
  });
  const downloadsOnly = paper.subject === 'history';
  const links = downloadsOnly ? historyDownloads(paper)
    : paper.files.filter(fileUrl).map(f => `<a class="small-button" ${linkAttrs(fileUrl(f))}>${esc(f.name)}</a>`).join('');
  const contents = `<section class="question-list">${rows.join('')}</section><div class="attachments">${links}</div>`;
  if (downloadsOnly) return contents;
  const answers = pictures(paper.answerPages, '整卷答案', true);
  return contents + pictures(paper.pages, '原卷', true)
    + (answers ? `<details class="answer-details"><summary>整卷答案</summary>${answers}</details>` : '');
}

function focusPanel(item, filters) {
  const describe = path => {
    const value = esc(path.join(' › '));
    return filters.active() && filters.pathMatches(path) && filters.matches(item) ? `<mark>${value}</mark>` : value;
  };
  const paths = item.paths.map(describe);
  const shared = item.shared.filter(path => filters.topicActive() && filters.pathMatches(path));
  if (shared.length) paths.push('整题：' + shared.map(describe).join('；'));
  else if (paths[0] === '待核' && item.shared.length) paths.push('整题：' + describe(item.shared[0]));
  const buttons = item.siblings.map(sibling => {
    const current = sibling === item;
    const hit = item.paper.subject !== 'physics' && filters.active() && filters.matches(sibling);
    const key = sibling.focus ? `data-part="${esc(sibling.focus)}"` : `data-jump="${esc(sibling.n)}"`;
    return `<button type="button" class="small-button${current ? ' here' : ''}${current || hit ? ' marked' : ''}"
      ${key} data-index="${sibling.position}" aria-pressed="${current}" aria-label="第 ${esc(sibling.label)} 题">${esc(sibling.tab)}</button>`;
  });
  return `<div class="focus-top"><strong class="focus-title">第 ${esc(label(item))} 题</strong><span>预估难度 · ${esc(item.diff)}</span></div>
    <div class="focus-topic" aria-live="polite">${paths.join('；')}</div>
    ${buttons.length > 1 ? `<div class="group-nav" role="group" aria-label="小问考点">${buttons.join('')}</div>` : ''}`;
}

function steps(item) {
  const total = item.paper.items.length;
  return `<button type="button" class="small-button" data-step="-1" ${item.position ? '' : 'disabled'}>上一题</button>
    <span>${item.position+1} / ${total}</span>
    <button type="button" class="small-button" data-step="1" ${item.position+1 === total ? 'disabled' : ''}>下一题</button>`;
}

function pagination(current, total) {
  if (total <= 1) return '';
  const button = (page, name, aria) => `<button class="page-button${page === current ? ' active' : ''}" type="button"
    data-page="${page}" ${page < 1 || page > total ? 'disabled' : ''} ${page === current ? 'aria-current="page"' : ''}
    aria-label="${aria}">${name}</button>`;
  const first = Math.max(1, Math.min(current-2, total-4));
  const pages = [button(current-1, '‹', '上一页')];
  for (let n=first; n <= Math.min(total, first+4); n++) pages.push(button(n, n, `第 ${n} 页`));
  pages.push(button(current+1, '›', '下一页'));
  return pages.join('');
}

startReader(store => {
  const state = {};
  const filters = createFilters(store, state, change);
  let paper, item, displayed, results = [];

  function writeUrl() {
    const p = new URLSearchParams({view:state.view});
    if (paper && (!mobile.matches || document.body.classList.contains('reading'))) {
      p.set('paper', paper.id);
      if (item) p.set('q', item.n);
      if (item?.focus) p.set('part', item.focus);
    }
    for (const [key, name] of Object.entries(params)) if (state[key]) p.set(name, state[key]);
    state.topics.forEach((value,i) => { if (value) p.set(`t${i+1}`, value); });
    if (state.motion) p.set('motion', '1');
    if (state.page > 1) p.set('page', state.page);
    const hash = '#' + p.toString();
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }

  function restore() {
    const p = new URLSearchParams(location.hash.slice(1) || location.search);
    for (const [key, name] of Object.entries(params)) state[key] = p.get(name) || '';
    if (state.diff) state.diff = difficulty(state.diff);
    const path = (p.get('topic') || '').split('/');
    state.topics = Array.from({length:4}, (_,i) => p.get(`t${i+1}`) || path[i] || '');
    state.motion = Boolean(store.profile.motion && p.get('motion') === '1');
    const q = p.get('q') || p.get('question');
    state.view = state.motion || p.get('view') === 'questions' || (!p.has('view') && q) ? 'questions' : 'papers';
    const page = Number(p.get('page'));
    state.page = Number.isSafeInteger(page) && page > 0 ? page : 1;
    filters.hydrate();
    paper = store.findPaper(p.get('paper') || '');
    if (!filters.includes(paper)) paper = null;
    item = paper && q ? resolveItem(paper, q, p.get('part'), filters.matches) : null;
    document.body.classList.toggle('reading', mobile.matches && Boolean(paper));
    update({first: !paper, locate: Boolean(item) && !p.has('page'), sync: Boolean(paper)});
  }

  function resultRow(entry, i) {
    const p = entry.paper;
    const active = entry.q ? item === entry : paper === p;
    const question = entry.q ? ` data-question="${esc(p.id)}::${esc(entry.n)}" data-focus="${esc(entry.focus)}"` : '';
    const title = entry.q ? `第 ${label(entry)} 题` : p.title;
    const meta = entry.q ? `<span>${esc(p.title)}</span><span>${esc(topic(entry))}</span><span class="difficulty-tag">${esc(entry.diff)}</span>`
      : `<span>${esc(p.region)}</span><span>${p.items.length} 道题</span>`;
    return `<button type="button" class="result-item${active ? ' selected' : ''}" data-result="${i}" data-paper="${esc(p.id)}"${question}>
      <span class="item-heading"><span class="item-title">${esc(title)}</span><span class="item-arrow" aria-hidden="true">›</span></span>
      <span class="item-meta"><span class="type-tag">${esc(p.kind)}</span>${meta}</span></button>`;
  }

  function renderList(locate = false) {
    const questions = state.view === 'questions';
    if (locate) {
      const i = questions ? results.indexOf(item) : results.findIndex(entry => entry.paper === paper);
      if (i >= 0) state.page = 1 + Math.floor(i / pageSize);
    }
    const total = Math.max(1, Math.ceil(results.length / pageSize));
    state.page = Math.min(state.page, total);
    const start = (state.page-1) * pageSize;
    const slice = results.slice(start, start+pageSize);
    $('resultCount').textContent = `${results.length} ${questions ? '道题' : '份试卷'}`;
    $('content').innerHTML = slice.length
      ? `<div class="result-list">${slice.map((entry,i) => resultRow(entry, start+i)).join('')}</div>`
      : '<div class="empty-state">没有符合条件的结果</div>';
    $('pagination').innerHTML = pagination(state.page, total);
  }

  function renderReader() {
    clearMotion();
    displayed = null;
    if (!paper) {
      reader.innerHTML = '<div class="reader-empty">选择试卷或题目</div>';
      return;
    }
    const rows = item ? store.questions(paper, reader, renderReader, closeReader) : paper.questions;
    if (!rows) return;
    const q = item && rows[item.index];
    const motion = q?.__hasMotion ? '<section class="motion-slot" data-physics-motion aria-label="运动演示"></section>' : '';
    const body = item
      ? `<section class="question-focus">${focusPanel(item, filters)}</section>${prompt(paper,q)}${motion}${solution(q,item)}`
      : directory(paper, filters);
    reader.innerHTML = heading(paper,item,q) + `<div class="reader-body">${body}</div>`
      + (item ? `<div class="reader-footer">${steps(item)}</div>` : '');
    displayed = q;
    mountPictures(reader.querySelector('.reader-body'), store, item, q);
    if (motion) mountMotion(reader.querySelector('[data-physics-motion]'), paper, q);
  }

  function update(options) {
    const {first, locate, sync} = options;
    $('pageTitle').textContent = state.view === 'questions' ? '逐题' : '试卷';
    for (const tab of tabs) {
      const active = tab.dataset.view === state.view;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      if (active) $('content').setAttribute('aria-labelledby', tab.id);
    }
    if (store.waitForSearch(state.query, () => update(options))) {
      if (first) { paper = item = null; }
      renderReader();
      return;
    }
    results = filters.results();
    if (first) {
      const entry = results[(state.page-1)*pageSize] || results[0];
      paper = entry?.paper;
      item = entry?.q ? entry : null;
    }
    renderList(locate);
    if (sync) writeUrl();
    renderReader();
  }

  function change(hydrate = true) {
    state.page = 1;
    if (hydrate) filters.hydrate();
    update({first:true, sync:true});
  }

  function choose(nextPaper, nextItem, focusTab = false) {
    const same = displayed && item && nextItem && nextItem.q === item.q;
    paper = nextPaper;
    item = nextItem;
    renderList(true);
    writeUrl();
    if (same) {
      // Focus only: preserve the open answer, animation, account controls and report state.
      const panel = reader.querySelector('.question-focus');
      panel.innerHTML = focusPanel(item, filters);
      reader.querySelector('.reader-footer').innerHTML = steps(item);
      if (displayed.clips?.length) drawPrompt(reader, store, item, displayed);
      if (focusTab) panel.querySelector('.here')?.focus({preventScroll:true});
      else reader.querySelector('.reader-body').scrollTop = 0;
    } else renderReader();
  }

  function closeReader() {
    document.body.classList.remove('reading');
    writeUrl();
    $('content').querySelector('.selected')?.focus({preventScroll:true});
  }
  $('content').addEventListener('click', event => {
    const button = event.target.closest('[data-result]');
    if (!button) return;
    const entry = results[button.dataset.result];
    if (mobile.matches) document.body.classList.add('reading');
    choose(entry.paper, entry.q ? entry : null);
    if (mobile.matches) reader.focus();
  });
  $('pagination').addEventListener('click', event => {
    const button = event.target.closest('[data-page]');
    if (!button || button.disabled) return;
    state.page = Number(button.dataset.page);
    renderList(); writeUrl(); window.scrollTo(0,0);
  });
  reader.addEventListener('click', event => {
    const target = event.target.closest('button, [data-zoom]');
    if (!target || target.disabled) return;
    if (target.hasAttribute('data-zoom')) return zoom(target);
    if (target.matches('.back-list')) return closeReader();
    if (target.hasAttribute('data-directory')) return choose(paper,null);
    if (target.hasAttribute('data-index')) return choose(paper, paper.items[target.dataset.index], Boolean(target.closest('.group-nav')));
    if (target.hasAttribute('data-step')) choose(paper, paper.items[item.position + Number(target.dataset.step)]);
  });
  reader.addEventListener('keydown', event => {
    if (event.target.hasAttribute('data-zoom') && ['Enter',' '].includes(event.key)) {
      event.preventDefault(); zoom(event.target);
    }
  });
  for (const tab of tabs) {
    tab.onclick = () => {
      if (tab.dataset.view === state.view) return;
      state.view = tab.dataset.view;
      if (state.view === 'papers') state.motion = false;
      change();
    };
    tab.onkeydown = event => {
      if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      const other = tabs.find(t => t !== tab);
      other.click(); other.focus();
    };
  }
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && document.body.classList.contains('reading') && !document.querySelector('dialog[open]')) closeReader();
  });
  window.addEventListener('popstate', restore);
  restore();
});
