(() => {
  'use strict';

  async function getJson(url) {
    if (typeof DecompressionStream === 'function') {
      try {
        const compressed = new URL(url);
        compressed.pathname += '.gz';
        const response = await fetch(compressed);
        if (response.ok && response.body) {
          return await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
        }
      } catch {
        // Older caches or static hosts may not have the precompressed file.
      }
    }
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
    return response.json();
  }

  function status(host, message, className, retry, back) {
    const box = document.createElement('div');
    box.className = className;
    const label = document.createElement('p');
    label.setAttribute('role', 'status');
    label.textContent = message;
    box.append(label);
    for (const [title, action] of [['重试', retry], ['返回列表', back]]) {
      if (!action) continue;
      const button = document.createElement('button');
      button.className = 'small-button';
      button.type = 'button';
      button.textContent = title;
      button.addEventListener('click', action);
      box.append(button);
    }
    host.replaceChildren(box);
    return box;
  }

  function makeBank(base, catalogue, content) {
    const papers = catalogue.groups.flatMap(group => group.papers);
    const sources = new WeakMap();
    const paperRequests = new Map();
    const paperCache = new Map();
    let listRender = 0;
    const load = path => getJson(new URL(path, base));
    const previews = new WeakMap();
    const indexes = {
      search: { path: catalogue.search, target: sources },
      previews: { path: catalogue.previews, target: previews },
    };

    function readIndex(index) {
      index.request ??= load(index.path).then(rows => {
        if (!Array.isArray(rows) || rows.length !== papers.length || papers.some((paper, i) => !Array.isArray(rows[i]) || rows[i].length !== paper.questions.length)) {
          throw new Error('Index does not match the catalogue');
        }
        papers.forEach((paper, i) => paper.questions.forEach((question, j) => index.target.set(question, rows[i][j])));
        index.ready = true;
      }).finally(() => { index.request = undefined; });
      return index.request;
    }

    function loadPaper(paper) {
      const path = paper.__detail;
      if (!paperRequests.has(path)) {
        const request = load(path).then(questions => {
          if (!Array.isArray(questions) || questions.length !== paper.questions.length || questions.some((question, i) => question?.n !== paper.questions[i].n)) {
            throw new Error('Paper data does not match the catalogue');
          }
          paperCache.set(path, questions);
          if (paperCache.size > 24) paperCache.delete(paperCache.keys().next().value);
        }).finally(() => paperRequests.delete(path));
        paperRequests.set(path, request);
      }
      return paperRequests.get(path);
    }

    return {
      papers(track) { return catalogue.groups.find(group => group.track === track)?.papers || []; },
      get searchReady() { return indexes.search.ready === true; },
      searchFields(question) { return sources.get(question); },
      preview(question) { return previews.get(question); },
      waitForList({ search, questions }, resume) {
        const render = ++listRender;
        const needed = [search && indexes.search, questions && indexes.previews].filter(index => index?.path && !index.ready);
        if (!needed.length) return false;
        const name = search ? '搜索索引' : '题目列表';
        document.getElementById('pagination').replaceChildren();
        document.getElementById('resultCount').textContent = '';
        status(content, `正在加载${name}…`, 'empty-state');
        Promise.all(needed.map(readIndex)).then(() => {
          if (render === listRender) resume();
        }, () => {
          if (render === listRender) status(content, `${name}加载失败`, 'empty-state', resume);
        });
        return true;
      },
      paperQuestions(paper, reader, resume, back) {
        const path = paper.__detail;
        if (!path) return paper.questions;
        if (paperCache.has(path)) {
          const questions = paperCache.get(path);
          paperCache.delete(path);
          paperCache.set(path, questions);
          return questions;
        }
        const placeholder = status(reader, '正在加载题目…', 'reader-empty', null, back);
        loadPaper(paper).then(() => {
          if (placeholder.parentNode === reader) resume();
        }, () => {
          if (placeholder.parentNode === reader) status(reader, '题目加载失败', 'reader-empty', resume, back);
        });
        return null;
      },
    };
  }

  window.PaperShoreBank = {
    start(subject, init) {
      const content = document.getElementById('content');
      const controls = document.querySelectorAll('.filter-row, .view-switch');
      const base = new URL(`data/lazy/${subject}/`, document.baseURI);
      const launch = () => {
        controls.forEach(group => { group.inert = true; });
        status(content, '正在加载题库…', 'empty-state');
        getJson(new URL('catalog.json', base)).then(catalogue => {
          if (!Array.isArray(catalogue?.groups) || typeof catalogue.search !== 'string') throw new Error('Invalid catalogue');
          init(makeBank(base, catalogue, content));
          controls.forEach(group => { group.inert = false; });
        }).catch(error => {
          console.error('PaperShore catalogue:', error);
          status(content, '题库加载失败', 'empty-state', launch);
        });
      };
      launch();
    },
  };
})();
