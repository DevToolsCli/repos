(() => {
  'use strict';

  // =========================================================================
  // 0. Theme Toggle with Ink-in-Water Radial Diffusion Transition
  // =========================================================================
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
    if (themeToggleLabel) {
      themeToggleLabel.textContent = isDark ? 'Claro' : 'Oscuro';
    }
    if (themeToggleBtn) {
      themeToggleBtn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
      themeToggleBtn.setAttribute(
        'aria-label',
        isDark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'
      );
    }
    if (metaThemeColor) {
      metaThemeColor.setAttribute('content', isDark ? '#1b1a19' : '#ffffff');
    }
  }

  function persistTheme(theme) {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore storage errors in private / restricted browsing modes
    }
  }

  function spawnFallbackInkWave(x, y, maxRadius, toDark) {
    const overlay = document.createElement('div');
    overlay.className = 'ink-wave-overlay';
    const drop = document.createElement('div');
    drop.className = 'ink-wave-drop';
    drop.style.setProperty('--ink-x', `${x}px`);
    drop.style.setProperty('--ink-y', `${y}px`);
    drop.style.setProperty(
      '--ink-tint-ring',
      toDark ? 'rgba(20, 26, 36, 0.38)' : 'rgba(235, 244, 255, 0.55)'
    );
    drop.style.setProperty(
      '--ink-tint-edge',
      toDark ? 'rgba(71, 158, 245, 0.18)' : 'rgba(0, 103, 184, 0.14)'
    );
    overlay.appendChild(drop);
    document.body.appendChild(overlay);

    const scale = (maxRadius * 2.2) / 24;
    const anim = drop.animate(
      [
        { transform: 'translate(-50%, -50%) scale(0)', opacity: 0.9 },
        { transform: `translate(-50%, -50%) scale(${scale * 0.55})`, opacity: 0.55, offset: 0.45 },
        { transform: `translate(-50%, -50%) scale(${scale})`, opacity: 0 },
      ],
      { duration: 720, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
    );
    anim.onfinish = () => overlay.remove();
  }

  function toggleThemeWithInkDrop(event) {
    const nextTheme = getCurrentTheme() === 'dark' ? 'light' : 'dark';
    persistTheme(nextTheme);

    const reducedMotion =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      applyTheme(nextTheme);
      return;
    }

    // Origin at pointer click or center of toggle button (for keyboard activation)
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

    const maxRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    if (typeof document.startViewTransition === 'function') {
      if (activeThemeTransition && typeof activeThemeTransition.skipTransition === 'function') {
        activeThemeTransition.skipTransition();
      }
      const seq = ++transitionSeq;
      const supportsProperty =
        typeof CSS !== 'undefined' && typeof CSS.registerProperty === 'function';

      rootEl.style.setProperty('--ink-x', `${x}px`);
      rootEl.style.setProperty('--ink-y', `${y}px`);
      rootEl.style.setProperty('--ink-end', `${Math.ceil(maxRadius + 260)}px`);

      if (supportsProperty) {
        rootEl.classList.add('ink-vt-mask');
      }

      const transition = document.startViewTransition(() => {
        applyTheme(nextTheme);
      });
      activeThemeTransition = transition;

      if (!supportsProperty) {
        transition.ready
          .then(() => {
            rootEl.animate(
              {
                clipPath: [
                  `circle(0px at ${x}px ${y}px)`,
                  `circle(${Math.ceil(maxRadius)}px at ${x}px ${y}px)`,
                ],
              },
              {
                duration: 720,
                easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                pseudoElement: '::view-transition-new(root)',
              }
            );
          })
          .catch(() => {});
      }

      transition.finished
        .catch(() => {})
        .finally(() => {
          if (seq === transitionSeq) {
            rootEl.classList.remove('ink-vt-mask');
            activeThemeTransition = null;
          }
        });
      return;
    }

    // Fallback for browsers without View Transitions API
    rootEl.classList.add('theme-fallback-transition');
    applyTheme(nextTheme);
    spawnFallbackInkWave(x, y, maxRadius, nextTheme === 'dark');
    window.setTimeout(() => {
      rootEl.classList.remove('theme-fallback-transition');
    }, 540);
  }

  // Sync button UI with initial theme (already applied by head script)
  applyTheme(getCurrentTheme());

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', toggleThemeWithInkDrop);
  }

  // Follow OS theme changes if user hasn't explicitly chosen one
  if (window.matchMedia) {
    const colorSchemeMq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSchemeChange = (e) => {
      try {
        if (!localStorage.getItem(THEME_KEY)) {
          applyTheme(e.matches ? 'dark' : 'light');
        }
      } catch {
        // ignore
      }
    };
    if (typeof colorSchemeMq.addEventListener === 'function') {
      colorSchemeMq.addEventListener('change', onSchemeChange);
    }
  }

  // =========================================================================
  // 1. Page UI: Install Pivot Tabs, Copy Buttons, Latest Release Badge
  // =========================================================================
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

  // Expand/collapse all documented feature cards
  const toggleAllDocsBtn = document.getElementById('toggle-all-docs');
  if (toggleAllDocsBtn) {
    toggleAllDocsBtn.addEventListener('click', () => {
      const cards = Array.from(document.querySelectorAll('#doc-accordion .doc-card'));
      const shouldOpen = cards.some((c) => !c.open);
      cards.forEach((c) => {
        c.open = shouldOpen;
      });
      toggleAllDocsBtn.textContent = shouldOpen ? 'Contraer todo' : 'Expandir todo';
    });
  }

  // Fetch latest release tag non-blockingly for topbar badge
  fetch('https://api.github.com/repos/DevToolsCli/repos/releases/latest')
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      const badge = document.getElementById('latest-tag-badge');
      if (badge && data && data.tag_name) {
        badge.textContent = `Release ${data.tag_name}`;
      }
    })
    .catch(() => {});

  // =========================================================================
  // 2. Interactive IDE + `repos` Terminal Simulator
  // =========================================================================
  const esc = (s) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const pad = (s, n) => {
    const str = String(s ?? '');
    return str.length >= n ? str : str + ' '.repeat(n - str.length);
  };

  const FS_DIRS = {
    '': [
      { name: 'apps', relPath: 'apps', childDirCount: 2 },
      { name: 'docs', relPath: 'docs', childDirCount: 1 },
      { name: 'packages', relPath: 'packages', childDirCount: 3 },
      { name: 'scripts', relPath: 'scripts', childDirCount: 0 },
    ],
    apps: [
      { name: 'admin', relPath: 'apps/admin', childDirCount: 0 },
      { name: 'storefront', relPath: 'apps/storefront', childDirCount: 0 },
    ],
    docs: [{ name: 'architecture', relPath: 'docs/architecture', childDirCount: 0 }],
    packages: [
      { name: 'catalog', relPath: 'packages/catalog', childDirCount: 0 },
      { name: 'checkout', relPath: 'packages/checkout', childDirCount: 0 },
      { name: 'shared', relPath: 'packages/shared', childDirCount: 0 },
    ],
  };

  const COMMIT_TYPES = [
    { type: 'feat', desc: 'Nueva funcionalidad' },
    { type: 'fix', desc: 'Corrección de un error' },
    { type: 'docs', desc: 'Cambios solo en documentación' },
    { type: 'refactor', desc: 'Reestructura código sin cambiar comportamiento' },
    { type: 'perf', desc: 'Mejora de rendimiento' },
    { type: 'test', desc: 'Agrega o corrige pruebas' },
    { type: 'chore', desc: 'Mantenimiento' },
  ];

  const CONFIG_INFO = {
    editor: {
      title: 'editor',
      file: 'repos.config.json',
      desc: 'Comando del editor usado al abrir el workspace ("repos open") o resolver conflictos.',
      tip: 'Usa ←→ para alternar entre code, cursor, windsurf y antigravity.',
    },
    focusGuard: {
      title: 'focusGuard',
      file: 'repos.config.json',
      desc: 'Controla qué ocurre en "repos commit" si hay cambios fuera de la carpeta en focus.',
      tip: 'off: sin control · warn: avisa · block: bloquea salvo --allow-outside-focus.',
    },
    commitSeparator: {
      title: 'commit.separator',
      file: 'repos.config.json',
      desc: 'Separador entre tipo y descripción al validar mensajes de commit.',
      tip: 'Ej.: "/" produce "feat/mi cambio".',
    },
    protectedBranches: {
      title: 'protectedBranches',
      file: 'repos.config.json',
      desc: 'Ramas protegidas: piden confirmación en commit directo y bloquean borrado o "repos to".',
      tip: 'Por defecto: main, master.',
    },
    stack: {
      title: 'stack / framework',
      file: '.repos.json',
      desc: 'Habilita integraciones automáticas como auto-install silencioso en raíz para monorepos Nx.',
      tip: 'Usa ←→ para alternar entre auto, nx y none.',
    },
    autoRepo: {
      title: 'auto-repo.json',
      file: 'auto-repo.json',
      desc: 'Gestor de paquetes ejecutado tras clonar y en "repos pull".',
      tip: 'Detectado automáticamente: pnpm.',
    },
    commandsCommit: {
      title: 'commands_commit',
      file: 'auto.json',
      desc: 'Scripts de package.json ejecutados antes de git add / commit en "repos commit".',
      tip: 'Ideal para lint y typecheck.',
    },
    savePush: {
      title: 'Guardar, commitear y subir',
      file: 'git commit --only + push',
      desc: 'Crea/edita solo los archivos configurados, hace commit aislado y sube a origin.',
      tip: 'Si editas otra rama, usa un worktree temporal sin tocar tu WIP.',
    },
  };

  function createInitialState() {
    return {
      cwd: ['frontend-web', 'packages', 'catalog'],
      prevCwd: ['frontend-web'],
      activeRepo: 'frontend-web',
      activeFile: 'SearchBar.tsx',
      rootConfig: {
        org: 'acme-dev',
        workspaceFile: 'acme-workspace.code-workspace',
        editor: 'code',
        focusGuard: 'warn',
        protectedBranches: ['main', 'master'],
        ignoreFiles: { '*': [], 'frontend-web': ['vite.config.ts'] },
        commitSeparator: '/',
      },
      repos: [
        { name: 'api-gateway', visible: true, downloaded: true, branch: 'main', branchCount: 2, pendingPush: 0, pendingPull: 2, prs: 1, focus: null },
        { name: 'docs-portal', visible: true, downloaded: true, branch: 'main', branchCount: 1, pendingPush: 0, pendingPull: 0, prs: 0, focus: null },
        { name: 'frontend-web', visible: true, downloaded: true, branch: 'feat/search-filter', branchCount: 5, pendingPush: 3, pendingPull: 1, prs: 2, focus: 'packages/catalog' },
        { name: 'payments-service', visible: true, downloaded: true, branch: 'fix/webhook-retry', branchCount: 2, pendingPush: 1, pendingPull: 0, prs: 0, focus: null },
        { name: 'shared-ui', visible: false, downloaded: true, branch: 'main', branchCount: 2, pendingPush: 0, pendingPull: 0, prs: 0, focus: null },
      ],
      catalogExtras: [
        { name: 'mobile-app', checked: false, local: false },
        { name: 'analytics-worker', checked: false, local: false },
      ],
      branches: [
        { name: 'develop', current: false, unpushed: 0, behind: 1, pr: null, remoteOnly: false, when: 'hace 2 horas' },
        { name: 'feat/search-filter', current: true, unpushed: 3, behind: 0, pr: '#42', remoteOnly: false, when: 'hace 4 minutos' },
        { name: 'fix/checkout-totals', current: false, unpushed: 1, behind: 0, pr: '#39', remoteOnly: false, when: 'ayer' },
        { name: 'main', current: false, unpushed: 0, behind: 0, pr: null, remoteOnly: false, when: 'hace 3 días' },
        { name: 'feat/oauth-sso', current: false, unpushed: 0, behind: 0, pr: '#45(draft)', remoteOnly: true, when: 'hace 1 día' },
      ],
      focusByBranch: { 'feat/search-filter': 'packages/catalog' },
      defaultFocusByBranch: { 'feat/search-filter': 'packages/catalog' },
      focusPins: ['packages/catalog', 'packages/shared'],
      toPins: ['test', 'staging'],
      dirtyFiles: [
        { status: 'M', file: 'packages/catalog/SearchBar.tsx' },
        { status: '??', file: 'packages/catalog/useDebounce.ts' },
      ],
      ignoredChanged: ['vite.config.ts'],
      nextPrNumber: 46,
      collaborators: [
        { login: 'sofia-m', role: 'maintainer', isMe: false },
        { login: 'carlos-g', role: 'write', isMe: false },
        { login: 'lucia-r', role: 'write', isMe: false },
        { login: 'dev-lead', role: 'admin', isMe: true },
      ],
      prs: [
        {
          number: 42,
          title: 'feat/agrega filtro de búsqueda en catálogo',
          body: 'Búsqueda incremental con debounce en catálogo.',
          head: 'feat/search-filter',
          base: 'main',
          author: 'sofia-m',
          draft: false,
          state: 'OPEN',
          reviewer: 'dev-lead',
          inInbox: true,
          returned: false,
          reviewComment: '',
        },
        {
          number: 39,
          title: 'fix/corrige cálculo de impuestos en checkout',
          body: 'Evita doble redondeo con cupones.',
          head: 'fix/checkout-totals',
          base: 'main',
          author: 'carlos-g',
          draft: false,
          state: 'OPEN',
          reviewer: 'dev-lead',
          inInbox: true,
          returned: false,
          reviewComment: '',
        },
        {
          number: 37,
          title: 'refactor/extrae cliente http compartido',
          body: 'Unifica reintentos y headers.',
          head: 'refactor/http-client',
          base: 'develop',
          author: 'lucia-r',
          draft: false,
          state: 'OPEN',
          reviewer: 'dev-lead',
          inInbox: true,
          returned: false,
          reviewComment: '',
        },
      ],
      tasks: [
        {
          code: 'DEV-104',
          title: 'Filtro por estado en pagos',
          lane: 'backlog',
          branch: null,
          prNumber: null,
          badge: 'idle',
          badgeText: 'Sin rama',
          comment: '',
        },
        {
          code: 'DEV-102',
          title: 'Búsqueda incremental catálogo',
          lane: 'review',
          branch: 'feat/search-filter',
          prNumber: 42,
          badge: 'review',
          badgeText: 'PR #42 · review',
          comment: '',
        },
      ],
      lastFlashedTask: null,
      doctorIssues: [
        { id: 'sensitive:gitignore', code: 'SENSITIVE_FILES', severity: 'warn', title: '1 archivo sensible sin ignorar (.env)', label: 'Agregar .env a .gitignore y quitar de stage', note: 'Conserva .env en disco' },
        { id: 'diverged:rebase-push', code: 'BRANCH_DIVERGED', severity: 'error', title: 'Divergencia: ↑1 locales, ↓1 en origin/feat/search-filter', label: 'Rebase + push (pull --rebase && push) [Recomendado]', note: 'Auto-stash si hay cambios' },
      ],
      subConfig: {
        stack: 'auto',
        detectedStack: 'nx',
        autoRepoManager: 'pnpm',
        commandsDown: ['prisma:generate'],
        commandsCommit: ['lint', 'typecheck'],
        commandsUp: ['build'],
      },
      // Shell & TUI engine state
      shellLines: [
        '<span class="t-dim">Simulador interactivo de repos v2.1.0 · Escribe un comando o usa los botones superiores.</span>',
      ],
      inputBuf: '',
      cmdHistory: [],
      histIdx: -1,
      tui: null, // null = shell prompt mode; object = active Ink TUI view
    };
  }

  let st = createInitialState();

  // DOM references
  const explorerEl = document.getElementById('ide-explorer-tree');
  const visibleCountEl = document.getElementById('sidebar-visible-count');
  const tabsEl = document.getElementById('ide-editor-tabs');
  const breadcrumbEl = document.getElementById('ide-breadcrumb');
  const codeViewEl = document.getElementById('ide-code-view');
  const activeFileTitleEl = document.getElementById('ide-active-file-title');
  const termScreenEl = document.getElementById('term-screen');
  const termCwdEl = document.getElementById('term-cwd-label');
  const termFocusHintEl = document.getElementById('term-focus-hint');
  const actChangesEl = document.getElementById('act-changes-badge');
  const actPrEl = document.getElementById('act-pr-badge');
  const sbBranchEl = document.getElementById('sb-branch');
  const sbSyncEl = document.getElementById('sb-sync');
  const sbFocusEl = document.getElementById('sb-focus');
  const sbPrsEl = document.getElementById('sb-prs');
  const sbGuardEl = document.getElementById('sb-guard');
  const boardLanesEl = document.getElementById('board-lanes');
  const boardGuideEl = document.getElementById('board-guide');

  function getInboxPrs() {
    return st.prs.filter((p) => p.state === 'OPEN' && p.inInbox && !p.returned);
  }

  function getReturnedPrs() {
    return st.prs.filter((p) => p.returned || (p.state === 'CLOSED'));
  }

  function getBranchPr(branchName) {
    return st.prs.find((p) => p.head === branchName && p.state !== 'MERGED') || null;
  }

  function flashTask(code) {
    st.lastFlashedTask = code;
    setTimeout(() => {
      if (st.lastFlashedTask === code) st.lastFlashedTask = null;
    }, 900);
  }

  function extractTicketCode(text) {
    const m = String(text || '').match(/\b([A-Z]{2,6}-\d{1,5})\b/i);
    return m ? m[1].toUpperCase() : null;
  }

  function linkOrCreateTaskForBranch(branchName, pr) {
    const code = extractTicketCode(branchName) || extractTicketCode(pr?.title || '');
    let task =
      (code && st.tasks.find((t) => t.code.toUpperCase() === code)) ||
      st.tasks.find((t) => t.branch === branchName);
    if (!task) {
      const nextCode = code || `DEV-${105 + st.tasks.length}`;
      task = {
        code: nextCode,
        title: (pr?.title || branchName).replace(/^(feat|fix|chore|refactor)\//i, ''),
        lane: 'todo',
        branch: branchName,
        prNumber: pr ? pr.number : null,
        badge: pr ? (pr.draft ? 'draft' : 'ready') : 'ready',
        badgeText: pr ? `PR #${pr.number} · ${pr.draft ? 'draft' : 'ready'}` : 'Rama local',
        comment: '',
      };
      st.tasks.unshift(task);
    } else {
      task.lane = 'todo';
      task.branch = branchName;
      task.prNumber = pr ? pr.number : task.prNumber;
      task.badge = pr ? (pr.draft ? 'draft' : 'ready') : 'ready';
      task.badgeText = pr ? `PR #${pr.number} · ${pr.draft ? 'draft' : 'ready'}` : 'En desarrollo';
      task.comment = '';
    }
    flashTask(task.code);
    return task;
  }

  function performCreateBranch(branchName, opts = {}) {
    const name = String(branchName || '').trim();
    if (!name) return { ok: false, error: 'Falta el nombre de la rama.' };
    if (st.branches.some((b) => b.name === name)) {
      return { ok: false, error: `La rama "${name}" ya existe.` };
    }
    if (!st.activeRepo || st.activeRepo !== 'frontend-web') {
      setCwdSegments(['frontend-web']);
    }
    const base = opts.base || 'main';
    st.branches.forEach((b) => { b.current = false; });

    let pr = null;
    if (!opts.noPr) {
      const num = st.nextPrNumber++;
      const matchedCode = extractTicketCode(name);
      const matchedTask = matchedCode ? st.tasks.find((t) => t.code === matchedCode) : null;
      const defaultTitle = matchedTask ? `feat/${matchedTask.code}: ${matchedTask.title}` : name;
      pr = {
        number: num,
        title: (opts.title || defaultTitle).trim(),
        body: (opts.body || '').trim(),
        head: name,
        base,
        author: 'dev-lead',
        draft: true,
        state: 'OPEN',
        reviewer: null,
        inInbox: false,
        returned: false,
        reviewComment: '',
      };
      st.prs.unshift(pr);
    }

    st.branches.unshift({
      name,
      current: true,
      unpushed: 0,
      behind: 0,
      pr: pr ? `#${pr.number}(draft)` : null,
      remoteOnly: false,
      when: 'ahora mismo',
    });

    // Seed a realistic file change in the new branch so user can immediately test `repos commit`
    if (!st.dirtyFiles.length) {
      st.dirtyFiles.push({ status: 'M', file: 'packages/catalog/SearchBar.tsx' });
    }

    const task = linkOrCreateTaskForBranch(name, pr);
    return { ok: true, branch: name, base, pr, task };
  }

  function performCommit(finalMsg) {
    const br = getCurrentBranch();
    const count = st.dirtyFiles.length;
    st.dirtyFiles = [];
    const curB = st.branches.find((b) => b.current);
    if (curB) curB.unpushed = 0; // pushed immediately in repos commit

    let prReady = false;
    const pr = getBranchPr(br);
    if (pr && pr.draft) {
      pr.draft = false;
      prReady = true;
      if (curB) curB.pr = `#${pr.number}`;
    }
    const task = st.tasks.find((t) => t.branch === br || (pr && t.prNumber === pr.number));
    let movedToInProcess = false;
    if (task) {
      if (task.lane === 'backlog' || task.lane === 'todo') {
        task.lane = 'in_progress';
        movedToInProcess = true;
      }
      task.badge = 'ready';
      task.badgeText = pr ? `PR #${pr.number} · ready` : 'En proceso';
      flashTask(task.code);
    }
    return { count, branch: br, message: finalMsg, prReady, pr, task, movedToInProcess };
  }

  function performRequestReview(reviewerLogin) {
    const br = getCurrentBranch();
    if (st.rootConfig.protectedBranches.includes(br)) {
      return { ok: false, error: `Estás en la rama protegida "${br}". Cambia a tu rama de trabajo antes de pedir review.` };
    }
    const pr = getBranchPr(br);
    if (!pr) {
      return { ok: false, error: `No hay PR abierto para "${br}". Crea uno con "repos pr create" o "repos branch new".` };
    }
    pr.draft = false;
    pr.returned = false;
    pr.state = 'OPEN';
    pr.reviewer = reviewerLogin;
    pr.inInbox = true;
    const curB = st.branches.find((b) => b.name === br);
    if (curB) curB.pr = `#${pr.number}`;

    const task = st.tasks.find((t) => t.branch === br || t.prNumber === pr.number);
    if (task) {
      task.lane = 'review';
      task.badge = 'review';
      task.badgeText = `PR #${pr.number} · @${reviewerLogin}`;
      task.comment = '';
      flashTask(task.code);
    }
    return { ok: true, pr, reviewer: reviewerLogin };
  }

  function performIntegratePr(pr) {
    pr.state = 'MERGED';
    pr.inInbox = false;
    pr.returned = false;
    const wasCurrent = getCurrentBranch() === pr.head;
    st.branches = st.branches.filter((b) => b.name !== pr.head);
    if (wasCurrent) {
      const mainB = st.branches.find((b) => b.name === 'main') || st.branches[0];
      if (mainB) mainB.current = true;
    }
    const task = st.tasks.find((t) => t.prNumber === pr.number || t.branch === pr.head);
    if (task) {
      task.lane = 'done';
      task.badge = 'done';
      task.badgeText = `Merged #${pr.number}`;
      task.comment = '';
      flashTask(task.code);
    }
  }

  function performReturnPr(pr, reason) {
    const cleanReason = (reason || 'Falta agregar test unitario del filtro').trim();
    pr.draft = true;
    pr.returned = true;
    pr.inInbox = false;
    pr.reviewComment = cleanReason;
    const b = st.branches.find((x) => x.name === pr.head);
    if (b) b.pr = `#${pr.number}(draft)`;
    const task = st.tasks.find((t) => t.prNumber === pr.number || t.branch === pr.head);
    if (task) {
      task.lane = 'todo';
      task.badge = 'returned';
      task.badgeText = `PR #${pr.number} · devuelto`;
      task.comment = `@dev-lead: "${cleanReason}"`;
      flashTask(task.code);
    }
  }

  function performRejectPr(pr, reason) {
    const cleanReason = (reason || 'Cambios fuera de alcance del sprint').trim();
    pr.state = 'CLOSED';
    pr.inInbox = false;
    pr.returned = true;
    pr.reviewComment = cleanReason;
    const task = st.tasks.find((t) => t.prNumber === pr.number || t.branch === pr.head);
    if (task) {
      task.lane = 'backlog';
      task.badge = 'returned';
      task.badgeText = `PR #${pr.number} · cerrado`;
      task.comment = `@dev-lead: "${cleanReason}"`;
      flashTask(task.code);
    }
  }

  function performResumePr(pr) {
    pr.state = 'OPEN';
    pr.draft = false;
    pr.returned = false;
    const exists = st.branches.find((b) => b.name === pr.head);
    if (exists) {
      st.branches.forEach((b) => { b.current = b.name === pr.head; });
      exists.pr = `#${pr.number}`;
    }
    if (!st.dirtyFiles.length) {
      st.dirtyFiles.push({ status: 'M', file: 'packages/catalog/SearchBar.tsx' });
    }
    const task = st.tasks.find((t) => t.prNumber === pr.number || t.branch === pr.head);
    if (task) {
      task.lane = 'in_progress';
      task.badge = 'ready';
      task.badgeText = `PR #${pr.number} · retomado`;
      task.comment = '';
      flashTask(task.code);
    }
  }

  function renderBoard() {
    if (!boardLanesEl || !boardGuideEl) return;
    const laneMeta = [
      { key: 'backlog', label: 'Backlog' },
      { key: 'todo', label: 'To Do' },
      { key: 'in_progress', label: 'In Process' },
      { key: 'review', label: 'Review' },
      { key: 'done', label: 'Done' },
    ];

    boardLanesEl.innerHTML = laneMeta
      .map((lane) => {
        const items = st.tasks.filter((t) => t.lane === lane.key);
        const cardsHtml = items.length
          ? items
              .map((tk) => {
                const isFlash = st.lastFlashedTask === tk.code ? ' flash' : '';
                return `<div class="task-card lane-${lane.key}${isFlash}">
                  <div class="task-top">
                    <span class="task-code">${esc(tk.code)}</span>
                    <span class="task-status-pill pill-${esc(tk.badge)}">${esc(tk.badgeText)}</span>
                  </div>
                  <div class="task-title">${esc(tk.title)}</div>
                  ${tk.branch ? `<div class="task-meta">⎇ ${esc(tk.branch)}</div>` : ''}
                  ${tk.comment ? `<div class="task-comment">${esc(tk.comment)}</div>` : ''}
                </div>`;
              })
              .join('')
          : '<div class="lane-empty">Vacío</div>';
        return `<div class="board-lane">
          <div class="lane-head">
            <span class="lane-head-left"><span class="lane-dot ${lane.key}"></span>${lane.label}</span>
            <span class="lane-count">${items.length}</span>
          </div>
          ${cardsHtml}
        </div>`;
      })
      .join('');

    // Contextual guided next step for DEV-104
    const demoTask = st.tasks.find((t) => t.code === 'DEV-104') || st.tasks[0];
    let stepLabel = 'Prueba el ciclo completo con DEV-104:';
    let nextCmd = 'repos branch new feat/DEV-104';

    if (demoTask) {
      if (demoTask.lane === 'backlog' && demoTask.badge === 'returned') {
        stepLabel = 'PR cerrado · retómalo desde returned:';
        nextCmd = 'repos returned';
      } else if (demoTask.lane === 'backlog') {
        stepLabel = '1. Crear rama + PR draft (→ To Do):';
        nextCmd = 'repos new branch feat/DEV-104';
      } else if (demoTask.lane === 'todo' && demoTask.badge === 'returned') {
        stepLabel = 'PR devuelto · revisa comentario y retoma:';
        nextCmd = 'repos returned';
      } else if (demoTask.lane === 'todo') {
        stepLabel = '2. Primer commit (→ In Process):';
        nextCmd = 'repos commit';
      } else if (demoTask.lane === 'in_progress') {
        stepLabel = '3. Pedir review (→ Review):';
        nextCmd = 'repos review';
      } else if (demoTask.lane === 'review') {
        stepLabel = '4. Revisar en inbox (→ Done o devolver):';
        nextCmd = 'repos inbox';
      } else {
        stepLabel = '✓ Ciclo completo de DEV-104 terminado';
        nextCmd = '';
      }
    }

    boardGuideEl.innerHTML = `<span class="board-guide-label">${esc(stepLabel)}</span>${
      nextCmd
        ? `<button class="board-next-btn" data-guide-cmd="${esc(nextCmd)}" title="Ejecutar en la terminal">❯ ${esc(nextCmd)}</button>`
        : `<button class="board-next-btn" data-guide-reset="1">↻ Reiniciar ciclo de demo</button>`
    }`;

    const runBtn = boardGuideEl.querySelector('[data-guide-cmd]');
    if (runBtn) {
      runBtn.addEventListener('click', () => {
        st.tui = null;
        st.inputBuf = '';
        runShellCommand(runBtn.dataset.guideCmd);
        termScreenEl.focus();
      });
    }
    const rstBtn = boardGuideEl.querySelector('[data-guide-reset]');
    if (rstBtn) {
      rstBtn.addEventListener('click', () => {
        st = createInitialState();
        openDashboardTui('view');
        termScreenEl.focus();
      });
    }
  }

  function buildVirtualFsTree() {
    const repoNodes = {
      'frontend-web': {
        dirs: {
          apps: {
            dirs: {
              admin: { dirs: {}, files: ['index.ts', 'App.tsx'] },
              storefront: { dirs: {}, files: ['index.ts', 'CatalogPage.tsx'] },
            },
            files: [],
          },
          docs: {
            dirs: {
              architecture: { dirs: {}, files: ['overview.md'] },
            },
            files: [],
          },
          packages: {
            dirs: {
              catalog: { dirs: {}, files: ['SearchBar.tsx', 'useDebounce.ts', 'useSearch.ts'] },
              checkout: { dirs: {}, files: ['totals.ts', 'coupons.ts'] },
              shared: {
                dirs: {
                  ui: { dirs: {}, files: ['Button.tsx', 'Input.tsx'] },
                },
                files: ['index.ts'],
              },
            },
            files: [],
          },
          scripts: { dirs: {}, files: ['build.ts'] },
        },
        files: ['.repos.json', 'auto.json', 'auto-repo.json', 'package.json', 'vite.config.ts', 'README.md'],
      },
      'api-gateway': {
        dirs: {
          src: { dirs: {}, files: ['routes.ts', 'rate-limit.ts', 'server.ts'] },
        },
        files: ['package.json', 'README.md'],
      },
      'payments-service': {
        dirs: {
          src: { dirs: {}, files: ['retry.ts', 'webhooks.ts'] },
        },
        files: ['auto.json', 'package.json', 'README.md'],
      },
      'shared-ui': {
        dirs: {
          components: { dirs: {}, files: ['Button.tsx', 'Modal.tsx'] },
        },
        files: ['tokens.css', 'package.json', 'README.md'],
      },
      'docs-portal': {
        dirs: {
          guides: { dirs: {}, files: ['getting-started.md'] },
        },
        files: ['README.md', 'package.json'],
      },
    };
    const rootDirs = {};
    for (const r of st.repos) {
      rootDirs[r.name] = repoNodes[r.name] || { dirs: { src: { dirs: {}, files: ['index.ts'] } }, files: ['README.md', 'package.json'] };
    }
    return {
      dirs: rootDirs,
      files: ['repos.config.json', st.rootConfig.workspaceFile, 'CLI_CONFIG_GUIDE.md'],
    };
  }

  function lookupDirNode(segments) {
    let node = buildVirtualFsTree();
    for (const seg of segments) {
      if (!node.dirs || !Object.prototype.hasOwnProperty.call(node.dirs, seg)) return null;
      node = node.dirs[seg];
    }
    return node;
  }

  function resolvePathSegments(rawArg) {
    const clean = String(rawArg || '').trim().replace(/\\/g, '/');
    if (!clean || clean === '~' || clean === '~/acme-workspace' || clean === '~/acme-workspace/' || clean === '/') {
      return [];
    }
    let base;
    let rest = clean;
    if (clean.startsWith('~/acme-workspace/')) {
      base = [];
      rest = clean.slice('~/acme-workspace/'.length);
    } else if (clean.startsWith('~/')) {
      base = [];
      rest = clean.slice(2);
    } else if (clean.startsWith('/')) {
      base = [];
      rest = clean.slice(1);
    } else {
      base = [...st.cwd];
    }
    for (const part of rest.split('/')) {
      if (!part || part === '.') continue;
      if (part === '..') {
        if (base.length > 0) base.pop();
      } else {
        base.push(part);
      }
    }
    return base;
  }

  function setCwdSegments(nextSegments) {
    const prev = [...st.cwd];
    if (prev.join('/') !== nextSegments.join('/')) {
      st.prevCwd = prev;
    }
    st.cwd = [...nextSegments];
    st.activeRepo = st.cwd.length > 0 ? st.cwd[0] : '';
  }

  function getActiveRepoObj() {
    return st.repos.find((r) => r.name === st.activeRepo) || st.repos[0];
  }

  function getCurrentBranch() {
    if (!st.activeRepo) return 'main';
    if (st.activeRepo === 'frontend-web') {
      const b = st.branches.find((x) => x.current);
      return b ? b.name : 'main';
    }
    const r = getActiveRepoObj();
    return r ? r.branch : 'main';
  }

  function getCurrentFocus() {
    if (!st.activeRepo) return null;
    if (st.activeRepo === 'frontend-web') {
      const b = getCurrentBranch();
      if (Object.prototype.hasOwnProperty.call(st.focusByBranch, b)) {
        return st.focusByBranch[b];
      }
      return st.defaultFocusByBranch[b] || null;
    }
    const r = getActiveRepoObj();
    return r ? r.focus : null;
  }

  function getCwdDisplay() {
    return st.cwd.length ? `~/acme-workspace/${st.cwd.join('/')}` : '~/acme-workspace';
  }

  function enterRepoDirectory(repoName) {
    const repo = st.repos.find((r) => r.name === repoName);
    if (!repo) return false;
    const focusParts = repo.focus ? repo.focus.split('/').filter(Boolean) : [];
    setCwdSegments([repo.name, ...focusParts]);
    if (repo.name === 'frontend-web') st.activeFile = 'SearchBar.tsx';
    else if (repo.name === 'api-gateway') st.activeFile = 'repos.config.json';
    else if (repo.name === 'payments-service') st.activeFile = 'auto.json';
    else st.activeFile = '.repos.json';
    const targetPath = getCwdDisplay();
    exitTui(
      `<span class="t-green">✓ Terminal situada en ${esc(targetPath)}</span> <span class="t-dim">(${esc(getCurrentBranch())}${repo.focus ? ` · focus:${esc(repo.focus)}` : ''})</span>`
    );
    return true;
  }

  function syncActiveRepoSummary() {
    const fe = st.repos.find((r) => r.name === 'frontend-web');
    if (!fe) return;
    const feBranch = st.branches.find((x) => x.current);
    fe.branch = feBranch ? feBranch.name : 'main';
    fe.focus = Object.prototype.hasOwnProperty.call(st.focusByBranch, fe.branch)
      ? st.focusByBranch[fe.branch]
      : (st.defaultFocusByBranch[fe.branch] || null);
    fe.branchCount = st.branches.length;
    fe.pendingPush = st.branches.reduce((a, b) => a + b.unpushed, 0);
    fe.pendingPull = st.branches.reduce((a, b) => a + b.behind, 0);
    fe.prs = getInboxPrs().filter((p) => p.head === 'feat/search-filter' || p.head === 'fix/checkout-totals' || p.author === 'dev-lead').length;
  }

  // ---------- Dynamic virtual files shown in the Code Editor ----------
  function getVirtualFiles() {
    const feDirty = st.dirtyFiles.some((f) => f.file.endsWith('SearchBar.tsx'));
    return {
      'SearchBar.tsx': {
        path: 'frontend-web / packages / catalog / SearchBar.tsx',
        dirty: feDirty,
        lines: [
          '<span class="tok-kw">import</span> { useState } <span class="tok-kw">from</span> <span class="tok-str">\'react\'</span>;',
          '<span class="tok-kw">import</span> { useDebounce } <span class="tok-kw">from</span> <span class="tok-str">\'./useDebounce\'</span>;',
          '',
          '<span class="tok-kw">export function</span> <span class="tok-fn">SearchBar</span>({ onSearch }: { onSearch: (q: <span class="tok-type">string</span>) =&gt; <span class="tok-type">void</span> }) {',
          '  <span class="tok-kw">const</span> [query, setQuery] = <span class="tok-fn">useState</span>(<span class="tok-str">\'\'</span>);',
          '  <span class="tok-kw">const</span> debounced = <span class="tok-fn">useDebounce</span>(query, <span class="tok-num">220</span>);',
          '  <span class="tok-cm">// Módulo aislado con repos focus packages/catalog</span>',
          '  <span class="tok-kw">return</span> &lt;input value={debounced} onChange={(e) =&gt; <span class="tok-fn">setQuery</span>(e.target.value)} /&gt;;',
          '}',
        ],
      },
      'repos.config.json': {
        path: 'acme-workspace / repos.config.json',
        dirty: false,
        lines: [
          '{',
          `  <span class="tok-key">"org"</span>: <span class="tok-str">"${esc(st.rootConfig.org)}"</span>,`,
          `  <span class="tok-key">"workspaceFile"</span>: <span class="tok-str">"${esc(st.rootConfig.workspaceFile)}"</span>,`,
          `  <span class="tok-key">"editor"</span>: <span class="tok-str">"${esc(st.rootConfig.editor)}"</span>,`,
          `  <span class="tok-key">"focusGuard"</span>: <span class="tok-str">"${esc(st.rootConfig.focusGuard)}"</span>,`,
          `  <span class="tok-key">"protectedBranches"</span>: [${st.rootConfig.protectedBranches.map((b) => `<span class="tok-str">"${esc(b)}"</span>`).join(', ')}],`,
          `  <span class="tok-key">"ignoreFiles"</span>: { <span class="tok-key">"frontend-web"</span>: [<span class="tok-str">"vite.config.ts"</span>] },`,
          `  <span class="tok-key">"commit"</span>: { <span class="tok-key">"separator"</span>: <span class="tok-str">"${esc(st.rootConfig.commitSeparator)}"</span> }`,
          '}',
        ],
      },
      '.repos.json': {
        path: 'frontend-web / .repos.json',
        dirty: false,
        lines: [
          '{',
          `  <span class="tok-key">"stack"</span>: <span class="tok-str">"${esc(st.subConfig.stack)}"</span>,`,
          `  <span class="tok-key">"focusPins"</span>: [${st.focusPins.map((p) => `<span class="tok-str">"${esc(p)}"</span>`).join(', ')}],`,
          `  <span class="tok-key">"toPins"</span>: [${st.toPins.map((p) => `<span class="tok-str">"${esc(p)}"</span>`).join(', ')}]`,
          '}',
        ],
      },
      'auto.json': {
        path: 'frontend-web / auto.json',
        dirty: false,
        lines: [
          '{',
          `  <span class="tok-key">"commands_down"</span>: [${st.subConfig.commandsDown.map((s) => `<span class="tok-str">"${esc(s)}"</span>`).join(', ')}],`,
          `  <span class="tok-key">"commands_commit"</span>: [${st.subConfig.commandsCommit.map((s) => `<span class="tok-str">"${esc(s)}"</span>`).join(', ')}],`,
          `  <span class="tok-key">"commands_up"</span>: [${st.subConfig.commandsUp.map((s) => `<span class="tok-str">"${esc(s)}"</span>`).join(', ')}]`,
          '}',
        ],
      },
    };
  }

  // ---------- Render IDE Chrome (Explorer + Editor + Status Bar) ----------
  function renderIDE() {
    syncActiveRepoSummary();
    const files = getVirtualFiles();
    const visibleRepos = st.repos.filter((r) => r.visible);
    visibleCountEl.textContent = `${visibleRepos.length} visibles`;

    // Explorer tree
    let treeHtml = '';
    for (const r of visibleRepos) {
      const label = r.focus ? `${r.name}/${r.focus}` : r.name;
      const isHere = st.activeRepo === r.name;
      treeHtml += `<div class="tree-repo">`;
      treeHtml += `<div class="tree-row repo-head ${isHere ? 'active' : ''}" data-repo="${esc(r.name)}" title="Clic para situar terminal aquí"><span>▾</span><span class="tree-label">${esc(label)}</span>${r.focus ? '<span class="tree-tag">focus</span>' : isHere ? '<span class="tree-cwd-tag">cwd</span>' : ''}</div>`;
      if (r.name === 'frontend-web') {
        const sbDirty = st.dirtyFiles.some((f) => f.file.endsWith('SearchBar.tsx'));
        const udDirty = st.dirtyFiles.some((f) => f.file.endsWith('useDebounce.ts'));
        treeHtml += `<div class="tree-row file-row ${st.activeFile === 'SearchBar.tsx' ? 'active' : ''}" data-open="SearchBar.tsx"><span>SearchBar.tsx</span>${sbDirty ? '<span class="tree-mod">M</span>' : ''}</div>`;
        if (udDirty) {
          treeHtml += `<div class="tree-row file-row" data-open="SearchBar.tsx"><span>useDebounce.ts</span><span class="tree-mod">U</span></div>`;
        }
        if (!r.focus) {
          treeHtml += `<div class="tree-row file-row ${st.activeFile === '.repos.json' ? 'active' : ''}" data-open=".repos.json"><span>.repos.json</span></div>`;
          treeHtml += `<div class="tree-row file-row ${st.activeFile === 'auto.json' ? 'active' : ''}" data-open="auto.json"><span>auto.json</span></div>`;
          treeHtml += `<div class="tree-row file-row" data-open="repos.config.json"><span>vite.config.ts</span><span class="tree-ign">ignored</span></div>`;
        }
      } else if (r.name === 'api-gateway') {
        treeHtml += `<div class="tree-row file-row" data-open="repos.config.json"><span>routes.ts</span></div>`;
      } else if (r.name === 'payments-service') {
        treeHtml += `<div class="tree-row file-row" data-open="auto.json"><span>retry.ts</span></div>`;
      } else if (r.name === 'shared-ui') {
        treeHtml += `<div class="tree-row file-row" data-open=".repos.json"><span>Button.tsx</span></div>`;
      } else {
        treeHtml += `<div class="tree-row file-row" data-open="repos.config.json"><span>README.md</span></div>`;
      }
      treeHtml += `</div>`;
    }
    explorerEl.innerHTML = treeHtml;
    explorerEl.querySelectorAll('[data-open]').forEach((el) => {
      el.addEventListener('click', () => {
        st.activeFile = el.dataset.open;
        renderIDE();
      });
    });
    explorerEl.querySelectorAll('[data-repo]').forEach((el) => {
      el.addEventListener('click', () => {
        enterRepoDirectory(el.dataset.repo);
      });
    });

    // Editor tabs
    const tabOrder = ['SearchBar.tsx', 'repos.config.json', '.repos.json', 'auto.json'];
    tabsEl.innerHTML = tabOrder
      .map((name) => {
        const f = files[name];
        return `<button class="editor-tab ${st.activeFile === name ? 'active' : ''}" data-tabfile="${esc(name)}">${esc(name)}${f.dirty ? '<span class="tab-dirty" title="Modificado"></span>' : ''}</button>`;
      })
      .join('');
    tabsEl.querySelectorAll('[data-tabfile]').forEach((el) => {
      el.addEventListener('click', () => {
        st.activeFile = el.dataset.tabfile;
        renderIDE();
      });
    });

    const curFile = files[st.activeFile] || files['SearchBar.tsx'];
    activeFileTitleEl.textContent = st.activeFile;
    breadcrumbEl.textContent = curFile.path;
    codeViewEl.innerHTML = curFile.lines
      .map((ln, idx) => `<div class="code-line"><span class="code-ln">${idx + 1}</span><span>${ln || ' '}</span></div>`)
      .join('');

    // Status bar & activity badges
    const branch = getCurrentBranch();
    const focus = getCurrentFocus();
    const totalPush = st.repos.reduce((a, r) => a + r.pendingPush, 0);
    const totalPull = st.repos.reduce((a, r) => a + r.pendingPull, 0);
    const totalPrs = getInboxPrs().length;

    termCwdEl.textContent = getCwdDisplay();
    sbBranchEl.textContent = `⎇ ${branch}`;
    sbSyncEl.textContent = `↑${totalPush} ↓${totalPull}`;
    sbFocusEl.textContent = focus ? `◎ ${focus}` : '◎ (repo completo)';
    sbPrsEl.textContent = `PR:${totalPrs}`;
    sbGuardEl.textContent = `focusGuard: ${st.rootConfig.focusGuard}`;

    actChangesEl.textContent = st.dirtyFiles.length ? String(st.dirtyFiles.length) : '';
    actPrEl.textContent = totalPrs ? String(totalPrs) : '';
  }

  // =========================================================================
  // 3. TUI Views (faithful interactive simulation of real `repos` views)
  // =========================================================================
  function exitTui(summaryHtml) {
    st.tui = null;
    if (summaryHtml) st.shellLines.push(summaryHtml);
    renderAll();
  }

  function openDashboardTui(initialTab = 'view') {
    const activeIdx = Math.max(0, st.repos.findIndex((r) => r.name === st.activeRepo));
    st.tui = {
      kind: 'dashboard',
      tab: initialTab, // 'view' | 'download' | 'actions'
      overlay: 'none', // 'none' | 'mass-sync' | 'log'
      viewCursor: activeIdx,
      dlCursor: 0,
      actCursor: 0,
      confirmChoice: 'confirm',
      status: '',
      logTitle: '',
      logLines: [],
    };
    renderAll();
  }

  function openBranchTui(initialMode = 'switch') {
    const curIdx = Math.max(0, st.branches.findIndex((b) => b.current));
    st.tui = {
      kind: 'branch',
      mode: initialMode, // 'switch' | 'delete' | 'create'
      cursor: curIdx,
      filter: '',
      newName: 'feat/DEV-104',
      newTitle: 'feat/DEV-104: Filtro por estado en pagos',
      newBody: 'Agrega filtro por estado y pruebas unitarias.',
      createField: 'name', // 'name' | 'title' | 'body'
      status: '',
    };
    renderAll();
  }

  function openPrHubTui() {
    st.tui = {
      kind: 'pr-hub',
      cursor: 0,
      status: '',
    };
    renderAll();
  }

  function openPrReviewTui() {
    st.tui = {
      kind: 'pr-review',
      cursor: 0,
      status: '',
    };
    renderAll();
  }

  function openPrReturnedTui() {
    st.tui = {
      kind: 'pr-returned',
      cursor: 0,
      selectedPr: null,
      actCursor: 0,
      status: '',
    };
    renderAll();
  }

  function openFocusTui() {
    st.tui = {
      kind: 'focus',
      relDir: '',
      cursor: 0,
      status: '',
    };
    renderAll();
  }

  function openCommitTui() {
    if (!st.dirtyFiles.length) {
      st.shellLines.push('<span class="t-yellow">No hay cambios pendientes para commitear (1 archivo omitido por ignoreFiles: vite.config.ts).</span>');
      renderAll();
      return;
    }
    st.tui = {
      kind: 'commit',
      step: 'type', // 'type' | 'desc' | 'confirm'
      typeCursor: 0,
      selectedType: 'feat',
      desc: 'agrega filtro de búsqueda',
      confirmChoice: 'confirm',
      status: '',
    };
    renderAll();
  }

  function openToTui() {
    st.tui = {
      kind: 'to',
      step: 'pick-branch', // 'pick-branch' | 'pick-mode'
      branchCursor: 0,
      target: 'test',
      modeCursor: 0,
      status: '',
    };
    renderAll();
  }

  function openPrInboxTui() {
    st.tui = {
      kind: 'pr-inbox',
      cursor: 0,
      selectedPr: null,
      actCursor: 0,
      status: '',
    };
    renderAll();
  }

  function openDoctorTui() {
    st.tui = {
      kind: 'doctor',
      cursor: 0,
      status: '',
    };
    renderAll();
  }

  function openConfigTui() {
    st.tui = {
      kind: 'config',
      level: 'repos', // 'repos' | 'branches' | 'edit'
      repoCursor: 0,
      selectedIsRoot: true,
      selectedRepoName: 'acme-workspace',
      branchCursor: 0,
      selectedBranch: 'main',
      editCursor: 0,
      dirty: false,
      status: '',
    };
    renderAll();
  }

  function openMassSyncConfirmTui() {
    st.tui = {
      kind: 'dashboard',
      tab: 'view',
      overlay: 'mass-sync',
      viewCursor: 2,
      dlCursor: 0,
      actCursor: 0,
      confirmChoice: 'confirm',
      status: '',
      logTitle: '',
      logLines: [],
    };
    renderAll();
  }

  // ---------- Render TUI or Shell ----------
  function renderTerminal() {
    const divLine = '<div class="term-divider">' + '─'.repeat(74) + '</div>';

    if (!st.tui) {
      const promptPrefix = `<span class="t-green">dev@acme</span>:<span class="t-cyan">${esc(getCwdDisplay())}</span>$ `;
      const lines = st.shellLines
        .slice(-14)
        .map((ln) => `<div class="term-tui-line">${ln}</div>`)
        .join('');
      termScreenEl.innerHTML =
        lines +
        `<div class="term-prompt-line">${promptPrefix}<span>${esc(st.inputBuf)}</span><span class="term-cursor"></span></div>`;
      termScreenEl.scrollTop = termScreenEl.scrollHeight;
      return;
    }

    const t = st.tui;
    let out = '<div class="term-tui-box">';

    if (t.kind === 'dashboard') {
      if (t.overlay === 'mass-sync') {
        out += `<div class="term-tui-line t-bold t-yellow">⚠ SYNC MASIVO · ${st.repos.length} repo(s) · TODAS las ramas</div>`;
        out += `<div class="term-tui-line">  Actualiza TODAS las ramas locales con remoto (fetch --all --prune + fast-forward).</div>`;
        out += `<div class="term-tui-line">  Omite ramas divergidas o con cambios locales. Sin TTY requiere: --accept</div>`;
        out += divLine;
        const c1 = t.confirmChoice === 'confirm' ? '<span class="t-bold t-yellow">❯ [Confirmar y sincronizar]</span>' : '<span class="t-dim">  [Confirmar y sincronizar]</span>';
        const c2 = t.confirmChoice === 'cancel' ? '<span class="t-bold t-cyan">❯ [Cancelar]</span>' : '<span class="t-dim">  [Cancelar]</span>';
        out += `<div class="term-tui-line"><span class="clickable" data-act="confirm-yes">${c1}</span>   <span class="clickable" data-act="confirm-no">${c2}</span></div>`;
        out += `<div class="term-tui-line t-dim">←→ elegir · enter confirmar · y/n · esc cancelar</div>`;
      } else if (t.overlay === 'log') {
        out += `<div class="term-tui-line t-bold t-green">${esc(t.logTitle)}</div>`;
        for (const ln of t.logLines) {
          out += `<div class="term-tui-line">  ${esc(ln)}</div>`;
        }
        out += divLine;
        out += `<div class="term-tui-line t-dim">enter / esc volver al panel</div>`;
      } else {
        const totalPush = st.repos.reduce((a, r) => a + r.pendingPush, 0);
        const totalPull = st.repos.reduce((a, r) => a + r.pendingPull, 0);
        const totalPrs = getInboxPrs().length;
        const tabView = t.tab === 'view' ? '<span class="t-bold t-green">[Vista]</span>' : '<span class="t-dim clickable" data-tabset="view">Vista</span>';
        const tabDl = t.tab === 'download' ? '<span class="t-bold t-green">[Descargar]</span>' : '<span class="t-dim clickable" data-tabset="download">Descargar</span>';
        const tabAct = t.tab === 'actions' ? '<span class="t-bold t-green">[Acciones]</span>' : '<span class="t-dim clickable" data-tabset="actions">Acciones</span>';
        out += `<div class="term-tui-line"><span class="t-bold t-cyan">repos · ${esc(st.rootConfig.org)}</span> <span class="t-dim">│</span> ${tabView} ${tabDl} ${tabAct}${totalPrs ? ` <span class="t-bold t-yellow">· PR:${totalPrs}</span>` : ''}${totalPush ? ` <span class="t-bold t-magenta">· ↑${totalPush}</span>` : ''}${totalPull ? ` <span class="t-bold t-cyan">· ↓${totalPull}</span>` : ''}</div>`;

        if (t.tab === 'view') {
          st.repos.forEach((r, idx) => {
            const sel = idx === t.viewCursor;
            const parts = [
              r.branch,
              `${r.branchCount}r`,
              r.pendingPush ? `↑${r.pendingPush}` : '',
              r.pendingPull ? `↓${r.pendingPull}` : '',
              r.prs ? `PR:${r.prs}` : '',
              r.focus ? `focus:${r.focus}` : '',
            ].filter(Boolean).join(' · ');
            const cls = sel ? 't-bold t-cyan' : r.prs ? 't-yellow' : '';
            out += `<div class="term-tui-line clickable ${cls}" data-row="${idx}">${sel ? '❯' : ' '} [${r.visible ? 'x' : ' '}] ${esc(pad(r.name, 19))} ${esc(parts)}</div>`;
          });
          out += divLine;
          if (t.status) out += `<div class="term-tui-line t-yellow">${esc(t.status)}</div>`;
          out += `<div class="term-tui-line t-dim">←→ tab · esp visible · t entrar al repo · Y sync --all · p pr · q/esc salir</div>`;
        } else if (t.tab === 'download') {
          const allDl = [
            ...st.repos.map((r) => ({ name: r.name, checked: true, local: true })),
            ...st.catalogExtras,
          ];
          out += `<div class="term-tui-line t-dim">Catálogo de ${esc(st.rootConfig.org)} · espacio marcar · enter aplicar/clonar</div>`;
          allDl.forEach((it, idx) => {
            const sel = idx === t.dlCursor;
            const tag = it.local ? 'descargado' : it.checked ? 'remoto → clonar' : 'remoto';
            const cls = sel ? 't-bold t-cyan' : !it.local && it.checked ? 't-green' : '';
            out += `<div class="term-tui-line clickable ${cls}" data-row="${idx}">${sel ? '❯' : ' '} [${it.checked ? 'x' : ' '}] ${esc(pad(it.name, 22))} ${tag}</div>`;
          });
          out += divLine;
          if (t.status) out += `<div class="term-tui-line t-yellow">${esc(t.status)}</div>`;
          out += `<div class="term-tui-line t-dim">↑↓ mover · espacio marcar · enter clonar · ←→ pestaña · q/esc</div>`;
        } else {
          const acts = [
            { id: 'sync', label: 'Sincronizar repos de trabajo', note: 'fetch --prune + pull --ff-only' },
            { id: 'sync-all', label: '⚠ Sync masivo (TODAS las ramas)', note: 'Actualiza todas las ramas locales' },
            { id: 'branch', label: 'Ramas de frontend-web', note: 'repos branch' },
            { id: 'focus', label: 'Enfocar carpeta en frontend-web', note: 'repos focus' },
            { id: 'config', label: 'Configurar repos y ramas', note: 'repos config' },
            { id: 'doctor', label: 'Diagnóstico de frontend-web', note: 'repos doctor' },
          ];
          acts.forEach((a, idx) => {
            const sel = idx === t.actCursor;
            out += `<div class="term-tui-line clickable ${sel ? 't-bold t-cyan' : ''}" data-row="${idx}">${sel ? '❯' : ' '} ${esc(pad(a.label, 35))} <span class="t-dim">${esc(a.note)}</span></div>`;
          });
          out += divLine;
          out += `<div class="term-tui-line t-dim">↑↓ mover · enter ejecutar · ←→ pestaña · q/esc</div>`;
        }
      }
    } else if (t.kind === 'branch') {
      if (t.mode === 'create') {
        const fName = t.createField === 'name';
        const fTitle = t.createField === 'title';
        const fBody = t.createField === 'body';
        out += `<div class="term-tui-line t-bold t-green">repos branch new · frontend-web · desde: ${esc(getCurrentBranch())}</div>`;
        out += `<div class="term-tui-line"><span class="${fName ? 't-bold t-cyan' : 't-dim'}">Rama:</span> ${esc(t.newName)}${fName ? '<span class="term-cursor"></span>' : ''}</div>`;
        out += `<div class="term-tui-line"><span class="${fTitle ? 't-bold t-cyan' : 't-dim'}">Título PR:</span> ${esc(t.newTitle)}${fTitle ? '<span class="term-cursor"></span>' : ''}</div>`;
        out += `<div class="term-tui-line"><span class="${fBody ? 't-bold t-cyan' : 't-dim'}">Descripción:</span> ${esc(t.newBody)}${fBody ? '<span class="term-cursor"></span>' : ''}</div>`;
        out += divLine;
        if (t.status) out += `<div class="term-tui-line t-red">${esc(t.status)}</div>`;
        out += `<div class="term-tui-line t-dim">tab campo · enter siguiente/crear rama + PR draft · esc volver</div>`;
      } else {
        const list = st.branches.filter((b) => {
          if (t.mode === 'delete' && st.rootConfig.protectedBranches.includes(b.name)) return false;
          return !t.filter || b.name.toLowerCase().includes(t.filter.toLowerCase());
        });
        const safe = Math.min(t.cursor, Math.max(0, list.length - 1));
        const cur = getCurrentBranch();
        const focus = getCurrentFocus();
        out += `<div class="term-tui-line t-bold ${t.mode === 'delete' ? 't-yellow' : 't-cyan'}">repos branch [${t.mode === 'delete' ? 'eliminar' : 'cambiar'}] · frontend-web · ${esc(cur)}${focus ? ` · focus:${esc(focus)}` : ''}</div>`;
        out += `<div class="term-tui-line t-dim">Filtro: ${esc(t.filter || '(escribe para filtrar)')}</div>`;
        list.forEach((b, idx) => {
          const sel = idx === safe;
          const note = [
            b.current ? '● actual' : '',
            b.unpushed ? `↑${b.unpushed}` : '',
            b.behind ? `↓${b.behind}` : '',
            b.pr ? `PR${b.pr}` : '',
            b.remoteOnly ? 'solo origin' : '',
            b.when,
          ].filter(Boolean).join(' · ');
          const cls = sel ? (t.mode === 'delete' ? 't-bold t-yellow' : 't-bold t-cyan') : b.pr && !b.pr.includes('draft') ? 't-yellow' : '';
          out += `<div class="term-tui-line clickable ${cls}" data-row="${idx}">${sel ? '❯' : ' '} ${esc(pad(b.name, 22))} ${esc(note)}</div>`;
        });
        out += divLine;
        if (t.status) out += `<div class="term-tui-line t-yellow">${esc(t.status)}</div>`;
        out += `<div class="term-tui-line t-dim">enter ${t.mode === 'delete' ? 'eliminar' : 'cambiar'} · tab cambiar/borrar · ctrl+n nueva rama (+PR draft) · esc salir</div>`;
      }
    } else if (t.kind === 'focus') {
      const dirs = FS_DIRS[t.relDir] || [];
      const rows = [
        ...st.focusPins.map((p) => ({ kind: 'pin', relPath: p })),
        ...dirs.map((d) => ({ kind: 'dir', ...d })),
      ];
      const safe = Math.min(t.cursor, Math.max(0, rows.length - 1));
      const curFocus = getCurrentFocus();
      const defFocus = st.defaultFocusByBranch[getCurrentBranch()] || null;
      const pathDisplay = t.relDir ? `/${t.relDir}` : '/';
      out += `<div class="term-tui-line t-bold t-cyan">repos focus · frontend-web (${esc(getCurrentBranch())}) · ruta: ${esc(pathDisplay)}${curFocus ? ` · actual: ${esc(curFocus)}` : ''}</div>`;
      rows.forEach((r, idx) => {
        const sel = idx === safe;
        const tags = [r.relPath === curFocus ? 'actual' : '', r.relPath === defFocus ? 'inicial' : ''].filter(Boolean);
        const suffix = tags.length ? `  [${tags.join(' · ')}]` : '';
        if (r.kind === 'pin') {
          out += `<div class="term-tui-line clickable ${sel ? 't-bold t-cyan' : 't-yellow'}" data-row="${idx}">${sel ? '❯' : ' '} ★ ${esc(r.relPath)}${esc(suffix)}</div>`;
        } else {
          const isPinned = st.focusPins.includes(r.relPath);
          const cnt = r.childDirCount > 0 ? `(${r.childDirCount} sub)` : '(final)';
          out += `<div class="term-tui-line clickable ${sel ? 't-bold t-cyan' : ''}" data-row="${idx}">${sel ? '❯' : ' '} ${r.childDirCount > 0 ? '▸' : '·'} ${esc(pad(r.name + '/', 14))} ${cnt}${isPinned ? ' ★' : ''}${esc(suffix)}</div>`;
        }
      });
      out += divLine;
      if (t.status) out += `<div class="term-tui-line t-green">${esc(t.status)}</div>`;
      out += `<div class="term-tui-line t-dim">↑↓ · → entrar · ← subir · + anclar (.repos.json) · - inicial · enter enfocar · u unfocus · esc</div>`;
    } else if (t.kind === 'commit') {
      const br = getCurrentBranch();
      if (t.step === 'type') {
        out += `<div class="term-tui-line t-bold t-cyan">repos commit · frontend-web (${esc(br)}) · ${st.dirtyFiles.length} archivo(s) · ${st.ignoredChanged.length} omitido(s)</div>`;
        COMMIT_TYPES.forEach((ct, idx) => {
          const sel = idx === t.typeCursor;
          out += `<div class="term-tui-line clickable ${sel ? 't-bold t-cyan' : ''}" data-row="${idx}">${sel ? '❯' : ' '} ${esc(pad(ct.type, 10))} ${esc(ct.desc)}</div>`;
        });
        out += divLine;
        out += `<div class="term-tui-line t-dim">↑↓ mover · enter elegir tipo · esc cancelar</div>`;
      } else if (t.step === 'desc') {
        const prefix = `${t.selectedType}${st.rootConfig.commitSeparator}`;
        out += `<div class="term-tui-line t-bold t-cyan">repos commit · frontend-web (${esc(br)}) · ${st.dirtyFiles.length} archivo(s)</div>`;
        out += `<div class="term-tui-line t-yellow">ℹ Omitidos por ignoreFiles: ${esc(st.ignoredChanged.join(', '))}</div>`;
        out += `<div class="term-tui-line t-dim">Archivos: ${esc(st.dirtyFiles.map((f) => `${f.status} ${f.file}`).join(', '))}</div>`;
        out += divLine;
        out += `<div class="term-tui-line"><span class="t-bold t-cyan">Mensaje (${esc(prefix)}):</span> ${esc(t.desc)}<span class="term-cursor"></span></div>`;
        out += `<div class="term-tui-line t-dim">escribe descripción · enter continuar a preview · esc cancelar</div>`;
      } else {
        const finalMsg = `${t.selectedType}${st.rootConfig.commitSeparator}${t.desc.trim()}`;
        out += `<div class="term-tui-line t-bold t-cyan">Confirmar commit · frontend-web (${esc(br)})</div>`;
        out += `<div class="term-tui-line">  Mensaje: ${esc(finalMsg)}</div>`;
        out += `<div class="term-tui-line">  Archivos (${st.dirtyFiles.length}): ${esc(st.dirtyFiles.map((f) => `${f.status} ${f.file}`).join(', '))}</div>`;
        out += `<div class="term-tui-line t-yellow">  ℹ Omitidos por ignoreFiles: ${esc(st.ignoredChanged.join(', '))}</div>`;
        out += divLine;
        const c1 = t.confirmChoice === 'confirm' ? '<span class="t-bold t-green">❯ [Commit y push]</span>' : '<span class="t-dim">  [Commit y push]</span>';
        const c2 = t.confirmChoice === 'cancel' ? '<span class="t-bold t-cyan">❯ [Cancelar]</span>' : '<span class="t-dim">  [Cancelar]</span>';
        out += `<div class="term-tui-line"><span class="clickable" data-act="confirm-yes">${c1}</span>   <span class="clickable" data-act="confirm-no">${c2}</span></div>`;
        out += `<div class="term-tui-line t-dim">←→ elegir · enter confirmar · esc cancelar</div>`;
      }
    } else if (t.kind === 'to') {
      const br = getCurrentBranch();
      if (t.step === 'pick-branch') {
        const targets = [
          ...st.toPins.map((n) => ({ name: n, pinned: true, loc: 'origin' })),
          ...['develop', 'qa'].filter((n) => !st.toPins.includes(n)).map((n) => ({ name: n, pinned: false, loc: 'local+origin' })),
        ];
        out += `<div class="term-tui-line t-bold t-cyan">repos to · frontend-web (${esc(br)}) · Enviar cambios a rama destino</div>`;
        targets.forEach((c, idx) => {
          const sel = idx === t.branchCursor;
          const cls = sel ? 't-bold t-cyan' : c.pinned ? 't-yellow' : '';
          out += `<div class="term-tui-line clickable ${cls}" data-row="${idx}">${sel ? '❯' : ' '} ${c.pinned ? '★ ' : '  '}${esc(pad(c.name, 20))} ${c.loc}</div>`;
        });
        out += divLine;
        if (t.status) out += `<div class="term-tui-line t-green">${esc(t.status)}</div>`;
        out += `<div class="term-tui-line t-dim">↑↓ mover · enter elegir destino · + anclar (.repos.json) · esc cancelar</div>`;
      } else {
        const modes = [
          { id: 'merge', label: `Sumar "${br}" sobre "origin/${t.target}" [Recomendado · worktree temporal]` },
          { id: 'base', label: `Sincronizar "${t.target}" limpio desde origin/main` },
          { id: 'replace', label: `Reemplazar "origin/${t.target}" con "${br}"` },
        ];
        out += `<div class="term-tui-line t-bold t-cyan">repos to ${esc(t.target)} · frontend-web · desde: ${esc(br)}</div>`;
        modes.forEach((m, idx) => {
          const sel = idx === t.modeCursor;
          out += `<div class="term-tui-line clickable ${sel ? 't-bold t-cyan' : ''}" data-row="${idx}">${sel ? '❯' : ' '} ${esc(m.label)}</div>`;
        });
        out += divLine;
        out += `<div class="term-tui-line t-dim">↑↓ elegir modo · enter ejecutar · esc volver</div>`;
      }
    } else if (t.kind === 'pr-hub') {
      const br = getCurrentBranch();
      const curPr = getBranchPr(br);
      const items = [
        { id: 'review', label: 'Pedir review (asignar reviewer + assignee)', note: 'commands_up + mueve tarea a Review' },
        { id: 'inbox', label: `Bandeja de PRs asignados (inbox · ${getInboxPrs().length})`, note: 'Merge squash → Done, devolver o rechazar' },
        { id: 'returned', label: `PRs devueltos o cerrados (returned · ${getReturnedPrs().length})`, note: 'Ver comentario del revisor y retomar' },
        { id: 'create', label: 'Crear PR para la rama actual', note: curPr ? `Ya existe PR #${curPr.number}` : 'Crea PR en GitHub' },
        { id: 'view', label: 'Ver detalle del PR actual', note: curPr ? `#${curPr.number} [${curPr.draft ? 'DRAFT' : 'OPEN'}]` : 'Sin PR en esta rama' },
      ];
      out += `<div class="term-tui-line t-bold t-cyan">repos pr · frontend-web · rama: ${esc(br)}</div>`;
      items.forEach((it, idx) => {
        const sel = idx === t.cursor;
        out += `<div class="term-tui-line clickable ${sel ? 't-bold t-cyan' : ''}" data-row="${idx}">${sel ? '❯' : ' '} ${esc(pad(it.label, 42))} <span class="t-dim">${esc(it.note)}</span></div>`;
      });
      out += divLine;
      if (t.status) out += `<div class="term-tui-line t-yellow">${esc(t.status)}</div>`;
      out += `<div class="term-tui-line t-dim">↑↓ mover · enter abrir · q/esc salir</div>`;
    } else if (t.kind === 'pr-review') {
      const br = getCurrentBranch();
      const pr = getBranchPr(br);
      out += `<div class="term-tui-line t-bold t-cyan">repos pr review · frontend-web (${esc(br)})${pr ? ` · PR #${pr.number}` : ''}</div>`;
      st.collaborators.forEach((u, idx) => {
        const sel = idx === t.cursor;
        const note = [u.isMe ? '(tu)' : '', u.role].filter(Boolean).join(' · ');
        out += `<div class="term-tui-line clickable ${sel ? 't-bold t-cyan' : ''}" data-row="${idx}">${sel ? '❯' : ' '} @${esc(pad(u.login, 18))} <span class="t-dim">${esc(note)}</span></div>`;
      });
      out += divLine;
      if (t.status) out += `<div class="term-tui-line t-red">${esc(t.status)}</div>`;
      out += `<div class="term-tui-line t-dim">↑↓ elegir revisor · enter asignar (corre commands_up y mueve a Review) · esc</div>`;
    } else if (t.kind === 'pr-inbox') {
      const inbox = getInboxPrs();
      if (!t.selectedPr) {
        out += `<div class="term-tui-line t-bold t-cyan">repos pr inbox · frontend-web · @dev-lead · ${inbox.length} PR(s)</div>`;
        if (!inbox.length) {
          out += `<div class="term-tui-line t-green">  ✓ No tienes PRs abiertas pendientes de revisión.</div>`;
        } else {
          inbox.forEach((pr, idx) => {
            const sel = idx === Math.min(t.cursor, inbox.length - 1);
            out += `<div class="term-tui-line clickable ${sel ? 't-bold t-cyan' : ''}" data-row="${idx}">${sel ? '❯' : ' '} #${pr.number} ${esc(pr.title)}  <span class="t-dim">(${esc(pr.head)} → ${esc(pr.base)})</span></div>`;
          });
        }
        out += divLine;
        if (t.status) out += `<div class="term-tui-line t-green">${esc(t.status)}</div>`;
        out += `<div class="term-tui-line t-dim">↑↓ mover · enter ver acciones (merge → Done · devolver → To Do) · q/esc salir</div>`;
      } else {
        const pr = t.selectedPr;
        const acts = [
          `Integrar en "${pr.base}" (squash) → mueve tarea a Done y borra "${pr.head}"`,
          `Devolver PR a @${pr.author} → regresa a To Do con comentario`,
          'Rechazar y cerrar PR → regresa a Backlog (mantiene rama)',
        ];
        out += `<div class="term-tui-line t-bold t-cyan">#${pr.number} ${esc(pr.title)} · (${esc(pr.head)} → ${esc(pr.base)})</div>`;
        acts.forEach((a, idx) => {
          const sel = idx === t.actCursor;
          out += `<div class="term-tui-line clickable ${sel ? 't-bold t-cyan' : ''}" data-row="${idx}">${sel ? '❯' : ' '} ${esc(a)}</div>`;
        });
        out += divLine;
        out += `<div class="term-tui-line t-dim">↑↓ elegir acción · enter aplicar · esc volver</div>`;
      }
    } else if (t.kind === 'pr-returned') {
      const retList = getReturnedPrs();
      if (!t.selectedPr) {
        out += `<div class="term-tui-line t-bold t-yellow">repos pr returned · frontend-web · ${retList.length} PR(s) devueltos/cerrados</div>`;
        if (!retList.length) {
          out += `<div class="term-tui-line t-dim">  No tienes PRs devueltos ni cerrados. Prueba devolver uno desde "repos pr inbox".</div>`;
        } else {
          retList.forEach((pr, idx) => {
            const sel = idx === Math.min(t.cursor, retList.length - 1);
            const badge = pr.state === 'CLOSED' ? '[CERRADO]' : '[DEVUELTO]';
            out += `<div class="term-tui-line clickable ${sel ? 't-bold t-cyan' : ''}" data-row="${idx}">${sel ? '❯' : ' '} #${pr.number} ${badge} ${esc(pr.title)} <span class="t-yellow">"${esc(pr.reviewComment)}"</span></div>`;
          });
        }
        out += divLine;
        if (t.status) out += `<div class="term-tui-line t-green">${esc(t.status)}</div>`;
        out += `<div class="term-tui-line t-dim">↑↓ mover · enter ver comentario y retomar · q/esc salir</div>`;
      } else {
        const pr = t.selectedPr;
        out += `<div class="term-tui-line t-bold t-yellow">#${pr.number} [${pr.state === 'CLOSED' ? 'CERRADO' : 'DEVUELTO'}] ${esc(pr.head)} → ${esc(pr.base)}</div>`;
        out += `<div class="term-tui-line t-yellow">  @dev-lead: "${esc(pr.reviewComment || 'Se solicitan ajustes')}"</div>`;
        out += divLine;
        out += `<div class="term-tui-line clickable t-bold t-cyan" data-row="0">❯ Retomar PR (reabrir + checkout ${esc(pr.head)} + listo para corregir)</div>`;
        out += `<div class="term-tui-line t-dim">enter retomar · esc volver</div>`;
      }
    } else if (t.kind === 'doctor') {
      out += `<div class="term-tui-line t-bold ${st.doctorIssues.length ? 't-yellow' : 't-green'}">repos doctor · frontend-web (${esc(getCurrentBranch())}) · ${st.doctorIssues.length} problema(s)</div>`;
      if (!st.doctorIssues.length) {
        out += `<div class="term-tui-line t-green">✓ Sin conflictos, bloqueos ni errores detectados.</div>`;
      } else {
        const summary = st.doctorIssues.map((i) => `${i.severity === 'error' ? '✖' : '▲'} ${i.title}`).join(' | ');
        out += `<div class="term-tui-line t-yellow">${esc(summary)}</div>`;
      }
      out += divLine;
      const rows = [
        ...st.doctorIssues.map((i) => ({ id: i.id, label: i.label, note: i.note })),
        { id: '__rediag', label: '↻ Volver a diagnosticar', note: '' },
      ];
      rows.forEach((r, idx) => {
        const sel = idx === t.cursor;
        out += `<div class="term-tui-line clickable ${sel ? 't-bold t-cyan' : ''}" data-row="${idx}">${sel ? '❯' : ' '} ${esc(r.label)}${r.note ? ` <span class="t-dim">(${esc(r.note)})</span>` : ''}</div>`;
      });
      out += divLine;
      if (t.status) out += `<div class="term-tui-line t-green">${esc(t.status)}</div>`;
      out += `<div class="term-tui-line t-dim">↑↓ mover · enter aplicar solución · q/esc salir</div>`;
    } else if (t.kind === 'config') {
      if (t.level === 'repos') {
        const list = [
          { name: 'acme-workspace', isRoot: true, branch: 'main' },
          ...st.repos.map((r) => ({ name: r.name, isRoot: false, branch: r.branch })),
        ];
        const active = list[t.repoCursor] || list[0];
        const info = active.isRoot
          ? { title: `[root] ${active.name}`, file: 'repos.config.json', desc: 'Repositorio padre del workspace. Configura editor, focusGuard, ramas protegidas e ignoreFiles.', tip: 'Pulsa Enter para elegir rama.' }
          : { title: active.name, file: 'auto-repo.json · auto.json · .repos.json', desc: 'Sub-repositorio del workspace. Configura stack (Nx), gestor, hooks y pines por rama.', tip: 'Pulsa Enter para elegir rama.' };
        out += `<div class="term-tui-line t-bold t-cyan">repos config · Nivel 1/3 · Seleccionar repositorio</div>`;
        out += `<div class="term-split"><div>`;
        list.forEach((r, idx) => {
          const sel = idx === t.repoCursor;
          const badge = r.isRoot ? '[root] ' : '       ';
          const cls = sel ? 't-bold t-cyan' : r.isRoot ? 't-green' : '';
          out += `<div class="term-tui-line clickable ${cls}" data-row="${idx}">${sel ? '❯' : ' '} ${badge}${esc(pad(r.name, 18))} (${esc(r.branch)})</div>`;
        });
        out += `</div><div class="term-infobox"><div class="ib-title">${esc(info.title)}</div><div class="ib-file">${esc(info.file)}</div><div>${esc(info.desc)}</div><div class="ib-tip">${esc(info.tip)}</div></div></div>`;
        out += divLine;
        out += `<div class="term-tui-line t-dim">↑↓ mover · enter ver ramas · q/esc salir</div>`;
      } else if (t.level === 'branches') {
        const blist = t.selectedIsRoot ? ['main'] : ['feat/search-filter', 'develop', 'main'];
        const activeBr = blist[t.branchCursor] || blist[0];
        const isCurrent = activeBr === (t.selectedIsRoot ? 'main' : getCurrentBranch());
        const info = {
          title: `Rama: ${activeBr}`,
          file: isCurrent ? 'Modo: rama actual (directo)' : 'Modo: worktree temporal',
          desc: isCurrent
            ? 'Al guardar, commitea solo los archivos de configuración en esta rama.'
            : 'Al guardar, usa un worktree temporal para commitear y subir sin tocar tu WIP actual.',
          tip: 'Pulsa Enter para editar esta rama.',
        };
        out += `<div class="term-tui-line t-bold t-cyan">repos config · Nivel 2/3 · ${t.selectedIsRoot ? '[root] ' : ''}${esc(t.selectedRepoName)} · Ramas</div>`;
        out += `<div class="term-split"><div>`;
        blist.forEach((b, idx) => {
          const sel = idx === t.branchCursor;
          out += `<div class="term-tui-line clickable ${sel ? 't-bold t-cyan' : ''}" data-row="${idx}">${sel ? '❯' : ' '} ${esc(pad(b, 22))} ${idx === 0 ? '● actual' : 'worktree'}</div>`;
        });
        out += `</div><div class="term-infobox"><div class="ib-title">${esc(info.title)}</div><div class="ib-file">${esc(info.file)}</div><div>${esc(info.desc)}</div><div class="ib-tip">${esc(info.tip)}</div></div></div>`;
        out += divLine;
        out += `<div class="term-tui-line t-dim">↑↓ mover · enter configurar rama · esc volver a repos</div>`;
      } else {
        const rows = t.selectedIsRoot
          ? [
              { id: 'editor', label: 'editor', val: st.rootConfig.editor },
              { id: 'focusGuard', label: 'focusGuard', val: st.rootConfig.focusGuard },
              { id: 'commitSeparator', label: 'commit.separator', val: `"${st.rootConfig.commitSeparator}"` },
              { id: 'protectedBranches', label: 'protectedBranches', val: st.rootConfig.protectedBranches.join(', ') },
              { id: 'savePush', label: `✓ Guardar, commitear y subir a origin/${t.selectedBranch}`, val: '', accent: 't-green t-bold' },
            ]
          : [
              { id: 'stack', label: 'stack / framework', val: st.subConfig.stack === 'auto' ? `auto (detectado: ${st.subConfig.detectedStack})` : st.subConfig.stack },
              { id: 'autoRepo', label: 'auto-repo.json', val: st.subConfig.autoRepoManager },
              { id: 'commandsCommit', label: 'auto.json · commands_commit', val: st.subConfig.commandsCommit.join(', ') },
              { id: 'savePush', label: `✓ Guardar, commitear y subir a origin/${t.selectedBranch}`, val: '', accent: 't-green t-bold' },
            ];
        const activeRow = rows[t.editCursor] || rows[0];
        const info = CONFIG_INFO[activeRow.id] || { title: activeRow.label, file: 'config', desc: '', tip: '' };
        out += `<div class="term-tui-line t-bold ${t.dirty ? 't-yellow' : 't-cyan'}">repos config · Nivel 3/3 · ${t.selectedIsRoot ? '[root] ' : ''}${esc(t.selectedRepoName)} (${esc(t.selectedBranch)})${t.dirty ? ' · * sin guardar' : ''}</div>`;
        out += `<div class="term-split"><div>`;
        rows.forEach((r, idx) => {
          const sel = idx === t.editCursor;
          const txt = r.val ? `${pad(r.label, 22)} ${r.val}` : r.label;
          out += `<div class="term-tui-line clickable ${sel ? 't-bold t-cyan' : (r.accent || '')}" data-row="${idx}">${sel ? '❯' : ' '} ${esc(txt)}</div>`;
        });
        out += `</div><div class="term-infobox"><div class="ib-title">${esc(info.title)}</div><div class="ib-file">${esc(info.file)}</div><div>${esc(info.desc)}</div><div class="ib-tip">${esc(info.tip)}</div></div></div>`;
        out += divLine;
        if (t.status) out += `<div class="term-tui-line t-green">${esc(t.status)}</div>`;
        out += `<div class="term-tui-line t-dim">↑↓ mover · ←→/enter cambiar valor · s guardar+push · esc ramas · q salir</div>`;
      }
    }

    out += '</div>';
    termScreenEl.innerHTML = out;

    // Bind clickable TUI rows and tabs for effortless mouse exploration
    termScreenEl.querySelectorAll('[data-tabset]').forEach((el) => {
      el.addEventListener('click', () => {
        if (st.tui && st.tui.kind === 'dashboard') {
          st.tui.tab = el.dataset.tabset;
          renderAll();
        }
      });
    });
    termScreenEl.querySelectorAll('[data-act]').forEach((el) => {
      el.addEventListener('click', () => {
        if (!st.tui) return;
        st.tui.confirmChoice = el.dataset.act === 'confirm-yes' ? 'confirm' : 'cancel';
        handleTuiKey('Enter');
      });
    });
    termScreenEl.querySelectorAll('[data-row]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.dataset.row);
        if (!st.tui || Number.isNaN(idx)) return;
        if (st.tui.kind === 'dashboard') {
          if (st.tui.tab === 'view') {
            st.tui.viewCursor = idx;
            handleTuiKey(' ');
          } else if (st.tui.tab === 'download') {
            st.tui.dlCursor = idx;
            handleTuiKey(' ');
          } else {
            st.tui.actCursor = idx;
            handleTuiKey('Enter');
          }
        } else if (st.tui.kind === 'branch') {
          st.tui.cursor = idx;
          handleTuiKey('Enter');
        } else if (st.tui.kind === 'focus') {
          st.tui.cursor = idx;
          handleTuiKey('Enter');
        } else if (st.tui.kind === 'commit') {
          st.tui.typeCursor = idx;
          handleTuiKey('Enter');
        } else if (st.tui.kind === 'to') {
          if (st.tui.step === 'pick-branch') st.tui.branchCursor = idx;
          else st.tui.modeCursor = idx;
          handleTuiKey('Enter');
        } else if (st.tui.kind === 'pr-hub') {
          st.tui.cursor = idx;
          handleTuiKey('Enter');
        } else if (st.tui.kind === 'pr-review') {
          st.tui.cursor = idx;
          handleTuiKey('Enter');
        } else if (st.tui.kind === 'pr-inbox') {
          if (!st.tui.selectedPr) st.tui.cursor = idx;
          else st.tui.actCursor = idx;
          handleTuiKey('Enter');
        } else if (st.tui.kind === 'pr-returned') {
          if (!st.tui.selectedPr) st.tui.cursor = idx;
          handleTuiKey('Enter');
        } else if (st.tui.kind === 'doctor') {
          st.tui.cursor = idx;
          handleTuiKey('Enter');
        } else if (st.tui.kind === 'config') {
          if (st.tui.level === 'repos') st.tui.repoCursor = idx;
          else if (st.tui.level === 'branches') st.tui.branchCursor = idx;
          else st.tui.editCursor = idx;
          handleTuiKey('Enter');
        }
      });
    });
  }

  function renderAll() {
    renderIDE();
    renderBoard();
    renderTerminal();
  }

  // =========================================================================
  // 4. Shell Command Execution
  // =========================================================================
  function runShellCommand(raw) {
    const line = raw.trim();
    const promptHtml = `<span class="t-green">dev@acme</span>:<span class="t-cyan">${esc(getCwdDisplay())}</span>$ ${esc(line)}`;
    st.shellLines.push(promptHtml);
    if (!line) {
      renderAll();
      return;
    }
    st.cmdHistory.push(line);
    st.histIdx = st.cmdHistory.length;

    const parts = line.split(/\s+/);
    const cmd = parts[0];
    const hasJson = parts.includes('--json');

    if (cmd === 'clear') {
      st.shellLines = [];
      renderAll();
      return;
    }
    if (cmd === 'pwd') {
      st.shellLines.push(esc(getCwdDisplay()));
      renderAll();
      return;
    }
    if (cmd === 'cd') {
      const arg = parts[1] || '';
      if (arg === '-') {
        const targetSegs = [...(st.prevCwd || [])];
        setCwdSegments(targetSegs);
        st.shellLines.push(esc(getCwdDisplay()));
        renderAll();
        return;
      }
      const nextSegs = resolvePathSegments(arg);
      const node = lookupDirNode(nextSegs);
      if (node) {
        setCwdSegments(nextSegs);
      } else {
        // Check if target is actually a file inside its parent directory
        const parent = lookupDirNode(nextSegs.slice(0, -1));
        const leaf = nextSegs[nextSegs.length - 1];
        if (parent && parent.files && parent.files.includes(leaf)) {
          st.shellLines.push(`<span class="t-red">bash: cd: ${esc(arg)}: No es un directorio</span>`);
        } else {
          st.shellLines.push(`<span class="t-red">bash: cd: ${esc(arg)}: No existe el archivo o el directorio</span>`);
        }
      }
      renderAll();
      return;
    }
    if (cmd === 'ls') {
      const targetSegs = parts[1] && !parts[1].startsWith('-') ? resolvePathSegments(parts[1]) : st.cwd;
      const node = lookupDirNode(targetSegs);
      if (!node) {
        st.shellLines.push(`<span class="t-red">ls: no se puede acceder a '${esc(parts[1])}': No existe el archivo o el directorio</span>`);
      } else {
        const dirEntries = Object.keys(node.dirs || {}).sort().map((d) => `<span class="t-cyan">${esc(d)}/</span>`);
        const fileEntries = (node.files || []).map((f) => esc(f));
        st.shellLines.push([...dirEntries, ...fileEntries].join('  ') || '<span class="t-dim">(vacío)</span>');
      }
      renderAll();
      return;
    }
    if (cmd === 'git' && parts[1] === 'status') {
      st.shellLines.push(`En la rama <span class="t-cyan">${esc(getCurrentBranch())}</span>`);
      if (!st.dirtyFiles.length) st.shellLines.push('<span class="t-green">nada para hacer commit, el árbol de trabajo está limpio</span>');
      else st.dirtyFiles.forEach((f) => st.shellLines.push(`  <span class="t-yellow">${esc(f.status)} ${esc(f.file)}</span>`));
      renderAll();
      return;
    }
    if (cmd === 'help' || (cmd === 'repos' && (parts[1] === 'help' || parts[1] === '--help' || parts[1] === '-h'))) {
      st.shellLines.push(
        '<span class="t-bold t-cyan">repos v2.1.0</span> — Comandos disponibles en el simulador:\n' +
        '  <span class="t-cyan">repos</span>                        Panel multi-repositorio ([Vista] · [Descargar] · [Acciones])\n' +
        '  <span class="t-cyan">repos branch</span>                 Selector interactivo de ramas (cambiar / borrar / Ctrl+N crear)\n' +
        '  <span class="t-cyan">repos new branch [rama]</span>      Crea rama + PR draft (equivalente a repos branch new)\n' +
        '  <span class="t-cyan">repos delete branch [rama]</span>   Elimina rama en local y origin (equivalente a repos branch delete)\n' +
        '  <span class="t-cyan">repos focus / into / unfocus</span> Enfoque de carpetas por rama y anclados ★\n' +
        '  <span class="t-cyan">repos commit</span>                 Asistente de commit (PR a ready → In Process)\n' +
        '  <span class="t-cyan">repos to</span>                     Enviar cambios a rama destino (test/staging)\n' +
        '  <span class="t-cyan">repos pr</span>                     Hub interactivo de Pull Requests (repos new pr / create)\n' +
        '  <span class="t-cyan">repos review</span>                 Atajo de repos pr review (commands_up → Review)\n' +
        '  <span class="t-cyan">repos inbox</span>                  Atajo de repos pr inbox (merge → Done · devolver · cerrar)\n' +
        '  <span class="t-cyan">repos returned</span>               Atajo de repos pr returned (ver comentario y retomar)\n' +
        '  <span class="t-cyan">repos doctor / config</span>        Diagnóstico asistido y panel de configuración\n' +
        '  <span class="t-cyan">repos sync --all</span>             Actualización masiva de todas las ramas\n' +
        '  <span class="t-dim">Navegación: cd &lt;ruta&gt;, ls, pwd, t en Dashboard · --json: repos list --json</span>'
      );
      renderAll();
      return;
    }

    if (cmd !== 'repos') {
      st.shellLines.push(`<span class="t-red">Comando no reconocido en la demo: "${esc(cmd)}".</span> Prueba <span class="t-cyan">repos help</span>.`);
      renderAll();
      return;
    }

    // Normalize intuitive top-level shortcuts to their canonical handlers
    if (parts[1] === 'new') {
      if (parts[2] === 'branch' || parts[2] === 'br') {
        parts.splice(1, 2, 'branch', 'new');
      } else if (parts[2] === 'pr') {
        parts.splice(1, 2, 'pr', 'create');
      } else {
        st.shellLines.push('<span class="t-yellow">Uso:</span> <span class="t-cyan">repos new branch [rama]</span> o <span class="t-cyan">repos new pr</span>');
        renderAll();
        return;
      }
    } else if (parts[1] === 'delete' || parts[1] === 'del') {
      if (parts[2] === 'branch' || parts[2] === 'br') {
        parts.splice(1, 2, 'branch', 'delete');
      } else {
        st.shellLines.push('<span class="t-yellow">Uso:</span> <span class="t-cyan">repos delete branch [rama]</span>');
        renderAll();
        return;
      }
    } else if (parts[1] === 'review') {
      parts.splice(1, 1, 'pr', 'review');
    } else if (parts[1] === 'inbox' || parts[1] === 'check') {
      parts.splice(1, 1, 'pr', 'inbox');
    } else if (parts[1] === 'returned' || parts[1] === 'recheck') {
      parts.splice(1, 1, 'pr', 'returned');
    }

    const sub = parts[1];
    if (!sub) {
      openDashboardTui('view');
      return;
    }
    if (sub === '--version' || sub === '-v') {
      st.shellLines.push('2.1.0');
      renderAll();
      return;
    }
    if (sub === 'list' || sub === 'ls') {
      if (hasJson) {
        const payload = {
          ok: true,
          data: {
            mode: 'root',
            org: st.rootConfig.org,
            repos: st.repos.map((r) => ({
              name: r.name,
              visible: r.visible,
              branch: r.branch,
              branchCount: r.branchCount,
              pendingPush: r.pendingPush,
              pendingPull: r.pendingPull,
              focus: r.focus,
            })),
          },
        };
        st.shellLines.push(`<span class="t-green">${esc(JSON.stringify(payload, null, 2))}</span>`);
        renderAll();
      } else {
        openDashboardTui('view');
      }
      return;
    }
    if (sub === 'select') {
      openDashboardTui('download');
      return;
    }
    if (sub === 'open') {
      if (parts[2]) {
        if (!enterRepoDirectory(parts[2])) {
          st.shellLines.push(`<span class="t-red">Repo no encontrado: ${esc(parts[2])}</span>`);
          renderAll();
        }
      } else {
        st.shellLines.push(`<span class="t-green">✓ Abriendo ${esc(st.rootConfig.workspaceFile)} en la misma ventana con "${esc(st.rootConfig.editor)}"...</span>`);
        renderAll();
      }
      return;
    }
    if (sub === 'show' && parts[2]) {
      const repo = st.repos.find((r) => r.name === parts[2]);
      if (repo) {
        repo.visible = true;
        st.shellLines.push(`<span class="t-green">✓ Visible en workspace: ${esc(repo.name)}</span>`);
      } else {
        st.shellLines.push(`<span class="t-red">Repo no encontrado: ${esc(parts[2])}</span>`);
      }
      renderAll();
      return;
    }
    if (sub === 'hide' && parts[2]) {
      const repo = st.repos.find((r) => r.name === parts[2]);
      if (repo) {
        repo.visible = false;
        st.shellLines.push(`<span class="t-green">✓ Oculto en workspace: ${esc(repo.name)}</span>`);
      } else {
        st.shellLines.push(`<span class="t-red">Repo no encontrado: ${esc(parts[2])}</span>`);
      }
      renderAll();
      return;
    }
    if (sub === 'sync') {
      if (parts.includes('--all')) {
        if (hasJson && !parts.includes('--accept')) {
          st.shellLines.push(`<span class="t-red">${esc(JSON.stringify({ ok: false, error: { code: 'ACCEPT_REQUIRED', exitCode: 2 } }, null, 2))}</span>`);
          renderAll();
          return;
        }
        if (parts.includes('--accept')) {
          st.repos.forEach((r) => { r.pendingPull = 0; });
          st.branches.forEach((b) => { b.behind = 0; });
          st.shellLines.push(hasJson
            ? `<span class="t-green">${esc(JSON.stringify({ ok: true, data: { massSync: true, updatedBranches: 2 } }, null, 2))}</span>`
            : '<span class="t-green">✓ Sync masivo completado: api-gateway (main +2), frontend-web (develop +1).</span>');
          renderAll();
          return;
        }
        openMassSyncConfirmTui();
        return;
      }
      st.repos.forEach((r) => { r.pendingPull = 0; });
      st.shellLines.push('<span class="t-green">✓ Repos de trabajo sincronizados (fetch --prune + pull --ff-only).</span>');
      renderAll();
      return;
    }
    if (sub === 'branch' || sub === 'br') {
      if (parts[2] === 'new' && parts[3]) {
        const noPr = parts.includes('--no-pr');
        const tIdx = parts.indexOf('--title');
        const title = tIdx > 0 && parts[tIdx + 1] ? parts.slice(tIdx + 1).join(' ').split(' --')[0].replace(/^["']|["']$/g, '') : undefined;
        const res = performCreateBranch(parts[3], { noPr, title });
        if (!res.ok) {
          st.shellLines.push(`<span class="t-red">Error: ${esc(res.error)}</span>`);
        } else {
          st.shellLines.push(
            `<span class="t-green">✓ Rama "${esc(res.branch)}" creada desde "${esc(res.base)}" y publicada en origin.</span>` +
              (res.pr ? `\n<span class="t-green">✓ PR #${res.pr.number} borrador creado → ${esc(res.task.code)} movido a To Do.</span>` : '')
          );
        }
        renderAll();
        return;
      }
      if (parts[2] === 'new' && !parts[3]) {
        openBranchTui('create');
        return;
      }
      if (parts[2] === 'delete' || parts[2] === 'del') {
        const targetName = parts[3] && !parts[3].startsWith('-') ? parts[3] : '';
        if (!targetName) {
          openBranchTui('delete');
          return;
        }
        if (st.rootConfig.protectedBranches.includes(targetName)) {
          st.shellLines.push(`<span class="t-red">Error: "${esc(targetName)}" es una rama protegida y no se puede eliminar.</span>`);
        } else {
          const target = st.branches.find((b) => b.name === targetName);
          if (!target) {
            st.shellLines.push(`<span class="t-red">Rama no encontrada: ${esc(targetName)}</span>`);
          } else {
            st.branches = st.branches.filter((b) => b.name !== targetName);
            if (target.current && st.branches.length) {
              const fallback = st.branches.find((b) => b.name === 'main') || st.branches[0];
              if (fallback) fallback.current = true;
            }
            st.shellLines.push(`<span class="t-green">✓ Rama "${esc(targetName)}" eliminada (local + origin).</span>`);
          }
        }
        renderAll();
        return;
      }
      if (parts[2] === 'switch' && parts[3]) {
        const target = st.branches.find((b) => b.name === parts[3]);
        if (!target) {
          st.shellLines.push(`<span class="t-red">Rama no encontrada: ${esc(parts[3])}</span>`);
        } else {
          st.branches.forEach((b) => { b.current = b.name === target.name; });
          st.shellLines.push(`<span class="t-green">✓ Ahora en ${esc(target.name)}.</span>`);
        }
        renderAll();
        return;
      }
      if (parts[2] === 'list' && hasJson) {
        st.shellLines.push(`<span class="t-green">${esc(JSON.stringify({ ok: true, data: { repo: st.activeRepo, branches: st.branches } }, null, 2))}</span>`);
        renderAll();
        return;
      }
      openBranchTui('switch');
      return;
    }
    if (sub === 'focus') {
      if (parts.includes('--status')) {
        const payload = {
          repo: st.activeRepo,
          branch: getCurrentBranch(),
          focus: getCurrentFocus(),
          defaultFocus: st.defaultFocusByBranch[getCurrentBranch()] || null,
          pins: st.focusPins,
        };
        st.shellLines.push(
          hasJson
            ? `<span class="t-green">${esc(JSON.stringify({ ok: true, data: payload }, null, 2))}</span>`
            : `<span class="t-cyan">${esc(st.activeRepo)} (${esc(payload.branch)}):</span> ${esc(payload.focus || 'repo completo')}\nAnclados (.repos.json): ${esc(payload.pins.join(', '))}`
        );
        renderAll();
        return;
      }
      if (parts[2] && !parts[2].startsWith('-')) {
        const repo = st.activeRepo || 'frontend-web';
        const cleanFocus = parts[2].replace(/^\/+|\/+$/g, '');
        const candidateSegs = [repo, ...cleanFocus.split('/').filter(Boolean)];
        if (!lookupDirNode(candidateSegs)) {
          st.shellLines.push(`<span class="t-red">Error: No existe la carpeta "${esc(cleanFocus)}" en ${esc(repo)}.</span>`);
        } else {
          st.focusByBranch[getCurrentBranch()] = cleanFocus;
          setCwdSegments(candidateSegs);
          st.shellLines.push(`<span class="t-green">✓ Foco de ${esc(repo)} (${esc(getCurrentBranch())}): ${esc(repo)}/${esc(cleanFocus)}</span>`);
        }
        renderAll();
        return;
      }
      openFocusTui();
      return;
    }
    if (sub === 'into') {
      const repo = st.activeRepo || 'frontend-web';
      const def = st.defaultFocusByBranch[getCurrentBranch()];
      if (!def) {
        st.shellLines.push(`<span class="t-yellow">La rama "${esc(getCurrentBranch())}" no tiene foco inicial definido.</span>`);
      } else {
        st.focusByBranch[getCurrentBranch()] = def;
        setCwdSegments([repo, ...def.split('/').filter(Boolean)]);
        st.shellLines.push(`<span class="t-green">✓ Foco sincronizado con el inicial de "${esc(getCurrentBranch())}": ${esc(repo)}/${esc(def)}</span>`);
      }
      renderAll();
      return;
    }
    if (sub === 'unfocus') {
      const repo = st.activeRepo || 'frontend-web';
      st.focusByBranch[getCurrentBranch()] = null;
      setCwdSegments([repo]);
      st.shellLines.push(`<span class="t-green">✓ Foco eliminado en ${esc(repo)} (${esc(getCurrentBranch())}): repo completo.</span>`);
      renderAll();
      return;
    }
    if (sub === 'commit') {
      const mIdx = parts.indexOf('-m');
      if (mIdx > 0 && parts[mIdx + 1]) {
        const msg = line.slice(line.indexOf('-m') + 2).trim().replace(/^["']|["']$/g, '');
        const res = performCommit(msg);
        st.shellLines.push(
          `<span class="t-green">✓ ${res.count} archivo(s) subidos a ${esc(res.branch)} ("${esc(res.message)}").</span>` +
            (res.prReady ? `\n<span class="t-green">✓ PR #${res.pr.number} pasado a listo (ready)${res.movedToInProcess && res.task ? ` → ${esc(res.task.code)} movido a In Process.` : '.'}</span>` : '')
        );
        renderAll();
        return;
      }
      openCommitTui();
      return;
    }
    if (sub === 'to') {
      if (parts[2] && !parts[2].startsWith('-')) {
        st.shellLines.push(`<span class="t-green">✓ Cambios de "${esc(getCurrentBranch())}" sumados sobre origin/${esc(parts[2])} vía worktree temporal (a9f31c2).</span>`);
        renderAll();
        return;
      }
      openToTui();
      return;
    }
    if (sub === 'pr') {
      const prSub = parts[2];
      if (!prSub) {
        openPrHubTui();
        return;
      }
      if (prSub === 'review') {
        const rIdx = parts.indexOf('--reviewer');
        if (rIdx > 0 && parts[rIdx + 1]) {
          const rev = parts[rIdx + 1].replace(/^@/, '');
          const res = performRequestReview(rev);
          st.shellLines.push(
            res.ok
              ? `<span class="t-green">✓ commands_up ejecutado · PR #${res.pr.number} asignado a @${esc(rev)} → movido a Review.</span>`
              : `<span class="t-red">Error: ${esc(res.error)}</span>`
          );
          renderAll();
          return;
        }
        openPrReviewTui();
        return;
      }
      if (prSub === 'inbox' || prSub === 'check') {
        openPrInboxTui();
        return;
      }
      if (prSub === 'returned' || prSub === 'recheck') {
        const resIdx = parts.indexOf('--resume');
        if (resIdx > 0 && parts[resIdx + 1]) {
          const num = Number(parts[resIdx + 1]);
          const pr = getReturnedPrs().find((p) => p.number === num);
          if (!pr) {
            st.shellLines.push(`<span class="t-red">No se encontró PR devuelto #${esc(parts[resIdx + 1])}.</span>`);
          } else {
            performResumePr(pr);
            st.shellLines.push(`<span class="t-green">✓ PR #${pr.number} (${esc(pr.head)}) retomado y activo en To Do.</span>`);
          }
          renderAll();
          return;
        }
        openPrReturnedTui();
        return;
      }
      if (prSub === 'create') {
        const br = getCurrentBranch();
        if (getBranchPr(br)) {
          st.shellLines.push(`<span class="t-yellow">Ya existe un PR abierto para "${esc(br)}".</span>`);
        } else {
          const num = st.nextPrNumber++;
          const isDraft = parts.includes('--draft');
          const pr = { number: num, title: br, body: '', head: br, base: 'main', author: 'dev-lead', draft: isDraft, state: 'OPEN', reviewer: null, inInbox: false, returned: false, reviewComment: '' };
          st.prs.unshift(pr);
          const bObj = st.branches.find((b) => b.name === br);
          if (bObj) bObj.pr = isDraft ? `#${num}(draft)` : `#${num}`;
          linkOrCreateTaskForBranch(br, pr);
          st.shellLines.push(`<span class="t-green">✓ PR #${num} creado para "${esc(br)}".</span>`);
        }
        renderAll();
        return;
      }
      if (prSub === 'view') {
        const pr = getBranchPr(getCurrentBranch());
        if (!pr) st.shellLines.push(`<span class="t-yellow">No hay PR asociado a "${esc(getCurrentBranch())}".</span>`);
        else st.shellLines.push(`<span class="t-bold t-cyan">#${pr.number} ${esc(pr.title)}</span> [${pr.state}${pr.draft ? '/DRAFT' : ''}] (${esc(pr.head)} → ${esc(pr.base)})`);
        renderAll();
        return;
      }
      openPrHubTui();
      return;
    }
    if (sub === 'doctor') {
      if (hasJson) {
        st.shellLines.push(`<span class="t-green">${esc(JSON.stringify({ ok: true, data: { repoName: st.activeRepo, branch: getCurrentBranch(), issues: st.doctorIssues } }, null, 2))}</span>`);
        renderAll();
        return;
      }
      if (parts.includes('--fix')) {
        st.doctorIssues = [];
        st.shellLines.push('<span class="t-green">✓ Todas las soluciones headless aplicadas correctamente.</span>');
        renderAll();
        return;
      }
      openDoctorTui();
      return;
    }
    if (sub === 'config') {
      if (parts[2] === 'show' && hasJson) {
        st.shellLines.push(`<span class="t-green">${esc(JSON.stringify({ ok: true, data: st.rootConfig }, null, 2))}</span>`);
        renderAll();
        return;
      }
      openConfigTui();
      return;
    }

    st.shellLines.push(`<span class="t-yellow">Subcomando "${esc(sub)}" no simulado aquí.</span> Prueba <span class="t-cyan">repos help</span>.`);
    renderAll();
  }

  // =========================================================================
  // 5. Keyboard Handling for Both TUI and Shell Modes
  // =========================================================================
  function handleTuiKey(key) {
    const t = st.tui;
    if (!t) return;

    // --- Dashboard ---
    if (t.kind === 'dashboard') {
      if (t.overlay === 'log') {
        if (key === 'Enter' || key === 'Escape' || key === ' ' || key === 'q' || key === 'Q') {
          t.overlay = 'none';
          renderAll();
        }
        return;
      }
      if (t.overlay === 'mass-sync') {
        if (key === 'Escape' || key === 'q' || key === 'n') {
          t.overlay = 'none';
          renderAll();
          return;
        }
        if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Tab') {
          t.confirmChoice = t.confirmChoice === 'confirm' ? 'cancel' : 'confirm';
          renderAll();
          return;
        }
        if (key === 'y' || key === 's' || (key === 'Enter' && t.confirmChoice === 'confirm')) {
          st.repos.forEach((r) => { r.pendingPull = 0; });
          st.branches.forEach((b) => { b.behind = 0; });
          t.overlay = 'log';
          t.logTitle = 'Sync masivo terminado · 5 repo(s) · 2 rama(s) actualizadas';
          t.logLines = [
            '● api-gateway (2 ramas: +1 act, 0 omit)',
            '   ↑ main: actualizada (+2)',
            '● frontend-web (5 ramas: +1 act, 0 omit)',
            '   ↑ develop: actualizada (+1)',
            '● payments-service (2 ramas: al día)',
          ];
          renderAll();
          return;
        }
        if (key === 'Enter') {
          t.overlay = 'none';
          renderAll();
        }
        return;
      }

      if (key === 'Escape' || key === 'q' || key === 'Q') {
        exitTui('<span class="t-dim">Saliste del panel de repos. Escribe un comando o usa los botones superiores.</span>');
        return;
      }
      if (key === 'ArrowRight' || key === 'Tab') {
        t.tab = t.tab === 'view' ? 'download' : t.tab === 'download' ? 'actions' : 'view';
        t.status = '';
        renderAll();
        return;
      }
      if (key === 'ArrowLeft') {
        t.tab = t.tab === 'view' ? 'actions' : t.tab === 'actions' ? 'download' : 'view';
        t.status = '';
        renderAll();
        return;
      }
      if (t.tab === 'view') {
        if (key === 'ArrowUp') t.viewCursor = Math.max(0, t.viewCursor - 1);
        else if (key === 'ArrowDown') t.viewCursor = Math.min(st.repos.length - 1, t.viewCursor + 1);
        else if (key === ' ' || key === 'Enter') {
          const r = st.repos[t.viewCursor];
          if (r) {
            r.visible = !r.visible;
            t.status = `${r.name}: ${r.visible ? 'visible' : 'oculto'} en .code-workspace (observa el Explorer).`;
          }
        } else if (key === 't' || key === 'T') {
          const r = st.repos[t.viewCursor];
          if (r) {
            enterRepoDirectory(r.name);
            return;
          }
        } else if (key === 'Y') {
          t.overlay = 'mass-sync';
          t.confirmChoice = 'confirm';
        } else if (key === 'p') {
          openPrInboxTui();
          return;
        }
        renderAll();
        return;
      }
      if (t.tab === 'download') {
        const total = st.repos.length + st.catalogExtras.length;
        if (key === 'ArrowUp') t.dlCursor = Math.max(0, t.dlCursor - 1);
        else if (key === 'ArrowDown') t.dlCursor = Math.min(total - 1, t.dlCursor + 1);
        else if (key === ' ') {
          if (t.dlCursor >= st.repos.length) {
            const ex = st.catalogExtras[t.dlCursor - st.repos.length];
            ex.checked = !ex.checked;
          }
        } else if (key === 'Enter') {
          const toClone = st.catalogExtras.filter((e) => e.checked && !e.local);
          if (!toClone.length) {
            t.status = 'Marca un repo remoto con Espacio antes de pulsar Enter.';
          } else {
            toClone.forEach((e) => {
              st.repos.push({ name: e.name, visible: true, downloaded: true, branch: 'main', branchCount: 1, pendingPush: 0, pendingPull: 0, prs: 0, focus: null });
            });
            st.catalogExtras = st.catalogExtras.filter((e) => !e.checked);
            t.overlay = 'log';
            t.logTitle = `Selección aplicada · ${toClone.length} clonado(s)`;
            t.logLines = toClone.map((e) => `✓ Clonado acme-dev/${e.name} + auto-repo.json ejecutado`);
          }
        }
        renderAll();
        return;
      }
      if (t.tab === 'actions') {
        if (key === 'ArrowUp') t.actCursor = Math.max(0, t.actCursor - 1);
        else if (key === 'ArrowDown') t.actCursor = Math.min(5, t.actCursor + 1);
        else if (key === 'Enter') {
          if (t.actCursor === 0) {
            st.repos.forEach((r) => { r.pendingPull = 0; });
            t.overlay = 'log';
            t.logTitle = 'Sync terminado · 5 ok · 0 errores';
            t.logLines = st.repos.map((r) => `✓ ${pad(r.name, 20)} al día`);
          } else if (t.actCursor === 1) {
            t.overlay = 'mass-sync';
          } else if (t.actCursor === 2) {
            openBranchTui();
            return;
          } else if (t.actCursor === 3) {
            openFocusTui();
            return;
          } else if (t.actCursor === 4) {
            openConfigTui();
            return;
          } else {
            openDoctorTui();
            return;
          }
        }
        renderAll();
        return;
      }
    }

    // --- Branch Manager ---
    if (t.kind === 'branch') {
      if (t.mode === 'create') {
        const fieldOrder = ['name', 'title', 'body'];
        const propMap = { name: 'newName', title: 'newTitle', body: 'newBody' };
        if (key === 'Escape') {
          t.mode = 'switch';
          t.status = '';
          renderAll();
          return;
        }
        if (key === 'Tab' || key === 'ArrowDown') {
          const i = fieldOrder.indexOf(t.createField);
          t.createField = fieldOrder[(i + 1) % fieldOrder.length];
          t.status = '';
          renderAll();
          return;
        }
        if (key === 'ArrowUp') {
          const i = fieldOrder.indexOf(t.createField);
          t.createField = fieldOrder[(i - 1 + fieldOrder.length) % fieldOrder.length];
          t.status = '';
          renderAll();
          return;
        }
        if (key === 'Backspace') {
          const prop = propMap[t.createField];
          t[prop] = t[prop].slice(0, -1);
          t.status = '';
          renderAll();
          return;
        }
        if (key === 'Enter') {
          if (t.createField === 'name') {
            if (!t.newName.trim()) { t.status = 'Escribe un nombre de rama.'; renderAll(); return; }
            t.createField = 'title';
            renderAll();
            return;
          }
          if (t.createField === 'title') {
            t.createField = 'body';
            renderAll();
            return;
          }
          const res = performCreateBranch(t.newName, { title: t.newTitle, body: t.newBody });
          if (!res.ok) {
            t.status = res.error;
            t.createField = 'name';
            renderAll();
            return;
          }
          exitTui(
            `<span class="t-green">✓ Rama "${esc(res.branch)}" creada desde "${esc(res.base)}" y publicada en origin.</span>` +
              (res.pr ? `\n<span class="t-green">✓ PR #${res.pr.number} borrador creado → ${esc(res.task.code)} movido a To Do.</span>` : '')
          );
          return;
        }
        if (key.length === 1) {
          const prop = propMap[t.createField];
          if (t.createField === 'name' && key === ' ') return;
          t[prop] += key;
          t.status = '';
          renderAll();
        }
        return;
      }

      if (key === 'Ctrl+N') {
        t.mode = 'create';
        t.createField = 'name';
        t.status = '';
        if (st.branches.some((b) => b.name === t.newName)) {
          const nextNum = 105 + st.tasks.length;
          t.newName = `feat/DEV-${nextNum}`;
          t.newTitle = `feat/DEV-${nextNum}: Mejora incremental`;
        }
        renderAll();
        return;
      }

      const list = st.branches.filter((b) => {
        if (t.mode === 'delete' && st.rootConfig.protectedBranches.includes(b.name)) return false;
        return !t.filter || b.name.toLowerCase().includes(t.filter.toLowerCase());
      });
      if (key === 'Escape' || (key === 'q' && !t.filter)) {
        if (t.filter) { t.filter = ''; t.cursor = 0; renderAll(); return; }
        exitTui();
        return;
      }
      if (key === 'ArrowUp') t.cursor = Math.max(0, t.cursor - 1);
      else if (key === 'ArrowDown') t.cursor = Math.min(Math.max(0, list.length - 1), t.cursor + 1);
      else if (key === 'Tab') { t.mode = t.mode === 'switch' ? 'delete' : 'switch'; t.cursor = 0; }
      else if (key === 'Backspace') { t.filter = t.filter.slice(0, -1); t.cursor = 0; }
      else if (key === 'Enter') {
        const chosen = list[Math.min(t.cursor, list.length - 1)];
        if (!chosen) return;
        if (t.mode === 'delete') {
          st.branches = st.branches.filter((b) => b.name !== chosen.name);
          if (chosen.current && st.branches.length) st.branches[0].current = true;
          exitTui(`<span class="t-green">✓ Rama "${esc(chosen.name)}" eliminada en local y origin.</span>`);
          return;
        }
        st.branches.forEach((b) => { b.current = b.name === chosen.name; if (b.current) b.remoteOnly = false; });
        const focus = getCurrentFocus();
        exitTui(`<span class="t-green">✓ Ahora en ${esc(chosen.name)}${focus ? ` (focus: ${esc(focus)})` : ''}.</span>`);
        return;
      } else if (key.length === 1 && key > ' ') {
        t.filter += key;
        t.cursor = 0;
      }
      renderAll();
      return;
    }

    // --- Focus Explorer ---
    if (t.kind === 'focus') {
      const dirs = FS_DIRS[t.relDir] || [];
      const rows = [
        ...st.focusPins.map((p) => ({ kind: 'pin', relPath: p })),
        ...dirs.map((d) => ({ kind: 'dir', ...d })),
      ];
      const safe = Math.min(t.cursor, Math.max(0, rows.length - 1));
      const sel = rows[safe];

      if (key === 'Escape' || key === 'q' || key === 'Q') {
        exitTui();
        return;
      }
      if (key === 'ArrowUp') t.cursor = Math.max(0, t.cursor - 1);
      else if (key === 'ArrowDown') t.cursor = Math.min(Math.max(0, rows.length - 1), t.cursor + 1);
      else if (key === 'ArrowRight' && sel) {
        if (FS_DIRS[sel.relPath] && FS_DIRS[sel.relPath].length) {
          t.relDir = sel.relPath;
          t.cursor = st.focusPins.length;
          t.status = '';
        } else {
          t.status = `"${sel.relPath}" no tiene subdirectorios.`;
        }
      } else if (key === 'ArrowLeft') {
        if (!t.relDir) t.status = 'Ya estás en la raíz del repositorio.';
        else {
          const segs = t.relDir.split('/');
          segs.pop();
          t.relDir = segs.join('/');
          t.cursor = st.focusPins.length;
          t.status = '';
        }
      } else if ((key === '+' || key === '*') && sel) {
        const idx = st.focusPins.indexOf(sel.relPath);
        if (idx >= 0) {
          st.focusPins.splice(idx, 1);
          t.status = `Desanclado de .repos.json: ${sel.relPath}`;
        } else {
          st.focusPins.push(sel.relPath);
          t.status = `★ Anclado en .repos.json: ${sel.relPath}`;
        }
      } else if (key === '-' && sel) {
        const br = getCurrentBranch();
        st.defaultFocusByBranch[br] = sel.relPath;
        t.status = `✓ Foco inicial de "${br}" guardado en .repos/focus/${br.replace(/\//g, '__')}.json y subido.`;
      } else if (key === 'u' || key === 'U') {
        st.focusByBranch[getCurrentBranch()] = null;
        setCwdSegments(['frontend-web']);
        exitTui(`<span class="t-green">✓ Foco eliminado en frontend-web (${esc(getCurrentBranch())}): repo completo.</span>`);
        return;
      } else if (key === 'Enter' && sel) {
        st.focusByBranch[getCurrentBranch()] = sel.relPath;
        setCwdSegments(['frontend-web', ...sel.relPath.split('/').filter(Boolean)]);
        exitTui(`<span class="t-green">✓ Foco de frontend-web (${esc(getCurrentBranch())}): frontend-web/${esc(sel.relPath)}</span>`);
        return;
      }
      renderAll();
      return;
    }

    // --- Commit Flow ---
    if (t.kind === 'commit') {
      if (key === 'Escape') {
        exitTui('<span class="t-dim">Commit cancelado.</span>');
        return;
      }
      if (t.step === 'type') {
        if (key === 'ArrowUp') t.typeCursor = Math.max(0, t.typeCursor - 1);
        else if (key === 'ArrowDown') t.typeCursor = Math.min(COMMIT_TYPES.length - 1, t.typeCursor + 1);
        else if (key === 'Enter') {
          t.selectedType = COMMIT_TYPES[t.typeCursor].type;
          t.step = 'desc';
        }
      } else if (t.step === 'desc') {
        if (key === 'Backspace') t.desc = t.desc.slice(0, -1);
        else if (key === 'Enter' && t.desc.trim()) t.step = 'confirm';
        else if (key.length === 1) t.desc += key;
      } else if (t.step === 'confirm') {
        if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Tab') {
          t.confirmChoice = t.confirmChoice === 'confirm' ? 'cancel' : 'confirm';
        } else if (key === 'Enter') {
          if (t.confirmChoice === 'confirm') {
            const msg = `${t.selectedType}${st.rootConfig.commitSeparator}${t.desc.trim()}`;
            const res = performCommit(msg);
            exitTui(
              `<span class="t-green">✓ ${res.count} archivo(s) subidos a ${esc(res.branch)} ("${esc(res.message)}").</span>` +
                (res.prReady ? `\n<span class="t-green">✓ PR #${res.pr.number} pasado a listo (ready)${res.movedToInProcess && res.task ? ` → ${esc(res.task.code)} movido a In Process.` : '.'}</span>` : '') +
                `\n<span class="t-yellow">ℹ Omitidos por ignoreFiles: ${esc(st.ignoredChanged.join(', '))}</span>`
            );
            return;
          }
          exitTui('<span class="t-dim">Commit cancelado.</span>');
          return;
        }
      }
      renderAll();
      return;
    }

    // --- repos to ---
    if (t.kind === 'to') {
      const targets = [
        ...st.toPins.map((n) => ({ name: n, pinned: true })),
        ...['develop', 'qa'].filter((n) => !st.toPins.includes(n)).map((n) => ({ name: n, pinned: false })),
      ];
      if (key === 'Escape' || key === 'q') {
        if (t.step === 'pick-mode') { t.step = 'pick-branch'; renderAll(); return; }
        exitTui();
        return;
      }
      if (t.step === 'pick-branch') {
        if (key === 'ArrowUp') t.branchCursor = Math.max(0, t.branchCursor - 1);
        else if (key === 'ArrowDown') t.branchCursor = Math.min(targets.length - 1, t.branchCursor + 1);
        else if (key === '+' || key === '*') {
          const item = targets[t.branchCursor];
          if (item) {
            const i = st.toPins.indexOf(item.name);
            if (i >= 0) { st.toPins.splice(i, 1); t.status = `Desanclada de .repos.json: ${item.name}`; }
            else { st.toPins.push(item.name); t.status = `★ Anclada en .repos.json: ${item.name}`; }
          }
        } else if (key === 'Enter' && targets[t.branchCursor]) {
          t.target = targets[t.branchCursor].name;
          t.modeCursor = 0;
          t.step = 'pick-mode';
        }
      } else {
        if (key === 'ArrowUp') t.modeCursor = Math.max(0, t.modeCursor - 1);
        else if (key === 'ArrowDown') t.modeCursor = Math.min(2, t.modeCursor + 1);
        else if (key === 'Enter') {
          const br = getCurrentBranch();
          const msg = t.modeCursor === 0
            ? `✓ Cambios de "${br}" sumados sobre origin/${t.target} en worktree temporal (8c4e91a). Tu rama local quedó intacta.`
            : t.modeCursor === 1
              ? `✓ origin/${t.target} reseteada limpio desde origin/main (3a10bf2).`
              : `✓ origin/${t.target} reemplazada con "${br}" (8c4e91a).`;
          exitTui(`<span class="t-green">${esc(msg)}</span>`);
          return;
        }
      }
      renderAll();
      return;
    }

    // --- PR Hub ---
    if (t.kind === 'pr-hub') {
      if (key === 'Escape' || key === 'q' || key === 'Q') { exitTui(); return; }
      if (key === 'ArrowUp') t.cursor = Math.max(0, t.cursor - 1);
      else if (key === 'ArrowDown') t.cursor = Math.min(4, t.cursor + 1);
      else if (key === 'Enter') {
        if (t.cursor === 0) { openPrReviewTui(); return; }
        if (t.cursor === 1) { openPrInboxTui(); return; }
        if (t.cursor === 2) { openPrReturnedTui(); return; }
        if (t.cursor === 3) {
          const br = getCurrentBranch();
          if (getBranchPr(br)) {
            t.status = `Ya existe un PR abierto para "${br}".`;
          } else if (st.rootConfig.protectedBranches.includes(br)) {
            t.status = `Estás en "${br}". Crea primero una rama con "repos branch new".`;
          } else {
            const num = st.nextPrNumber++;
            const pr = { number: num, title: br, body: '', head: br, base: 'main', author: 'dev-lead', draft: false, state: 'OPEN', reviewer: null, inInbox: false, returned: false, reviewComment: '' };
            st.prs.unshift(pr);
            const bObj = st.branches.find((b) => b.name === br);
            if (bObj) bObj.pr = `#${num}`;
            linkOrCreateTaskForBranch(br, pr);
            exitTui(`<span class="t-green">✓ PR #${num} creado para "${esc(br)}".</span>`);
            return;
          }
        } else if (t.cursor === 4) {
          const br = getCurrentBranch();
          const pr = getBranchPr(br);
          if (!pr) t.status = `Sin PR asociado a "${br}".`;
          else exitTui(`<span class="t-bold t-cyan">#${pr.number} ${esc(pr.title)}</span> [${pr.state}${pr.draft ? '/DRAFT' : ''}] (${esc(pr.head)} → ${esc(pr.base)})`);
          if (pr) return;
        }
      }
      renderAll();
      return;
    }

    // --- PR Review ---
    if (t.kind === 'pr-review') {
      if (key === 'Escape' || key === 'q' || key === 'Q') { exitTui(); return; }
      if (key === 'ArrowUp') t.cursor = Math.max(0, t.cursor - 1);
      else if (key === 'ArrowDown') t.cursor = Math.min(st.collaborators.length - 1, t.cursor + 1);
      else if (key === 'Enter') {
        const rev = st.collaborators[t.cursor];
        if (!rev) return;
        const res = performRequestReview(rev.login);
        if (!res.ok) {
          t.status = res.error;
          renderAll();
          return;
        }
        exitTui(
          `<span class="t-green">✓ commands_up ejecutado (${esc(st.subConfig.commandsUp.join(', '))})</span>\n` +
            `<span class="t-green">✓ PR #${res.pr.number} asignado a @${esc(rev.login)} → tarea movida a Review y visible en inbox.</span>`
        );
        return;
      }
      renderAll();
      return;
    }

    // --- PR Inbox ---
    if (t.kind === 'pr-inbox') {
      const inbox = getInboxPrs();
      if (key === 'Escape' || key === 'q' || key === 'Q') {
        if (t.selectedPr) { t.selectedPr = null; t.actCursor = 0; renderAll(); return; }
        exitTui();
        return;
      }
      if (!t.selectedPr) {
        if (key === 'ArrowUp') t.cursor = Math.max(0, t.cursor - 1);
        else if (key === 'ArrowDown') t.cursor = Math.min(Math.max(0, inbox.length - 1), t.cursor + 1);
        else if (key === 'Enter' && inbox[t.cursor]) {
          t.selectedPr = inbox[t.cursor];
          t.actCursor = 0;
        }
      } else {
        if (key === 'ArrowUp') t.actCursor = Math.max(0, t.actCursor - 1);
        else if (key === 'ArrowDown') t.actCursor = Math.min(2, t.actCursor + 1);
        else if (key === 'Enter') {
          const pr = t.selectedPr;
          if (t.actCursor === 0) {
            performIntegratePr(pr);
            t.status = `✓ PR #${pr.number} integrado en "${pr.base}" (squash) → tarea en Done y rama "${pr.head}" eliminada.`;
          } else if (t.actCursor === 1) {
            performReturnPr(pr);
            t.status = `✓ PR #${pr.number} devuelto a @${pr.author} → regresó a To Do con comentario.`;
          } else {
            performRejectPr(pr);
            t.status = `✓ PR #${pr.number} rechazado y cerrado → regresó a Backlog.`;
          }
          t.selectedPr = null;
          t.cursor = Math.min(t.cursor, Math.max(0, getInboxPrs().length - 1));
        }
      }
      renderAll();
      return;
    }

    // --- PR Returned ---
    if (t.kind === 'pr-returned') {
      const retList = getReturnedPrs();
      if (key === 'Escape' || key === 'q' || key === 'Q') {
        if (t.selectedPr) { t.selectedPr = null; renderAll(); return; }
        exitTui();
        return;
      }
      if (!t.selectedPr) {
        if (key === 'ArrowUp') t.cursor = Math.max(0, t.cursor - 1);
        else if (key === 'ArrowDown') t.cursor = Math.min(Math.max(0, retList.length - 1), t.cursor + 1);
        else if (key === 'Enter' && retList[t.cursor]) {
          t.selectedPr = retList[t.cursor];
        }
      } else {
        if (key === 'Enter') {
          const pr = t.selectedPr;
          performResumePr(pr);
          exitTui(
            `<span class="t-green">✓ PR #${pr.number} (${esc(pr.head)}) retomado: rama activa y lista para corregir + pedir review.</span>`
          );
          return;
        }
      }
      renderAll();
      return;
    }

    // --- Doctor ---
    if (t.kind === 'doctor') {
      const total = st.doctorIssues.length + 1;
      if (key === 'Escape' || key === 'q') { exitTui(); return; }
      if (key === 'ArrowUp') t.cursor = Math.max(0, t.cursor - 1);
      else if (key === 'ArrowDown') t.cursor = Math.min(total - 1, t.cursor + 1);
      else if (key === 'Enter') {
        if (t.cursor >= st.doctorIssues.length) {
          t.status = 'Diagnóstico actualizado.';
        } else {
          const iss = st.doctorIssues.splice(t.cursor, 1)[0];
          t.cursor = Math.min(t.cursor, st.doctorIssues.length);
          t.status = iss.code === 'SENSITIVE_FILES'
            ? '✓ .env agregado a .gitignore y removido del índice.'
            : '✓ Rebase + push completados correctamente.';
        }
      }
      renderAll();
      return;
    }

    // --- Config Panel (3 levels + InfoSideBox) ---
    if (t.kind === 'config') {
      if (key === 'q' || key === 'Q') { exitTui(); return; }
      if (t.level === 'repos') {
        const count = 1 + st.repos.length;
        if (key === 'Escape') { exitTui(); return; }
        if (key === 'ArrowUp') t.repoCursor = Math.max(0, t.repoCursor - 1);
        else if (key === 'ArrowDown') t.repoCursor = Math.min(count - 1, t.repoCursor + 1);
        else if (key === 'Enter') {
          t.selectedIsRoot = t.repoCursor === 0;
          t.selectedRepoName = t.selectedIsRoot ? 'acme-workspace' : st.repos[t.repoCursor - 1].name;
          t.branchCursor = 0;
          t.level = 'branches';
        }
      } else if (t.level === 'branches') {
        const blist = t.selectedIsRoot ? ['main'] : ['feat/search-filter', 'develop', 'main'];
        if (key === 'Escape') { t.level = 'repos'; renderAll(); return; }
        if (key === 'ArrowUp') t.branchCursor = Math.max(0, t.branchCursor - 1);
        else if (key === 'ArrowDown') t.branchCursor = Math.min(blist.length - 1, t.branchCursor + 1);
        else if (key === 'Enter') {
          t.selectedBranch = blist[t.branchCursor];
          t.editCursor = 0;
          t.dirty = false;
          t.status = '';
          t.level = 'edit';
        }
      } else {
        const maxIdx = t.selectedIsRoot ? 4 : 3;
        if (key === 'Escape') { t.level = 'branches'; renderAll(); return; }
        if (key === 'ArrowUp') t.editCursor = Math.max(0, t.editCursor - 1);
        else if (key === 'ArrowDown') t.editCursor = Math.min(maxIdx, t.editCursor + 1);
        else if (key === 's' || key === 'S' || (key === 'Enter' && t.editCursor === maxIdx)) {
          t.dirty = false;
          t.status = `✓ Guardado, commiteado y subido a origin/${t.selectedBranch} (d48f21e)`;
        } else if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Enter') {
          const dir = key === 'ArrowLeft' ? -1 : 1;
          if (t.selectedIsRoot) {
            if (t.editCursor === 0) {
              const eds = ['code', 'cursor', 'windsurf', 'antigravity'];
              st.rootConfig.editor = eds[(eds.indexOf(st.rootConfig.editor) + dir + eds.length) % eds.length];
              t.dirty = true;
            } else if (t.editCursor === 1) {
              const fg = ['off', 'warn', 'block'];
              st.rootConfig.focusGuard = fg[(fg.indexOf(st.rootConfig.focusGuard) + dir + fg.length) % fg.length];
              t.dirty = true;
            } else if (t.editCursor === 2) {
              st.rootConfig.commitSeparator = st.rootConfig.commitSeparator === '/' ? ': ' : '/';
              t.dirty = true;
            }
          } else {
            if (t.editCursor === 0) {
              const stacks = ['auto', 'nx', 'none'];
              st.subConfig.stack = stacks[(stacks.indexOf(st.subConfig.stack) + dir + stacks.length) % stacks.length];
              t.dirty = true;
            } else if (t.editCursor === 1) {
              const mgrs = ['pnpm', 'npm', 'bun', 'yarn'];
              st.subConfig.autoRepoManager = mgrs[(mgrs.indexOf(st.subConfig.autoRepoManager) + dir + mgrs.length) % mgrs.length];
              t.dirty = true;
            }
          }
        }
      }
      renderAll();
    }
  }

  function handleKeyInput(key) {
    if (st.tui) {
      handleTuiKey(key);
      return;
    }
    if (key === 'Enter') {
      const cmd = st.inputBuf;
      st.inputBuf = '';
      runShellCommand(cmd);
      return;
    }
    if (key === 'Backspace') {
      st.inputBuf = st.inputBuf.slice(0, -1);
      renderTerminal();
      return;
    }
    if (key === 'ArrowUp') {
      if (st.cmdHistory.length) {
        st.histIdx = Math.max(0, st.histIdx - 1);
        st.inputBuf = st.cmdHistory[st.histIdx] || '';
        renderTerminal();
      }
      return;
    }
    if (key === 'ArrowDown') {
      if (st.cmdHistory.length) {
        st.histIdx = Math.min(st.cmdHistory.length, st.histIdx + 1);
        st.inputBuf = st.cmdHistory[st.histIdx] || '';
        renderTerminal();
      }
      return;
    }
    if (key === 'Tab') {
      if (st.inputBuf.startsWith('cd ') || st.inputBuf.startsWith('ls ')) {
        const prefixCmd = st.inputBuf.slice(0, 3);
        const partial = st.inputBuf.slice(3);
        const slashIdx = partial.lastIndexOf('/');
        const basePath = slashIdx >= 0 ? partial.slice(0, slashIdx) : '';
        const leafPrefix = slashIdx >= 0 ? partial.slice(slashIdx + 1) : partial;
        const dirNode = lookupDirNode(basePath ? resolvePathSegments(basePath) : st.cwd);
        if (dirNode && dirNode.dirs) {
          const matchDir = Object.keys(dirNode.dirs).sort().find((d) => d.startsWith(leafPrefix));
          if (matchDir) {
            st.inputBuf = `${prefixCmd}${basePath ? basePath + '/' : ''}${matchDir}/`;
            renderTerminal();
          }
        }
        return;
      }
      const suggestions = ['repos ', 'repos new branch feat/DEV-104', 'repos delete branch ', 'repos new pr', 'repos branch', 'repos focus', 'repos commit', 'repos to', 'repos review', 'repos inbox', 'repos returned', 'repos pr', 'repos doctor', 'repos config', 'repos sync --all', 'repos list --json', 'repos open '];
      const match = suggestions.find((s) => s.startsWith(st.inputBuf) && s !== st.inputBuf);
      if (match) {
        st.inputBuf = match;
        renderTerminal();
      }
      return;
    }
    if (key.length === 1) {
      st.inputBuf += key;
      renderTerminal();
    }
  }

  termScreenEl.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) {
      if (e.ctrlKey && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        if (st.tui) exitTui('^C');
        else { st.inputBuf = ''; renderTerminal(); }
      } else if (e.ctrlKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        handleKeyInput('Ctrl+N');
      }
      return;
    }
    const navKeys = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Tab', 'Escape', 'Backspace', ' '];
    if (navKeys.includes(e.key) || e.key.length === 1) {
      e.preventDefault();
      handleKeyInput(e.key);
    }
  });

  termScreenEl.addEventListener('focus', () => {
    termFocusHintEl.textContent = 'Terminal activa · usa las flechas o escribe';
  });

  termScreenEl.addEventListener('blur', () => {
    termFocusHintEl.textContent = 'Haz clic aquí y usa el teclado';
  });

  // Quick-launch demo chips
  document.querySelectorAll('#demo-chips .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      st.tui = null;
      st.inputBuf = '';
      runShellCommand(chip.dataset.run);
      termScreenEl.focus();
    });
  });

  // On-screen keypad buttons
  document.querySelectorAll('#term-keypad .keycap').forEach((btn) => {
    btn.addEventListener('click', () => {
      handleKeyInput(btn.dataset.key);
      termScreenEl.focus();
    });
  });

  // Reset button
  document.getElementById('sim-reset-btn').addEventListener('click', () => {
    st = createInitialState();
    openDashboardTui('view');
    termScreenEl.focus();
  });

  // Boot directly into the interactive `repos` dashboard TUI so the demo is alive immediately
  openDashboardTui('view');
})();
