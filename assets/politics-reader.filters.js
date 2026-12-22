window.PaperShoreBank.start('politics', bank => {
  'use strict';

  const filters = window.PaperShoreFilters;

  const subjectName = document.body.dataset.subjectName || '政治';
  const tracks = [
    { kind: '高考', dir: 'exam' },
    { kind: '模考', dir: 'mock' },
  ];
  const $ = id => document.getElementById(id);
  const text = value => value == null ? '' : String(value);
  const esc = value => text(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const compareChinese = new Intl.Collator('zh-CN', { numeric: true }).compare;
  const uniq = values => [...new Set(values.map(text).filter(Boolean))].sort(compareChinese);
  const topicParts = value => text(value).split('/').map(part => part.trim()).filter(Boolean);
  const pathsList = value => (Array.isArray(value) ? value : [value]).map(path => topicParts(path)).filter(path => path.length);
  const filesOf = paper => Array.isArray(paper.files) ? paper.files : [];
  const subpartsOf = question => {
    const source = Array.isArray(question.subparts)
      ? question.subparts
      : Array.isArray(question.subquestions)
        ? question.subquestions.map(part => ({
          ...part,
          topics: [part.topic, ...(Array.isArray(part.extra) ? part.extra : part.extra ? [part.extra] : [])].filter(Boolean),
        }))
        : [];
    return source.filter(part => part && typeof part === 'object').map(part => ({
      ...part,
      topics: Array.isArray(part.topics) ? part.topics : [part.topic, ...(Array.isArray(part.extra) ? part.extra : part.extra ? [part.extra] : [])].filter(Boolean),
    }));
  };
  const blocksOf = question => Array.isArray(question.blocks) ? question.blocks.filter(block => block && typeof block === 'object') : [];
  const clipRect = clip => {
    const raw = Array.isArray(clip)
      ? { page: clip[0], x: clip[1], y: clip[2], right: clip[3], bottom: clip[4] }
      : clip && typeof clip === 'object'
        ? { page: clip.page, x: clip.x ?? clip.left ?? clip.x0, y: clip.y ?? clip.top ?? clip.y0, right: clip.right ?? clip.x1, bottom: clip.bottom ?? clip.y1 }
        : null;
    if (!raw) return null;
    const rect = Object.fromEntries(Object.entries(raw).map(([key, value]) => [key, Number(value)]));
    if (!Number.isInteger(rect.page) || rect.page < 1 || ![rect.x, rect.y, rect.right, rect.bottom].every(Number.isFinite)) return null;
    if (rect.x < 0 || rect.y < 0 || rect.right > 1 || rect.bottom > 1 || rect.right <= rect.x || rect.bottom <= rect.y) return null;
    return rect;
  };
  const validImagePath = value => {
    if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '';
    const path = value.split(/[?#]/, 1)[0];
    try {
      const segments = path.split('/').map(segment => decodeURIComponent(segment));
      if (segments.some(segment => segment === '.' || segment === '..')) return '';
      const url = new URL(value, location.origin);
      return url.origin === location.origin ? value : '';
    } catch (_) {
      return '';
    }
  };
  const validBlockImage = (record, value) => {
    if (typeof value !== 'string' || !value.trim() || value.startsWith('/') || value.startsWith('\\\\') || value.includes('\\')) return '';
    const path = value.split(/[?#]/, 1)[0];
    try {
      const segments = path.split('/').map(segment => decodeURIComponent(segment));
      if (segments.some(segment => segment === '..' || segment.includes('/') || segment.includes('\\'))) return '';
      const base = new URL(`/data/${record.dir}/politics/`, location.origin);
      const url = new URL(value, base);
      if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname) || !/\.(?:png|jpg|jpeg|gif|webp|svg)$/i.test(url.pathname)) return '';
      return url.href;
    } catch (_) {
      return '';
    }
  };
  const validLink = value => {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
      const url = new URL(value, location.href);
      return ['http:', 'https:'].includes(url.protocol) ? value : '';
    } catch (_) {
      return '';
    }
  };
  const records = [];
  const recordByKey = new Map();
  const questionByKey = new Map();

  for (const track of tracks) {
    const sourcePapers = bank.papers(track.dir);
    sourcePapers.forEach((paper, paperIndex) => {
      if (!paper || typeof paper !== 'object') return;
      const id = text(paper.id || `${track.dir}-${paperIndex + 1}`);
      const record = {
        key: `${track.dir}:${id}`,
        id,
        kind: text(paper.kind || track.kind),
        dir: track.dir,
        paper,
        questions: [],
      };
      record.search = [paper.title, paper.region, paper.year, record.kind, ...filesOf(paper).map(file => file?.name)].map(text).join(' ').toLocaleLowerCase('zh-CN');
      (Array.isArray(paper.questions) ? paper.questions : []).forEach((question, index) => {
        if (!question || typeof question !== 'object') return;
        const subparts = subpartsOf(question);
        const primaryPaths = [
          ...pathsList(question.topic),
          ...pathsList(question.extra),
        ];
        const subpartPaths = subparts.flatMap(part => pathsList(part.topics));
        const allTopicPaths = [...primaryPaths, ...subpartPaths];
        const topicPaths = [...new Map(allTopicPaths.map(path => [path.join('/'), path])).values()];
        const filterPaths = topicPaths;
        const item = {
          key: `${record.key}::${text(question.n)}::${index}`,
          record,
          question,
          index,
          topicPaths,
          filterPaths,
          subparts,
        };
        record.questions.push(item);
        questionByKey.set(item.key, item);
      });
      records.push(record);
      recordByKey.set(record.key, record);
    });
  }

  const state = {
    view: 'papers', page: 1, pageSize: 20, selectedPaper: null, selectedQuestion: null,
    query: '', kind: '', region: '', year: '', topic1: '', topic2: '', topic3: '', topic4: '', difficulty: '',
  };
  const controls = {
    search: $('searchInput'), kind: $('kindFilter'), region: $('regionFilter'), year: $('yearFilter'),
    topic1: $('topic1'), topic2: $('topic2'), topic3: $('topic3'), topic4: $('topic4'), difficulty: $('difficultyFilter'),
  };
  const getRecord = () => state.selectedPaper ? recordByKey.get(state.selectedPaper) || null : null;
  const getCurrent = record => state.selectedQuestion ? questionByKey.get(state.selectedQuestion) || null : null;
  const hasTopicFilter = () => Boolean(state.topic1 || state.topic2 || state.topic3 || state.topic4);
  const hasQuestionFilter = () => hasTopicFilter() || Boolean(state.difficulty);
  const topicFilterMatches = path => (!state.topic1 || path[0] === state.topic1)
    && (!state.topic2 || path[1] === state.topic2)
    && (!state.topic3 || path[2] === state.topic3)
    && (!state.topic4 || path[3] === state.topic4);
  const hitsDifficulty = item => !state.difficulty || filters.difficulty(item.question.diff) === state.difficulty;
  const subpartHits = (item, subpart) => hasTopicFilter()
    && hitsDifficulty(item)
    && pathsList(subpart.topics).some(topicFilterMatches);
  const hitsQuestion = item => {
    if (!hitsDifficulty(item)) return false;
    if (!hasTopicFilter()) return true;
    return item.filterPaths.some(topicFilterMatches);
  };
  const regionsOf = record => [text(record.paper.region), ...(Array.isArray(record.paper.regions) ? record.paper.regions.map(text) : [])];
  const eligibleRecord = record => (!state.kind || record.kind === state.kind)
    && (!state.region || regionsOf(record).includes(state.region))
    && (!state.year || text(record.paper.year) === state.year);
  const queryWords = () => state.query.toLocaleLowerCase('zh-CN').split(/\s+/).filter(Boolean);
  const searchOf = item => {
    if (item.search != null) return item.search;
    const source = bank.searchFields(item.question);
    return item.search = [item.question.n, source.text, source.context, ...blocksOf(source).map(block => block.text), ...item.topicPaths.map(path => path.join('/')), ...subpartsOf(source).flatMap(part => [part.n, part.text])].map(text).join(' ').toLocaleLowerCase('zh-CN');
  };
  const queryMatches = (record, item, words) => words.every(word => record.search.includes(word) || (item && searchOf(item).includes(word)));
  const fileAt = (record, index) => {
    const fileIndex = Number(index);
    return index !== null && index !== undefined && index !== '' && Number.isInteger(fileIndex) && fileIndex >= 0
      ? filesOf(record.paper)[fileIndex] || null : null;
  };
  const paperFile = record => fileAt(record, record.paper.file);
  const answerFile = record => {
    const value = record.paper.answer;
    if (value && typeof value === 'object' && value.url) return value;
    return fileAt(record, value);
  };
  const formatSource = record => [record.paper.region, record.paper.year, record.kind].filter(value => value != null && value !== '').join(' · ');
  const fileUrl = file => validLink(file?.url || '');
  const linkAttrs = url => `href="${esc(url)}" target="_blank" rel="noopener noreferrer"`;
  const setOptions = (select, label, values, selected) => {
    select.innerHTML = `<option value="">${esc(label)}</option>` + values.map(value => `<option value="${esc(value)}">${esc(value)}</option>`).join('');
    select.value = values.includes(selected) ? selected : '';
  };

  function matchingEntries() {
    const words = queryWords();
    if (words.length && !bank.searchReady) return [];
    if (state.view === 'questions') {
      return records.flatMap(record => eligibleRecord(record)
        ? record.questions.filter(item => hitsQuestion(item) && queryMatches(record, item, words)).map(item => ({ record, item, key: item.key }))
        : []);
    }
    return records.filter(record => {
      if (!eligibleRecord(record)) return false;
      const allowedQuestions = record.questions.filter(item => hitsQuestion(item));
      if (hasQuestionFilter() && !allowedQuestions.length) return false;
      if (!words.length) return true;
      if (words.every(word => record.search.includes(word))) return true;
      return allowedQuestions.some(item => queryMatches(record, item, words));
    }).map(record => ({ record, item: null, key: record.key }));
  }

  function titleFor(item) {
    if (!item) return text(item?.record?.paper?.title);
    const question = item.question;
    const prompt = bank.preview(question);
    return prompt ? `第 ${text(question.n)} 题 · ${prompt}` : `第 ${text(question.n)} 题`;
  }

  function renderList(onReady) {
    $('pageTitle').textContent = `${subjectName}${state.view === 'questions' ? '逐题' : '试卷'}`;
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
    const offset = (state.page - 1) * state.pageSize;
    const slice = entries.slice(offset, offset + state.pageSize);
    $('resultCount').textContent = `${entries.length} ${state.view === 'questions' ? '道题' : '份试卷'}`;
    if (!slice.length) {
      const loaded = records.some(record => !state.kind || record.kind === state.kind);
      const message = records.length === 0
        ? (tracks.some(track => !Array.isArray(track.data?.papers)) ? '题库数据加载失败' : `${subjectName}尚未导入试卷`)
        : !loaded ? `${state.kind}尚未导入试卷` : '没有符合条件的结果';
      $('content').innerHTML = `<div class="empty-state">${esc(message)}</div>`;
    } else {
      $('content').innerHTML = `<div class="result-list">${slice.map(({ record, item, key }) => {
        const active = item ? state.selectedQuestion === key : state.selectedPaper === record.key;
        const topics = item ? item.topicPaths.map(path => path.join(' / ')) : [];
        return `<button type="button" class="result-item${active ? ' selected' : ''}" data-paper="${esc(record.key)}"${item ? ` data-question="${esc(key)}"` : ''}>
          <span class="item-heading"><span class="item-title">${esc(item ? titleFor(item) : record.paper.title || record.id)}</span><span class="item-arrow" aria-hidden="true">›</span></span>
          <span class="item-meta"><span class="type-tag">${esc(record.kind || '试卷')}</span><span>${esc(item ? record.paper.title || '' : record.paper.region || '')}</span>${item ? `<span>${esc(topics.join(' · ') || '考点待整理')}</span><span class="difficulty-tag">${esc(filters.difficulty(item.question.diff))}</span>` : `<span>${record.questions.length ? `${record.questions.length} 道题` : '逐题待整理'}</span>`}</span>
        </button>`;
      }).join('')}</div>`;
      $('content').querySelectorAll('.result-item').forEach(button => button.addEventListener('click', () => {
        state.selectedPaper = button.dataset.paper;
        state.selectedQuestion = button.dataset.question || null;
        writeUrl();
        renderList();
        renderReader();
        if (matchMedia('(max-width:760px)').matches) document.body.classList.add('reading');
        $('reader').focus({ preventScroll: true });
      }));
    }
    renderPagination(pages);
  }

  function renderPagination(pages) {
    if (pages < 2) {
      $('pagination').innerHTML = '';
      return;
    }
    const buttons = [`<button class="page-button" data-page="${state.page - 1}"${state.page <= 1 ? ' disabled' : ''} aria-label="上一页">‹</button>`];
    const lower = Math.max(1, Math.min(state.page - 2, pages - 4));
    const upper = Math.min(pages, lower + 4);
    for (let number = lower; number <= upper; number += 1) {
      buttons.push(`<button class="page-button${number === state.page ? ' active' : ''}" data-page="${number}"${number === state.page ? ' aria-current="page"' : ''}>${number}</button>`);
    }
    buttons.push(`<button class="page-button" data-page="${state.page + 1}"${state.page >= pages ? ' disabled' : ''} aria-label="下一页">›</button>`);
    $('pagination').innerHTML = buttons.join('');
    $('pagination').querySelectorAll('button').forEach(button => button.addEventListener('click', () => {
      state.page = Number(button.dataset.page);
      writeUrl();
      renderList();
      window.scrollTo(0, 0);
    }));
  }

  function pathsForFilter(item) {
    return item.filterPaths;
  }

  function matchingTopics() {
    return records.filter(eligibleRecord).flatMap(record => record.questions.flatMap(pathsForFilter));
  }

  function refreshFilters() {
    const kinds = uniq(['高考', '模考', ...records.map(record => record.kind)]);
    setOptions(controls.kind, '全部类型', kinds, state.kind);
    setOptions(controls.region, '全部省份', uniq(records.filter(record => !state.kind || record.kind === state.kind).flatMap(regionsOf)), state.region);
    setOptions(controls.year, '全部年份', uniq(records.filter(record => (!state.kind || record.kind === state.kind) && (!state.region || regionsOf(record).includes(state.region))).map(record => record.paper.year)).reverse(), state.year);
    const topics = matchingTopics();
    setOptions(controls.topic1, '一级考点', filters.unknownLast(uniq(topics.map(path => path[0]))), state.topic1);
    const level2 = topics.filter(path => !state.topic1 || path[0] === state.topic1);
    setOptions(controls.topic2, '二级考点', uniq(level2.map(path => path[1])), state.topic2);
    const level3 = level2.filter(path => !state.topic2 || path[1] === state.topic2);
    setOptions(controls.topic3, '三级考点', uniq(level3.map(path => path[2])), state.topic3);
    const level4 = level3.filter(path => !state.topic3 || path[2] === state.topic3);
    const fourth = uniq(level4.map(path => path[3]));
    controls.topic4.parentElement.hidden = !fourth.length;
    setOptions(controls.topic4, '四级考点', fourth, state.topic4);
  }

  function safePageUrl(record, page) {
    const number = Number(page);
    if (!Number.isInteger(number) || number < 1) return '';
    return `data/${record.dir}/politics/pages/${encodeURIComponent(record.id)}/${number}.webp`;
  }

  function pdfUrl(file, page) {
    const url = fileUrl(file);
    if (!url) return '';
    const number = Math.max(1, Number(page) || 1);
    return `${url}${url.includes('#') ? '&' : '#'}page=${number}&view=FitH`;
  }

  function topicSummary(item) {
    return item.topicPaths.map(path => path.join(' › ')).filter(Boolean).join(' · ');
  }

  function renderDirectory(record) {
    const rows = record.questions.map(item => {
      const question = item.question;
      const matched = hasQuestionFilter() && hitsQuestion(item);
      const topic = topicSummary(item) || '考点待整理';
      return `<button type="button" class="question-row${matched ? ' hit' : ''}" data-jump="${esc(item.key)}">
        <span class="question-row-top"><span class="question-no">第 ${esc(question.n)} 题</span>${matched ? '<span class="hit-label">筛选命中</span>' : ''}</span>
        <span class="question-topic">${esc(topic)}</span>
      </button>`;
    }).join('');
    const empty = record.questions.length ? '' : '<div class="pending">逐题索引待整理，可先打开原卷。</div>';
    return `${empty}${rows ? `<section class="question-list" aria-label="题号目录">${rows}</section>` : ''}${renderAttachments(record)}`;
  }

  function renderAttachments(record) {
    const files = filesOf(record.paper);
    const answer = answerFile(record);
    const links = files.map(file => {
      const url = fileUrl(file);
      return url ? `<a class="small-button" ${linkAttrs(url)}>${esc(file.name || '原卷附件')}</a>` : '';
    }).filter(Boolean);
    const answerUrl = answer && fileUrl(answer);
    if (answerUrl && !links.some(link => link.includes(`href="${esc(answerUrl)}"`))) {
      links.push(`<a class="small-button" ${linkAttrs(answerUrl)}>${esc(answer.name || '原解析')}</a>`);
    }
    return links.length ? `<nav class="attachments" aria-label="试卷附件">${links.join('')}</nav>` : '';
  }

  function subpartTopicText(part) {
    return pathsList(part.topics).map(path => path.join(' › ')).join(' · ') || '考点待整理';
  }

  function subpartHtml(item, part, index) {
    const matched = subpartHits(item, part);
    const number = text(part.n || index + 1);
    const subpartNo = /^\d+$/.test(number) ? `（${number}）` : number;
    return `<article class="politics-subpart${matched ? ' topic-hit' : ''}" id="subpart-${index}">
      <div class="politics-subpart-head"><strong>${esc(subpartNo)}</strong>${matched ? '<span class="hit-label">当前考点命中</span>' : ''}</div>
      <p>${esc(subpartTopicText(part))}</p>
    </article>`;
  }

  function clipContainsPin(rect, pin) {
    if (!Array.isArray(pin) || pin.length < 3) return false;
    const page = Number(pin[0]);
    const x = Number(pin[1]);
    const y = Number(pin[2]);
    return page === rect.page && Number.isFinite(x) && Number.isFinite(y)
      && x >= rect.x && x <= rect.right && y >= rect.y && y <= rect.bottom;
  }

  function clipPinHtml(item, rect) {
    return item.subparts.map((part, index) => {
      const pin = part.pin;
      if (!clipContainsPin(rect, pin)) return '';
      const x = Number(pin[1]);
      const y = Number(pin[2]);
      const left = Math.max(4, Math.min(96, ((x - rect.x) / (rect.right - rect.x)) * 100));
      const top = ((y - rect.y) / (rect.bottom - rect.y)) * 100;
      const matched = subpartHits(item, part);
      const label = text(part.n || `（${index + 1}）`);
      return `<button type="button" class="clip-pin${matched ? ' hit' : ''}" data-subpart="${index}" style="left:${left.toFixed(3)}%;top:${top.toFixed(3)}%" aria-label="${esc(`${label}${matched ? '，当前考点筛选命中' : '，小问标签'}`)}" title="${esc(`${label} · ${subpartTopicText(part)}`)}">${esc(label)}</button>`;
    }).join('');
  }

  function renderClips(item) {
    const clips = Array.isArray(item.question.clips) ? item.question.clips.map(clipRect).filter(Boolean) : [];
    if (!clips.length) return '';
    return `<section class="politics-clips" aria-label="题目原卷图文">${clips.map((rect, index) => {
      const url = safePageUrl(item.record, rect.page);
      if (!url) return '';
      return `<figure class="paper-page politics-clip">
        <div class="clip-stage">
          <canvas data-clip="${index}" tabindex="0" role="button" aria-label="放大第 ${esc(item.question.n)} 题原卷图文，第 ${rect.page} 页"></canvas>
          <div class="clip-pins" aria-label="小问图上标签">${clipPinHtml(item, rect)}</div>
        </div>
        <figcaption>原卷第 ${rect.page} 页</figcaption>
      </figure>`;
    }).join('')}</section>`;
  }

  function validBlocks(item) {
    return blocksOf(item.question).flatMap(block => {
      if (typeof block.text === 'string') return [{ type: 'text', text: block.text }];
      const image = validBlockImage(item.record, block.image);
      return image ? [{ type: 'image', src: image }] : [];
    });
  }

  function promptTextRenderer(item) {
    const partKey = value => text(value).normalize('NFKC').replace(/[\s()：:、]/g, '');
    const matched = new Set(item.subparts.filter(part => subpartHits(item, part)).map(part => partKey(part.n)));
    return value => text(value).split('\n').map(line => {
      const prefix = line.match(/^\s*(?:\d{1,2}\s*[.．、]\s*)?([（(]\s*\d{1,2}\s*[）)]|[1-9][）)]|任务[一二三四五六七八九十\d]+)\s*/);
      const key = prefix && partKey(prefix[1]);
      if (!key || !matched.delete(key)) return esc(line);
      return `<mark class="politics-prompt-hit">${esc(line)}</mark>`;
    }).join('\n');
  }

  function renderBlockSequence(item, blocks) {
    const renderText = promptTextRenderer(item);
    let imageNumber = 0;
    return blocks.map(block => block.type === 'text'
      ? `<div class="question-block-text">${renderText(block.text)}</div>`
      : `<figure class="politics-block-image"><img src="${esc(block.src)}" alt="第 ${esc(item.question.n)} 题题图 ${++imageNumber}" loading="lazy"></figure>`).join('');
  }

  function renderPrompt(item, blocks) {
    const prompt = text(item.question.text).trim();
    const blockText = blocks.filter(block => block.type === 'text').map(block => block.text).join('');
    const completeBlocks = prompt && blockText.replace(/\s+/g, '') === prompt.replace(/\s+/g, '');
    if (blocks.length && completeBlocks) {
      return `<section class="full-question" aria-label="题面">${renderBlockSequence(item, blocks)}</section>`;
    }
    const plain = `<section class="full-question" aria-label="题面"><div class="full-question-text">${promptTextRenderer(item)(prompt || '题面文字待整理。')}</div></section>`;
    if (!blocks.length) return plain;
    return `${plain}<details class="question-block-details"><summary>题图</summary><section class="question-block-sequence">${renderBlockSequence(item, blocks.filter(block => block.type === 'image'))}</section></details>`;
  }

  function renderImages(item, fallback) {
    if (!fallback) return '';
    const images = Array.isArray(item.question.images) ? item.question.images.map(validImagePath).filter(Boolean) : [];
    if (!images.length) return '';
    return `<section class="politics-images" aria-label="题图后备材料">${images.map((src, index) => `<figure class="paper-page politics-image"><img src="${esc(src)}" alt="第 ${esc(item.question.n)} 题后备图示 ${index + 1}" loading="lazy"></figure>`).join('')}</section>`;
  }

  function renderQuestion(item) {
    const question = item.question;
    const record = item.record;
    const blocks = validBlocks(item);
    const clips = renderClips(item);
    const clipCount = Array.isArray(question.clips) ? question.clips.map(clipRect).filter(Boolean).length : 0;
    const hasBlockImages = blocks.some(block => block.type === 'image');
    const images = renderImages(item, !clipCount && !hasBlockImages);
    const promptBlock = renderPrompt(item, blocks);
    const subparts = item.subparts.length
      ? `<section class="politics-subparts" aria-label="小问考点">${item.subparts.map((part, index) => subpartHtml(item, part, index)).join('')}</section>`
      : '';
    const solutionText = text(question.solution).trim();
    const solutionPath = text(question.solutionImage);
    const solutionImage = solutionPath ? validImagePath(solutionPath.startsWith('/') ? solutionPath : `/${solutionPath}`) : '';
    const key = answerFile(record);
    const keyLink = key && fileUrl(key);
    const answerLink = keyLink ? `<div class="attachments"><a class="small-button" ${linkAttrs(keyLink)}>打开参考答案</a></div>` : '';
    const scannedMock = record.dir === 'mock' && Boolean(clips);
    const solution = solutionText || solutionImage
      ? `<details class="answer-details"><summary>查看答案</summary><div class="solution">${solutionText ? esc(solutionText) : ''}${solutionImage ? `<img src="${esc(solutionImage)}" alt="第 ${esc(question.n)} 题解析配图" loading="lazy">` : ''}</div></details>${scannedMock ? answerLink : ''}`
      : answerLink;
    const transcription = scannedMock
      ? `<details class="question-block-details mock-transcription"><summary>文字题面（OCR）</summary>${question.context ? `<section class="full-question" aria-label="共享材料"><div class="full-question-text">${esc(question.context)}</div></section>` : ''}${promptBlock}</details>`
      : promptBlock;
    return `<section class="question-focus">
      <div class="focus-top"><strong class="focus-title">第 ${esc(question.n)} 题</strong>${record.dir === 'exam' ? `<span>预估难度 · ${esc(filters.difficulty(question.diff))}</span>` : state.difficulty ? `<span>难度 · ${esc(filters.difficulty(question.diff))}</span>` : ''}</div>
      <div class="focus-topic">${esc(topicSummary(item) || '考点待整理')}${question.review ? ' · 待校读' : ''}</div>
    </section>
    <article class="politics-question">
      ${scannedMock ? `${clips}${subparts}${transcription}` : `${transcription}${clips}${images}${subparts}`}
      ${solution}
    </article>`;
  }

  function renderReader() {
    const reader = $('reader');
    const record = getRecord();
    if (!record) {
      reader.innerHTML = '<div class="reader-empty"><p>选择试卷或题目</p></div>';
      return;
    }
    const selected = getCurrent(record);
    const questions = selected ? bank.paperQuestions(record.paper, reader, renderReader, () => document.body.classList.remove('reading')) : null;
    if (selected && !questions) return;
    const question = selected && questions[selected.index];
    const item = question ? { ...selected, question, subparts: subpartsOf(question) } : null;
    const mainFile = paperFile(record);
    const page = item ? Number(item.question.start) || 1 : 1;
    const originalUrl = mainFile && pdfUrl(mainFile, page);
    const head = `<div class="reader-head">
      <button class="small-button back-list" type="button">返回</button>
      <div class="reader-title"><strong>${esc(record.paper.title || record.id)}</strong><small>${esc(formatSource(record))}</small></div>
      <div class="reader-actions">${item ? '<button class="small-button" type="button" data-directory>题号目录</button>' : ''}${originalUrl ? `<a class="small-button open-link" ${linkAttrs(originalUrl)}>打开原卷 ↗</a>` : ''}</div>
    </div>`;
    const allSteps = record.questions;
    const steps = state.difficulty && item && hitsQuestion(item) ? allSteps.filter(hitsQuestion) : allSteps;
    const index = item ? steps.indexOf(selected) : -1;
    const body = item ? renderQuestion(item) : renderDirectory(record);
    const footer = item ? `<div class="reader-footer">
      <button class="small-button" type="button" data-step="-1"${index <= 0 ? ' disabled' : ''}>上一题</button>
      <span>${index + 1} / ${steps.length}</span>
      <button class="small-button" type="button" data-step="1"${index + 1 >= steps.length ? ' disabled' : ''}>下一题</button>
    </div>` : '';
    reader.innerHTML = `${head}<div class="reader-body">${body}</div>${footer}`;

    const jump = nextItem => {
      state.selectedQuestion = nextItem ? nextItem.key : null;
      if (nextItem) state.selectedPaper = nextItem.record.key;
      writeUrl();
      renderList();
      renderReader();
    };
    reader.querySelector('.back-list')?.addEventListener('click', () => document.body.classList.remove('reading'));
    reader.querySelector('[data-directory]')?.addEventListener('click', () => jump(null));
    reader.querySelectorAll('[data-jump]').forEach(button => button.addEventListener('click', () => {
      const nextItem = questionByKey.get(button.dataset.jump);
      if (nextItem) jump(nextItem);
    }));
    reader.querySelectorAll('[data-step]').forEach(button => button.addEventListener('click', () => {
      const next = steps[index + Number(button.dataset.step)];
      if (next) jump(next);
    }));
    reader.querySelectorAll('[data-subpart]').forEach(button => button.addEventListener('click', () => {
      reader.querySelector(`#subpart-${CSS.escape(button.dataset.subpart)}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }));
    const details = reader.querySelector('.mock-transcription') ? reader.querySelector('.answer-details') : reader.querySelector('details');
    if (details) details.addEventListener('toggle', () => { if (details.open) details.scrollIntoView({ block: 'nearest' }); });
    reader.querySelectorAll('[data-clip]').forEach(canvas => drawClip(canvas, item));
    reader.querySelectorAll('.politics-image img, .politics-block-image img, .solution img').forEach(image => image.addEventListener('error', () => {
      const figure = image.closest('figure');
      if (figure) figure.remove();
      else image.remove();
    }, { once: true }));
  }

  function drawClip(canvas, item) {
    const index = Number(canvas.dataset.clip);
    const clips = Array.isArray(item.question.clips) ? item.question.clips.map(clipRect).filter(Boolean) : [];
    const rect = clips[index];
    const url = rect && safePageUrl(item.record, rect.page);
    if (!rect || !url) {
      canvas.parentElement.textContent = '题图不可用；完整题面见上方文字。';
      return;
    }
    const image = new Image();
    image.onload = () => {
      if (!canvas.isConnected || !image.naturalWidth || !image.naturalHeight) return;
      const left = Math.floor(rect.x * image.naturalWidth);
      const top = Math.floor(rect.y * image.naturalHeight);
      const right = Math.ceil(rect.right * image.naturalWidth);
      const bottom = Math.ceil(rect.bottom * image.naturalHeight);
      canvas.width = Math.max(1, right - left);
      canvas.height = Math.max(1, bottom - top);
      canvas.getContext('2d').drawImage(image, left, top, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
      canvas.onclick = () => openZoom(canvas);
      canvas.onkeydown = event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openZoom(canvas);
        }
      };
    };
    image.onerror = () => {
      if (canvas.isConnected) canvas.parentElement.textContent = '题图加载失败；完整题面见上方文字。';
    };
    image.src = url;
  }

  function openZoom(origin) {
    const dialog = document.createElement('dialog');
    dialog.className = 'cut-zoom';
    dialog.innerHTML = '<button type="button" autofocus>关闭</button><canvas></canvas>';
    const canvas = dialog.querySelector('canvas');
    canvas.width = origin.width;
    canvas.height = origin.height;
    canvas.getContext('2d').drawImage(origin, 0, 0);
    dialog.querySelector('button').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => {
      dialog.remove();
      origin.focus({ preventScroll: true });
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
  }

  function writeUrl() {
    const params = new URLSearchParams();
    params.set('view', state.view);
    if (state.selectedPaper) params.set('paper', state.selectedPaper);
    const current = getCurrent(getRecord());
    if (current) params.set('q', text(current.question.n));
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
    history.replaceState(null, '', `#${params.toString()}`);
  }

  function restoreUrl() {
    const params = new URLSearchParams(location.hash.slice(1) || location.search);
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
    state.selectedPaper = null;
    state.selectedQuestion = null;
    const paperId = params.get('paper');
    if (paperId) {
      const record = recordByKey.get(paperId) || records.find(entry => entry.id === paperId) || null;
      if (record) {
        state.selectedPaper = record.key;
        const qNo = params.get('q');
        const item = qNo ? record.questions.find(entry => text(entry.question.n) === qNo) : null;
        if (item) state.selectedQuestion = item.key;
      }
    }
    controls.search.value = state.query;
    controls.difficulty.value = state.difficulty;
    refreshFilters();
  }

  function selectFirstMatch() {
    const first = matchingEntries()[0];
    state.selectedPaper = first?.record.key || null;
    state.selectedQuestion = first?.item?.key || null;
  }

  function bind() {
    document.querySelectorAll('.view-tab').forEach(tab => tab.addEventListener('click', () => {
      state.view = tab.dataset.view;
      state.page = 1;
      writeUrl();
      renderList();
    }));
    controls.search.addEventListener('input', () => {
      state.query = controls.search.value;
      state.page = 1;
      writeUrl();
      renderList();
    });
    controls.kind.addEventListener('change', () => {
      state.kind = controls.kind.value;
      state.region = state.year = state.topic1 = state.topic2 = state.topic3 = state.topic4 = '';
      state.page = 1;
      refreshFilters();
      afterFilterChange();
    });
    controls.region.addEventListener('change', () => {
      state.region = controls.region.value;
      state.year = state.topic1 = state.topic2 = state.topic3 = state.topic4 = '';
      state.page = 1;
      refreshFilters();
      afterFilterChange();
    });
    controls.year.addEventListener('change', () => {
      state.year = controls.year.value;
      state.topic1 = state.topic2 = state.topic3 = state.topic4 = '';
      state.page = 1;
      refreshFilters();
      afterFilterChange();
    });
    controls.topic1.addEventListener('change', () => {
      state.topic1 = controls.topic1.value;
      state.topic2 = state.topic3 = state.topic4 = '';
      state.page = 1;
      refreshFilters();
      afterFilterChange(state.topic1);
    });
    controls.topic2.addEventListener('change', () => {
      state.topic2 = controls.topic2.value;
      state.topic3 = state.topic4 = '';
      state.page = 1;
      refreshFilters();
      afterFilterChange(state.topic2);
    });
    controls.topic3.addEventListener('change', () => {
      state.topic3 = controls.topic3.value;
      state.topic4 = '';
      state.page = 1;
      refreshFilters();
      afterFilterChange(state.topic3);
    });
    controls.topic4.addEventListener('change', () => {
      state.topic4 = controls.topic4.value;
      state.page = 1;
      afterFilterChange(state.topic4);
    });
    controls.difficulty.addEventListener('change', () => {
      state.difficulty = controls.difficulty.value;
      state.page = 1;
      afterFilterChange(state.difficulty);
    });
    $('resetButton').addEventListener('click', () => {
      state.query = state.kind = state.region = state.year = state.topic1 = state.topic2 = state.topic3 = state.topic4 = state.difficulty = '';
      state.page = 1;
      controls.search.value = '';
      controls.difficulty.value = '';
      refreshFilters();
      selectFirstMatch();
      writeUrl();
      renderList();
      renderReader();
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) document.body.classList.remove('reading');
    });
    window.addEventListener('popstate', () => {
      restoreUrl();
      renderList();
      renderReader();
      revealSelection();
    });
  }

  function revealSelection() {
    if (matchMedia('(max-width:760px)').matches) document.body.classList.toggle('reading', Boolean(state.selectedPaper));
  }

  function afterFilterChange(active = false) {
    const selectionCleared = filters.selectQuestionView(state, active);
    refreshFilters();
    if (selectionCleared) renderReader();
    writeUrl();
    renderList(() => {
      selectFirstMatch();
      writeUrl();
      renderReader();
    });
  }

  restoreUrl();
  revealSelection();
  bind();
  if (!location.hash && !location.search) {
    state.selectedPaper = records[0]?.key || null;
    state.selectedQuestion = null;
  }
  renderList();
  renderReader();
});
