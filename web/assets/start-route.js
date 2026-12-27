(() => {
  // Preserve links to specific geography papers, questions and filtered views.
  const keys = ['view', 'paper', 'q', 's', 'kind', 'region', 'year', 't1', 't2', 't3', 't4', 'diff', 'page'];
  const params = new URLSearchParams(location.hash.slice(1) || location.search);
  if (keys.some(key => params.has(key))) {
    const target = new URL('geography.html', location.href);
    target.search = location.search;
    target.hash = location.hash;
    location.replace(target);
  }
})();
