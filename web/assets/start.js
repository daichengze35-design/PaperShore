(() => {
  function sync() {
    document.body.dataset.motion = document.hidden ? 'paused' : 'running';
  }

  document.addEventListener('visibilitychange', sync);
  sync();
})();
