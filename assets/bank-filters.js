(() => {
  'use strict';

  const levels = Object.freeze(['基础', '较易', '中等', '较难', '高难', '待核']);
  const aliases = new Map([['简单', '较易'], ['困难', '高难'], ['挑战', '高难']]);
  const difficulty = value => aliases.get(value) || (levels.includes(value) ? value : '待核');
  const unknownLast = values => values.includes('待核') ? [...values.filter(value => value !== '待核'), '待核'] : values;
  const selectQuestionView = (state, active) => {
    if (!active) return false;
    state.view = 'questions';
    state.selectedPaper = state.selectedQuestion = null;
    return true;
  };

  window.PaperShoreFilters = { levels, difficulty, unknownLast, selectQuestionView };
})();
