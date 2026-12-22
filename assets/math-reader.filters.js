window.PaperShoreBank.start('math', bank => {
  'use strict';

  const filters = window.PaperShoreFilters;

  const subject = 'math';
  const papers = ['exam', 'mock'].flatMap(track => bank.papers(track).map(paper => ({ ...paper, __track: track })));
  const byId = new Map(papers.map(paper => [String(paper.id), paper]));
  const state = {
    view: 'papers', page: 1, pageSize: 20, selectedPaper: null, selectedQuestion: null,
    query: '', kind: '', region: '', year: '', topic1: '', topic2: '', topic3: '', topic4: '', difficulty: ''
  };
  const $ = id => document.getElementById(id);
  const narrow = matchMedia('(max-width: 760px)');
  const controls = {
    search: $('searchInput'), kind: $('kindFilter'), region: $('regionFilter'), year: $('yearFilter'),
    topic1: $('topic1'), topic2: $('topic2'), topic3: $('topic3'), topic4: $('topic4'), difficulty: $('difficultyFilter')
  };
  const string = value => value == null ? '' : String(value);
  const esc = value => string(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  const compareChinese = new Intl.Collator('zh-CN', { numeric: true }).compare;
  const uniq = values => [...new Set(values.map(string).filter(Boolean))].sort(compareChinese);
  const paperQuestions = paper => Array.isArray(paper?.questions) ? paper.questions : [];
  const paperFiles = paper => Array.isArray(paper?.files) ? paper.files : [];
  const questionKey = (paper, question) => `${string(paper.id)}::${string(question.n)}`;
  const selectedPaper = () => state.selectedPaper ? byId.get(String(state.selectedPaper)) || null : null;
  const selectedQuestion = (paper, questions) => paper && state.selectedQuestion != null
    ? questions.find(question => questionKey(paper, question) === state.selectedQuestion) || null : null;
  const topicParts = value => {
    if (Array.isArray(value)) return value.map(item => string(item).trim()).filter(Boolean).flatMap(item => item.split('/').map(part => part.trim()).filter(Boolean));
    return string(value).split('/').map(part => part.trim()).filter(Boolean);
  };
  const pathCache = new WeakMap();
  const pathsOf = entry => {
    if (!pathCache.has(entry)) pathCache.set(entry, [entry.topic, ...(Array.isArray(entry.extra) ? entry.extra : [])].map(topicParts).filter(parts => parts.length));
    return pathCache.get(entry);
  };
  const subpartsOf = question => Array.isArray(question?.subquestions) ? question.subquestions
    : Array.isArray(question?.subparts) ? question.subparts : [];
  const fullPaths = new WeakMap();
  const questionPaths = question => {
    if (!fullPaths.has(question)) fullPaths.set(question, [...pathsOf(question), ...subpartsOf(question).flatMap(pathsOf)]);
    return fullPaths.get(question);
  };
  const formatTopic = value => Array.isArray(value) ? value.map(string).join(' / ') : string(value).split('/').map(part => part.trim()).filter(Boolean).join(' / ');
  const paperRegions = paper => Array.isArray(paper?.regions) && paper.regions.length ? paper.regions : [paper?.region].filter(Boolean);
  const formatSource = paper => [paperRegions(paper).join('、'), paper.year, paper.kind].filter(value => value != null && value !== '').join(' · ');
  const hasTopicFilter = () => Boolean(state.topic1 || state.topic2 || state.topic3 || state.topic4);
  const hasQuestionFilter = () => hasTopicFilter() || Boolean(state.difficulty);
  const eligiblePaper = paper => (!state.kind || string(paper.kind) === state.kind)
    && (!state.region || paperRegions(paper).includes(state.region))
    && (!state.year || string(paper.year) === state.year);
  const pathMatches = parts => (!state.topic1 || state.topic1 === parts[0])
    && (!state.topic2 || state.topic2 === parts[1])
    && (!state.topic3 || state.topic3 === parts[2])
    && (!state.topic4 || state.topic4 === parts[3]);
  const hitsQuestion = question => (!state.difficulty || filters.difficulty(question.diff) === state.difficulty)
    && (!hasTopicFilter() || questionPaths(question).some(pathMatches));
  const hitsSubpart = part => hasTopicFilter() && pathsOf(part).some(pathMatches);
  const normalizeSearch = value => string(value).normalize('NFKC').toLowerCase();
  const searchCache = new WeakMap();
  const cachedSearch = (entry, fields) => {
    if (!searchCache.has(entry)) searchCache.set(entry, normalizeSearch(fields(entry).map(string).join(' ')));
    return searchCache.get(entry);
  };
  const paperSearch = paper => cachedSearch(paper, p => [p.title, ...paperRegions(p), p.year, p.kind, ...paperFiles(p).map(file => file.name)]);
  const questionSearch = question => cachedSearch(question, q => {
    const { text, context } = bank.searchFields(q);
    return [q.n, text, context, q.topic, ...(Array.isArray(q.extra) ? q.extra : []), q.problemType];
  });
  const queryWords = () => normalizeSearch(state.query).split(/\s+/).filter(Boolean);
  const allEntries = papers.flatMap(paper => paperQuestions(paper).map(question => ({ paper, question, key: questionKey(paper, question) })));

  function setOptions(select, label, values, selected) {
    select.innerHTML = `<option value="">${esc(label)}</option>${values.map(value => `<option value="${esc(value)}">${esc(value)}</option>`).join('')}`;
    select.value = values.includes(selected) ? selected : '';
    return select.value;
  }

  function matchingTopics() {
    return papers.filter(eligiblePaper).flatMap(paper => paperQuestions(paper).flatMap(questionPaths));
  }

  function refreshFilters() {
    const kinds = uniq(papers.map(paper => paper.kind));
    state.kind = setOptions(controls.kind, '全部类型', kinds, state.kind);
    const kindPapers = papers.filter(paper => !state.kind || string(paper.kind) === state.kind);
    state.region = setOptions(controls.region, '全部省份', uniq(kindPapers.flatMap(paperRegions)), state.region);
    const regionPapers = kindPapers.filter(paper => !state.region || paperRegions(paper).includes(state.region));
    state.year = setOptions(controls.year, '全部年份', uniq(regionPapers.map(paper => paper.year)).reverse(), state.year);
    const topics = matchingTopics();
    state.topic1 = setOptions(controls.topic1, '一级考点', filters.unknownLast(uniq(topics.map(parts => parts[0]))), state.topic1);
    const level2 = topics.filter(parts => !state.topic1 || parts[0] === state.topic1);
    state.topic2 = setOptions(controls.topic2, '二级考点', uniq(level2.map(parts => parts[1])), state.topic2);
    const level3 = level2.filter(parts => !state.topic2 || parts[1] === state.topic2);
    state.topic3 = setOptions(controls.topic3, '三级考点', uniq(level3.map(parts => parts[2])), state.topic3);
    const level4 = level3.filter(parts => !state.topic3 || parts[2] === state.topic3);
    const last = uniq(level4.map(parts => parts[3]));
    $('topic4Wrap').hidden = !last.length;
    state.topic4 = setOptions(controls.topic4, '四级考点', last, state.topic4);
  }

  function matchingEntries() {
    const words = queryWords();
    if (words.length && !bank.searchReady) return [];
    const filtering = hasQuestionFilter();
    const matchQuestion = (paper, question) => (!filtering || hitsQuestion(question))
      && words.every(word => paperSearch(paper).includes(word) || questionSearch(question).includes(word));
    if (state.view === 'questions') return allEntries.filter(({ paper, question }) => eligiblePaper(paper) && matchQuestion(paper, question));
    return papers.filter(paper => eligiblePaper(paper) && (
      !filtering && words.every(word => paperSearch(paper).includes(word))
      || paperQuestions(paper).some(question => matchQuestion(paper, question))))
      .map(paper => ({ paper, question: null, key: String(paper.id) }));
  }

  function renderList(onReady) {
    $('pageTitle').textContent = `数学${state.view === 'questions' ? '逐题' : '试卷'}`;
    document.querySelectorAll('.view-tab').forEach(tab => {
      const active = tab.dataset.view === state.view;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    if (bank.waitForList({ search: queryWords().length > 0, questions: state.view === 'questions' }, () => renderList(onReady))) return;
    onReady?.();
    const entries = matchingEntries();
    const pages = Math.max(1, Math.ceil(entries.length / state.pageSize));
    state.page = Math.min(state.page, pages);
    const pageItems = entries.slice((state.page - 1) * state.pageSize, state.page * state.pageSize);
    $('resultCount').textContent = `${entries.length} ${state.view === 'questions' ? '道题' : '份试卷'}`;

    if (!pageItems.length) {
      let message = '没有符合条件的结果';
      if (!papers.length) message = '数学题库尚未导入试卷';
      else if (state.view === 'questions' && !papers.some(paper => eligiblePaper(paper) && paperQuestions(paper).length)) message = '逐题索引待整理，可先按试卷浏览';
      $('content').innerHTML = `<div class="empty-state">${esc(message)}</div>`;
    } else {
      $('content').innerHTML = `<div class="result-list">${pageItems.map(({ paper, question, key }) => {
        const active = question ? state.selectedQuestion === key : state.selectedPaper === String(paper.id);
        const title = question
          ? `${string(question.n)} · ${bank.preview(question)}`
          : string(paper.title || paper.id);
        const topic = question ? formatTopic(question.topic) : [paperRegions(paper).join('、'), paper.year].filter(Boolean).join(' · ');
        const detail = question ? [topic, question.diff !== '待核' ? filters.difficulty(question.diff) : ''].filter(Boolean).join(' · ') : `${paperQuestions(paper).length} 道题`;
        return `<button type="button" class="result-item${active ? ' selected' : ''}" data-paper="${esc(paper.id)}"${question ? ` data-question="${esc(question.n)}"` : ''}><span class="item-heading"><span class="item-title">${esc(title)}</span><span class="item-arrow" aria-hidden="true">›</span></span><span class="item-meta"><span class="type-tag">${esc(paper.kind || '试卷')}</span><span>${esc(detail)}</span>${question && question.problemType ? `<span>${esc(question.problemType)}</span>` : ''}</span></button>`;
      }).join('')}</div>`;
      $('content').querySelectorAll('.result-item').forEach(button => button.addEventListener('click', () => {
        state.selectedPaper = String(button.dataset.paper);
        const paper = selectedPaper();
        const question = button.dataset.question == null ? null : paperQuestions(paper).find(item => string(item.n) === button.dataset.question);
        state.selectedQuestion = question ? questionKey(paper, question) : null;
        writeUrl(true);
        renderList();
        renderReader();
        if (narrow.matches) {
          document.body.classList.add('mobile-reading');
          $('reader').focus({ preventScroll: true });
          window.scrollTo(0, 0);
        }
      }));
    }
    renderPagination(pages);
  }

  function renderPagination(pages) {
    if (pages < 2) { $('pagination').innerHTML = ''; return; }
    const buttons = [`<button class="page-button" data-page="${state.page - 1}"${state.page <= 1 ? ' disabled' : ''} aria-label="上一页">‹</button>`];
    const lower = Math.max(1, Math.min(state.page - 2, pages - 4));
    for (let page = lower; page <= Math.min(pages, lower + 4); page += 1) {
      buttons.push(`<button class="page-button${page === state.page ? ' active' : ''}" data-page="${page}"${page === state.page ? ' aria-current="page"' : ''}>${page}</button>`);
    }
    buttons.push(`<button class="page-button" data-page="${state.page + 1}"${state.page >= pages ? ' disabled' : ''} aria-label="下一页">›</button>`);
    $('pagination').innerHTML = buttons.join('');
    $('pagination').querySelectorAll('button').forEach(button => button.addEventListener('click', () => {
      state.page = Number(button.dataset.page);
      writeUrl(); renderList(); window.scrollTo({ top: 0, behavior: 'smooth' });
    }));
  }

  function fileAt(paper, index) {
    return index != null && index !== '' && Number.isInteger(Number(index)) && Number(index) >= 0 ? paperFiles(paper)[Number(index)] || null : null;
  }
  function fileUrl(file) { return file?.url ? String(file.url) : ''; }
  function linkAttrs(url) { return `href="${esc(url)}" target="_blank" rel="noopener noreferrer"`; }
  function paperPdfUrl(paper, page) {
    return pdfPageUrl(fileAt(paper, paper.file), page);
  }
  function pdfPageUrl(file, page) {
    const url = fileUrl(file);
    return url ? `${url}${url.includes('#') ? '&' : '#'}page=${Math.max(1, Number(page) || 1)}&view=FitH` : '';
  }
  function textValue(value) {
    if (value == null) return '';
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
    try { return JSON.stringify(value, null, 2); } catch { return String(value); }
  }
  function partNumber(value, index) {
    const number = string(value || index + 1);
    return /^[(（].*[)）]$/.test(number) ? number : `(${number})`;
  }

  function renderReader() {
    const reader = $('reader');
    const paper = selectedPaper();
    if (!paper) {
      reader.innerHTML = '<div class="reader-empty">选择试卷或题目</div>';
      return;
    }
    const questions = state.selectedQuestion ? bank.paperQuestions(paper, reader, renderReader, () => document.body.classList.remove('mobile-reading')) : paperQuestions(paper);
    if (!questions) return;
    const question = selectedQuestion(paper, questions);
    const index = questions.indexOf(question);
    const pdf = paperPdfUrl(paper, question?.start || 1);
    const back = '<button type="button" class="small-button back-list">返回列表</button>';
    const directoryButton = question ? '<button type="button" class="small-button" data-directory>题号目录</button>' : '';
    const pdfButton = pdf ? `<a class="small-button" ${linkAttrs(pdf)}>打开原卷 ↗</a>` : '';
    const head = `<div class="reader-head">${back}<div class="reader-title"><strong>${esc(paper.title || paper.id)}</strong><small>${esc(formatSource(paper))}</small></div><div class="reader-actions">${directoryButton}${pdfButton}</div></div>`;
    let body = '';
    let footer = '';

    if (!question) {
      const questionRows = questions.map(item => {
        const hit = hasQuestionFilter() && hitsQuestion(item);
        const subCount = subpartsOf(item).length;
        const topic = [formatTopic(item.topic), item.diff !== '待核' ? filters.difficulty(item.diff) : ''].filter(Boolean).join(' · ');
        return `<button type="button" class="question-row${hit ? ' hit' : ''}" data-jump="${esc(item.n)}"><span class="question-no">${esc(item.n)}</span><span class="question-topic">${esc(topic)}${subCount ? ` · ${subCount} 小问` : ''}</span>${item.problemType ? `<span class="question-kind">${esc(item.problemType)}</span>` : ''}</button>`;
      }).join('');
      const attachments = paperFiles(paper).map(file => `<a class="small-button" ${linkAttrs(fileUrl(file))}>${esc(file.name || '附件')}</a>`).join('');
      body = `${questions.length ? `<section class="question-list" aria-label="题号目录">${questionRows}</section>` : '<div class="pending">逐题索引待整理，可打开原卷查看。</div>'}${attachments ? `<div class="attachments">${attachments}</div>` : ''}`;
    } else {
      const subparts = subpartsOf(question);
      const markedParts = subparts.filter(hitsSubpart);
      const status = hasTopicFilter() && markedParts.length ? `命中 ${markedParts.map((part, i) => partNumber(part.n, i)).join('、')}` : '';
      const topics = [formatTopic(question.topic), ...(Array.isArray(question.extra) ? question.extra.map(formatTopic) : [])].filter(Boolean);
      const meta = [question.problemType, question.diff && question.diff !== '待核' ? (paper.__track === 'mock' ? `预估：${filters.difficulty(question.diff)}` : filters.difficulty(question.diff)) : '', status].filter(Boolean).join(' · ');
      const partsHtml = subparts.length ? `<ol class="subparts" aria-label="本题小问">${subparts.map((part, partIndex) => {
        const matched = hasTopicFilter() && hitsSubpart(part);
        const paths = [formatTopic(part.topic), ...(Array.isArray(part.extra) ? part.extra.map(formatTopic) : [])].filter(Boolean);
        const topic = paths.length ? paths.join(' · ') : '待核';
        const detail = part.diff ? `${topic} · 难度：${filters.difficulty(part.diff)}` : topic;
        return `<li class="subpart${matched ? ' hit' : ''}"><span class="subpart-no">${esc(partNumber(part.n, partIndex))}</span><span class="subpart-topic">${esc(detail)}</span></li>`;
      }).join('')}</ol>` : '';
      const focus = `<section class="question-focus"><div class="focus-top"><strong class="focus-title">第 ${esc(question.n)} 题</strong>${meta ? `<span>${esc(meta)}</span>` : ''}</div>${subparts.length ? partsHtml : `<div class="focus-topic">${topics.length ? esc(topics.join(' · ')) : '考点待核'}</div>`}</section>`;
      const clips = Array.isArray(question.clips) ? question.clips : [];
      const source = clips.length ? `<div class="cut-paper">${clips.map((clip, clipIndex) => `<figure class="paper-page"><canvas data-cut="${clipIndex}" tabindex="0" role="button" aria-label="放大第 ${esc(question.n)} 题题面切图 ${clipIndex + 1}"></canvas></figure>`).join('')}</div>`
        : `<div class="pending">${esc(string(question.text || ''))}<p>题面切图待整理</p></div>`;
      const solutionText = question.solution != null && question.solution !== '' ? question.solution : question.answer;
      const solutionClips = solutionClipEntries(question.solutionClips);
      const answerUrl = pdfPageUrl(fileAt(paper, paper.answer), question.answerStart || 1);
      const answerContent = solutionText != null || question.solutionImage || solutionClips.length
        ? `<details class="answer-details"><summary>查看答案 · ${esc(question.n)}</summary><div class="solution">${solutionText != null ? esc(textValue(solutionText)) : ''}${question.solutionImage ? `<img alt="答案配图" loading="lazy" src="${esc(question.solutionImage)}">` : ''}${solutionClips.map((entry, clipIndex) => entry.clip ? `<figure class="paper-page answer-cut"><canvas data-solution-cut="${clipIndex}" tabindex="0" role="button" aria-label="放大第 ${esc(question.n)} 题解答切图 ${clipIndex + 1}"></canvas></figure>` : `<img alt="解答配图 ${clipIndex + 1}" loading="lazy" src="${esc(entry.url)}">`).join('')}</div></details>`
        : answerUrl ? `<a class="small-button answer-link" ${linkAttrs(answerUrl)}>打开答案解析</a>` : '';
      body = `${focus}${source}${answerContent}`;
      footer = `<div class="reader-footer"><button type="button" class="small-button" data-step="-1"${index <= 0 ? ' disabled' : ''}>上一题</button><span>${index + 1} / ${questions.length}</span><button type="button" class="small-button" data-step="1"${index < 0 || index + 1 >= questions.length ? ' disabled' : ''}>下一题</button></div>`;
    }

    reader.innerHTML = `${head}<div class="reader-body">${body}</div>${footer}`;
    reader.querySelector('.back-list')?.addEventListener('click', () => {
      document.body.classList.remove('mobile-reading');
      if (narrow.matches) window.scrollTo(0, 0);
    });
    reader.querySelector('[data-directory]')?.addEventListener('click', () => jumpTo(null));
    reader.querySelectorAll('[data-jump]').forEach(button => button.addEventListener('click', () => {
      const next = questions.find(item => string(item.n) === button.dataset.jump);
      if (next) jumpTo(next);
    }));
    reader.querySelectorAll('[data-step]').forEach(button => button.addEventListener('click', () => jumpTo(questions[index + Number(button.dataset.step)])));
    const details = reader.querySelector('details');
    if (details) details.addEventListener('toggle', () => {
      if (details.open) {
        renderSolutionCuts(reader, paper, question);
        details.scrollIntoView({ block: 'nearest' });
      }
    });
    if (question) renderCuts(reader, paper, question, subpartsOf(question));
  }

  function jumpTo(question) {
    const paper = selectedPaper();
    if (!paper) return;
    state.selectedQuestion = question ? questionKey(paper, question) : null;
    writeUrl(true); renderList(); renderReader();
  }

  function validClip(clip) {
    return Array.isArray(clip) && clip.length >= 5 && clip.slice(0, 5).every(value => Number.isFinite(Number(value)))
      && Number(clip[0]) > 0 && Number(clip[1]) >= 0 && Number(clip[2]) >= 0
      && Number(clip[3]) > Number(clip[1]) && Number(clip[4]) > Number(clip[2])
      && Number(clip[3]) <= 1 && Number(clip[4]) <= 1;
  }
  function solutionClipEntries(value) {
    if (!Array.isArray(value)) return [];
    const entries = validClip(value) ? [value] : value;
    return entries.map(entry => {
      if (validClip(entry)) return { clip: entry };
      if (entry && typeof entry === 'object') {
        const clip = entry.clip || [entry.page, entry.x, entry.y, entry.right ?? entry.r, entry.bottom ?? entry.b];
        if (validClip(clip)) return { clip };
        const url = entry.url || entry.src || entry.image;
        if (url) return { url: String(url) };
      }
      return typeof entry === 'string' && entry ? { url: entry } : null;
    }).filter(Boolean);
  }
  function validPin(pin) {
    return Array.isArray(pin) && pin.length >= 3 && pin.slice(0, 3).every(value => Number.isFinite(Number(value))) && Number(pin[0]) > 0;
  }
  function drawPin(ctx, clip, pin) {
    if (!validPin(pin)) return;
    const [page, x, y, right, bottom] = clip.map(Number);
    const [pinPage, pinX, pinY] = pin.map(Number);
    if (pinPage !== page || pinX < x || pinX > right || pinY < y || pinY > bottom) return;
    const px = (pinX - x) / (right - x) * ctx.canvas.width;
    const py = (pinY - y) / (bottom - y) * ctx.canvas.height;
    const radius = Math.max(4, Math.min(8, ctx.canvas.width * .009));
    ctx.beginPath(); ctx.arc(Math.max(radius + 2, px - radius * 2.5), py, radius, 0, Math.PI * 2);
    ctx.fillStyle = '#d5772d'; ctx.fill(); ctx.lineWidth = Math.max(1.5, radius * .3); ctx.strokeStyle = '#fff'; ctx.stroke();
  }
  function renderCuts(reader, paper, question, subparts) {
    const clips = Array.isArray(question.clips) ? question.clips : [];
    reader.querySelectorAll('[data-cut]').forEach(canvas => {
      const clip = clips[Number(canvas.dataset.cut)];
      renderClipCanvas(canvas, paper, clip, context => {
        if (!hasTopicFilter()) {
          subparts.forEach(part => drawPin(context, clip, part.pin));
          if (!subparts.length) drawPin(context, clip, question.pin);
        } else {
          subparts.filter(hitsSubpart).forEach(part => drawPin(context, clip, part.pin));
          if (!subparts.length && hitsQuestion(question)) drawPin(context, clip, question.pin);
        }
      });
    });
  }
  function renderSolutionCuts(reader, paper, question) {
    const answers = solutionClipEntries(question.solutionClips);
    reader.querySelectorAll('[data-solution-cut]:not([data-loaded])').forEach(canvas => {
      canvas.dataset.loaded = 'true';
      renderClipCanvas(canvas, paper, answers[Number(canvas.dataset.solutionCut)]?.clip, () => {}, paper.__track === 'mock' ? 'answers' : 'pages');
    });
  }
  function renderClipCanvas(canvas, paper, clip, afterDraw, folder = 'pages') {
    if (!validClip(clip)) { canvas.parentElement.textContent = '切图坐标无效'; return; }
    const [page, x, y, right, bottom] = clip.map(Number);
    const image = new Image();
    image.onload = () => {
      if (!canvas.isConnected) return;
      const width = image.naturalWidth;
      const height = image.naturalHeight;
      const leftPx = Math.floor(x * width);
      const topPx = Math.floor(y * height);
      const rightPx = Math.ceil(right * width);
      const bottomPx = Math.ceil(bottom * height);
      canvas.width = Math.max(1, rightPx - leftPx);
      canvas.height = Math.max(1, bottomPx - topPx);
      const context = canvas.getContext('2d');
      context.drawImage(image, leftPx, topPx, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
      afterDraw(context);
      canvas.addEventListener('click', () => openZoom(canvas));
      canvas.addEventListener('keydown', event => {
        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openZoom(canvas); }
      });
    };
    image.onerror = () => { if (canvas.isConnected) canvas.parentElement.textContent = '切图加载失败'; };
    image.src = `data/${paper.__track}/${subject}/${folder}/${encodeURIComponent(String(paper.id))}/${page}.webp`;
  }

  function openZoom(origin) {
    if (typeof HTMLDialogElement === 'undefined') return;
    const dialog = document.createElement('dialog');
    dialog.className = 'cut-zoom';
    dialog.setAttribute('aria-label', '题面切图放大');
    dialog.innerHTML = '<div class="zoom-toolbar"><button type="button" class="small-button">关闭</button></div><canvas class="zoom-image"></canvas>';
    const copy = dialog.querySelector('canvas');
    copy.width = origin.width; copy.height = origin.height;
    copy.getContext('2d').drawImage(origin, 0, 0);
    dialog.querySelector('button').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => { dialog.remove(); origin.focus({ preventScroll: true }); });
    document.body.append(dialog);
    dialog.showModal();
  }

  function writeUrl(push = false) {
    const params = new URLSearchParams();
    params.set('view', state.view);
    if (state.selectedPaper) params.set('paper', String(state.selectedPaper));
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
    const url = `${location.pathname}${location.search}#${params.toString()}`;
    if (push) history.pushState(null, '', url);
    else history.replaceState(null, '', url);
  }

  function restoreUrl() {
    const raw = location.hash ? location.hash.slice(1) : location.search.slice(1);
    const params = new URLSearchParams(raw);
    state.view = params.get('view') === 'questions' ? 'questions' : 'papers';
    state.query = params.get('s') || '';
    state.kind = params.get('kind') || '';
    state.region = params.get('region') || '';
    state.year = params.get('year') || '';
    state.topic1 = params.get('t1') || '';
    state.topic2 = params.get('t2') || '';
    state.topic3 = params.get('t3') || '';
    state.topic4 = params.get('t4') || '';
    state.difficulty = params.get('diff') ? filters.difficulty(params.get('diff')) : '';
    state.page = Math.max(1, Number(params.get('page')) || 1);
    controls.search.value = state.query;
    controls.difficulty.value = state.difficulty;
    refreshFilters();
    state.selectedPaper = null;
    state.selectedQuestion = null;
    const paperId = params.get('paper');
    const paper = paperId ? byId.get(paperId) : null;
    if (paper) {
      state.selectedPaper = String(paper.id);
      const question = paperQuestions(paper).find(item => string(item.n) === params.get('q'));
      if (question) state.selectedQuestion = questionKey(paper, question);
    }
  }

  function bind() {
    document.querySelectorAll('.view-tab').forEach(tab => tab.addEventListener('click', () => {
      state.view = tab.dataset.view; state.page = 1; writeUrl(); renderList(); renderReader();
    }));
    controls.search.addEventListener('input', () => {
      state.query = controls.search.value; state.page = 1; writeUrl(); renderList();
    });
    const clearBelow = id => {
      if (id === 'kind') { state.region = ''; state.year = ''; }
      if (id === 'kind' || id === 'region') state.year = '';
      if (id === 'kind' || id === 'region' || id === 'year') state.topic1 = state.topic2 = state.topic3 = state.topic4 = '';
      if (id === 'topic1') state.topic2 = state.topic3 = state.topic4 = '';
      if (id === 'topic2') state.topic3 = state.topic4 = '';
      if (id === 'topic3') state.topic4 = '';
    };
    Object.entries({ kind: controls.kind, region: controls.region, year: controls.year, topic1: controls.topic1, topic2: controls.topic2, topic3: controls.topic3, topic4: controls.topic4, difficulty: controls.difficulty }).forEach(([key, control]) => {
      control.addEventListener('change', () => {
        state[key] = control.value;
        clearBelow(key);
        state.page = 1;
        refreshFilters();
        if (filters.selectQuestionView(state, (key.startsWith('topic') || key === 'difficulty') && state[key])) renderReader();
        writeUrl();
        renderList(() => {
          const match = matchingEntries()[0];
          state.selectedPaper = match ? String(match.paper.id) : null;
          state.selectedQuestion = match?.question ? match.key : null;
          writeUrl(); renderReader();
        });
      });
    });
    $('resetButton').addEventListener('click', () => {
      state.view = 'papers'; state.page = 1; state.query = ''; state.kind = ''; state.region = ''; state.year = '';
      state.topic1 = ''; state.topic2 = ''; state.topic3 = ''; state.topic4 = ''; state.difficulty = '';
      state.selectedPaper = null; state.selectedQuestion = null;
      controls.search.value = ''; controls.difficulty.value = '';
      refreshFilters(); writeUrl(); renderList(); renderReader();
    });
    window.addEventListener('popstate', () => {
      restoreUrl(); renderList(); renderReader();
      document.body.classList.toggle('mobile-reading', Boolean(state.selectedPaper) && narrow.matches);
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) document.body.classList.remove('mobile-reading');
    });
  }

  restoreUrl();
  bind();
  const narrowScreen = narrow.matches;
  if (!location.hash && !location.search && papers.length && !narrowScreen) state.selectedPaper = String(papers[0].id);
  renderList();
  renderReader();
  if (state.selectedPaper && narrowScreen) document.body.classList.add('mobile-reading');
});
