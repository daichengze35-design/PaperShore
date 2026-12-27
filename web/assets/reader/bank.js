// Shared bank contract. A list item may focus a part, but its source and account ID stay on the parent.
const exam = ['exam', 'mock'];
const scans = ['gaokao', 'mock'];
const subjects = {
  math:      { name: '数学', tracks: exam, page: indexedPage },
  physics:   { name: '物理', tracks: [null], folder: 'physics-motion', motion: true },
  geography: { name: '地理', tracks: [null], page: (paper, page) => `pages/${encodeURIComponent(paper.id)}/${page}.webp` },
  politics:  { name: '政治', tracks: exam, page: indexedPage, legacyId: id => id.replace(/^(exam|mock):/, '') },
  history:   { name: '历史', tracks: scans },
  biology:   { name: '生物', tracks: exam },
  chemistry: { name: '化学', tracks: scans },
};

function indexedPage(paper, page, answer) {
  const dir = answer && paper.track === 'mock' ? 'answers' : 'pages';
  return `data/${paper.track}/${paper.subject}/${dir}/${encodeURIComponent(paper.id)}/${page}.webp`;
}

export const normalize = value => String(value ?? '').normalize('NFKC').toLowerCase();
export const difficulty = value => window.PaperShoreFilters.difficulty(value);
export const unique = values => [...new Set(values.filter(Boolean))];
export const compare = new Intl.Collator('zh-CN', {numeric:true}).compare;
const partsOf = q => q.parts || q.subparts || q.subquestions || [];
const partId = n => String(n).trim().replace(/^[（(]([^()（）]+)[）)]$/, '$1');
const partLabel = n => /^[（(]/.test(n) ? n : `（${n}）`;

function pathsOf(source) {
  const labels = [source.topic, source.topics, source.extra].flat().filter(v => typeof v === 'string');
  const paths = unique(labels.map(s => s.split('/').map(t => t.trim()).filter(Boolean).join('/')));
  return paths.filter(s => s !== '待核').map(s => s.split('/'));
}

function indexPaper(paper, subject, track) {
  paper.subject = subject;
  paper.track = track;
  paper.files ||= [];
  paper.search = normalize([paper.title, paper.region, paper.year, paper.kind, ...paper.files.map(f => f.name)].join(' '));
  const groups = new Map();
  const items = [];
  paper.questions.forEach((q, index) => {
    const n = String(q.n);
    const parts = partsOf(q);
    const childTopics = new Set(parts.flatMap(part => pathsOf(part).map(path => path.join('/'))));
    const shared = parts.length > 1 ? pathsOf(q).filter(path => !childTopics.has(path.join('/'))) : [];
    const numbered = /^(\d+)\(([^()]+)\)$/.exec(n);
    const group = numbered ? `printed:${numbered[1]}` : `row:${n}`;
    if (!groups.has(group)) groups.set(group, []);
    const siblings = groups.get(group);
    for (const part of parts.length > 1 ? parts : [null]) {
      const focus = part ? partId(part.n) : '';
      const label = part ? (q.displayNumber ? focus : n + partLabel(focus)) : n;
      const paths = pathsOf(part || q);
      // Never label a sibling's knowledge as this part's. Keep the parent topic explicitly scoped.
      const item = {
        paper, q, index, n, focus, label, siblings, shared, position: items.length,
        tab: q.displayNumber ? label : partLabel(focus || numbered?.[2] || n),
        paths: paths.length ? paths : [['待核']],
        diff: difficulty(part?.diff || q.diff),
      };
      items.push(item);
      siblings.push(item);
    }
  });
  paper.items = items;
  return paper;
}

function searchText(bank, item) {
  const {q, label, paths} = item;
  if (item.searchText !== undefined) return item.searchText;
  const source = bank.searchFields(q) || {};
  const parts = partsOf(source);
  if (q.searchText === undefined) {
    let shared = normalize([q.n, q.problemType, source.text, source.context,
      ...(source.blocks || []).map(b => b.text)].join(' '));
    if (item.focus) {
      for (const part of parts) if (part.text) shared = shared.replaceAll(normalize(part.text), ' ');
    }
    q.searchText = shared;
  }
  const local = parts.filter(p => !item.focus || partId(p.n) === item.focus).map(p => p.text);
  const topics = paths.concat(item.shared).map(path => normalize(path.join('/')));
  item.searchText = [q.searchText, normalize(label), ...local.map(normalize), ...topics].join(' ');
  return item.searchText;
}

export function startReader(init) {
  const subject = location.pathname.slice(1).replace(/\.html$/, '');
  if (!Object.hasOwn(subjects, subject)) throw new Error('未知题库');
  const profile = subjects[subject];
  document.title = `${profile.name}题库 · 纸岸`;
  document.body.dataset.subject = subject;
  if (profile.motion) {
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = '/assets/physics-motion.v2.css';
    document.head.append(style);
  }
  window.PaperShoreBank.start(profile.folder || subject, bank => {
    const papers = profile.tracks.flatMap(track => bank.papers(track).map(p => indexPaper(p, subject, track)));
    const byId = new Map(papers.map(p => [String(p.id), p]));
    if (!papers.length || byId.size !== papers.length) throw new Error('题库目录异常');
    init({
      profile, papers,
      findPaper(id) { return byId.get(profile.legacyId?.(id) ?? id); },
      search: item => searchText(bank, item),
      // The common list uses numbers and topics, not the OCR preview index.
      waitForSearch: (query, resume) => bank.waitForList({search: Boolean(query.trim())}, resume),
      questions: bank.paperQuestions,
      page: profile.page,
    });
  });
}

export function resolveItem(paper, raw, focus, matches) {
  const aliases = paper.questionAliases || {};
  const canonical = Object.hasOwn(aliases, raw) ? String(aliases[raw]) : raw;
  const items = paper.items.filter(item => item.n === canonical);
  const part = focus || (items[0]?.q.displayNumber && raw !== canonical ? raw : '');
  return items.find(item => item.focus === partId(part)) || items.find(matches) || items[0];
}
