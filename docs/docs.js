(() => {
  'use strict';

  /* ---------- Theme Toggle (shared with landing page via localStorage) ---------- */
  const THEME_KEY = 'repos_docs_theme_v1';
  const rootEl = document.documentElement;
  const themeToggleBtn = document.getElementById('theme-toggle');
  const themeToggleLabel = document.getElementById('theme-toggle-label');
  const metaThemeColor = document.getElementById('meta-theme-color');

  function getCurrentTheme() {
    return rootEl.dataset.theme === 'dark' ? 'dark' : 'light';
  }

  function applyTheme(theme, persist = false) {
    const resolved = theme === 'dark' ? 'dark' : 'light';
    rootEl.dataset.theme = resolved;
    if (metaThemeColor) {
      metaThemeColor.setAttribute('content', resolved === 'dark' ? '#1b1a19' : '#ffffff');
    }
    if (themeToggleBtn) {
      const isDark = resolved === 'dark';
      themeToggleBtn.setAttribute('aria-pressed', String(isDark));
      themeToggleBtn.setAttribute('aria-label', isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro');
    }
    if (themeToggleLabel) {
      themeToggleLabel.textContent = resolved === 'dark' ? 'Claro' : 'Oscuro';
    }
    if (persist) {
      try {
        localStorage.setItem(THEME_KEY, resolved);
      } catch {
        /* ignore */
      }
    }
  }

  applyTheme(getCurrentTheme(), false);

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', (ev) => {
      const next = getCurrentTheme() === 'dark' ? 'light' : 'dark';
      const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const canVT = typeof document.startViewTransition === 'function' && !reduceMotion;
      if (!canVT) {
        applyTheme(next, true);
        return;
      }
      const rect = themeToggleBtn.getBoundingClientRect();
      const x = ev.clientX || rect.left + rect.width / 2;
      const y = ev.clientY || rect.top + rect.height / 2;
      const maxDist = Math.hypot(
        Math.max(x, window.innerWidth - x),
        Math.max(y, window.innerHeight - y)
      );
      rootEl.style.setProperty('--ink-x', `${x}px`);
      rootEl.style.setProperty('--ink-y', `${y}px`);
      rootEl.style.setProperty('--ink-end', `${Math.ceil(maxDist) + 240}px`);
      rootEl.classList.add('ink-vt-mask');
      const vt = document.startViewTransition(() => applyTheme(next, true));
      vt.finished.finally(() => rootEl.classList.remove('ink-vt-mask'));
    });
  }

  /* ---------- Latest GitHub Release Tag Badge ---------- */
  fetch('https://api.github.com/repos/DevToolsCli/repos/releases/latest', {
    headers: { Accept: 'application/vnd.github+json' },
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      const badge = document.getElementById('latest-tag-badge');
      if (badge && data && typeof data.tag_name === 'string' && data.tag_name.trim()) {
        badge.textContent = data.tag_name.trim();
      }
    })
    .catch(() => {
      /* offline or rate-limited */
    });

  /* ---------- Copy-to-Clipboard for all code blocks ---------- */
  document.querySelectorAll('.copy-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetId = btn.dataset.copy;
      const target = targetId ? document.getElementById(targetId) : null;
      const text = target ? target.textContent || '' : '';
      if (!text.trim()) return;
      const done = () => {
        const prev = btn.textContent;
        btn.textContent = 'Copiado ✓';
        btn.classList.add('copied');
        setTimeout(() => {
          btn.textContent = prev || 'Copiar';
          btn.classList.remove('copied');
        }, 1600);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text.trim()).then(done).catch(() => {});
      } else {
        const ta = document.createElement('textarea');
        ta.value = text.trim();
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
          document.execCommand('copy');
          done();
        } catch {
          /* ignore */
        }
        document.body.removeChild(ta);
      }
    });
  });

  /* ---------- Mobile Sidebar Drawer ---------- */
  const sidebarEl = document.getElementById('docs-sidebar');
  const backdropEl = document.getElementById('docs-backdrop');
  const openBtn = document.getElementById('docs-mobile-open');
  const closeBtn = document.getElementById('docs-sidebar-close');
  const mobileCrumb = document.getElementById('docs-mobile-crumb');

  function setDrawerOpen(open) {
    if (!sidebarEl) return;
    sidebarEl.classList.toggle('open', open);
    if (backdropEl) backdropEl.classList.toggle('visible', open);
    if (openBtn) openBtn.setAttribute('aria-expanded', String(open));
  }

  if (openBtn) openBtn.addEventListener('click', () => setDrawerOpen(true));
  if (closeBtn) closeBtn.addEventListener('click', () => setDrawerOpen(false));
  if (backdropEl) backdropEl.addEventListener('click', () => setDrawerOpen(false));

  /* ---------- Client-Side Documentation Search ---------- */
  const searchInput = document.getElementById('docs-search');
  const searchClear = document.getElementById('docs-search-clear');
  const searchKbd = document.getElementById('docs-search-kbd');
  const searchStatus = document.getElementById('docs-search-status');
  const emptyState = document.getElementById('docs-empty-state');
  const emptyQueryEl = document.getElementById('docs-empty-query');
  const emptyResetBtn = document.getElementById('docs-empty-reset');

  const sections = Array.from(document.querySelectorAll('.docs-section'));
  const navGroups = Array.from(document.querySelectorAll('.docs-nav-group'));
  const navLinks = Array.from(document.querySelectorAll('.docs-nav-link'));
  const tocLinks = Array.from(document.querySelectorAll('.docs-toc-link'));

  function normalizeText(str) {
    return (str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  function applySearch(rawQuery) {
    const q = normalizeText(rawQuery.trim());
    const hasQuery = q.length > 0;

    if (searchClear) searchClear.classList.toggle('visible', hasQuery);
    if (searchKbd) searchKbd.style.display = hasQuery ? 'none' : '';

    const visibleIds = new Set();
    let matchedItems = 0;

    sections.forEach((sec) => {
      const articles = Array.from(sec.querySelectorAll('.docs-article'));
      const secHeaderText = normalizeText(
        `${sec.dataset.search || ''} ${(sec.querySelector('h2')?.textContent || '')} ${(sec.querySelector(':scope > p')?.textContent || '')}`
      );
      const sectionDirectMatch = !hasQuery || secHeaderText.includes(q);

      if (articles.length === 0) {
        const fullText = normalizeText(`${sec.dataset.search || ''} ${sec.textContent || ''}`);
        const match = !hasQuery || fullText.includes(q);
        sec.classList.toggle('is-hidden', !match);
        sec.classList.toggle('docs-search-hit', hasQuery && match);
        if (match) {
          if (sec.id) visibleIds.add(sec.id);
          matchedItems += 1;
        }
        return;
      }

      let anyArticleMatch = false;
      articles.forEach((art) => {
        const artText = normalizeText(`${art.dataset.search || ''} ${art.textContent || ''}`);
        const match = !hasQuery || sectionDirectMatch || artText.includes(q);
        art.classList.toggle('is-hidden', !match);
        art.classList.toggle('docs-search-hit', hasQuery && match);
        if (match) {
          anyArticleMatch = true;
          if (art.id) visibleIds.add(art.id);
          matchedItems += 1;
        }
      });

      const showSec = !hasQuery || sectionDirectMatch || anyArticleMatch;
      sec.classList.toggle('is-hidden', !showSec);
      if (showSec && sec.id) visibleIds.add(sec.id);
    });

    navLinks.forEach((link) => {
      const targetId = (link.getAttribute('href') || '').replace(/^#/, '');
      const visible = !hasQuery || visibleIds.has(targetId);
      link.classList.toggle('is-hidden', !visible);
    });

    navGroups.forEach((group) => {
      const hasVisibleLink = Array.from(group.querySelectorAll('.docs-nav-link')).some(
        (l) => !l.classList.contains('is-hidden')
      );
      group.classList.toggle('is-hidden', !hasVisibleLink);
    });

    tocLinks.forEach((link) => {
      const targetId = (link.getAttribute('href') || '').replace(/^#/, '');
      const visible = !hasQuery || visibleIds.has(targetId);
      link.classList.toggle('is-hidden', !visible);
    });

    if (searchStatus) {
      if (!hasQuery) {
        searchStatus.textContent = '';
      } else if (matchedItems === 0) {
        searchStatus.textContent = 'Sin coincidencias';
      } else {
        searchStatus.textContent = `${matchedItems} sección(es) encontrada(s)`;
      }
    }

    if (emptyState) {
      emptyState.classList.toggle('visible', hasQuery && matchedItems === 0);
    }
    if (emptyQueryEl) {
      emptyQueryEl.textContent = rawQuery.trim();
    }
  }

  if (searchInput) {
    searchInput.addEventListener('input', () => applySearch(searchInput.value));
    searchInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        searchInput.value = '';
        applySearch('');
        searchInput.blur();
      }
    });
  }

  const resetSearch = () => {
    if (!searchInput) return;
    searchInput.value = '';
    applySearch('');
    searchInput.focus();
  };

  if (searchClear) searchClear.addEventListener('click', resetSearch);
  if (emptyResetBtn) emptyResetBtn.addEventListener('click', resetSearch);

  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      setDrawerOpen(false);
    }
    if (!searchInput) return;
    const tag = (document.activeElement?.tagName || '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select';
    if ((ev.key === '/' && !typing && !ev.ctrlKey && !ev.metaKey) || ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k')) {
      ev.preventDefault();
      if (window.innerWidth <= 980) setDrawerOpen(true);
      searchInput.focus();
      searchInput.select();
    }
  });

  /* ---------- Sidebar + TOC Scrollspy ---------- */
  const allTargets = Array.from(document.querySelectorAll('.docs-section[id], .docs-article[id]'));

  function setActiveTarget(id) {
    if (!id) return;
    navLinks.forEach((link) => {
      const isMatch = link.getAttribute('href') === `#${id}`;
      link.classList.toggle('active', isMatch);
      if (isMatch && mobileCrumb) {
        mobileCrumb.textContent = link.textContent.trim();
      }
    });
    tocLinks.forEach((link) => {
      link.classList.toggle('active', link.getAttribute('href') === `#${id}`);
    });
  }

  navLinks.forEach((link) => {
    link.addEventListener('click', () => {
      const id = (link.getAttribute('href') || '').replace(/^#/, '');
      setActiveTarget(id);
      if (window.innerWidth <= 980) setDrawerOpen(false);
    });
  });

  if ('IntersectionObserver' in window && allTargets.length > 0) {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible.length > 0) {
          setActiveTarget(visible[0].target.id);
        }
      },
      { rootMargin: '-76px 0px -65% 0px', threshold: 0 }
    );
    allTargets.forEach((el) => observer.observe(el));
  }

  if (window.location.hash) {
    setActiveTarget(window.location.hash.slice(1));
  } else if (allTargets[0]) {
    setActiveTarget(allTargets[0].id);
  }
})();
