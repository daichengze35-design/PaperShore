import {esc, localUrl} from './common.js';

// One display path for scans, multi-page pictures and rectangles on a source page.
export function pictures(urls, label, sheets = false) {
  const sources = (Array.isArray(urls) ? urls : []).map(url => localUrl(url)).filter(Boolean);
  if (!sources.length) return '';
  const pages = sources.map((url, i) => `<figure class="paper-page"><img loading="lazy" decoding="async"
    src="${esc(url)}" alt="${esc(label)} ${i+1}" data-zoom role="button" tabindex="0"></figure>`);
  return `<div class="cut-paper${sheets ? ' sheets' : ''}">${pages.join('')}</div>`;
}

function crops(rectangles, answer = false) {
  if (!rectangles?.length) return '';
  const name = answer ? '答案' : '题面';
  const pages = rectangles.map((_,i) => `<figure class="paper-page"><canvas ${answer ? 'data-solution-cut' : 'data-cut'}="${i}"
    aria-label="放大${name} ${i+1}" role="button" tabindex="0" data-zoom></canvas></figure>`);
  return `<div class="cut-paper">${pages.join('')}</div>`;
}

export function prompt(paper, q) {
  const context = pictures(paper.contextImages, '通用材料') + pictures(q.contextImages, '题组材料');
  const body = pictures(q.images, '题图') || crops(q.clips);
  return context + (body || '<div class="pending">原卷缺页，题面待补</div>');
}

export function solution(q, item) {
  const shots = pictures(q.answerImages, '答案') || pictures(q.solutionImages, '答案')
    || pictures([q.solutionImage], '答案') || crops(q.solutionClips);
  const sheets = shots || !q.useAnswerSheets ? '' : pictures(item.paper.sheetImages || item.paper.answerPages, '整卷答案', true);
  if (!shots && !sheets) return '<div class="pending-key">本问答案待核</div>';
  const label = sheets ? '整卷答案' : '查看答案';
  const number = item.siblings.length > 1 && item.focus ? item.q.displayNumber || item.n : item.label;
  return `<details class="answer-details"><summary>${label} · ${esc(number)}${q.answerReview ? '（待核）' : ''}</summary><div class="solution">${shots || sheets}</div></details>`;
}

function draw(canvas, clip, getPage, pin) {
  const [page, x, y, right, bottom] = clip.map(Number);
  const url = localUrl(getPage(page));
  if (!url || !Number.isInteger(page) || page < 1 || !(x >= 0 && x < right && right <= 1 && y >= 0 && y < bottom && bottom <= 1)) {
    canvas.parentElement.textContent = '切图坐标无效';
    return;
  }
  const image = new Image();
  image.onload = () => {
    if (!canvas.isConnected) return;
    const w = image.naturalWidth, h = image.naturalHeight;
    const left = Math.floor(x*w), top = Math.floor(y*h);
    canvas.width = Math.ceil(right*w) - left;
    canvas.height = Math.ceil(bottom*h) - top;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, left, top, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
    canvas.dataset.loaded = 'true';
    if (pin?.[0] === page && pin[1] >= x && pin[1] <= right && pin[2] >= y && pin[2] < bottom) {
      ctx.fillStyle = '#e6851d';
      ctx.fillRect(canvas.width * .012, Math.round((pin[2] - y)*h), Math.max(5,canvas.width*.006), Math.max(12,h*.015));
    }
  };
  image.onerror = () => { if (canvas.isConnected) canvas.parentElement.textContent = '图片加载失败'; };
  image.src = url;
}

export function drawPrompt(body, store, item, q) {
  const part = (q.subquestions || q.subparts || q.parts)?.[item.siblings.indexOf(item)];
  const pin = part?.pin || q.pin;
  for (const canvas of body.querySelectorAll('canvas[data-cut]')) {
    draw(canvas, q.clips[canvas.dataset.cut], page => store.page(item.paper, page, false), pin);
  }
}

export function mountPictures(body, store, item, q) {
  if (item) drawPrompt(body, store, item, q);
  for (const image of body.querySelectorAll('img[data-zoom]')) {
    image.onerror = () => { image.alt = '图片加载失败'; };
  }
  const detail = body.querySelector('details.answer-details:not(.pm)');
  if (!detail) return;
  detail.ontoggle = () => {
    if (!detail.open) return;
    for (const canvas of detail.querySelectorAll('[data-solution-cut]:not([data-loaded])')) {
      draw(canvas, q.solutionClips[canvas.dataset.solutionCut], page => store.page(item.paper, page, true));
    }
    detail.scrollIntoView({block:'nearest'});
  };
}

export function zoom(origin) {
  if (origin.tagName === 'CANVAS' ? !origin.dataset.loaded : !origin.naturalWidth) return;
  const dialog = document.createElement('dialog');
  dialog.className = 'cut-zoom';
  dialog.setAttribute('aria-label', origin.alt || origin.getAttribute('aria-label'));
  dialog.innerHTML = '<button type="button" autofocus>关闭</button>';
  const copy = origin.cloneNode(false);
  copy.removeAttribute('role');
  copy.removeAttribute('tabindex');
  if (copy.tagName === 'CANVAS') copy.getContext('2d').drawImage(origin, 0, 0);
  else copy.loading = 'eager';
  dialog.append(copy);
  dialog.onclick = () => dialog.close();
  dialog.onclose = () => {
    dialog.remove();
    if (origin.isConnected) origin.focus({preventScroll:true});
  };
  document.body.append(dialog);
  dialog.showModal();
}
