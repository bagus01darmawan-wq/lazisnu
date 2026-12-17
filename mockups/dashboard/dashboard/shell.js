'use strict';

(() => {
  const layout = document.querySelector('[data-shell-page]');
  if (!layout) return;
  const page = layout.dataset.shellPage;
  const sidebar = layout.querySelector('[data-shell-sidebar]');
  const top = layout.querySelector('[data-shell-top]');
  const dashboard = new URL('.', document.currentScript.src);
  const logo = new URL('../assets/lazisnu-white.svg', dashboard).href;
  const media = window.matchMedia('(max-width: 900px)');
  const storageKey = 'lazisnu-mockup:sidebar';
  const groups = [
    ['Dashboard', [['overview','Ringkasan','grid'],['produktivitas','Produktivitas PPK','chart']]],
    ['Operasional', [['cans','Kelola kaleng','box'],['assignments','Penugasan rutin','clipboard'],['persetujuan','Persetujuan tugas','check'],['setoran','Berita acara','file']]],
    ['Laporan', [['reports','Laporan keuangan','sheet'],['rekap-mwc','Rekap MWC','layers'],['resubmit','Riwayat koreksi','history'],['wa-monitor','WhatsApp Monitor','chat']]],
    ['Pengelolaan', [['users','Manajemen petugas','users'],['master','Data master','branch'],['audit-log','Log aktivitas','pulse']]],
  ];
  const paths = {
    grid:'<rect x="3" y="3" width="7" height="7" rx="1.3"/><rect x="14" y="3" width="7" height="7" rx="1.3"/><rect x="3" y="14" width="7" height="7" rx="1.3"/><rect x="14" y="14" width="7" height="7" rx="1.3"/>',
    chart:'<path d="M3 3v18h18M8 16v-4m5 4V8m5 8V5"/>',
    box:'<path d="m3 7 9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4m-9 4v10M8 5l9 4"/>',
    clipboard:'<path d="M8 5H5v16h14V5h-3M8 12h8m-8 4h6"/><rect x="8" y="3" width="8" height="4" rx="1"/>',
    check:'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
    file:'<path d="M14 3H5v18h14V8l-5-5Zm0 0v5h5M8 12h8m-8 4h6"/>',
    sheet:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18m-12-5v11m6-11v11"/>',
    layers:'<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5m-18 4 9 5 9-5"/>',
    history:'<path d="M3 10a9 9 0 1 1 1.5 7M3 5v5h5m4-3v5l3 2"/>',
    chat:'<path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-5 3v-3a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM7 9h10m-10 4h7"/>',
    users:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m2-15a3 3 0 0 1 0 6m1 3a4 4 0 0 1 3 4v2"/>',
    branch:'<path d="M12 8v5m-7 4v-4h14v4"/><rect x="9" y="2" width="6" height="6" rx="1.5"/><rect x="2" y="17" width="6" height="5" rx="1.5"/><rect x="16" y="17" width="6" height="5" rx="1.5"/>',
    pulse:'<path d="M3 12h4l3-7 4 14 3-7h4"/>',
    menu:'<path d="M4 6h16M4 12h16M4 18h10"/>',
    close:'<path d="m6 6 12 12M6 18 18 6"/>',
    'panel-left':'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
    'panel-right':'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
    moon:'<path d="M20.5 14.4A8.7 8.7 0 0 1 9.6 3.5 8.7 8.7 0 1 0 20.5 14.4Z"/>',
    sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M19 5l-1.4 1.4M6.4 17.6 5 19"/>',
  };
  const icon = (name) => `<svg class="shell-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths[name]}</svg>`;
  const [group, items] = groups.find(([, links]) => links.some(([id]) => id === page));
  const [, title, symbol] = items.find(([id]) => id === page);
  const heroMedia = layout.querySelector('.hero [data-enter-media]');
  const visual = heroMedia?.querySelector('.catalog-metrics') || heroMedia;
  if (visual) {
    visual.classList.add('shell-hero-visual');
    visual.insertAdjacentHTML('beforeend', `<svg class="shell-hero-mark" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths[symbol]}</svg>`);
  }
  const session = window.previewSession;
  const roleText = session?.roles[session.role] || 'Jelajah desain';
  const role = [roleText.split(' ').map(word=>word[0]).join('').slice(0,2).toUpperCase(),roleText];
  const visibleGroups = groups.map(([name, links]) => [name, links.filter(([id]) => !session || session.permits(id))]).filter(([, links]) => links.length);
  const panel = document.createElement('div');
  panel.className = 'shell-panel';
  panel.innerHTML = `<div class="shell-brand"><img class="shell-emblem" src="${logo}" alt="NU Care LAZISNU" width="96" height="96"><button type="button" class="shell-control shell-collapse nav__toggle" hidden></button><button type="button" class="shell-control shell-close" aria-label="Tutup navigasi" autofocus hidden>${icon('close')}</button></div><nav class="shell-nav" aria-label="Navigasi dashboard">${visibleGroups.map(([label, links], i) => `<div class="shell-group" role="group" aria-labelledby="shell-group-${i}"><p id="shell-group-${i}" class="shell-group-label">${label}</p>${links.map(([id, text, symbol]) => `<a href="${new URL(id === 'overview' ? './' : `${id}/`, dashboard).href}"${id === page ? ' aria-current="page"' : ''} title="${text}">${icon(symbol)}<span>${text}</span></a>`).join('')}</div>`).join('')}</nav><div class="shell-account"><span class="shell-avatar" aria-hidden="true">${role[0]}</span><span class="shell-brand-copy"><strong>${role[1]}</strong><small>${session?.scoped() ? session.scopes[session.scope] : 'Akun contoh'}</small></span></div>`;
  const nav = panel.querySelector('nav');
  const desktopToggle = panel.querySelector('.shell-collapse');
  const close = panel.querySelector('.shell-close');
  const drawer = document.createElement('dialog');
  drawer.id = 'dashboard-drawer';
  drawer.className = 'shell-drawer';
  drawer.setAttribute('aria-label', 'Menu LAZISNU');
  document.body.append(drawer);
  sidebar.id = 'dashboard-sidebar';
  sidebar.setAttribute('aria-label','Navigasi LAZISNU');

  top.innerHTML = `<div class="wrap shell-topbar"><div class="shell-context"><button class="shell-control nav__toggle" type="button" hidden></button><div class="shell-crumb"><span>${group}</span><i aria-hidden="true"></i><strong>${title}</strong></div></div><div class="shell-top-actions"><span class="demo shell-demo"><i aria-hidden="true"></i><span>Simulasi</span></span><button type="button" class="shell-control theme-toggle" aria-label="Mode gelap" aria-pressed="false"></button></div></div>`;
  const mobileToggle = top.querySelector('.nav__toggle');
  const themeToggle = top.querySelector('.theme-toggle');
  function syncTheme() {
    const dark = document.documentElement.dataset.theme === 'dark';
    themeToggle.setAttribute('aria-pressed', String(dark));
    themeToggle.title = dark ? 'Gunakan mode terang' : 'Gunakan mode gelap';
    themeToggle.innerHTML = icon(dark ? 'sun' : 'moon');
  }
  if (window.dashboardTheme) {
    themeToggle.addEventListener('click', window.dashboardTheme.toggle);
    window.addEventListener('dashboardthemechange', syncTheme);
    syncTheme();
  } else themeToggle.hidden = true;
  let compact = false;
  try { compact = localStorage.getItem(storageKey) === 'compact'; } catch { /* Preview also works with storage blocked. */ }
  desktopToggle.setAttribute('aria-controls', sidebar.id);
  mobileToggle.setAttribute('aria-controls', drawer.id);
  mobileToggle.setAttribute('aria-haspopup', 'dialog');
  function setToggle(button, expanded, label, symbol) {
    button.setAttribute('aria-expanded', String(expanded));
    button.setAttribute('aria-label', label);
    button.title = label;
    button.innerHTML = icon(symbol);
  }
  function updateDesktopToggle() {
    setToggle(desktopToggle, !compact, compact ? 'Lebarkan sidebar' : 'Ringkas sidebar', compact ? 'panel-right' : 'panel-left');
  }
  function updateMobileToggle() {
    setToggle(mobileToggle, drawer.open, drawer.open ? 'Tutup navigasi' : 'Buka navigasi', drawer.open ? 'close' : 'menu');
  }
  function syncLayout() {
    const mobile = media.matches;
    const active = document.activeElement;
    const moveFocus = mobile ? panel.contains(active) : active === mobileToggle || drawer.contains(active);
    if (!mobile && drawer.open) drawer.close();
    (mobile ? drawer : sidebar).append(panel);
    desktopToggle.hidden = mobile;
    mobileToggle.hidden = !mobile;
    close.hidden = !mobile;
    if (!mobile) document.body.classList.remove('shell-menu-open');
    layout.dataset.compact = String(compact);
    updateDesktopToggle();
    updateMobileToggle();
    if (!mobile) revealCurrent();
    if (moveFocus) (mobile ? mobileToggle : desktopToggle).focus();
  }
  function revealCurrent() {
    const current = nav.querySelector('[aria-current]');
    if (current) {
      const bounds = current.getBoundingClientRect();
      const viewport = nav.getBoundingClientRect();
      if (bounds.bottom > viewport.bottom || bounds.top < viewport.top) nav.scrollTop += bounds.top - viewport.top - 16;
    }
  }
  function openDrawer() {
    drawer.showModal();
    document.body.classList.add('shell-menu-open');
    updateMobileToggle();
    close.focus();
    revealCurrent();
  }
  desktopToggle.addEventListener('click', () => {
    compact = !compact;
    layout.classList.add('shell-resize');
    layout.dataset.compact = String(compact);
    try { localStorage.setItem(storageKey, compact ? 'compact' : 'wide'); } catch { /* Optional preference. */ }
    updateDesktopToggle();
  });
  mobileToggle.addEventListener('click', () => {
    if (drawer.open) drawer.close();
    else openDrawer();
  });
  close.addEventListener('click', () => drawer.close());
  drawer.addEventListener('click', (event) => { if (event.target === drawer) drawer.close(); });
  drawer.addEventListener('close', () => {
    if (drawer.open) return;
    document.body.classList.remove('shell-menu-open');
    updateMobileToggle();
    if (media.matches) mobileToggle.focus();
  });
  nav.addEventListener('click', (event) => { if (drawer.open && event.target.closest('a')) drawer.close(); });
  media.addEventListener('change', syncLayout);
  syncLayout();
})();

// Keep native table semantics when CSS changes the visual layout to stacked records.
(() => {
  const main = document.querySelector('[data-shell-page] main');
  if (!main) return;
  const selector = 'table.ops-table, table.can-table';
  function prepare(table) {
    const headers = Array.from(table.tHead?.rows[0]?.cells || []);
    if (!headers.length) return;
    table.classList.add('shell-records');
    table.setAttribute('role', 'table');
    table.tHead.setAttribute('role', 'rowgroup');
    table.tHead.rows[0].setAttribute('role', 'row');
    for (const cell of headers) cell.setAttribute('role', 'columnheader');
    for (const body of table.tBodies) {
      body.setAttribute('role', 'rowgroup');
      for (const row of body.rows) {
        row.setAttribute('role', 'row');
        for (const [index, cell] of Array.from(row.cells).entries()) {
          cell.setAttribute('role', 'cell');
          cell.dataset.columnLabel = headers[index]?.textContent.trim() || '';
          const hasAction = !!cell.querySelector('button, a');
          cell.toggleAttribute('data-row-action', hasAction);
          cell.toggleAttribute('data-empty-action', !hasAction && cell.dataset.columnLabel === 'Tindakan');
        }
      }
    }
  }
  main.querySelectorAll(selector).forEach(prepare);
  new MutationObserver((changes) => {
    const tables = new Set();
    for (const change of changes) {
      const parent = change.target.closest?.(selector);
      if (parent) tables.add(parent);
      for (const child of change.addedNodes) {
        if (child.matches?.(selector)) tables.add(child);
        child.querySelectorAll?.(selector).forEach((table) => tables.add(table));
      }
    }
    tables.forEach(prepare);
  }).observe(main, { childList: true, subtree: true });
})();
