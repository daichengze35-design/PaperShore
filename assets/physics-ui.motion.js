window.PaperShoreBank.start('physics-motion', bank => {
  'use strict';

  const filters = window.PaperShoreFilters;

  const $ = id => document.getElementById(id);
  const papers = bank.papers(null).filter(paper => paper.kind === '高考');
  const byId = new Map(papers.map(paper => [String(paper.id), paper]));
  const state = {
    view: 'papers', page: 1, pageSize: 18, selectedPaper: null, selectedQuestion: null,
    query: '', region: '', year: '', topic1: '', topic2: '', topic3: '', difficulty: '', motion: false,
  };
  const controls = {
    search: $('searchInput'), region: $('regionFilter'), year: $('yearFilter'),
    topic1: $('topic1'), topic2: $('topic2'), topic3: $('topic3'), difficulty: $('difficultyFilter'),
  };
  let motionCleanup;

  const text = value => value == null ? '' : String(value);
  const esc = value => text(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const compareChinese = new Intl.Collator('zh-CN', { numeric: true }).compare;
  const unique = values => [...new Set(values.map(text).filter(Boolean))].sort(compareChinese);
  const questionsOf = paper => Array.isArray(paper?.questions) ? paper.questions.filter(question => question && typeof question === 'object') : [];
  const filesOf = paper => Array.isArray(paper?.files) ? paper.files : [];
  const paperKey = paper => String(paper.id);
  const questionKey = (paper, question) => `${paperKey(paper)}::${text(question.n)}`;
  const getSelectedPaper = () => state.selectedPaper == null ? null : byId.get(String(state.selectedPaper)) || null;
  const getSelectedQuestion = (paper, questions = questionsOf(paper)) => paper && state.selectedQuestion != null
    ? questions.find(question => questionKey(paper, question) === state.selectedQuestion) || null
    : null;
  const fileIndex = value => value !== null && value !== undefined && value !== '' && Number.isInteger(Number(value)) && Number(value) >= 0 ? Number(value) : -1;
  const paperFileIndex = paper => fileIndex(paper.file) < 0 ? 0 : fileIndex(paper.file);
  const fileAt = (paper, index) => fileIndex(index) < 0 ? null : filesOf(paper)[fileIndex(index)] || null;
  const paperFile = paper => fileAt(paper, paperFileIndex(paper));
  const answerFile = paper => fileAt(paper, paper.answer);

  function rootUrl(value) {
    const raw = text(value).trim();
    if (!raw) return '';
    try {
      const url = new URL(raw, `${window.location.origin}/`);
      if (url.origin !== window.location.origin || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) return '';
      return `${url.pathname}${url.search}${url.hash}`;
    } catch (_) {
      return '';
    }
  }

  function fileHref(file, page) {
    const safe = rootUrl(file?.url);
    if (!safe) return '';
    if (page == null || !Number.isFinite(Number(page)) || Number(page) < 1) return safe;
    const url = new URL(safe, `${window.location.origin}/`);
    url.hash = `page=${Math.max(1, Math.floor(Number(page)))}&view=FitH`;
    return `${url.pathname}${url.search}${url.hash}`;
  }

  function splitTopic(value) {
    if (Array.isArray(value)) return value.map(text).map(part => part.trim()).filter(Boolean);
    return text(value).split('/').map(part => part.trim()).filter(Boolean);
  }

  function appendTopicPaths(paths, value) {
    const path = splitTopic(value);
    if (path.length) paths.push(path);
  }

  function topicPaths(question) {
    const paths = [];
    appendTopicPaths(paths, question.topic);
    (Array.isArray(question.extra) ? question.extra : []).forEach(extra => appendTopicPaths(paths, extra));
    (Array.isArray(question.parts) ? question.parts : []).forEach(part => {
      if (!part) return;
      appendTopicPaths(paths, part.topic);
      (Array.isArray(part.extra) ? part.extra : []).forEach(extra => appendTopicPaths(paths, extra));
    });
    return paths;
  }

  function partTopicPaths(part) {
    const paths = [];
    if (part) {
      appendTopicPaths(paths, part.topic);
      (Array.isArray(part.extra) ? part.extra : []).forEach(extra => appendTopicPaths(paths, extra));
    }
    return paths;
  }

  function topicLabel(paths) {
    return paths.map(path => path.join(' / ')).filter(Boolean).join(' · ') || '考点待核';
  }

  function shortTopics(question) {
    const labels = topicPaths(question).map(path => path.slice(-2).join(' › '));
    return unique(labels).slice(0, 3);
  }

  function hasTopicFilter() {
    return Boolean(state.topic1 || state.topic2 || state.topic3);
  }

  function hasKnowledgeFilter() {
    return state.motion || hasTopicFilter() || Boolean(state.difficulty);
  }

  function pathMatches(path) {
    return (!state.topic1 || path[0] === state.topic1)
      && (!state.topic2 || path[1] === state.topic2)
      && (!state.topic3 || path[2] === state.topic3);
  }

  function questionMatches(question) {
    if (state.difficulty && filters.difficulty(question.diff) !== state.difficulty) return false;
    return !hasTopicFilter() || topicPaths(question).some(pathMatches);
  }

  const allQuestions = papers.flatMap(paper => questionsOf(paper).map(question => ({
    paper,
    question,
    key: questionKey(paper, question),
    hasMotion: question.__hasMotion === true,
    paperSearch: [paper.title, paper.region, paper.year, ...filesOf(paper).map(file => file?.name)].join(' ').toLowerCase(),
  })));
  function questionSearch(entry) {
    if (entry.search != null) return entry.search;
    const question = entry.question;
    const { text, parts } = bank.searchFields(question);
    entry.search = [question.n, text, question.topic, ...(Array.isArray(question.extra) ? question.extra : []), ...topicPaths(question).map(path => path.join(' ')), ...(Array.isArray(parts) ? parts.flatMap(part => [part?.n, part?.text, part?.topic, ...(Array.isArray(part?.extra) ? part.extra : [])]) : [])].join(' ').toLowerCase();
    return entry.search;
  }

  function eligiblePaper(paper) {
    return (!state.region || text(paper.region) === state.region)
      && (!state.year || text(paper.year) === state.year);
  }

  function matchingEntries() {
    const words = state.query.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length && !bank.searchReady) return [];
    const textMatches = (entry, word) => entry.paperSearch.includes(word) || questionSearch(entry).includes(word);
    const matchingQuestions = allQuestions.filter(entry => eligiblePaper(entry.paper)
      && (!state.motion || entry.hasMotion)
      && questionMatches(entry.question)
      && words.every(word => textMatches(entry, word)));

    if (state.view === 'questions') return matchingQuestions;
    const matchingPaperIds = new Set(matchingQuestions.map(entry => paperKey(entry.paper)));
    return papers.filter(paper => {
      if (!eligiblePaper(paper)) return false;
      if (hasKnowledgeFilter()) return matchingPaperIds.has(paperKey(paper));
      if (!words.length) return true;
      const header = [paper.title, paper.region, paper.year, ...filesOf(paper).map(file => file?.name)].join(' ').toLowerCase();
      return matchingPaperIds.has(paperKey(paper)) || words.every(word => header.includes(word));
    }).map(paper => ({ paper, question: null, key: paperKey(paper) }));
  }

  function setOptions(select, label, values, selected) {
    select.innerHTML = `<option value="">${esc(label)}</option>${values.map(value => `<option value="${esc(value)}">${esc(value)}</option>`).join('')}`;
    select.value = values.includes(selected) ? selected : '';
  }

  function refreshFilters() {
    $('motionFilter')?.setAttribute('aria-pressed', String(state.motion));
    const eligible = papers.filter(paper => !state.region || text(paper.region) === state.region);
    setOptions(controls.region, '全部省份', unique(papers.map(paper => paper.region)), state.region);
    setOptions(controls.year, '全部年份', unique(eligible.map(paper => paper.year)).reverse(), state.year);
    const topicEntries = allQuestions.filter(entry => eligiblePaper(entry.paper));
    const paths = topicEntries.flatMap(entry => topicPaths(entry.question));
    setOptions(controls.topic1, '一级考点', filters.unknownLast(unique(paths.map(path => path[0]))), state.topic1);
    const level2 = paths.filter(path => !state.topic1 || path[0] === state.topic1);
    setOptions(controls.topic2, '二级考点', unique(level2.map(path => path[1])), state.topic2);
    const level3 = level2.filter(path => !state.topic2 || path[1] === state.topic2);
    setOptions(controls.topic3, '三级考点', unique(level3.map(path => path[2])), state.topic3);
  }

  function sourceLabel(paper) {
    return [paper.region, paper.year, paper.kind].filter(value => value != null && value !== '').join(' · ');
  }

  function listTopics(question) {
    const labels = shortTopics(question);
    return labels.length
      ? labels.map(label => `<span class="topic-chip">${esc(label)}</span>`).join('')
      : '<span>考点待核</span>';
  }

  function renderList(onReady) {
    $('pageTitle').textContent = state.view === 'questions' ? '逐题' : '试卷';
    document.querySelectorAll('.view-tab').forEach(tab => {
      const active = tab.dataset.view === state.view;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    if (bank.waitForList({ search: Boolean(state.query.trim()), questions: false }, () => renderList(onReady))) return;
    onReady?.();
    const entries = matchingEntries();
    const pages = Math.max(1, Math.ceil(entries.length / state.pageSize));
    state.page = Math.min(state.page, pages);
    const start = (state.page - 1) * state.pageSize;
    const slice = entries.slice(start, start + state.pageSize);
    $('resultCount').textContent = `${entries.length} ${state.view === 'questions' ? '道题' : '份试卷'}`;

    if (!slice.length) {
      const message = papers.length ? '没有符合条件的结果' : '物理高考真题数据尚未提供';
      $('content').innerHTML = `<div class="empty-state">${message}</div>`;
    } else {
      $('content').innerHTML = `<div class="result-list">${slice.map(({ paper, question, key }) => {
        const active = question ? state.selectedQuestion === key : state.selectedPaper === paperKey(paper);
        const title = question ? `第 ${text(question.n)} 题` : text(paper.title) || `${text(paper.year)} 年物理高考`;
        const meta = question
          ? `<span>${esc(paper.title || sourceLabel(paper))}</span><span>${listTopics(question)}</span>${question.diff ? `<span class="difficulty-tag">${esc(filters.difficulty(question.diff))}</span>` : ''}`
          : `<span>${esc(sourceLabel(paper))}</span><span>${questionsOf(paper).length} 道题</span>${paper.partial ? '<span>资料未齐</span>' : ''}`;
        return `<button type="button" class="result-item${active ? ' selected' : ''}" data-paper="${esc(paperKey(paper))}"${question ? ` data-question="${esc(key)}"` : ''}><span class="item-heading"><span class="item-title">${esc(title)}</span><span class="item-arrow" aria-hidden="true">›</span></span><span class="item-meta">${meta}</span></button>`;
      }).join('')}</div>`;
      $('content').querySelectorAll('.result-item').forEach(button => button.addEventListener('click', () => {
        state.selectedPaper = String(button.dataset.paper);
        state.selectedQuestion = button.dataset.question || null;
        writeUrl();
        renderList();
        renderReader();
        if (matchMedia('(max-width:760px)').matches) {
          document.body.classList.add('reading');
          $('reader').focus();
        }
      }));
    }
    renderPagination(pages);
  }

  function renderPagination(pages) {
    if (pages < 2) {
      $('pagination').innerHTML = '';
      return;
    }
    const list = [`<button class="page-button" data-page="${state.page - 1}"${state.page <= 1 ? ' disabled' : ''} aria-label="上一页">‹</button>`];
    const lower = Math.max(1, Math.min(state.page - 2, pages - 4));
    const upper = Math.min(pages, lower + 4);
    for (let page = lower; page <= upper; page += 1) {
      list.push(`<button class="page-button${page === state.page ? ' active' : ''}" data-page="${page}"${page === state.page ? ' aria-current="page"' : ''}>${page}</button>`);
    }
    list.push(`<button class="page-button" data-page="${state.page + 1}"${state.page >= pages ? ' disabled' : ''} aria-label="下一页">›</button>`);
    $('pagination').innerHTML = list.join('');
    $('pagination').querySelectorAll('button').forEach(button => button.addEventListener('click', () => {
      state.page = Number(button.dataset.page);
      writeUrl();
      renderList();
      window.scrollTo(0, 0);
    }));
  }

  function selectedEntry(entry) {
    state.selectedPaper = paperKey(entry.paper);
    state.selectedQuestion = entry.question ? entry.key : null;
  }

  function selectFirstMatching() {
    const first = matchingEntries()[0];
    if (!first) {
      state.selectedPaper = null;
      state.selectedQuestion = null;
      return;
    }
    selectedEntry(first);
  }

  function fileLink(file, label, page) {
    const href = fileHref(file, page);
    if (!href) return '';
    return `<a class="small-button" href="${esc(href)}" target="_blank" rel="noopener">${esc(label)}</a>`;
  }

  function documentLinks(paper) {
    const answerIndex = fileIndex(paper.answer);
    const primaryIndex = paperFileIndex(paper);
    return filesOf(paper).map((file, index) => ({ file, index }))
      .filter(item => item.index !== primaryIndex && item.index !== answerIndex)
      .map(item => fileLink(item.file, text(item.file?.name) || '打开资料'))
      .filter(Boolean);
  }

  function formattedPartNumber(value) {
    const raw = text(value).trim();
    if (!raw) return '';
    const nested = raw.match(/^[（(]?\s*(\d+)\s*[）)]?\s*[（(]?\s*([a-z]+)\s*[）)]?$/i);
    if (nested) return `（${nested[1]}）（${nested[2]}）`;
    const unwrapped = raw.replace(/^[（(]\s*/, '').replace(/\s*[）)]$/, '');
    return `（${unwrapped}）`;
  }

  function clearMotion() {
    if (typeof motionCleanup === 'function') {
      try { motionCleanup(); } catch (error) { console.error('物理动画清理失败', error); }
    }
    motionCleanup = undefined;
  }

  let motionModule;
  function mountMotion(host, paper, question) {
    if (!host || !question.__hasMotion) {
      host?.remove();
      return;
    }
    const placeholder = document.createElement('details');
    placeholder.className = 'pm answer-details';
    const summary = document.createElement('summary');
    summary.textContent = '运动演示';
    const message = document.createElement('p');
    message.className = 'pm-note pm-body';
    message.setAttribute('role', 'status');
    placeholder.append(summary, message);
    host.append(placeholder);
    let loading = false, disposed = false;
    async function openMotion() {
      if (!placeholder.open || loading || disposed) return;
      loading = true;
      message.textContent = '正在加载运动演示…';
      try {
        motionModule ||= import('./physics-motion-v2/player.js');
        const module = await motionModule;
        if (disposed || !placeholder.open) return;
        const cleanup = module.mount(host, paper, question, true);
        if (!cleanup) throw new Error('Motion config not found');
        placeholder.remove();
        host.querySelector('summary')?.focus({ preventScroll: true });
        motionCleanup = cleanup;
      } catch (error) {
        motionModule = undefined;
        if (!disposed) message.textContent = '运动演示未能加载。关闭后重新展开可重试。';
      } finally {
        loading = false;
      }
    }
    placeholder.addEventListener('toggle', openMotion);
    motionCleanup = () => { disposed = true; placeholder.remove(); };
  }

  function questionImages(question) {
    return (Array.isArray(question.images) ? question.images : []).map(rootUrl).filter(Boolean);
  }

  function solutionImages(question) {
    return (Array.isArray(question.solutionImages) ? question.solutionImages : []).map(rootUrl).filter(Boolean);
  }

  function questionMarkup(question) {
    const qText = text(question.text).trim();
    const images = questionImages(question);
    const parts = Array.isArray(question.parts) ? question.parts.filter(Boolean) : [];
    const topicFiltered = hasTopicFilter();
    const mainPaths = [question.topic, ...(Array.isArray(question.extra) ? question.extra : [])]
      .flatMap(value => {
        const path = splitTopic(value);
        return path.length ? [path] : [];
      });
    const mainHit = topicFiltered && mainPaths.some(pathMatches);
    const partMarkup = parts.map(part => {
      const paths = partTopicPaths(part);
      const hit = topicFiltered && paths.some(pathMatches);
      const number = formattedPartNumber(part.n);
      const labels = paths.length ? paths.map(path => path.join(' / ')) : ['考点待核'];
      return `<li class="part-topic${hit ? ' hit' : ''}"><span class="part-number">${esc(number)}</span><span class="part-labels">${labels.map(label => `<span>${esc(label)}</span>`).join('')}</span>${hit ? '<span class="hit-label">命中</span>' : ''}</li>`;
    }).join('');
    const imageMarkup = images.map((url, index) => `<figure class="physics-question-image"><button class="exam-image-button" type="button" data-zoom="${esc(url)}" data-zoom-alt="第 ${esc(question.n)} 题题面图 ${index + 1}" aria-label="放大第 ${esc(question.n)} 题题面图 ${index + 1}"><img src="${esc(url)}" loading="lazy" decoding="async" alt="第 ${esc(question.n)} 题题面图 ${index + 1}"></button></figure>`).join('');
    const textMarkup = qText ? `<div class="${images.length ? 'sr-only' : 'question-copy'}">${esc(qText)}</div>` : '';
    const fallback = !qText && !images.length ? '<div class="pending">本题题面资料待补</div>' : '';
    const topics = mainPaths.map(path => path.join(' / '));
    const focusTopics = unique(topics).map(label => `<span class="topic-chip">${esc(label)}</span>`).join('');
    const hitLabel = topicFiltered && (mainHit || parts.some(part => partTopicPaths(part).some(pathMatches))) ? '<span class="focus-hit">命中筛选</span>' : '';
    return `<section class="question-focus"><div class="focus-top"><h2 class="focus-title">第 ${esc(question.n)} 题</h2><span class="focus-difficulty">预估难度 · ${esc(filters.difficulty(question.diff))}</span></div><div class="question-focus-topics">${focusTopics || '<span>考点待核</span>'}${hitLabel}</div></section>${textMarkup}${imageMarkup}${fallback}${parts.length ? `<section class="parts-section" aria-label="小问考点"><h3>小问考点</h3><ol class="part-topic-list">${partMarkup}</ol></section>` : ''}<section class="motion-slot" data-physics-motion aria-label="运动演示"></section>`;
  }

  function renderReader() {
    clearMotion();
    const reader = $('reader');
    const paper = getSelectedPaper();
    if (!paper) {
      const message = papers.length
        ? ((!bank.searchReady && state.query.trim()) || matchingEntries().length ? '选择试卷或题目' : '没有符合条件的结果')
        : '物理高考真题数据尚未提供';
      reader.innerHTML = `<div class="reader-empty"><p>${message}</p></div>`;
      return;
    }

    const questions = state.selectedQuestion ? bank.paperQuestions(paper, reader, renderReader, closeMobileReader) : questionsOf(paper);
    if (!questions) return;
    const question = getSelectedQuestion(paper, questions);
    const questionIndex = question ? questions.indexOf(question) : -1;
    const primary = paperFile(paper);
    const primaryLink = primary ? fileLink(primary, '打开原卷', question?.start || 1) : '';
    const otherLinks = documentLinks(paper);
    const answer = answerFile(paper);
    const title = text(paper.title) || `${text(paper.year)} 年物理高考`;
    const header = `<div class="reader-head"><button class="small-button back-list" type="button">返回</button><div class="reader-title"><strong>${esc(title)}</strong><small>${esc(sourceLabel(paper))}</small></div><div class="reader-actions">${question ? '<button class="small-button" type="button" data-directory>题号目录</button>' : ''}${primaryLink}</div></div>`;
    const partial = paper.partial ? '<p class="partial-note">卷源为部分试题或回忆版。</p>' : '';
    const attachments = otherLinks.length ? `<div class="attachments">${otherLinks.join('')}</div>` : '';
    let body = '';
    let footer = '';

    if (question) {
      const answerText = text(question.solution).trim();
      const answerImgs = solutionImages(question);
      const answerExists = Boolean(answerText || answerImgs.length || (answer && rootUrl(answer.url)));
      const answerMarkup = answerExists
        ? '<details class="answer-details"><summary>查看答案</summary><div class="answer-content" data-loaded="false"></div></details>'
        : '<div class="pending-key">本题答案待补</div>';
      body = `${partial}${questionMarkup(question)}${answerMarkup}${attachments}`;
      const prevDisabled = questionIndex <= 0;
      const nextDisabled = questionIndex < 0 || questionIndex + 1 >= questions.length;
      footer = `<div class="reader-footer"><button class="small-button" type="button" data-step="-1"${prevDisabled ? ' disabled' : ''}>上一题</button><span>${questionIndex + 1} / ${questions.length}</span><button class="small-button" type="button" data-step="1"${nextDisabled ? ' disabled' : ''}>下一题</button></div>`;
    } else {
      const directory = questions.length
        ? `<section class="question-list">${questions.map((item, index) => {
          const hit = hasKnowledgeFilter() && questionMatches(item);
          const current = false;
          return `<button class="question-row${hit ? ' hit' : ''}${current ? ' current' : ''}" type="button" data-question-index="${index}"><span class="question-no">第 ${esc(item.n)} 题</span><span class="question-topic">${listTopics(item)}${hit ? '<span class="hit-label">命中</span>' : ''}</span></button>`;
        }).join('')}</section>`
        : '<div class="pending">本卷暂仅提供原卷，逐题切分待校对。</div>';
      const wholeAnswer = answer ? fileLink(answer, text(answer.name) || '打开答案资料') : '';
      body = `${partial}${directory}${wholeAnswer ? `<div class="attachments">${wholeAnswer}</div>` : ''}${attachments}`;
    }

    reader.innerHTML = `${header}<div class="reader-body">${body}</div>${footer}`;
    reader.querySelector('.back-list')?.addEventListener('click', closeMobileReader);
    reader.querySelector('[data-directory]')?.addEventListener('click', () => jumpToQuestion(null));
    reader.querySelectorAll('[data-question-index]').forEach(button => button.addEventListener('click', () => {
      const next = questions[Number(button.dataset.questionIndex)];
      if (next) jumpToQuestion(next);
    }));
    reader.querySelectorAll('[data-step]').forEach(button => button.addEventListener('click', () => {
      const next = questions[questionIndex + Number(button.dataset.step)];
      if (next) jumpToQuestion(next);
    }));
    reader.querySelectorAll('[data-zoom]').forEach(button => button.addEventListener('click', () => openZoom(button.dataset.zoom, button.dataset.zoomAlt, button)));

    const details = reader.querySelector('.answer-details');
    if (details) details.addEventListener('toggle', () => {
      if (!details.open || details.dataset.loaded === 'true') return;
      const content = details.querySelector('.answer-content');
      const pieces = [];
      const solutionText = text(question.solution).trim();
      if (solutionText) pieces.push(`<div class="solution">${esc(solutionText)}</div>`);
      solutionImages(question).forEach((url, index) => {
        pieces.push(`<img class="solution-image" src="${esc(url)}" loading="lazy" decoding="async" alt="第 ${esc(question.n)} 题答案图 ${index + 1}">`);
      });
      const answerDoc = answerFile(paper);
      if (answerDoc) pieces.push(fileLink(answerDoc, text(answerDoc.name) || '打开答案资料'));
      content.innerHTML = pieces.join('') || '<div class="pending-key">本题答案待补</div>';
      details.dataset.loaded = 'true';
    });
    const host = reader.querySelector('[data-physics-motion]');
    if (question && host) mountMotion(host, paper, question);
  }

  function closeMobileReader() {
    if (!document.body.classList.contains('reading')) return;
    document.body.classList.remove('reading');
    $('content').querySelector('.result-item.selected')?.focus({ preventScroll: true });
    $('reader').querySelector('.pm[open]')?.removeAttribute('open');
  }

  function jumpToQuestion(question) {
    const paper = getSelectedPaper();
    if (!paper) return;
    state.selectedQuestion = question ? questionKey(paper, question) : null;
    if (question && state.view === 'questions') {
      const index = matchingEntries().findIndex(entry => entry.key === state.selectedQuestion);
      if (index >= 0) state.page = 1 + Math.floor(index / state.pageSize);
    }
    writeUrl();
    renderList();
    renderReader();
    $('reader').focus({ preventScroll: true });
  }

  function openZoom(url, alt, origin) {
    const dialog = document.createElement('dialog');
    dialog.className = 'physics-zoom';
    dialog.setAttribute('aria-label', alt || '题图放大');
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'small-button';
    close.textContent = '关闭';
    const image = document.createElement('img');
    image.src = url;
    image.alt = alt || '题图放大';
    dialog.append(close, image);
    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (origin?.isConnected) origin.focus({ preventScroll: true });
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
  }

  function writeUrl() {
    const params = new URLSearchParams();
    params.set('view', state.view);
    if (state.selectedPaper) params.set('paper', state.selectedPaper);
    if (state.selectedQuestion) params.set('q', state.selectedQuestion.split('::').slice(1).join('::'));
    if (state.query) params.set('s', state.query);
    if (state.region) params.set('region', state.region);
    if (state.year) params.set('year', state.year);
    if (state.topic1) params.set('t1', state.topic1);
    if (state.topic2) params.set('t2', state.topic2);
    if (state.topic3) params.set('t3', state.topic3);
    if (state.difficulty) params.set('diff', state.difficulty);
    if (state.motion) params.set('motion', '1');
    if (state.page > 1) params.set('page', String(state.page));
    history.replaceState(null, '', `#${params.toString()}`);
  }

  function restoreUrl() {
    const params = new URLSearchParams(location.hash.slice(1) || location.search);
    state.view = params.get('view') === 'questions' ? 'questions' : 'papers';
    state.query = params.get('s') || '';
    state.region = params.get('region') || '';
    state.year = params.get('year') || '';
    state.topic1 = params.get('t1') || '';
    state.topic2 = params.get('t2') || '';
    state.topic3 = params.get('t3') || '';
    state.difficulty = params.get('diff') ? filters.difficulty(params.get('diff')) : '';
    state.motion = params.get('motion') === '1';
    if (state.motion) state.view = 'questions';
    state.page = Math.max(1, Number(params.get('page')) || 1);
    state.selectedPaper = null;
    state.selectedQuestion = null;
    const paperId = params.get('paper');
    if (paperId && byId.has(paperId)) {
      state.selectedPaper = paperId;
      const paper = byId.get(paperId);
      const questionNumber = params.get('q');
      const question = questionNumber == null ? null : questionsOf(paper).find(item => text(item.n) === questionNumber);
      if (question) state.selectedQuestion = questionKey(paper, question);
    }
    controls.search.value = state.query;
    controls.difficulty.value = state.difficulty;
    refreshFilters();
    controls.region.value = state.region;
    controls.year.value = state.year;
    controls.topic1.value = state.topic1;
    controls.topic2.value = state.topic2;
    controls.topic3.value = state.topic3;
  }

  function renderRestored() {
    if (matchMedia('(max-width:760px)').matches) document.body.classList.toggle('reading', Boolean(state.selectedQuestion));
    renderReader();
    renderList(!state.selectedPaper ? () => {
      selectFirstMatching();
      renderReader();
      if (matchMedia('(max-width:760px)').matches) document.body.classList.toggle('reading', Boolean(state.selectedQuestion));
    } : undefined);
  }

  function changeFilters(active = false) {
    state.page = 1;
    const selectionCleared = filters.selectQuestionView(state, active);
    refreshFilters();
    if (selectionCleared) renderReader();
    writeUrl();
    renderList(() => {
      selectFirstMatching();
      writeUrl();
      renderReader();
    });
  }

  function bind() {
    document.querySelectorAll('.view-tab').forEach(tab => tab.addEventListener('click', () => {
      state.view = tab.dataset.view;
      if (state.view === 'papers' && state.motion) {
        state.motion = false;
        refreshFilters();
      }
      state.page = 1;
      writeUrl();
      renderList();
    }));
    $('motionFilter')?.addEventListener('click', () => {
      state.motion = !state.motion;
      changeFilters(state.motion);
    });
    controls.search.addEventListener('input', () => {
      state.query = controls.search.value;
      state.page = 1;
      writeUrl();
      renderList();
    });
    controls.region.addEventListener('change', () => {
      state.region = controls.region.value;
      state.year = '';
      state.topic1 = '';
      state.topic2 = '';
      state.topic3 = '';
      changeFilters();
    });
    controls.year.addEventListener('change', () => {
      state.year = controls.year.value;
      state.topic1 = '';
      state.topic2 = '';
      state.topic3 = '';
      changeFilters();
    });
    controls.topic1.addEventListener('change', () => {
      state.topic1 = controls.topic1.value;
      state.topic2 = '';
      state.topic3 = '';
      changeFilters(state.topic1);
    });
    controls.topic2.addEventListener('change', () => {
      state.topic2 = controls.topic2.value;
      state.topic3 = '';
      changeFilters(state.topic2);
    });
    controls.topic3.addEventListener('change', () => {
      state.topic3 = controls.topic3.value;
      changeFilters(state.topic3);
    });
    controls.difficulty.addEventListener('change', () => {
      state.difficulty = controls.difficulty.value;
      changeFilters(state.difficulty);
    });
    $('resetButton').addEventListener('click', () => {
      state.view = 'papers';
      state.page = 1;
      state.query = '';
      state.region = '';
      state.year = '';
      state.topic1 = '';
      state.topic2 = '';
      state.topic3 = '';
      state.difficulty = '';
      state.motion = false;
      controls.search.value = '';
      controls.difficulty.value = '';
      refreshFilters();
      selectFirstMatching();
      writeUrl();
      renderList();
      renderReader();
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
        closeMobileReader();
        return;
      }
      if (document.querySelector('dialog[open]')) return;
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.target.closest('input, select, textarea, button, a, summary, [contenteditable="true"]')) return;
      const paper = getSelectedPaper();
      const question = getSelectedQuestion(paper);
      if (!paper || !question) return;
      const index = questionsOf(paper).indexOf(question) + (event.key === 'ArrowRight' ? 1 : -1);
      const next = questionsOf(paper)[index];
      if (next) {
        event.preventDefault();
        jumpToQuestion(next);
      }
    });
    window.addEventListener('popstate', () => {
      restoreUrl();
      renderRestored();
    });
  }

  restoreUrl();
  if (!location.hash && !location.search && papers.length) {
    state.view = 'papers';
    state.selectedPaper = paperKey(papers[0]);
    state.selectedQuestion = null;
  }
  bind();
  renderRestored();
});
