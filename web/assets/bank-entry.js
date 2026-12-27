(() => {
  'use strict';

  const root = document.documentElement;
  const home = new Set(['/', '/index.html']);
  const banks = new Set(['/geography.html', '/math.html', '/physics.html', '/politics.html', '/history.html', '/chemistry.html', '/biology.html']);
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const isEntry = (from, to) => {
    if (!from || !to) return false;
    const source = new URL(from, location.href);
    const target = new URL(to, location.href);
    return source.origin === target.origin && source.origin === location.origin
      && home.has(source.pathname) && banks.has(target.pathname);
  };
  const navigation = performance.getEntriesByType('navigation')[0]?.type;
  if ((!navigation || navigation === 'navigate') && isEntry(document.referrer, location.href) && !reduceMotion.matches) {
    root.dataset.bankEntry = 'fallback';
  }

  addEventListener('pageswap', event => {
    const transition = event.viewTransition;
    if (transition && (reduceMotion.matches || event.activation?.navigationType !== 'push'
      || !isEntry(event.activation.from?.url, event.activation.entry?.url))) transition.skipTransition();
  });

  addEventListener('pagereveal', event => {
    const transition = event.viewTransition;
    if (!transition) return;
    if (root.dataset.bankEntry === 'fallback' && !reduceMotion.matches) root.dataset.bankEntry = 'native';
    else transition.skipTransition();
  });

  addEventListener('pagehide', () => { delete root.dataset.bankEntry; });
})();
