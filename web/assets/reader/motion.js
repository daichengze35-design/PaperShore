// Dynamically load one bounded animation only when its panel opens.
let motionCleanup;
export function clearMotion() {
  if (typeof motionCleanup === 'function') {
    try { motionCleanup(); } catch (error) { console.error('物理动画清理失败', error); }
  }
  motionCleanup = undefined;
}

let motionModule;
export function mountMotion(host, paper, question) {
  if (!host || !question.__hasMotion) {
    host?.remove();
    return;
  }
  const placeholder = document.createElement('details');
  placeholder.className = 'pm answer-details';
  const summary = document.createElement('summary');
  summary.textContent = '运动演示';
  const message = document.createElement('p');
  message.className = 'pm-note pm-body';
  message.setAttribute('role', 'status');
  placeholder.append(summary, message);
  host.append(placeholder);
  let loading = false, disposed = false;
  async function openMotion() {
    if (!placeholder.open || loading || disposed) return;
    loading = true;
    message.textContent = '正在加载运动演示…';
    try {
      motionModule ||= import('../physics-motion-v2/player.js');
      const module = await motionModule;
      if (disposed || !placeholder.open) return;
      const cleanup = module.mount(host, paper, question, true);
      if (!cleanup) throw new Error('Motion config not found');
      placeholder.remove();
      host.querySelector('summary')?.focus({ preventScroll: true });
      motionCleanup = cleanup;
    } catch (error) {
      motionModule = undefined;
      if (!disposed) message.textContent = '运动演示未能加载。关闭后重新展开可重试。';
    } finally {
      loading = false;
    }
  }
  placeholder.addEventListener('toggle', openMotion);
  motionCleanup = () => { disposed = true; placeholder.remove(); };
}
