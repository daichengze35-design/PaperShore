(() => {
  const key = 'geo-bank-appearance';
  const defaults = { palette: 'rococo', mode: 'auto' };
  const palettes = ['rococo', 'dunhuang', 'morandi', 'claude', 'slate'];
  const modes = ['auto', 'light', 'dark'];
  const root = document.documentElement;
  const dark = matchMedia('(prefers-color-scheme: dark)');
  let appearance = { ...defaults };
  let dialog;

  function updateBrowserColor() {
    const color = document.querySelector('meta[name="theme-color"]');
    if (color) color.content = getComputedStyle(root).getPropertyValue('--surface').trim();
  }

  function apply() {
    const { palette, mode } = appearance;
    root.dataset.palette = palette;
    root.dataset.mode = mode;
    palettes.slice(1).forEach(name => root.classList.toggle(`theme-${name}`, name === palette));
    if (!dialog) return;
    dialog.querySelectorAll('input[type="radio"]').forEach(input => {
      input.checked = input.value === appearance[input.name];
    });
    updateBrowserColor();
  }

  function restore() {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      const palette = saved?.palette === 'thunder' ? 'slate' : saved?.palette;
      appearance = {
        palette: palettes.includes(palette) ? palette : defaults.palette,
        mode: modes.includes(saved?.mode) ? saved.mode : defaults.mode,
      };
    } catch (_) { /* Keep the current appearance when storage is unavailable. */ }
    apply();
  }

  restore();
  document.addEventListener('DOMContentLoaded', () => {
    const trigger = document.getElementById('settingsButton');
    if (!trigger) return;
    document.body.insertAdjacentHTML('beforeend', `<dialog id="settingsDialog" class="settings-dialog" aria-labelledby="settingsTitle"><form method="dialog" class="settings-panel"><div class="dialog-head"><h2 id="settingsTitle">外观</h2><button class="icon-button close-button" aria-label="关闭" value="close" type="submit"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div><fieldset><legend>配色</legend><div class="choice-grid" id="paletteChoices"><label class="choice"><input type="radio" name="palette" value="rococo"><span class="swatches rococo-swatches"><i></i><i></i><i></i></span><span>洛可可</span></label><label class="choice"><input type="radio" name="palette" value="dunhuang"><span class="swatches dunhuang-swatches"><i></i><i></i><i></i></span><span>敦煌</span></label><label class="choice"><input type="radio" name="palette" value="morandi"><span class="swatches morandi-swatches"><i></i><i></i><i></i></span><span>莫兰迪</span></label><label class="choice"><input type="radio" name="palette" value="claude"><span class="swatches claude-swatches"><i></i><i></i><i></i></span><span>Claude</span></label><label class="choice"><input type="radio" name="palette" value="slate"><span class="swatches slate-swatches"><i></i><i></i><i></i></span><span>深蓝灰</span></label></div></fieldset><fieldset><legend>显示模式</legend><div class="mode-choices"><label><input type="radio" name="mode" value="auto"><span>跟随系统</span></label><label><input type="radio" name="mode" value="light"><span>亮色</span></label><label><input type="radio" name="mode" value="dark"><span>暗色</span></label></div></fieldset></form></dialog>`);
    dialog = document.getElementById('settingsDialog');
    apply();
    trigger.addEventListener('click', () => dialog.showModal());
    dialog.addEventListener('change', ({ target }) => {
      const { name, value } = target;
      if (!(name === 'palette' ? palettes : name === 'mode' ? modes : []).includes(value)) return;
      appearance[name] = value;
      try { localStorage.setItem(key, JSON.stringify(appearance)); } catch (_) { /* Storage is optional. */ }
      apply();
    });
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dark.addEventListener('change', updateBrowserColor);
    window.addEventListener('pageshow', restore);
    window.addEventListener('storage', event => { if (event.key === key || event.key === null) restore(); });
  });
})();
