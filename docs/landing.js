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
  const installCard = document.querySelector('.install-primary-card');
  if (installCard) {
    const pivotTabs = installCard.querySelectorAll('.pivot-tab');
    const tabPanels = installCard.querySelectorAll('.tab-panel');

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
  }

  /* ---------- Scoped Pivot Tabs (#extension & #extension-perfil) ---------- */
  document.querySelectorAll('[data-pivot-group]').forEach((group) => {
    const tabs = group.querySelectorAll(':scope > .pivot-tabs .pivot-tab');
    const panels = group.querySelectorAll(':scope > .tab-panel');

    function activate(tabKey) {
      tabs.forEach((btn) => {
        const match = btn.dataset.tab === tabKey;
        btn.classList.toggle('active', match);
        btn.setAttribute('aria-selected', match ? 'true' : 'false');
      });
      panels.forEach((panel) => {
        panel.classList.toggle('active', panel.dataset.panel === tabKey);
      });
    }

    tabs.forEach((btn) => {
      btn.addEventListener('click', () => activate(btn.dataset.tab));
    });
  });

  /* ---------- VS Code Profile Command Builder ---------- */
  const profileInput = document.getElementById('profile-name-input');
  const profileEditorSelect = document.getElementById('profile-editor-select');
  const profileClearBtn = document.getElementById('profile-clear-btn');
  const profileStatusBadge = document.getElementById('profile-status-badge');

  if (profileInput && profileEditorSelect) {
    const VSIX_URL = 'https://devtoolscli.github.io/repos/repos-vscode.vsix';
    const SH_URL = 'https://devtoolscli.github.io/repos/install-vscode.sh';
    const PS1_URL = 'https://devtoolscli.github.io/repos/install-vscode.ps1';
    const DEFAULT_PROFILE = 'mi-perfil';

    const cmdPsScript = document.getElementById('cmd-prof-ps-script');
    const cmdPsFull = document.getElementById('cmd-prof-ps-full');
    const cmdPsOnly = document.getElementById('cmd-prof-ps-only');
    const cmdCmdFull = document.getElementById('cmd-prof-cmd-full');
    const cmdCmdOnly = document.getElementById('cmd-prof-cmd-only');
    const cmdUnixFull = document.getElementById('cmd-prof-unix-full');
    const cmdUnixScript = document.getElementById('cmd-prof-unix-script');
    const cmdCliSelect = document.getElementById('cmd-prof-cli-select');
    const cmdCliInstall = document.getElementById('cmd-prof-cli-install');
    const cmdCliStatus = document.getElementById('cmd-prof-cli-status');

    function escapePs(value) {
      return value.replace(/`/g, '``').replace(/"/g, '`"').replace(/\$/g, '`$');
    }

    function escapeCmd(value) {
      return value.replace(/"/g, '').replace(/%/g, '%%');
    }

    function escapeBash(value) {
      return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$').replace(/`/g, '\\`');
    }

    function updateProfileCommands() {
      const raw = profileInput.value.trim();
      const hasCustom = raw.length > 0;
      const profile = hasCustom ? raw : DEFAULT_PROFILE;
      const editor = profileEditorSelect.value || 'code';

      const psProfile = escapePs(profile);
      const cmdProfile = escapeCmd(profile);
      const bashProfile = escapeBash(profile);
      const editorFlag = editor !== 'code' ? ` --editor ${editor}` : '';
      const psEditorFlag = editor !== 'code' ? ` -Editor ${editor}` : '';

      if (cmdPsScript) {
        cmdPsScript.textContent = `curl.exe -fsSL ${PS1_URL} -o "$env:TEMP\\install-vscode.ps1"; powershell -NoProfile -ExecutionPolicy Bypass -File "$env:TEMP\\install-vscode.ps1"${psEditorFlag} -Profile "${psProfile}"`;
      }
      if (cmdPsFull) {
        cmdPsFull.textContent = `curl.exe -fsSL ${VSIX_URL} -o "$env:TEMP\\repos-vscode.vsix"; ${editor} --profile "${psProfile}" --install-extension "$env:TEMP\\repos-vscode.vsix" --force`;
      }
      if (cmdPsOnly) {
        cmdPsOnly.textContent = `${editor} --profile "${psProfile}" --install-extension "$env:TEMP\\repos-vscode.vsix" --force`;
      }
      if (cmdCmdFull) {
        cmdCmdFull.textContent = `curl.exe -fsSL ${VSIX_URL} -o "%TEMP%\\repos-vscode.vsix" && ${editor} --profile "${cmdProfile}" --install-extension "%TEMP%\\repos-vscode.vsix" --force`;
      }
      if (cmdCmdOnly) {
        cmdCmdOnly.textContent = `${editor} --profile "${cmdProfile}" --install-extension "%TEMP%\\repos-vscode.vsix" --force`;
      }
      if (cmdUnixFull) {
        cmdUnixFull.textContent = `curl -fsSL ${VSIX_URL} -o /tmp/repos-vscode.vsix && ${editor} --profile "${bashProfile}" --install-extension /tmp/repos-vscode.vsix --force`;
      }
      if (cmdUnixScript) {
        cmdUnixScript.textContent = `curl -fsSL ${SH_URL} | bash -s --${editorFlag} --profile "${bashProfile}"`;
      }
      if (cmdCliSelect) {
        cmdCliSelect.textContent = `repos --select-profile${editorFlag}`;
      }
      if (cmdCliInstall) {
        cmdCliInstall.textContent = `repos --install-vscode${editorFlag} --profile "${bashProfile}"`;
      }
      if (cmdCliStatus) {
        cmdCliStatus.textContent = `repos --vscode-status${editorFlag} --profile "${bashProfile}"`;
      }

      if (profileClearBtn) {
        profileClearBtn.hidden = !hasCustom;
      }

      if (profileStatusBadge) {
        profileStatusBadge.textContent = hasCustom ? `Perfil: ${profile}` : `Ejemplo: ${DEFAULT_PROFILE}`;
        profileStatusBadge.classList.toggle('badge--success', hasCustom);
        profileStatusBadge.classList.toggle('badge--info', !hasCustom);
      }
    }

    profileInput.addEventListener('input', updateProfileCommands);
    profileEditorSelect.addEventListener('change', updateProfileCommands);
    profileClearBtn?.addEventListener('click', () => {
      profileInput.value = '';
      updateProfileCommands();
      profileInput.focus();
    });

    updateProfileCommands();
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
