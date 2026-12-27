import {compare, normalize, unique} from './bank.js';

const levels = ['一级考点', '二级考点', '三级考点', '四级考点'];
const fields = ['kind', 'region', 'year'];
const filters = window.PaperShoreFilters;

export function createFilters(store, state, change) {
  const row = document.querySelector('.filter-row');
  const reset = document.getElementById('resetButton');
  const search = document.getElementById('searchInput');
  const sorted = values => filters.unknownLast(unique(values).sort(compare));
  const field = (id, label, onChange) => {
    const wrap = document.createElement('label');
    wrap.className = 'select-wrap';
    const select = document.createElement('select');
    select.id = id;
    select.setAttribute('aria-label', label);
    wrap.append(select);
    row.insertBefore(wrap, reset);
    select.onchange = () => { onChange(select.value); change(); };
    return (values, selected, hide = false) => {
      wrap.hidden = hide;
      select.replaceChildren(new Option(label, ''), ...values.map(value => new Option(value, value)));
      select.value = values.includes(selected) ? selected : '';
      return select.value;
    };
  };
  const paperFields = fields.map((key, index) => field(`${key}Filter`, ['全部类型', '全部省份', '全部年份'][index], value => {
    state[key] = value;
    for (const child of fields.slice(index + 1)) state[child] = '';
    state.topics = [];
  }));
  const topics = levels.map((label, i) => field(`topic${i+1}`, label, value => {
    state.topics.length = i;
    state.topics[i] = value;
    if (value) state.view = 'questions';
  }));
  const diff = field('difficultyFilter', '预估难度', value => {
    state.diff = value;
    if (value) state.view = 'questions';
  });
  let motion;
  if (store.profile.motion) {
    motion = document.createElement('button');
    motion.id = 'motionFilter';
    motion.className = 'reset-button physics-motion-filter';
    motion.type = 'button';
    motion.textContent = '运动演示';
    motion.onclick = () => { state.motion = !state.motion; state.view = 'questions'; change(); };
    row.insertBefore(motion, reset);
  }
  search.oninput = () => { state.query = search.value; change(false); };
  reset.onclick = () => {
    Object.assign(state, {kind:'', region:'', year:'', topics:[], diff:'', motion:false, query:''});
    change();
  };

  let eligible = [];
  function hydrate() {
    search.value = state.query;
    state.kind = paperFields[0](unique(store.papers.map(p => p.kind)), state.kind);
    eligible = store.papers.filter(p => !state.kind || p.kind === state.kind);
    const regions = p => p.regions?.length ? p.regions : [p.region];
    state.region = paperFields[1](sorted(eligible.flatMap(regions)), state.region);
    if (state.region) eligible = eligible.filter(p => regions(p).includes(state.region));
    state.year = paperFields[2](sorted(eligible.map(p => String(p.year))).reverse(), state.year);
    if (state.year) eligible = eligible.filter(p => String(p.year) === state.year);
    let paths = eligible.flatMap(p => p.items.flatMap(item => item.paths.concat(item.shared)));
    topics.forEach((update, i) => {
      const values = sorted(paths.map(path => path[i]));
      state.topics[i] = update(values, state.topics[i], i === 3 && !values.length);
      if (state.topics[i]) paths = paths.filter(path => path[i] === state.topics[i]);
    });
    state.diff = diff(filters.levels, state.diff);
    motion?.setAttribute('aria-pressed', String(state.motion));
  }
  const topicActive = () => state.topics.some(Boolean);
  const active = () => Boolean(state.motion || state.diff || topicActive());
  const pathMatches = path => state.topics.every((value, i) => !value || value === path[i]);
  const matches = item => (!state.motion || item.q.__hasMotion) && (!state.diff || item.diff === state.diff)
    && (item.paths.some(pathMatches) || item.shared.some(pathMatches));
  function results() {
    const words = normalize(state.query).split(/\s+/).filter(Boolean);
    const list = [];
    for (const paper of eligible) {
      const rest = words.filter(word => !paper.search.includes(word));
      const keep = item => matches(item) && rest.every(word => store.search(item).includes(word));
      if (state.view === 'questions') list.push(...paper.items.filter(keep));
      else if ((!active() && !rest.length) || paper.items.some(keep)) list.push({paper});
    }
    return list;
  }
  return {active, topicActive, hydrate, results, matches, pathMatches, includes: paper => eligible.includes(paper)};
}
