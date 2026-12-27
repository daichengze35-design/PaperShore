(() => {
  if (!['http:', 'https:'].includes(location.protocol)) return;

  const footer = document.getElementById('visitorCount');
  if (!footer) return;

  fetch('/api/visitors', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  }).then(async response => {
    if (!response.ok) return;
    const { total } = await response.json();
    if (!Number.isSafeInteger(total) || total < 0) return;
    footer.textContent = `累计访客 ${total.toLocaleString('zh-CN')}`;
    footer.hidden = false;
  }).catch(() => { /* Statistics must not interfere with the question bank. */ });
})();
