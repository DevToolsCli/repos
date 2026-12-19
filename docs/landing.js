(() => {
  'use strict';

  /* ---------- Theme Toggle with Ink-in-Water Radial Diffusion ---------- */
  const THEME_KEY = 'repos_docs_theme_v1';
  const rootEl = document.documentElement;
  const themeToggleBtn = document.getElementById('theme-toggle');
  const themeToggleLabel = document.getElementById('theme-toggle-label');
  const metaThemeColor = document.getElementById('meta-theme-color');
  let activeThemeTransition = null;
  let transitionSeq = 0;

  function getCurrentTheme() {
    return rootEl.dataset.theme === 'dark' ? 'dark' : 'light';
  }

  function applyTheme(theme) {
    const isDark = theme === 'dark';
    rootEl.dataset.theme = isDark ? 'dark' : 'light';
    if (themeToggleLabel) themeToggleLabel.textContent = isDark ? 'Claro' : 'Oscuro';
    if (themeToggleBtn) {
      themeToggleBtn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
      themeToggleBtn.setAttribute('aria-label', isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro');
    }
    if (metaThemeColor) {
      metaThemeColor.setAttribute('content', isDark ? '#1b1a19' : '#ffffff');
    }
  }

  function persistTheme(theme) {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* ignore */
    }
  }

  function toggleTheme(event) {
    const nextTheme = getCurrentTheme() === 'dark' ? 'light' : 'dark';
    persistTheme(nextTheme);
    const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion || typeof document.startViewTransition !== 'function') {
      applyTheme(nextTheme);
      return;
    }

    let x = window.innerWidth - 80;
    let y = 27;
    if (event && event.clientX > 0 && event.clientY > 0) {
      x = event.clientX;
      y = event.clientY;
    } else if (themeToggleBtn) {
      const rect = themeToggleBtn.getBoundingClientRect();
      x = rect.left + rect.width / 2;
      y = rect.top + rect.height / 2;
    }

    const maxRadius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    if (activeThemeTransition && typeof activeThemeTransition.skipTransition === 'function') {
      activeThemeTransition.skipTransition();
    }
    const seq = ++transitionSeq;
    const supportsProperty = typeof CSS !== 'undefined' && typeof CSS.registerProperty === 'function';
    rootEl.style.setProperty('--ink-x', `${x}px`);
    rootEl.style.setProperty('--ink-y', `${y}px`);
    rootEl.style.setProperty('--ink-end', `${Math.ceil(maxRadius + 260)}px`);
    if (supportsProperty) rootEl.classList.add('ink-vt-mask');

    const transition = document.startViewTransition(() => applyTheme(nextTheme));
    activeThemeTransition = transition;
    transition.finished
      .catch(() => {})
      .finally(() => {
        if (seq === transitionSeq) {
          rootEl.classList.remove('ink-vt-mask');
          activeThemeTransition = null;
        }
      });
  }

  applyTheme(getCurrentTheme());
  if (themeToggleBtn) themeToggleBtn.addEventListener('click', toggleTheme);

  /* ---------- Install OS Pivot Tabs (with auto-detection) ---------- */
  const pivotTabs = document.querySelectorAll('.pivot-tab');
  const tabPanels = document.querySelectorAll('.tab-panel');

  function activateInstallTab(tabKey) {
    pivotTabs.forEach((btn) => {
      const isMatch = btn.dataset.tab === tabKey;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-selected', isMatch ? 'true' : 'false');
    });
    tabPanels.forEach((panel) => {
      panel.classList.toggle('active', panel.id === `panel-${tabKey}`);
    });
  }

  pivotTabs.forEach((btn) => {
    btn.addEventListener('click', () => activateInstallTab(btn.dataset.tab));
  });

  if (pivotTabs.length) {
    const ua = navigator.userAgent || '';
    const defaultOsTab = /Windows/i.test(ua) ? 'windows' : 'linux';
    if (document.getElementById(`panel-${defaultOsTab}`)) {
      activateInstallTab(defaultOsTab);
    }
  }

  /* ---------- Copy-to-Clipboard ---------- */
  document.querySelectorAll('.copy-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const target = document.getElementById(btn.dataset.copy);
      if (!target) return;
      const text = target.textContent.trim();
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      const prev = btn.textContent;
      btn.textContent = 'Copiado ✓';
      btn.classList.add('copied');
      setTimeout(() => {
        btn.textContent = prev;
        btn.classList.remove('copied');
      }, 1600);
    });
  });

  /* ---------- Latest GitHub Release Tag Badge ---------- */
  fetch('https://api.github.com/repos/DevToolsCli/repos/releases/latest', {
    headers: { Accept: 'application/vnd.github+json' },
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      const badge = document.getElementById('latest-tag-badge');
      if (badge && data && data.tag_name) {
        badge.textContent = data.tag_name;
      }
    })
    .catch(() => {});
})();
