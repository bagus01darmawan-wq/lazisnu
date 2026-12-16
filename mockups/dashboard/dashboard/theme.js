'use strict';

// Runs before the stylesheets so moving between pages does not flash the wrong theme.
(() => {
  const root = document.documentElement;
  const key = 'lazisnu-mockup:theme';
  const system = matchMedia('(prefers-color-scheme: dark)');
  const allowed = (value) => value === 'dark' || value === 'light' ? value : null;
  let choice = null;
  try { choice = allowed(localStorage.getItem(key)); } catch { /* Use system preference. */ }

  function apply(notify = true) {
    const theme = choice || (system.matches ? 'dark' : 'light');
    root.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#101b17' : '#fafbf7');
    if (notify) window.dispatchEvent(new Event('dashboardthemechange'));
  }
  window.dashboardTheme = {
    toggle() {
      choice = root.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(key, choice); } catch { /* Keep the choice for this page. */ }
      apply();
    },
  };
  system.addEventListener('change', () => { if (!choice) apply(); });
  window.addEventListener('storage', (event) => {
    if (event.key !== key && event.key !== null) return;
    choice = allowed(event.newValue);
    apply();
  });
  apply(false);
})();
