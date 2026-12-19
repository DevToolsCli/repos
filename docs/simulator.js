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

  if (pivotTabs.length) {
    const ua = navigator.userAgent || '';
    const defaultOsTab = /Windows/i.test(ua) ? 'windows' : 'linux';
    if (document.getElementById(`panel-${defaultOsTab}`)) {
      activateInstallTab(defaultOsTab);
    }
  }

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
        linear: { teamKey: 'DEV', teamName: 'Acme Core', projectName: 'Checkout & Pagos' },
      },
      linear: {
        authenticated: true,
        userName: 'dev-lead',
        teamKey: 'DEV',
        teamName: 'Acme Core',
        projectName: 'Checkout & Pagos',
        backlog: [
          { id: 'DEV-104', title: 'Filtro por estado en pagos', priority: 'Alta' },
          { id: 'DEV-108', title: 'Retry idempotente en webhooks Stripe', priority: 'Media' },
          { id: 'DEV-112', title: 'Exportar CSV de conciliación diaria', priority: 'Baja' },
        ],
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
      staleBranches: [
        { repoName: 'frontend-web', branch: 'feat/old-checkout', kind: 'pr-merged', prNumber: 31, when: 'hace 3 días', checked: true },
        { repoName: 'frontend-web', branch: 'fix/legacy-header', kind: 'pr-closed', prNumber: 28, when: 'hace 5 días', checked: true },
        { repoName: 'frontend-web', branch: 'wip/experiment-local', kind: 'no-pr', prNumber: null, when: 'hace 1 semana', checked: false },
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
        '<span class="t-dim">Simulador interactivo de repos v2.3.0 · Escribe un comando o usa los botones superiores.</span>',
      ],
      inputBuf: '',
      cmdHistory: [],
      histIdx: -1,
      tui: null, // null = shell prompt mode; object = active Ink TUI view
      ext: {
        sidebarView: 'explorer', // 'explorer' | 'circuit' | 'kanban' | 'review'
        circuitFilter: 'all', // 'all' | 'new' | 'infra' | 'pr'
        circuitDrawer: null, // null | 'actions' | 'filter'
        compareMode: 'guide', // 'guide' | 'split'
        onlyBranch: false,
        selectedPrNumber: 42,
        fileIdx: 0,
        cursorLine: 4,
        viewed: [],
        pending: [],
        toast: '',
        newPrModal: null, // null | { repo, base, branch, title }
        linearModal: false,
        linearSearch: '',
        kittenBusy: null, // null | { label }
      },
    };
  }

  let st = createInitialState();

  // DOM references
  const explorerEl = document.getElementById('ide-explorer-tree');
  const circuitPanelEl = document.getElementById('ide-circuit-panel');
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
          `  <span class="tok-key">"commit"</span>: { <span class="tok-key">"separator"</span>: <span class="tok-str">"${esc(st.rootConfig.commitSeparator)}"</span> }${st.rootConfig.linear ? ',' : ''}`,
          ...(st.rootConfig.linear
            ? [`  <span class="tok-key">"linear"</span>: { <span class="tok-key">"teamKey"</span>: <span class="tok-str">"${esc(st.rootConfig.linear.teamKey)}"</span>, <span class="tok-key">"projectName"</span>: <span class="tok-str">"${esc(st.rootConfig.linear.projectName)}"</span> }`]
            : []),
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

    // Update Activity Bar active state & sidebar layout according to selected VS Code DX section
    const sidebarTitleEl = document.getElementById('sidebar-title-label');
    const sbView = st.ext.sidebarView || 'explorer';
    const actHighlight = sbView === 'review' ? 'kanban' : sbView;
    document.querySelectorAll('[data-act-view]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.actView === actHighlight);
    });
    if (sidebarTitleEl) {
      sidebarTitleEl.textContent =
        sbView === 'circuit' ? 'REPOS DX · CIRCUITO' :
        sbView === 'kanban' ? 'REPOS DX · PULL REQUESTS' :
        sbView === 'review' ? `REPOS DX · PR #${st.ext.selectedPrNumber}` : 'EXPLORER';
    }
    if (explorerEl) {
      explorerEl.style.display = sbView === 'explorer' ? '' : 'none';
    }
    if (circuitPanelEl) {
      circuitPanelEl.style.display = sbView === 'explorer' ? 'none' : 'flex';
      circuitPanelEl.classList.toggle('full-sidebar', sbView !== 'explorer');
    }
    if (sbView !== 'explorer') {
      renderVsCodeCircuitPanel();
    }

    // Editor tabs (normal code files + SINGLE central VS Code DX tab)
    const tabOrder = ['SearchBar.tsx', 'repos.config.json', '.repos.json', 'auto.json'];
    const isDxOpen = st.activeFile === '__ext_board__' || st.activeFile === '__ext_explorer__';
    const extTabs = [
      {
        id: st.activeFile === '__ext_explorer__' ? '__ext_explorer__' : '__ext_board__',
        label: st.activeFile === '__ext_explorer__'
          ? `⇄ Repos DX · PR #${st.ext.selectedPrNumber}`
          : '⚡ Repos DX · Pull Requests',
      },
    ];
    tabsEl.innerHTML =
      tabOrder
        .map((name) => {
          const f = files[name];
          return `<button class="editor-tab ${st.activeFile === name ? 'active' : ''}" data-tabfile="${esc(name)}">${esc(name)}${f.dirty ? '<span class="tab-dirty" title="Modificado"></span>' : ''}</button>`;
        })
        .join('') +
      extTabs
        .map(
          (et) =>
            `<button class="editor-tab ${isDxOpen ? 'active' : ''}" data-tabfile="${et.id}" title="Pestaña central única de Repos DX">${esc(et.label)}</button>`
        )
        .join('');

    tabsEl.querySelectorAll('[data-tabfile]').forEach((el) => {
      el.addEventListener('click', () => {
        st.activeFile = el.dataset.tabfile;
        renderIDE();
      });
    });

    if (st.activeFile === '__ext_board__') {
      activeFileTitleEl.textContent = 'Repos · Tablero de PRs';
      breadcrumbEl.textContent = 'Extensión VS Code › Tablero Kanban de Pull Requests (multi-workspace)';
      renderVsCodePrBoardView();
    } else if (st.activeFile === '__ext_explorer__') {
      activeFileTitleEl.textContent = `PR #${st.ext.selectedPrNumber} · Explorador Inteligente`;
      breadcrumbEl.textContent = `Extensión VS Code › PR #${st.ext.selectedPrNumber} › Asistente de cambios y ventanas fantasma`;
      renderVsCodePrExplorerView();
    } else {
      const curFile = files[st.activeFile] || files['SearchBar.tsx'];
      activeFileTitleEl.textContent = st.activeFile;
      breadcrumbEl.textContent = curFile.path;
      codeViewEl.innerHTML = curFile.lines
        .map((ln, idx) => `<div class="code-line"><span class="code-ln">${idx + 1}</span><span>${ln || ' '}</span></div>`)
        .join('');
    }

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

  // ---------- Simulated VS Code Extension (Panels 1, 2 & 3) ----------
  const EXT_CIRCUIT_COMMITS = [
    { sha: '9f4a21c', lane: 1, color: '#3fb950', head: true, subj: 'feat/agrega debounce en SearchBar', tag: '+2 nuevos', kind: 'new', pr: 42 },
    { sha: '6b1e08d', lane: 1, color: '#3fb950', head: false, subj: 'chore/Dockerfile multi-stage', tag: '⚙ infra', kind: 'infra', pr: 42 },
    { sha: '3d91c4a', lane: 0, color: '#479ef5', head: false, subj: 'Merge PR #39 · checkout totals', tag: '~3 mod', kind: 'mixed', pr: 39 },
    { sha: '1c80b2e', lane: 2, color: '#a371f7', head: false, subj: 'fix/retry webhook backoff', tag: '+1 nuevo', kind: 'new', pr: 41 },
    { sha: '0a72f11', lane: 0, color: '#479ef5', head: false, subj: 'chore/init workspace config', tag: '⚙ infra', kind: 'infra', pr: null },
  ];

  const EXT_SMART_FILES = [
    {
      path: 'packages/catalog/SearchBar.tsx',
      name: 'SearchBar.tsx',
      kind: 'ghost',
      badge: '<50% FANTASMA',
      badgeCls: 'c-tag-pr',
      add: 4,
      del: 2,
      kindLabel: 'Modificación puntual (18% cambiado · asistente fantasma)',
      infra: null,
      brokenRefs: [],
      sections: [],
      lines: [
        'import React, { useState } from "react";',
        'import { useDebounce } from "./useDebounce";',
        '',
        'export function SearchBar({ onSearch }: Props) {',
        '  const [q, setQ] = useState("");',
        '  const debounced = useDebounce(q, 250);',
        '  const safeQuery = debounced.trim();',
        '  return (',
        '    <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />',
        '  );',
        '}',
      ],
      hunks: [
        {
          anchor: 6,
          changedLines: [6, 7],
          summary: 'Reemplaza búsqueda directa por useDebounce(250ms) en SearchBar',
          before: '  const safeQuery = q;\n  onSearch(safeQuery);',
          after: '  const debounced = useDebounce(q, 250);\n  const safeQuery = debounced.trim();',
          comments: [
            { tag: '✓ Claro', text: 'En SearchBar.tsx:6: buen uso de debounce y trim para evitar consultas vacías.' },
            { tag: '⚠ Caso borde', text: 'En SearchBar.tsx:6: confirmar que al limpiar el input se dispare onSearch("").' },
            { tag: '💡 Refactor', text: 'En SearchBar.tsx:6: extraer 250 a una constante SEARCH_DEBOUNCE_MS.' },
          ],
        },
        {
          anchor: 9,
          changedLines: [9],
          summary: 'Agrega atributo de accesibilidad aria-label en <input>',
          before: '    <input value={q} onChange={(e) => setQ(e.target.value)} />',
          after: '    <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />',
          comments: [
            { tag: '✓ Bien', text: 'En SearchBar.tsx:9: mejora clara de accesibilidad.' },
            { tag: '❓ Motivo', text: 'En SearchBar.tsx:9: ¿debería venir este texto desde i18n?' },
          ],
        },
      ],
    },
    {
      path: 'Dockerfile',
      name: 'Dockerfile',
      kind: 'added',
      badge: 'NUEVO · ⚙ INFRA',
      badgeCls: 'c-tag-infra',
      add: 7,
      del: 0,
      kindLabel: 'Nuevo archivo · Infraestructura (Contenedores / Docker)',
      infra: 'Contenedores / Docker — Imagen multi-stage de producción',
      brokenRefs: [],
      sections: [],
      lines: [
        'FROM oven/bun:1.2-alpine AS builder',
        'WORKDIR /app',
        'COPY package.json bun.lock ./',
        'RUN bun install --frozen-lockfile',
        'COPY . .',
        'RUN bun run build',
        'CMD ["./dist/server"]',
      ],
      hunks: [],
      fileComments: [
        { tag: '⚙ Revisar infra', text: 'Nuevo archivo de infraestructura Dockerfile: validar tamaño de imagen y usuario non-root en CI.' },
        { tag: '✓ Aprobado', text: 'Dockerfile limpio usando --frozen-lockfile.' },
      ],
    },
    {
      path: 'packages/catalog/legacyFilter.ts',
      name: 'legacyFilter.ts',
      kind: 'deleted',
      badge: 'ELIMINADO',
      badgeCls: 'ext-ci-fail',
      add: 0,
      del: 4,
      kindLabel: 'Archivo eliminado (-4 líneas)',
      infra: null,
      brokenRefs: ['packages/catalog/CatalogPage.tsx:12 — import { legacyFilter } from "./legacyFilter"'],
      sections: [],
      lines: [
        'export function legacyFilter(items: string[], q: string) {',
        '  return items.filter((i) => i.includes(q));',
        '}',
      ],
      hunks: [],
      fileComments: [
        { tag: '⚠ Referencias', text: 'Se eliminó legacyFilter.ts pero CatalogPage.tsx:12 todavía parece importarlo.' },
        { tag: '✓ Limpieza OK', text: 'Eliminación verificada.' },
      ],
    },
    {
      path: 'packages/catalog/useCatalogQuery.ts',
      name: 'useCatalogQuery.ts',
      kind: 'rewrite',
      badge: '>90% REESCRITO',
      badgeCls: 'c-tag-pr',
      add: 10,
      del: 10,
      kindLabel: 'Reescritura mayoritaria (94% cambiado · vista parte por parte)',
      infra: null,
      brokenRefs: [],
      sections: [
        { title: 'Cabecera e imports', line: 1 },
        { title: 'function fetchCatalog', line: 3 },
        { title: 'function useCatalogQuery', line: 7 },
      ],
      lines: [
        'import { useEffect, useState } from "react";',
        '',
        'export async function fetchCatalog(q: string) {',
        '  const res = await fetch(`/api/catalog?q=${encodeURIComponent(q)}`);',
        '  return res.json();',
        '}',
        'export function useCatalogQuery(q: string) {',
        '  const [items, setItems] = useState([]);',
        '  useEffect(() => { fetchCatalog(q).then(setItems); }, [q]);',
        '  return items;',
        '}',
      ],
      hunks: [],
      fileComments: [
        { tag: '⚠ Compatibilidad', text: 'useCatalogQuery.ts fue reescrito en 94%: validar cancelación con AbortController.' },
        { tag: '✓ Reescritura clara', text: 'Separación limpia entre fetchCatalog y el hook.' },
      ],
    },
  ];

  function getLinearBacklogMatches(query) {
    if (!st.linear || !st.linear.authenticated || !st.rootConfig.linear) return [];
    const q = (query || '').trim().toLowerCase();
    return st.linear.backlog.filter((item) => {
      if (!q) return true;
      return item.id.toLowerCase().includes(q) || item.title.toLowerCase().includes(q);
    });
  }

  function suggestSlugFromLinear(issue) {
    const clean = issue.title
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 22);
    return `feat/${issue.id}-${clean || 'task'}`;
  }

  function renderKittenToastHtml() {
    if (!st.ext.kittenBusy) return '';
    return `<div class="ext-kitten-toast" role="status">` +
      `<svg class="ext-kitten-bob" width="24" height="24" viewBox="0 0 32 32" fill="none" aria-hidden="true">` +
        `<path d="M7 13L5 5l7 4h8l7-4-2 8a9 9 0 0 1-18 0z" fill="#479ef5" fill-opacity="0.22" stroke="#58a6ff" stroke-width="1.8" stroke-linejoin="round"/>` +
        `<circle cx="12.5" cy="15" r="1.4" fill="#e6edf3"/><circle cx="19.5" cy="15" r="1.4" fill="#e6edf3"/>` +
        `<path d="M14.5 18.5c1 .9 2 .9 3 0" stroke="#7ee787" stroke-width="1.6" stroke-linecap="round"/>` +
      `</svg>` +
      `<div><div style="font-weight:700;color:#58a6ff;">${esc(st.ext.kittenBusy.label)}</div><div style="font-size:9.5px;color:#9da5b4;">No bloqueante · actualizando tablero...</div></div>` +
    `</div>`;
  }

  function triggerKittenAction(label, onDone) {
    st.ext.kittenBusy = { label };
    renderIDE();
    window.setTimeout(() => {
      st.ext.kittenBusy = null;
      if (typeof onDone === 'function') onDone();
      renderAll();
    }, 950);
  }

  function renderVsCodeCircuitPanel() {
    if (!circuitPanelEl) return;
    const sbView = st.ext.sidebarView || 'circuit';
    const activeRepoObj = st.repos.find((r) => r.name === st.activeRepo) || st.repos[0];
    const activeBranchName = activeRepoObj ? activeRepoObj.branch : 'feat/search-filter';

    // Unified Sidebar 2 (no PR selected): Kanban summary + contextual Linear Backlog
    if (sbView === 'kanban') {
      const openPrs = st.prs.filter((p) => p.state === 'OPEN');
      const drafts = openPrs.filter((p) => p.draft).length;
      const inProg = openPrs.filter((p) => !p.draft && !p.inInbox && !p.reviewer).length;
      const inRev = openPrs.filter((p) => !p.draft && !p.inInbox && p.reviewer).length;
      const mine = openPrs.filter((p) => !p.draft && p.inInbox).length;
      const linearLinked = Boolean(st.linear.authenticated && st.rootConfig.linear);
      const backlogItems = linearLinked ? getLinearBacklogMatches(st.ext.linearSearch) : [];

      const linearBlockHtml = linearLinked
        ? `<div class="ext-linear-box">` +
            `<div class="ext-linear-hd">` +
              `<span>◈ Linear Backlog · ${esc(st.rootConfig.linear.teamKey)}</span>` +
              `<button type="button" class="c-chip" id="ext-open-linear-cfg" title="Configurar Linear">⚙</button>` +
            `</div>` +
            `<input type="text" class="ext-input" id="ext-linear-search" placeholder="Filtrar código o tarea..." value="${esc(st.ext.linearSearch || '')}" />` +
            backlogItems.map((it) =>
              `<div class="ext-linear-item" data-linear-create="${esc(it.id)}" title="Clic para crear Rama + PR con ${esc(it.id)}">` +
                `<div style="display:flex;justify-content:space-between;align-items:center;"><span class="ext-linear-code">${esc(it.id)}</span><span style="font-size:9px;color:#858585;">+ PR</span></div>` +
                `<div class="ext-linear-title">${esc(it.title)}</div>` +
              `</div>`
            ).join('') +
            (backlogItems.length === 0 ? `<div style="font-size:9.5px;color:#858585;">Sin coincidencias en Backlog.</div>` : '') +
          `</div>`
        : `<div class="ext-linear-box">` +
            `<div class="ext-linear-hd"><span>◈ Linear (opcional)</span></div>` +
            `<div style="font-size:9.5px;color:#9da5b4;">Conecta tu Personal API Key para ver tu Backlog aquí y autocompletar códigos.</div>` +
            `<button type="button" class="ext-btn ext-btn-primary" id="ext-open-linear-cfg">Conectar Linear</button>` +
          `</div>`;

      circuitPanelEl.innerHTML =
        `<div class="circuit-hd">` +
          `<span>⊞ Tablero PRs</span>` +
          `<span style="display:flex;gap:3px;">` +
            `<button type="button" class="circuit-hd-btn" id="ext-sb-newpr">+ PR</button>` +
            `<button type="button" class="circuit-hd-btn" id="ext-open-board-btn">Central</button>` +
          `</span>` +
        `</div>` +
        `<div class="ext-sb-kpis">` +
          `<div class="ext-sb-kpi"><span>Borradores</span><strong>${drafts}</strong></div>` +
          `<div class="ext-sb-kpi"><span>Proceso</span><strong>${inProg}</strong></div>` +
          `<div class="ext-sb-kpi"><span>Revisión</span><strong>${inRev}</strong></div>` +
          `<div class="ext-sb-kpi mine"><span>Míos</span><strong>${mine}</strong></div>` +
        `</div>` +
        linearBlockHtml +
        `<div class="circuit-list" style="padding:4px 6px;display:flex;flex-direction:column;gap:4px;">` +
          `<div style="font-size:9px;color:#858585;text-transform:uppercase;font-weight:700;">PRs abiertos (${openPrs.length})</div>` +
          openPrs.map((p) => {
            const isCur = p.head === activeBranchName;
            return `<div class="ext-card ${isCur ? 'cur-branch' : ''}" data-circuit-pr="${p.number}">` +
              `<div class="ext-card-meta"><span style="color:#58a6ff;font-weight:600;">${esc(st.activeRepo)}</span><span>${isCur ? '<span class="ext-cur-br">● Rama</span> ' : ''}#${p.number}</span></div>` +
              `<div class="ext-card-title">${esc(p.title)}</div>` +
            `</div>`;
          }).join('') +
        `</div>`;

      document.getElementById('ext-open-board-btn')?.addEventListener('click', () => {
        st.activeFile = '__ext_board__';
        renderIDE();
      });
      document.getElementById('ext-sb-newpr')?.addEventListener('click', () => {
        st.activeFile = '__ext_board__';
        st.ext.newPrModal = { repo: st.activeRepo || 'frontend-web', base: 'main', branch: '', title: '' };
        renderIDE();
      });
      document.getElementById('ext-open-linear-cfg')?.addEventListener('click', () => {
        st.activeFile = '__ext_board__';
        st.ext.linearModal = true;
        renderIDE();
      });
      document.getElementById('ext-linear-search')?.addEventListener('input', (ev) => {
        st.ext.linearSearch = ev.target.value;
        renderVsCodeCircuitPanel();
        const inp = document.getElementById('ext-linear-search');
        if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      });
      circuitPanelEl.querySelectorAll('[data-linear-create]').forEach((el) => {
        el.addEventListener('click', () => {
          const item = st.linear.backlog.find((b) => b.id === el.dataset.linearCreate);
          st.activeFile = '__ext_board__';
          st.ext.newPrModal = {
            repo: st.activeRepo || 'frontend-web',
            base: 'main',
            branch: item ? suggestSlugFromLinear(item) : 'feat/DEV-104',
            title: item ? `feat/${item.id}: ${item.title}` : '',
          };
          renderIDE();
        });
      });
      circuitPanelEl.querySelectorAll('[data-circuit-pr]').forEach((el) => {
        el.addEventListener('click', () => {
          st.ext.selectedPrNumber = Number(el.dataset.circuitPr) || 42;
          st.ext.sidebarView = 'review';
          st.activeFile = '__ext_explorer__';
          renderIDE();
        });
      });
      return;
    }

    // Unified Sidebar 2 (PR selected): hides Linear Backlog & morphs into PR Comparator
    if (sbView === 'review') {
      const viewedSet = new Set(st.ext.viewed);
      const fIdx = Math.min(st.ext.fileIdx, EXT_SMART_FILES.length - 1);
      circuitPanelEl.innerHTML =
        `<div class="circuit-hd">` +
          `<button type="button" class="circuit-hd-btn" id="ext-sb-back-kanban">← PRs</button>` +
          `<span style="display:flex;gap:3px;">` +
            `<button type="button" class="c-chip ${st.ext.compareMode === 'guide' ? 'active' : ''}" data-sb-cmp="guide">◎ Guía</button>` +
            `<button type="button" class="c-chip ${st.ext.compareMode === 'split' ? 'active' : ''}" data-sb-cmp="split">⇄ Split</button>` +
          `</span>` +
        `</div>` +
        `<div class="circuit-list" style="padding:4px;">` +
          `<div style="font-size:9.5px;color:#858585;padding:3px 4px;text-transform:uppercase;font-weight:700;">PR #${st.ext.selectedPrNumber} · Archivos (${viewedSet.size}/${EXT_SMART_FILES.length})</div>` +
          EXT_SMART_FILES.map((item, idx) => {
            const isV = viewedSet.has(item.path);
            return `<div class="ext-fitem ${idx === fIdx ? 'active' : ''} ${isV ? 'viewed' : ''}" data-sb-fidx="${idx}">` +
              `<div style="display:flex;justify-content:space-between;gap:4px;"><strong style="font-size:10.5px;">${esc(item.name)}</strong><span class="c-tag ${item.badgeCls}">${esc(item.badge)}</span></div>` +
            `</div>`;
          }).join('') +
        `</div>`;
      document.getElementById('ext-sb-back-kanban')?.addEventListener('click', () => {
        st.ext.sidebarView = 'kanban';
        st.activeFile = '__ext_board__';
        renderIDE();
      });
      circuitPanelEl.querySelectorAll('[data-sb-cmp]').forEach((btn) => {
        btn.addEventListener('click', () => {
          st.ext.compareMode = btn.dataset.sbCmp;
          st.activeFile = '__ext_explorer__';
          renderIDE();
        });
      });
      circuitPanelEl.querySelectorAll('[data-sb-fidx]').forEach((el) => {
        el.addEventListener('click', () => {
          st.ext.fileIdx = Number(el.dataset.sbFidx) || 0;
          st.activeFile = '__ext_explorer__';
          renderIDE();
        });
      });
      return;
    }

    // Sidebar 1: Compacted Repos DX · Circuito (2 rows + collapsible drawers)
    const f = st.ext.circuitFilter;
    const filtered = EXT_CIRCUIT_COMMITS.filter((c) => {
      if (f === 'new') return c.kind === 'new';
      if (f === 'infra') return c.kind === 'infra';
      if (f === 'pr') return Boolean(c.pr);
      return true;
    });
    const staleCount = st.staleBranches.filter((b) => b.kind !== 'no-pr').length;
    const showSvg = f === 'all';
    const svgH = Math.max(30, filtered.length * 26 + 8);
    const svgHtml = showSvg
      ? `<svg class="circuit-svg-mini" width="36" height="${svgH}">` +
        `<path d="M 10 13 L 10 ${svgH - 12}" stroke="#479ef5" stroke-width="2" fill="none" />` +
        `<path d="M 20 13 L 20 39 L 10 49 L 10 65" stroke="#3fb950" stroke-width="2" fill="none" stroke-linejoin="round" />` +
        `<path d="M 30 91 L 20 101 L 10 111" stroke="#a371f7" stroke-width="1.8" fill="none" stroke-linejoin="round" />` +
        filtered
          .map((c, idx) => {
            const cx = 10 + c.lane * 10;
            const cy = idx * 26 + 13;
            return `<circle cx="${cx}" cy="${cy}" r="3.6" fill="#181818" stroke="${c.color}" stroke-width="2" />` +
              (c.head ? `<circle cx="${cx}" cy="${cy}" r="1.5" fill="${c.color}" />` : '');
          })
          .join('') +
        `</svg>`
      : '';

    const nodesHtml = filtered
      .map((c) => {
        const tagCls = c.kind === 'new' ? 'c-tag-new' : c.kind === 'infra' ? 'c-tag-infra' : '';
        return `<div class="c-node ${c.head ? 'head' : ''}" data-circuit-pr="${c.pr || ''}" title="Clic para inspeccionar en Visor PR">` +
          `<span class="c-subj">${esc(c.subj)}</span>` +
          `<span class="c-tag ${tagCls}">${esc(c.tag)}</span>` +
          (c.pr ? `<span class="c-tag c-tag-pr">#${c.pr}</span>` : '') +
        `</div>`;
      })
      .join('');

    const actionsDrawer = st.ext.circuitDrawer === 'actions'
      ? `<div class="circuit-drawer">` +
          `<div style="font-size:9px;color:#858585;text-transform:uppercase;">Ramas &amp; Workspace</div>` +
          `<div class="circuit-qa-grid">` +
            `<button type="button" class="c-chip" data-ccli="repos branch">+ Rama</button>` +
            `<button type="button" class="c-chip" data-ccli="repos commit">Commit</button>` +
            `<button type="button" class="c-chip" data-ccli="repos sync">Sync</button>` +
            `<button type="button" class="c-chip" data-ccli="repos focus">Focus</button>` +
            `<button type="button" class="c-chip" data-ccli="repos copy">Copy</button>` +
            `<button type="button" class="c-chip" data-ccli="repos pr br">PR br</button>` +
          `</div>` +
        `</div>`
      : '';

    const filterDrawer = st.ext.circuitDrawer === 'filter'
      ? `<div class="circuit-filters">` +
          `<button type="button" class="c-chip ${f === 'all' ? 'active' : ''}" data-cfilt="all">Todos</button>` +
          `<button type="button" class="c-chip ${f === 'new' ? 'active' : ''}" data-cfilt="new">+Nuevos</button>` +
          `<button type="button" class="c-chip ${f === 'infra' ? 'active' : ''}" data-cfilt="infra">⚙ Infra</button>` +
          `<button type="button" class="c-chip ${f === 'pr' ? 'active' : ''}" data-cfilt="pr">PRs</button>` +
        `</div>`
      : '';

    circuitPanelEl.innerHTML =
      `<div class="circuit-hd">` +
        `<span>${esc(st.activeRepo)} · ⎇ ${esc(activeBranchName)}</span>` +
        `<span style="display:flex;gap:3px;">` +
          `<button type="button" class="c-chip ${st.ext.circuitDrawer === 'actions' ? 'active' : ''}" id="ext-cdraw-act" title="Acciones agrupadas">⚡</button>` +
          `<button type="button" class="c-chip ${st.ext.circuitDrawer === 'filter' || f !== 'all' ? 'active' : ''}" id="ext-cdraw-flt" title="Buscar y filtrar">⌕</button>` +
          (staleCount > 0 ? `<button type="button" class="c-chip" id="ext-stale-mini" style="color:#e3b341;" title="${staleCount} ramas sin remoto">⚠ ${staleCount}</button>` : '') +
        `</span>` +
      `</div>` +
      actionsDrawer +
      filterDrawer +
      `<div class="circuit-list">${svgHtml}${nodesHtml}</div>`;

    document.getElementById('ext-cdraw-act')?.addEventListener('click', () => {
      st.ext.circuitDrawer = st.ext.circuitDrawer === 'actions' ? null : 'actions';
      renderVsCodeCircuitPanel();
    });
    document.getElementById('ext-cdraw-flt')?.addEventListener('click', () => {
      st.ext.circuitDrawer = st.ext.circuitDrawer === 'filter' ? null : 'filter';
      renderVsCodeCircuitPanel();
    });
    document.getElementById('ext-stale-mini')?.addEventListener('click', () => {
      openPrBrTui('pr');
    });
    circuitPanelEl.querySelectorAll('[data-ccli]').forEach((btn) => {
      btn.addEventListener('click', () => {
        st.ext.circuitDrawer = null;
        runShellCommand(btn.dataset.ccli);
      });
    });
    circuitPanelEl.querySelectorAll('[data-cfilt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        st.ext.circuitFilter = btn.dataset.cfilt;
        renderVsCodeCircuitPanel();
      });
    });
    circuitPanelEl.querySelectorAll('[data-circuit-pr]').forEach((el) => {
      el.addEventListener('click', () => {
        const prNum = Number(el.dataset.circuitPr) || 42;
        st.ext.selectedPrNumber = prNum;
        st.ext.sidebarView = 'review';
        st.activeFile = '__ext_explorer__';
        renderIDE();
      });
    });
  }

  function renderVsCodePrBoardView() {
    const activeRepoObj = st.repos.find((r) => r.name === st.activeRepo) || st.repos[0];
    const activeBranchName = activeRepoObj ? activeRepoObj.branch : 'feat/search-filter';
    const openPrs = st.prs
      .filter((p) => p.state === 'OPEN')
      .filter((p) => !st.ext.onlyBranch || p.head === activeBranchName);
    const cols = [
      { id: 'drafts', title: 'Borradores', items: openPrs.filter((p) => p.draft), showNew: true },
      { id: 'progress', title: 'En proceso', items: openPrs.filter((p) => !p.draft && !p.inInbox && !p.reviewer) },
      { id: 'review', title: 'En revisión', items: openPrs.filter((p) => !p.draft && !p.inInbox && p.reviewer) },
      { id: 'assigned', title: 'Asignados a mí', items: openPrs.filter((p) => !p.draft && p.inInbox), mine: true },
    ];

    const colsHtml = cols
      .map((col) => {
        const cards = col.items.length === 0
          ? '<div style="color:#858585;font-size:10.5px;text-align:center;padding:8px;">Sin PRs</div>'
          : col.items
              .map((p, idx) => {
                const isCur = p.head === activeBranchName;
                const ci = idx % 2 === 0 ? '<span class="ext-ci ext-ci-ok">✓ CI</span>' : '<span class="ext-ci ext-ci-pend">⏳ CI</span>';
                const conf = p.number === 39 ? '<span class="ext-ci ext-ci-fail">⚠ Conflictos</span>' : '';
                const curBadge = isCur ? '<span class="ext-cur-br">● Rama actual</span>' : '';
                return `<div class="ext-card ${isCur ? 'cur-branch' : ''}" data-ext-open-pr="${p.number}">` +
                  `<div class="ext-card-meta"><span style="color:#58a6ff;font-weight:600;">${esc(st.activeRepo)}</span><span>#${p.number} · @${esc(p.author)}</span></div>` +
                  `<div class="ext-card-title">${esc(p.title)}</div>` +
                  `<div class="ext-card-meta"><span>${esc(p.head)} → ${esc(p.base)}</span></div>` +
                  `<div style="display:flex;gap:4px;flex-wrap:wrap;">${curBadge}${ci}${conf}</div>` +
                `</div>`;
              })
              .join('');

        return `<div class="ext-col ${col.mine ? 'col-mine' : ''}">` +
          `<div class="ext-col-hd"><span>${esc(col.title)}</span><span>${col.showNew ? '<button type="button" class="ext-btn" id="ext-board-newpr">+ PR</button> ' : ''}(${col.items.length})</span></div>` +
          `<div class="ext-col-body">${cards}</div>` +
        `</div>`;
      })
      .join('');

    const onboardingHtml = !st.linear.authenticated
      ? `<div class="ext-onboarding-bar">` +
          `<span>◈ ¿Quieres conectar <strong>Linear</strong> para ver el Backlog y autocompletar códigos de tarea?</span>` +
          `<button type="button" class="ext-btn ext-btn-primary" id="ext-board-linear-btn">Conectar Linear</button>` +
        `</div>`
      : '';

    let modalHtml = '';
    if (st.ext.newPrModal) {
      const m = st.ext.newPrModal;
      const acMatches = getLinearBacklogMatches(m.branch || m.title);
      modalHtml =
        `<div class="ext-modal-overlay">` +
          `<div class="ext-modal-card">` +
            `<div class="ext-modal-hd">` +
              `<span>Nueva Rama + Pull Request (DX nativo)</span>` +
              `<button type="button" class="ext-btn" id="ext-modal-close">✕</button>` +
            `</div>` +
            `<div style="font-size:9.5px;color:#9da5b4;">Flujo automático: 1. crear rama en <strong>${esc(m.repo)}</strong> → 2. commit inicial → 3. PR borrador ligado</div>` +
            `<label class="ext-field">Nombre de rama` +
              `<input type="text" class="ext-input" id="ext-npr-branch" value="${esc(m.branch)}" placeholder="feat/DEV-104-filtro-pagos" />` +
            `</label>` +
            `<label class="ext-field">Título del PR borrador` +
              `<input type="text" class="ext-input" id="ext-npr-title" value="${esc(m.title)}" placeholder="feat/DEV-104: Filtro por estado en pagos" />` +
            `</label>` +
            (acMatches.length > 0
              ? `<div class="ext-ac-list">` +
                  `<div style="font-size:9px;color:#a371f7;font-weight:700;">◈ Autocompletado Linear Backlog (${esc(st.rootConfig.linear.teamKey)})</div>` +
                  acMatches.map((it) =>
                    `<button type="button" class="ext-ac-item" data-ac-issue="${esc(it.id)}">` +
                      `<span><strong class="ext-linear-code">${esc(it.id)}</strong> · ${esc(it.title)}</span>` +
                      `<span style="color:#858585;">Insertar</span>` +
                    `</button>`
                  ).join('') +
                `</div>`
              : '') +
            `<div style="display:flex;justify-content:flex-end;gap:6px;margin-top:2px;">` +
              `<button type="button" class="ext-btn" id="ext-modal-cancel">Cancelar</button>` +
              `<button type="button" class="ext-btn ext-btn-primary" id="ext-modal-submit">Crear rama + PR borrador</button>` +
            `</div>` +
          `</div>` +
        `</div>`;
    } else if (st.ext.linearModal) {
      const isConn = Boolean(st.linear.authenticated && st.rootConfig.linear);
      modalHtml =
        `<div class="ext-modal-overlay">` +
          `<div class="ext-modal-card">` +
            `<div class="ext-modal-hd">` +
              `<span>◈ Conectar Linear · Personal API Key</span>` +
              `<button type="button" class="ext-btn" id="ext-linear-close">✕</button>` +
            `</div>` +
            `<ol class="ext-steps-list">` +
              `<li>Abre Linear y ve a <strong>Open Preferences → Security &amp; Access → Personal API keys</strong>.</li>` +
              `<li>Pulsa <strong>New API key</strong>, escribe un nombre (ej. <code>repos-cli</code>).</li>` +
              `<li>Selecciona permisos <strong>Full access</strong> y team access <strong>All teams</strong>.</li>` +
              `<li>Pega la clave aquí o ejecuta <code>repos linear login</code> (se guarda en <code>linear-auth.json</code> con permisos <code>0600</code>).</li>` +
            `</ol>` +
            `<div style="font-size:10px;color:${isConn ? '#7ee787' : '#9da5b4'};">` +
              (isConn
                ? `✓ Conectado como @${esc(st.linear.userName)} · Proyecto: ${esc(st.rootConfig.linear.teamKey)} / ${esc(st.rootConfig.linear.projectName)} (solo Backlog)`
                : 'Estado actual: desconectado (modo resiliente: 0 llamadas a Linear).') +
            `</div>` +
            `<div style="display:flex;justify-content:flex-end;gap:6px;">` +
              `<button type="button" class="ext-btn" id="ext-linear-close2">Cerrar</button>` +
              (isConn
                ? `<button type="button" class="ext-btn" id="ext-linear-logout-btn">Desconectar (logout)</button>`
                : `<button type="button" class="ext-btn ext-btn-primary" id="ext-linear-connect-btn">Conectar Demo (DEV)</button>`) +
            `</div>` +
          `</div>` +
        `</div>`;
    }

    codeViewEl.innerHTML =
      `<div class="ext-view">` +
        `<div class="ext-topbar">` +
          `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">` +
            `<strong>Repos DX · PR Kanban</strong>` +
            `<span class="c-tag c-tag-pr">⎇ ${esc(activeBranchName)}</span>` +
            `<span class="c-tag" style="color:#7ee787;border-color:rgba(63,185,80,0.4);">✓ Source Control sync</span>` +
          `</div>` +
          `<div style="display:flex;gap:5px;flex-wrap:wrap;">` +
            `<button type="button" class="ext-btn" id="ext-board-refresh" title="Actualizar tablero">↻</button>` +
            `<button type="button" class="ext-btn" id="ext-board-linear-cfg">◈ Linear</button>` +
            `<button type="button" class="ext-btn ${st.ext.onlyBranch ? 'ext-btn-primary' : ''}" id="ext-only-branch">Solo rama actual</button>` +
            `<button type="button" class="ext-btn ext-btn-primary" id="ext-board-newpr-top">+ PR</button>` +
          `</div>` +
        `</div>` +
        onboardingHtml +
        `<div class="ext-kanban">${colsHtml}</div>` +
        modalHtml +
        renderKittenToastHtml() +
      `</div>`;

    document.getElementById('ext-only-branch')?.addEventListener('click', () => {
      st.ext.onlyBranch = !st.ext.onlyBranch;
      renderIDE();
    });
    document.getElementById('ext-board-refresh')?.addEventListener('click', () => {
      st.ext.toast = '✓ Tablero actualizado (6 pts GraphQL / respaldo REST listo).';
      renderIDE();
    });
    const openLinearModal = () => {
      st.ext.linearModal = true;
      renderIDE();
    };
    document.getElementById('ext-board-linear-cfg')?.addEventListener('click', openLinearModal);
    document.getElementById('ext-board-linear-btn')?.addEventListener('click', openLinearModal);
    const openNewPrModal = () => {
      st.ext.newPrModal = { repo: st.activeRepo || 'frontend-web', base: 'main', branch: '', title: '' };
      renderIDE();
    };
    document.getElementById('ext-board-newpr')?.addEventListener('click', openNewPrModal);
    document.getElementById('ext-board-newpr-top')?.addEventListener('click', openNewPrModal);

    // Native Nueva Rama + PR modal bindings
    document.getElementById('ext-modal-close')?.addEventListener('click', () => { st.ext.newPrModal = null; renderIDE(); });
    document.getElementById('ext-modal-cancel')?.addEventListener('click', () => { st.ext.newPrModal = null; renderIDE(); });
    document.getElementById('ext-npr-branch')?.addEventListener('input', (ev) => {
      if (st.ext.newPrModal) st.ext.newPrModal.branch = ev.target.value;
    });
    document.getElementById('ext-npr-title')?.addEventListener('input', (ev) => {
      if (st.ext.newPrModal) st.ext.newPrModal.title = ev.target.value;
    });
    codeViewEl.querySelectorAll('[data-ac-issue]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const it = st.linear.backlog.find((b) => b.id === btn.dataset.acIssue);
        if (it && st.ext.newPrModal) {
          st.ext.newPrModal.branch = suggestSlugFromLinear(it);
          st.ext.newPrModal.title = `feat/${it.id}: ${it.title}`;
          renderIDE();
        }
      });
    });
    document.getElementById('ext-modal-submit')?.addEventListener('click', () => {
      if (!st.ext.newPrModal) return;
      const bName = (st.ext.newPrModal.branch || 'feat/DEV-104').trim();
      const pTitle = (st.ext.newPrModal.title || bName).trim();
      st.ext.newPrModal = null;
      triggerKittenAction(`Creando rama ${bName} + PR borrador...`, () => {
        const res = performCreateBranch(bName, { title: pTitle });
        if (res.ok && res.pr) {
          st.shellLines.push(`<span class="t-green">✓ [VS Code DX] Rama "${esc(res.branch)}" + PR #${res.pr.number} borrador creados.</span>`);
        }
      });
    });

    // Native Linear setup modal bindings
    document.getElementById('ext-linear-close')?.addEventListener('click', () => { st.ext.linearModal = false; renderIDE(); });
    document.getElementById('ext-linear-close2')?.addEventListener('click', () => { st.ext.linearModal = false; renderIDE(); });
    document.getElementById('ext-linear-connect-btn')?.addEventListener('click', () => {
      st.linear.authenticated = true;
      st.rootConfig.linear = { teamKey: st.linear.teamKey, teamName: st.linear.teamName, projectName: st.linear.projectName };
      st.ext.linearModal = false;
      st.shellLines.push('<span class="t-green">✓ [VS Code DX] Linear conectado (Acme Core · DEV · solo Backlog).</span>');
      renderAll();
    });
    document.getElementById('ext-linear-logout-btn')?.addEventListener('click', () => {
      st.linear.authenticated = false;
      st.rootConfig.linear = null;
      st.ext.linearModal = false;
      st.shellLines.push('<span class="t-dim">✓ [VS Code DX] Sesión de Linear cerrada (modo resiliente activo).</span>');
      renderAll();
    });

    codeViewEl.querySelectorAll('[data-ext-open-pr]').forEach((el) => {
      el.addEventListener('click', () => {
        st.ext.selectedPrNumber = Number(el.dataset.extOpenPr) || 42;
        st.ext.sidebarView = 'review';
        st.activeFile = '__ext_explorer__';
        renderIDE();
      });
    });
  }

  function renderVsCodePrExplorerView() {
    const fIdx = Math.min(st.ext.fileIdx, EXT_SMART_FILES.length - 1);
    const f = EXT_SMART_FILES[fIdx];
    const viewedSet = new Set(st.ext.viewed);
    const viewedPct = Math.round((viewedSet.size / EXT_SMART_FILES.length) * 100);

    const filesHtml = EXT_SMART_FILES.map((item, idx) => {
      const isV = viewedSet.has(item.path);
      return `<div class="ext-fitem ${idx === fIdx ? 'active' : ''} ${isV ? 'viewed' : ''}" data-ext-fidx="${idx}">` +
        `<div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">` +
          `<strong style="font-size:10.5px;overflow:hidden;text-overflow:ellipsis;">${esc(item.name)}</strong>` +
          `<button type="button" class="ext-btn" data-ext-viewed="${esc(item.path)}" style="padding:0 4px;font-size:9.5px;">${isV ? '✓' : '○'}</button>` +
        `</div>` +
        `<div style="display:flex;justify-content:space-between;align-items:center;gap:4px;">` +
          `<span class="c-tag ${item.badgeCls}">${esc(item.badge)}</span>` +
          `<span style="font-size:9.5px;color:#9da5b4;">+${item.add} -${item.del}</span>` +
        `</div>` +
      `</div>`;
    }).join('');

    const activeHunk = f.hunks.length
      ? f.hunks.find((h) => h.changedLines.includes(st.ext.cursorLine)) ||
        f.hunks.reduce((best, h) => (Math.abs(h.anchor - st.ext.cursorLine) < Math.abs(best.anchor - st.ext.cursorLine) ? h : best), f.hunks[0])
      : null;

    const changedSet = new Set(f.hunks.flatMap((h) => h.changedLines));
    const linesHtml = f.lines
      .map((txt, idx) => {
        const ln = idx + 1;
        const isCur = ln === st.ext.cursorLine;
        const isChg = f.kind === 'added' || changedSet.has(ln);
        const isDel = f.kind === 'deleted';
        const bar = isDel ? '−' : isChg ? '+' : '';
        const barCol = isDel ? '#f85149' : isChg ? '#3fb950' : '';
        return `<div class="ext-cln ${isCur ? 'cur' : ''} ${isChg && !isDel ? 'chg' : ''} ${isDel ? 'del' : ''}" data-ext-line="${ln}">` +
          `<span class="ext-ln-num">${ln}</span>` +
          `<span class="ext-ln-bar" style="color:${barCol}">${bar}</span>` +
          `<span>${esc(txt || ' ')}</span>` +
        `</div>`;
      })
      .join('');

    const mmTicks = f.hunks
      .map((h) => `<div class="ext-mm-tick" style="top:${Math.round((h.anchor / Math.max(1, f.lines.length)) * 90)}%;background:#3fb950;"></div>`)
      .join('') +
      `<div class="ext-mm-tick" style="top:${Math.round(((st.ext.cursorLine - 1) / Math.max(1, f.lines.length)) * 90)}%;background:#58a6ff;"></div>`;

    let ghostPaneHtml = '';
    if (f.kind === 'ghost' && activeHunk) {
      ghostPaneHtml =
        `<div class="ext-ghost-pane">` +
          `<div style="font-size:10.5px;font-weight:700;color:#58a6ff;">◀ Asistente Fantasma · L${activeHunk.anchor}</div>` +
          `<div class="ext-ghost-card">` +
            `<div style="font-weight:600;font-size:10.5px;">${esc(activeHunk.summary)}</div>` +
            `<div style="font-size:9.5px;color:#9da5b4;">Antes había:</div>` +
            `<div class="ext-g-before">${esc(activeHunk.before)}</div>` +
            `<div style="text-align:center;color:#58a6ff;font-weight:700;line-height:1;">↓</div>` +
            `<div style="font-size:9.5px;color:#9da5b4;">Ahora cambió a:</div>` +
            `<div class="ext-g-after">${esc(activeHunk.after)}</div>` +
            `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:2px;">` +
              activeHunk.comments
                .map((c) => `<button type="button" class="ext-s-chip" data-ext-comment="${esc(c.text)}">${esc(c.tag)}</button>`)
                .join('') +
            `</div>` +
            `<div style="display:flex;gap:4px;flex-wrap:wrap;">` +
              `<button type="button" class="ext-btn ext-btn-primary" id="ext-btn-inline">💬 Comentar L${activeHunk.anchor}</button>` +
              `<button type="button" class="ext-btn" id="ext-btn-suggest">✎ \`\`\`suggestion</button>` +
            `</div>` +
          `</div>` +
          (st.ext.pending.length
            ? `<div style="font-size:10px;color:#e3b341;">Cola de review: ${st.ext.pending.length} comentario(s)</div>`
            : '') +
          (st.ext.toast ? `<div style="font-size:10px;color:#3fb950;">${esc(st.ext.toast)}</div>` : '') +
        `</div>`;
    } else {
      const fComments = f.fileComments || [];
      ghostPaneHtml =
        `<div class="ext-ghost-pane">` +
          `<div style="font-size:10.5px;font-weight:700;color:#58a6ff;">Asistente Inteligente</div>` +
          `<div class="ext-ghost-card">` +
            `<div style="font-weight:600;font-size:10.5px;">${esc(f.kindLabel)}</div>` +
            `<div style="display:flex;flex-wrap:wrap;gap:4px;">` +
              fComments
                .map((c) => `<button type="button" class="ext-s-chip" data-ext-comment="${esc(c.text)}">${esc(c.tag)}</button>`)
                .join('') +
            `</div>` +
          `</div>` +
          (st.ext.toast ? `<div style="font-size:10px;color:#3fb950;">${esc(st.ext.toast)}</div>` : '') +
        `</div>`;
    }

    const viewportHtml = st.ext.compareMode === 'split'
      ? `<div class="ext-split">` +
          f.lines.map((txt, idx) => {
            const ln = idx + 1;
            const isCur = ln === st.ext.cursorLine;
            const isChg = f.kind === 'added' || changedSet.has(ln);
            const isDel = f.kind === 'deleted';
            const hunkMatch = f.hunks.find((h) => h.changedLines.includes(ln));
            const leftTxt = f.kind === 'added' ? '' : (hunkMatch ? (hunkMatch.before.split('\n')[0] || txt) : txt);
            const rightTxt = isDel ? '' : txt;
            return `<div class="ext-split-row ${isCur ? 'cur' : ''}" data-ext-line="${ln}">` +
              `<div class="ext-split-cell ${isDel || hunkMatch ? 'del' : f.kind === 'added' ? 'empty' : ''}"><span class="ext-ln-num">${f.kind === 'added' ? '' : ln}</span><span>${esc(leftTxt)}</span></div>` +
              `<div class="ext-split-cell ${isChg && !isDel ? 'add' : isDel ? 'empty' : ''}"><span class="ext-ln-num">${isDel ? '' : ln}</span><span>${esc(rightTxt)}</span></div>` +
            `</div>`;
          }).join('') +
        `</div>`
      : `<div class="ext-code-lines">${linesHtml}</div>`;

    codeViewEl.innerHTML =
      `<div class="ext-view">` +
        `<div class="ext-topbar">` +
          `<div style="display:flex;align-items:center;gap:6px;">` +
            `<button type="button" class="ext-btn" id="ext-back-board">← Tablero PRs</button>` +
            `<strong>PR #${st.ext.selectedPrNumber} · Visor y Comparador</strong>` +
            `<button type="button" class="ext-btn ${st.ext.compareMode === 'guide' ? 'ext-btn-primary' : ''}" data-ext-cmp="guide">◎ Guía</button>` +
            `<button type="button" class="ext-btn ${st.ext.compareMode === 'split' ? 'ext-btn-primary' : ''}" data-ext-cmp="split">⇄ Lado a Lado</button>` +
          `</div>` +
          `<div style="display:flex;gap:5px;">` +
            `<button type="button" class="ext-btn ext-btn-primary" id="ext-pr-approve">✓ Integrar (Squash)</button>` +
            `<button type="button" class="ext-btn" id="ext-pr-return">↩ Devolver</button>` +
          `</div>` +
        `</div>` +
        `<div class="ext-exp-body">` +
          `<div class="ext-exp-files">` +
            `<div style="padding:5px 7px;font-size:10px;color:#9da5b4;display:flex;justify-content:space-between;"><span>Archivos (${viewedSet.size}/${EXT_SMART_FILES.length} vistos)</span><span>${viewedPct}%</span></div>` +
            `<div class="ext-prog-bar"><div class="ext-prog-fill" style="width:${viewedPct}%"></div></div>` +
            filesHtml +
          `</div>` +
          `<div class="ext-exp-code-col">` +
            `<div class="ext-smart-hdr">` +
              `<div><strong>${esc(f.path)}</strong> · <span style="color:#9da5b4;">${esc(f.kindLabel)}</span></div>` +
              (f.infra ? `<div class="ext-alert-infra">⚙ Infraestructura detectada: ${esc(f.infra)}</div>` : '') +
              (f.brokenRefs.length ? `<div class="ext-alert-broken">⚠ Import roto detectado: ${esc(f.brokenRefs[0])}</div>` : '') +
              (f.sections.length
                ? `<div style="display:flex;gap:4px;flex-wrap:wrap;">` +
                  f.sections.map((s) => `<button type="button" class="ext-s-chip" data-ext-jump="${s.line}">${esc(s.title)} (L${s.line})</button>`).join('') +
                  `</div>`
                : '') +
            `</div>` +
            `<div class="ext-code-wrap">` +
              viewportHtml +
              `<div class="ext-minimap">${mmTicks}</div>` +
            `</div>` +
          `</div>` +
          ghostPaneHtml +
        `</div>` +
        renderKittenToastHtml() +
      `</div>`;

    document.getElementById('ext-back-board')?.addEventListener('click', () => {
      st.ext.sidebarView = 'kanban';
      st.activeFile = '__ext_board__';
      renderIDE();
    });
    codeViewEl.querySelectorAll('[data-ext-cmp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        st.ext.compareMode = btn.dataset.extCmp;
        renderIDE();
      });
    });
    document.getElementById('ext-pr-approve')?.addEventListener('click', () => {
      const prNum = st.ext.selectedPrNumber;
      triggerKittenAction(`Integrando PR #${prNum} (squash)...`, () => {
        const pr = st.prs.find((p) => p.number === prNum);
        if (pr && pr.state === 'OPEN') performIntegratePr(pr);
        st.ext.toast = `✓ PR #${prNum} integrado (squash) vía repos pr inbox.`;
      });
    });
    document.getElementById('ext-pr-return')?.addEventListener('click', () => {
      const prNum = st.ext.selectedPrNumber;
      triggerKittenAction(`Devolviendo PR #${prNum} con comentario...`, () => {
        const pr = st.prs.find((p) => p.number === prNum);
        if (pr && pr.state === 'OPEN') performReturnPr(pr, 'Revisar comentarios del Comparador DX.');
        st.ext.toast = `↩ PR #${prNum} devuelto con comentario vía repos pr inbox.`;
      });
    });
    document.getElementById('ext-btn-inline')?.addEventListener('click', () => {
      st.ext.pending.push({ path: f.path, line: st.ext.cursorLine });
      st.ext.toast = `✓ Comentario inline publicado en ${f.name}:${activeHunk ? activeHunk.anchor : st.ext.cursorLine}`;
      renderIDE();
    });
    document.getElementById('ext-btn-suggest')?.addEventListener('click', () => {
      st.ext.pending.push({ path: f.path, line: st.ext.cursorLine });
      st.ext.toast = `✓ Bloque \`\`\`suggestion encolado para L${activeHunk ? activeHunk.anchor : st.ext.cursorLine}`;
      renderIDE();
    });
    codeViewEl.querySelectorAll('[data-ext-fidx]').forEach((el) => {
      el.addEventListener('click', () => {
        st.ext.fileIdx = Number(el.dataset.extFidx) || 0;
        const nf = EXT_SMART_FILES[st.ext.fileIdx];
        st.ext.cursorLine = nf && nf.hunks[0] ? nf.hunks[0].anchor : 1;
        st.ext.toast = '';
        renderIDE();
      });
    });
    codeViewEl.querySelectorAll('[data-ext-viewed]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const fp = btn.dataset.extViewed;
        if (st.ext.viewed.includes(fp)) st.ext.viewed = st.ext.viewed.filter((x) => x !== fp);
        else st.ext.viewed.push(fp);
        renderIDE();
      });
    });
    codeViewEl.querySelectorAll('[data-ext-line]').forEach((el) => {
      el.addEventListener('click', () => {
        st.ext.cursorLine = Number(el.dataset.extLine) || 1;
        renderIDE();
      });
    });
    codeViewEl.querySelectorAll('[data-ext-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        st.ext.cursorLine = Number(btn.dataset.extJump) || 1;
        renderIDE();
      });
    });
    codeViewEl.querySelectorAll('[data-ext-comment]').forEach((btn) => {
      btn.addEventListener('click', () => {
        st.ext.toast = `✓ Insertado: "${btn.dataset.extComment.slice(0, 48)}..."`;
        renderIDE();
      });
    });
  }

  // =========================================================================
  // 3. TUI Views (faithful interactive simulation of real `repos` views)
  // =========================================================================
  function exitTui(summaryHtml) {
    st.tui = null;
    if (summaryHtml) st.shellLines.push(summaryHtml);
    renderAll();
  }

  function getDashboardActionCategories() {
    const repoName = st.activeRepo || 'frontend-web';
    const categories = [
      {
        id: 'sync',
        label: 'Sincronización',
        items: [
          { id: 'sync', label: 'Sincronizar repos de trabajo', note: 'fetch --prune + pull --ff-only' },
          { id: 'sync-all', label: '⚠ Sync masivo (TODAS las ramas)', note: 'Actualiza todas las ramas locales' },
          { id: 'refresh', label: 'Reaplicar workspace (focus) y exclude', note: 'refresh + .git/info/exclude' },
          { id: 'copy', label: 'Copiar / mover archivos entre repos o ramas', note: 'repos copy' },
        ],
      },
      {
        id: 'update',
        label: 'Actualizar/Instalar',
        items: [
          { id: 'select', label: 'Seleccionar / descargar repos de trabajo', note: 'Ir a pestaña [Descargar]' },
          { id: 'update', label: 'Actualizar catálogo desde GitHub', note: `org: ${st.rootConfig.org}` },
          { id: 'ext', label: 'Instalar extensiones recomendadas', note: '.vscode/extensions.json' },
          { id: 'clean', label: 'Limpiar carpetas de repos eliminados', note: 'Borra carpetas fuera de trabajo' },
          { id: 'prune-branches', label: 'Limpiar ramas locales sin remoto (pr br)', note: 'PR cerrados y sin PR' },
          { id: 'upgrade', label: 'Actualizar CLI repos a última versión', note: 'repos upgrade' },
        ],
      },
      {
        id: 'config',
        label: 'Configuración',
        items: [
          { id: 'config', label: 'Configurar repos y ramas (repos config)', note: 'root + sub-repos por rama' },
          { id: 'linear', label: 'Linear (Backlog y autocompletado)', note: st.linear.authenticated && st.rootConfig.linear ? `${st.rootConfig.linear.teamKey} · conectado` : 'opcional · sin configurar' },
          { id: 'open', label: 'Abrir workspace en editor', note: st.rootConfig.workspaceFile },
          { id: 'docs', label: 'Generar guía CLI_CONFIG_GUIDE.md', note: 'repos docs' },
        ],
      },
      {
        id: 'repo',
        label: 'Repo',
        items: [
          { id: 'branch', label: `Ramas de ${repoName}`, note: 'repos branch' },
          { id: 'focus', label: `Enfocar carpeta en ${repoName}`, note: 'repos focus' },
          { id: 'pr', label: `Pull Requests de ${repoName}`, note: 'repos pr' },
          { id: 'pr-br', label: `Limpiar ramas sin remoto de ${repoName}`, note: 'repos pr br' },
          { id: 'doctor', label: `Diagnóstico de ${repoName}`, note: 'repos doctor' },
        ],
      },
    ];
    return categories;
  }

  function openDashboardTui(initialTab = 'view') {
    const activeIdx = Math.max(0, st.repos.findIndex((r) => r.name === st.activeRepo));
    st.tui = {
      kind: 'dashboard',
      tab: initialTab, // 'view' | 'download' | 'actions'
      overlay: 'none', // 'none' | 'mass-sync' | 'log'
      viewCursor: activeIdx,
      dlCursor: 0,
      actCat: 0,
      actCursor: 0,
      confirmChoice: 'confirm',
      status: '',
      logTitle: '',
      logLines: [],
    };
    renderAll();
  }

  function openBranchTui(initialMode = 'switch', prefill = {}) {
    const curIdx = Math.max(0, st.branches.findIndex((b) => b.current));
    st.tui = {
      kind: 'branch',
      mode: initialMode, // 'switch' | 'delete' | 'create'
      cursor: curIdx,
      filter: '',
      newName: prefill.name || 'feat/DEV-104',
      newTitle: prefill.title || 'feat/DEV-104: Filtro por estado en pagos',
      newBody: prefill.body || 'Agrega filtro por estado y pruebas unitarias.',
      createField: 'name', // 'name' | 'title' | 'body'
      status: '',
    };
    renderAll();
  }

  function openLinearTui(initialView) {
    const mode = initialView || (st.linear.authenticated ? 'backlog' : 'login');
    st.tui = {
      kind: 'linear',
      view: mode, // 'login' | 'backlog'
      cursor: 0,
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

  function openPrBrTui(initialFilter = 'all') {
    st.tui = {
      kind: 'pr-br',
      filter: initialFilter, // 'all' | 'pr' | 'no-pr'
      cursor: 0,
      status: '',
    };
    renderAll();
  }

  function openCopyTui(opts = {}) {
    const entries = [
      { name: 'SearchBar.tsx', isDir: false, checked: false },
      { name: 'useDebounce.ts', isDir: false, checked: false },
      { name: 'utils/', isDir: true, checked: false },
      { name: 'types.ts', isDir: false, checked: false },
    ];
    if (opts.originArg) {
      const hit = entries.find((e) => e.name.replace(/\/$/, '') === opts.originArg.replace(/\/$/, ''));
      if (hit) hit.checked = true;
    }
    st.tui = {
      kind: 'copy',
      step: 'explore', // 'explore' | 'confirm'
      mode: opts.mode || 'copy', // 'copy' | 'move'
      panel: 'origin', // 'origin' | 'dest'
      entries,
      originCursor: 0,
      destLevel: opts.destRepo ? (opts.destBranch ? 'folders' : 'branches') : 'repos',
      destRepo: opts.destRepo || null,
      destBranch: opts.destBranch || '',
      destFolder: opts.destFolder || '',
      destCursor: 0,
      createNewBranch: true,
      newBranchName: 'feat/copy-files',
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
      actCat: 0,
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
          const staleClosedCount = st.staleBranches.filter((b) => b.kind !== 'no-pr').length;
          if (t.status) {
            out += `<div class="term-tui-line t-yellow">${esc(t.status)}</div>`;
          } else if (staleClosedCount > 0) {
            out += `<div class="term-tui-line t-yellow clickable" data-openstale="1">⚠ ${staleClosedCount} rama(s) locales con PR cerrado y sin remoto — pulsa [b] o clic para limpiar</div>`;
          }
          out += `<div class="term-tui-line t-dim">←→ tab · esp visible · t entrar · Y sync --all · p pr · b limpiar ramas · q/esc</div>`;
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
          const cats = getDashboardActionCategories();
          const safeCat = Math.min(t.actCat || 0, Math.max(0, cats.length - 1));
          const activeCat = cats[safeCat] || cats[0];
          const acts = activeCat.items;
          const subTabsHtml = cats
            .map((c, idx) => {
              const label = `${idx + 1}:${c.label}`;
              return idx === safeCat
                ? `<span class="t-bold t-cyan">[${esc(label)}]</span>`
                : `<span class="t-dim clickable" data-actcat="${idx}">${esc(label)}</span>`;
            })
            .join('  ');
          out += `<div class="term-tui-line">${subTabsHtml}</div>`;
          const safeAct = Math.min(t.actCursor || 0, Math.max(0, acts.length - 1));
          acts.forEach((a, idx) => {
            const sel = idx === safeAct;
            out += `<div class="term-tui-line clickable ${sel ? 't-bold t-cyan' : ''}" data-row="${idx}">${sel ? '❯' : ' '} ${esc(pad(a.label, 38))} <span class="t-dim">${esc(a.note)}</span></div>`;
          });
          out += divLine;
          if (t.status) out += `<div class="term-tui-line t-yellow">${esc(t.status)}</div>`;
          out += `<div class="term-tui-line t-dim">↑↓ mover · enter ejecutar · ←→/1-${cats.length} categoría/pestaña · q/esc</div>`;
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
        const linMatches = getLinearBacklogMatches(fTitle ? t.newTitle : t.newName).slice(0, 3);
        if (linMatches.length) {
          out += `<div class="term-tui-line t-dim">◈ Linear Backlog (clic para autocompletar): ${linMatches.map((it) => `<span class="clickable t-cyan" data-linear-pick="${esc(it.id)}">[${esc(it.id)} ${esc(it.title.slice(0, 22))}]</span>`).join(' ')}</div>`;
        }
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
        const commitLin = getLinearBacklogMatches(t.desc).slice(0, 3);
        if (commitLin.length) {
          out += `<div class="term-tui-line t-dim">◈ Linear Backlog (clic para insertar código): ${commitLin.map((it) => `<span class="clickable t-cyan" data-linear-pick="${esc(it.id)}">[${esc(it.id)}]</span>`).join(' ')}</div>`;
        }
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
    } else if (t.kind === 'linear') {
      if (t.view === 'login' || !st.linear.authenticated) {
        out += `<div class="term-tui-line t-bold t-cyan">repos linear · Conectar Personal API Key (opcional)</div>`;
        out += `<div class="term-tui-line t-dim">1. En Linear: Open Preferences → Security &amp; Access → Personal API keys</div>`;
        out += `<div class="term-tui-line t-dim">2. Pulsa "New API key", nombre ej. "repos-cli", permisos: Full access, team access: All teams</div>`;
        out += `<div class="term-tui-line t-dim">3. Se guarda localmente en linear-auth.json (0600) · Sin sesión no hay llamadas de red.</div>`;
        out += divLine;
        out += `<div class="term-tui-line clickable t-bold t-green" data-row="0">❯ [Conectar API Key demo y vincular proyecto DEV · Checkout &amp; Pagos]</div>`;
        out += `<div class="term-tui-line t-dim">enter conectar demo · esc salir</div>`;
      } else {
        out += `<div class="term-tui-line t-bold t-cyan">repos linear · ${esc(st.linear.teamName)} (${esc(st.linear.teamKey)}) · Proyecto: ${esc(st.linear.projectName)} · Backlog (${st.linear.backlog.length})</div>`;
        st.linear.backlog.forEach((it, idx) => {
          const sel = idx === t.cursor;
          out += `<div class="term-tui-line clickable ${sel ? 't-bold t-cyan' : ''}" data-row="${idx}">${sel ? '❯' : ' '} ${esc(pad(it.id, 10))} ${esc(pad(it.title, 38))} <span class="t-dim">${esc(it.priority)}</span></div>`;
        });
        out += divLine;
        if (t.status) out += `<div class="term-tui-line t-green">${esc(t.status)}</div>`;
        out += `<div class="term-tui-line t-dim">↑↓ mover · enter crear rama + PR desde tarea · x cerrar sesión (logout) · esc salir</div>`;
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
        { id: 'br', label: 'Limpiar ramas locales sin remoto (pr br)', note: `${st.staleBranches.length} candidata(s)` },
      ];
      out += `<div class="term-tui-line t-bold t-cyan">repos pr · frontend-web · rama: ${esc(br)}</div>`;
      items.forEach((it, idx) => {
        const sel = idx === t.cursor;
        out += `<div class="term-tui-line clickable ${sel ? 't-bold t-cyan' : ''}" data-row="${idx}">${sel ? '❯' : ' '} ${esc(pad(it.label, 42))} <span class="t-dim">${esc(it.note)}</span></div>`;
      });
      out += divLine;
      if (t.status) out += `<div class="term-tui-line t-yellow">${esc(t.status)}</div>`;
      out += `<div class="term-tui-line t-dim">↑↓ mover · enter abrir · q/esc salir</div>`;
    } else if (t.kind === 'pr-br') {
      const repoName = st.activeRepo || 'frontend-web';
      const all = st.staleBranches;
      const prCount = all.filter((b) => b.kind !== 'no-pr').length;
      const noPrCount = all.filter((b) => b.kind === 'no-pr').length;
      const filtered = t.filter === 'pr' ? all.filter((b) => b.kind !== 'no-pr') : t.filter === 'no-pr' ? all.filter((b) => b.kind === 'no-pr') : all;
      out += `<div class="term-tui-line t-bold t-cyan">repos pr br · ${esc(repoName)} · Limpieza de ramas locales sin remoto</div>`;
      const fAll = t.filter === 'all' ? `<span class="t-bold t-cyan">[Todas (${all.length})]</span>` : `<span class="t-dim clickable" data-brfilter="all">Todas (${all.length})</span>`;
      const fPr = t.filter === 'pr' ? `<span class="t-bold t-cyan">[PR cerrado (${prCount})]</span>` : `<span class="t-dim clickable" data-brfilter="pr">PR cerrado (${prCount})</span>`;
      const fNo = t.filter === 'no-pr' ? `<span class="t-bold t-cyan">[Sin PR (${noPrCount})]</span>` : `<span class="t-dim clickable" data-brfilter="no-pr">Sin PR (${noPrCount})</span>`;
      out += `<div class="term-tui-line">${fAll}  ${fPr}  ${fNo}</div>`;
      if (filtered.length === 0) {
        out += `<div class="term-tui-line t-green">  ✓ No hay ramas locales sin remoto en este filtro.</div>`;
      } else {
        const safeIdx = Math.min(t.cursor || 0, Math.max(0, filtered.length - 1));
        filtered.forEach((b, idx) => {
          const sel = idx === safeIdx;
          const badge = b.kind === 'pr-merged'
            ? `PR #${b.prNumber} merged · origen borrado · ${b.when}`
            : b.kind === 'pr-closed'
              ? `PR #${b.prNumber} cerrado · origen borrado · ${b.when}`
              : `sin PR · sin remoto · ${b.when}`;
          const cls = sel ? 't-bold t-cyan' : b.kind === 'no-pr' ? 't-dim' : 't-green';
          out += `<div class="term-tui-line clickable ${cls}" data-row="${idx}">${sel ? '❯' : ' '} [${b.checked ? 'x' : ' '}] ${esc(pad(b.branch, 26))} ${esc(badge)}</div>`;
        });
      }
      out += divLine;
      if (t.status) out += `<div class="term-tui-line t-yellow">${esc(t.status)}</div>`;
      const selectedCount = all.filter((b) => b.checked).length;
      out += `<div class="term-tui-line t-dim">${selectedCount} marcada(s) · esp marcar · a todas · enter borrar · ←→ filtro · q/esc</div>`;
    } else if (t.kind === 'copy') {
      const selEntries = t.entries.filter((e) => e.checked);
      const destBranches = ['main', 'develop', 'feat/shared-ui'];
      const destFolders = ['', 'src', 'src/shared', 'packages/utils'];
      const destSummary = !t.destRepo
        ? '(elige destino)'
        : !t.destBranch
          ? `${t.destRepo} › (elige rama)`
          : `${t.destRepo}:${t.destBranch}${t.destFolder ? `/${t.destFolder}` : ''}`;

      if (t.step === 'confirm') {
        const names = selEntries.map((e) => e.name).join(', ');
        out += `<div class="term-tui-line t-bold ${t.mode === 'move' ? 't-yellow' : 't-cyan'}">Confirmar ${t.mode === 'move' ? 'MOVER' : 'COPIAR'} · ${selEntries.length} elemento(s) → ${esc(destSummary)}</div>`;
        out += `<div class="term-tui-line t-dim">  Elementos: ${esc(names)}</div>`;
        out += `<div class="term-tui-line clickable ${t.createNewBranch ? 't-bold t-cyan' : ''}" data-copybranch="new">${t.createNewBranch ? '❯ (●)' : '  ( )'} Crear rama adicional en ${esc(t.destRepo)} (${esc(t.newBranchName)})</div>`;
        out += `<div class="term-tui-line clickable ${!t.createNewBranch ? 't-bold t-cyan' : ''}" data-copybranch="direct">${!t.createNewBranch ? '❯ (●)' : '  ( )'} Aplicar directamente en "${esc(t.destBranch)}"</div>`;
        out += `<div class="term-tui-line t-green">  Commit: chore/${t.mode} ${esc(names)} from ${esc(st.activeRepo || 'frontend-web')}</div>`;
        out += divLine;
        out += `<div class="term-tui-line t-dim">←→/esp elegir rama · enter commitear y sincronizar con remoto · esc volver</div>`;
      } else {
        out += `<div class="term-tui-line t-bold ${t.mode === 'move' ? 't-yellow' : 't-cyan'}">repos copy · [${t.mode === 'move' ? 'Mover' : 'Copiar'}] · ${selEntries.length} sel. → ${esc(destSummary)}</div>`;
        const rightTitle = t.destLevel === 'repos'
          ? 'DESTINO · 1/3 Repositorios'
          : t.destLevel === 'branches'
            ? `DESTINO · 2/3 ${t.destRepo} › Ramas`
            : `DESTINO · 3/3 ${t.destRepo}:${t.destBranch}`;
        const rightItems = t.destLevel === 'repos'
          ? st.repos.map((r) => ({ label: `${r.name} (${r.branch})`, marked: t.destRepo === r.name }))
          : t.destLevel === 'branches'
            ? destBranches.map((b) => ({ label: b, marked: t.destBranch === b }))
            : destFolders.map((f) => ({ label: f ? `${f}/` : '. (raíz del repo)', marked: t.destFolder === f }));
        out += `<div class="term-tui-line"><span class="${t.panel === 'origin' ? 't-bold t-cyan' : 't-dim'}">${esc(pad(`${t.panel === 'origin' ? '▸ ' : '  '}ORIGEN: ${st.cwd.join('/') || 'frontend-web'}`, 35))}</span> <span class="t-dim">│</span> <span class="${t.panel === 'dest' ? 't-bold t-cyan' : 't-dim'}">${esc(`${t.panel === 'dest' ? '▸ ' : '  '}${rightTitle}`)}</span></div>`;
        const maxRows = Math.max(t.entries.length, rightItems.length);
        for (let i = 0; i < maxRows; i++) {
          const le = t.entries[i];
          const re = rightItems[i];
          let leftHtml = esc(pad('', 35));
          if (le) {
            const selL = t.panel === 'origin' && i === t.originCursor;
            const lText = `${selL ? '❯' : ' '} [${le.checked ? 'x' : ' '}] ${le.isDir ? '📁' : '📄'} ${le.name}`;
            leftHtml = `<span class="clickable ${selL ? 't-bold t-cyan' : le.checked ? 't-green' : ''}" data-copyleft="${i}">${esc(pad(lText, 35))}</span>`;
          }
          let rightHtml = '';
          if (re) {
            const selR = t.panel === 'dest' && i === t.destCursor;
            const rText = t.destLevel === 'folders'
              ? `${selR ? '❯' : ' '} [${re.marked ? 'x' : ' '}] ${re.label}${re.marked ? ' ★' : ''}`
              : `${selR ? '❯' : ' '} ${re.label}`;
            rightHtml = `<span class="clickable ${selR ? 't-bold t-cyan' : re.marked ? 't-green' : ''}" data-copyright="${i}">${esc(rText)}</span>`;
          }
          out += `<div class="term-tui-line">${leftHtml} <span class="t-dim">│</span> ${rightHtml}</div>`;
        }
        out += divLine;
        if (t.status) out += `<div class="term-tui-line t-yellow">${esc(t.status)}</div>`;
        out += `<div class="term-tui-line t-dim">tab panel · ↑↓ mover · →/esp elegir · ← volver · m copiar/mover · enter continuar · q/esc</div>`;
      }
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
          st.tui.actCursor = 0;
          st.tui.status = '';
          renderAll();
        }
      });
    });
    termScreenEl.querySelectorAll('[data-actcat]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.dataset.actcat);
        if (st.tui && st.tui.kind === 'dashboard' && !Number.isNaN(idx)) {
          st.tui.tab = 'actions';
          st.tui.actCat = idx;
          st.tui.actCursor = 0;
          st.tui.status = '';
          renderAll();
        }
      });
    });
    termScreenEl.querySelectorAll('[data-brfilter]').forEach((el) => {
      el.addEventListener('click', () => {
        if (st.tui && st.tui.kind === 'pr-br') {
          st.tui.filter = el.dataset.brfilter;
          st.tui.cursor = 0;
          st.tui.status = '';
          renderAll();
        }
      });
    });
    termScreenEl.querySelectorAll('[data-copyleft]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.dataset.copyleft);
        if (st.tui && st.tui.kind === 'copy' && !Number.isNaN(idx)) {
          st.tui.panel = 'origin';
          st.tui.originCursor = idx;
          handleTuiKey(' ');
        }
      });
    });
    termScreenEl.querySelectorAll('[data-copyright]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.dataset.copyright);
        if (st.tui && st.tui.kind === 'copy' && !Number.isNaN(idx)) {
          st.tui.panel = 'dest';
          st.tui.destCursor = idx;
          handleTuiKey(st.tui.destLevel === 'folders' ? ' ' : 'ArrowRight');
        }
      });
    });
    termScreenEl.querySelectorAll('[data-copybranch]').forEach((el) => {
      el.addEventListener('click', () => {
        if (st.tui && st.tui.kind === 'copy' && st.tui.step === 'confirm') {
          st.tui.createNewBranch = el.dataset.copybranch === 'new';
          renderAll();
        }
      });
    });
    termScreenEl.querySelectorAll('[data-linear-pick]').forEach((el) => {
      el.addEventListener('click', () => {
        const it = st.linear.backlog.find((b) => b.id === el.dataset.linearPick);
        if (!it || !st.tui) return;
        if (st.tui.kind === 'branch' && st.tui.mode === 'create') {
          st.tui.newName = suggestSlugFromLinear(it);
          st.tui.newTitle = `feat/${it.id}: ${it.title}`;
          renderAll();
        } else if (st.tui.kind === 'commit' && st.tui.step === 'desc') {
          if (!st.tui.desc.includes(it.id)) {
            st.tui.desc = `${it.id} ${st.tui.desc}`.trim();
          }
          renderAll();
        }
      });
    });
    termScreenEl.querySelectorAll('[data-openstale]').forEach((el) => {
      el.addEventListener('click', () => {
        if (st.tui && st.tui.kind === 'dashboard') {
          openPrBrTui('pr');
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
        } else if (st.tui.kind === 'pr-br') {
          st.tui.cursor = idx;
          handleTuiKey(' ');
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
        } else if (st.tui.kind === 'linear') {
          st.tui.cursor = idx;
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
        '<span class="t-bold t-cyan">repos v2.3.0</span> — Comandos disponibles en el simulador:\n' +
        '  <span class="t-cyan">repos</span>                        Panel multi-repositorio ([Vista] · [Descargar] · [Acciones] por categorías)\n' +
        '  <span class="t-cyan">repos linear [login|link|backlog|status|logout]</span> Integración opcional con Linear (Backlog + autocompletado)\n' +
        '  <span class="t-cyan">repos branch</span>                 Selector interactivo de ramas (cambiar / borrar / Ctrl+N crear)\n' +
        '  <span class="t-cyan">repos new branch [rama]</span>      Crea rama + PR draft (equivalente a repos branch new)\n' +
        '  <span class="t-cyan">repos delete branch [rama]</span>   Elimina rama en local y origin (equivalente a repos branch delete)\n' +
        '  <span class="t-cyan">repos focus / into / unfocus</span> Enfoque de carpetas por rama y anclados ★\n' +
        '  <span class="t-cyan">repos commit</span>                 Asistente de commit (PR a ready → In Process)\n' +
        '  <span class="t-cyan">repos to</span>                     Enviar cambios a rama destino (test/staging)\n' +
        '  <span class="t-cyan">repos copy [&lt;orig&gt; to &lt;dest&gt;]</span> Explorador 2 paneles para copiar/mover archivos entre repos o ramas\n' +
        '  <span class="t-cyan">repos pr / pr br</span>             Hub de PRs y limpieza de ramas locales sin remoto (PR cerrados / sin PR)\n' +
        '  <span class="t-cyan">repos review / inbox / returned</span> Atajos directos del ciclo de Pull Requests\n' +
        '  <span class="t-cyan">repos upgrade [--check]</span>      Comprobar/actualizar repos (auto-actualización discreta cada 6h)\n' +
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
      st.shellLines.push('2.3.0');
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
        if (!st.repos.some((r) => r.visible) && st.cwd.length > 0) {
          setCwdSegments([]);
          st.shellLines.push('<span class="t-cyan">↪ Sin sub-repos visibles: terminal redirigida al repositorio raíz (~/acme-workspace).</span>');
        }
      } else {
        st.shellLines.push(`<span class="t-red">Repo no encontrado: ${esc(parts[2])}</span>`);
      }
      renderAll();
      return;
    }
    if (sub === 'linear') {
      const lSub = (parts[2] || '').toLowerCase();
      if (!lSub) {
        openLinearTui();
        return;
      }
      if (lSub === 'logout' || lSub === 'logouth') {
        st.linear.authenticated = false;
        st.rootConfig.linear = null;
        st.shellLines.push(
          hasJson
            ? `<span class="t-green">${esc(JSON.stringify({ ok: true, data: { loggedOut: true } }, null, 2))}</span>`
            : '<span class="t-green">✓ Sesión de Linear cerrada (linear-auth.json eliminado). Modo resiliente activo: 0 llamadas de red.</span>'
        );
        renderAll();
        return;
      }
      if (lSub === 'login') {
        st.linear.authenticated = true;
        st.rootConfig.linear = { teamKey: st.linear.teamKey, teamName: st.linear.teamName, projectName: st.linear.projectName };
        st.shellLines.push('<span class="t-green">✓ Personal API Key de Linear guardada en linear-auth.json (0600) · Usuario: @dev-lead.</span>');
        renderAll();
        return;
      }
      if (lSub === 'link') {
        if (!st.linear.authenticated) {
          st.shellLines.push('<span class="t-yellow">Primero conecta tu Personal API Key con "repos linear login".</span>');
        } else {
          st.rootConfig.linear = { teamKey: st.linear.teamKey, teamName: st.linear.teamName, projectName: st.linear.projectName };
          st.shellLines.push(`<span class="t-green">✓ Proyecto Linear vinculado en repos.config.json: ${esc(st.linear.teamKey)} · ${esc(st.linear.projectName)}.</span>`);
        }
        renderAll();
        return;
      }
      if (lSub === 'status') {
        const payload = {
          authenticated: st.linear.authenticated,
          user: st.linear.authenticated ? st.linear.userName : null,
          project: st.rootConfig.linear || null,
          backlogCount: st.linear.authenticated && st.rootConfig.linear ? st.linear.backlog.length : 0,
        };
        st.shellLines.push(
          hasJson
            ? `<span class="t-green">${esc(JSON.stringify({ ok: true, data: payload }, null, 2))}</span>`
            : payload.authenticated
              ? `<span class="t-green">✓ Linear conectado (@${esc(st.linear.userName)})</span> · Proyecto: <span class="t-cyan">${esc(st.linear.teamKey)} / ${esc(st.linear.projectName)}</span> (${payload.backlogCount} tareas en Backlog)`
              : '<span class="t-dim">Linear no configurado (opcional). Ejecuta "repos linear login" cuando desees activarlo.</span>'
        );
        renderAll();
        return;
      }
      if (lSub === 'backlog') {
        if (!st.linear.authenticated || !st.rootConfig.linear) {
          st.shellLines.push(
            hasJson
              ? `<span class="t-green">${esc(JSON.stringify({ ok: true, data: { configured: false, issues: [] } }, null, 2))}</span>`
              : '<span class="t-dim">Linear no está conectado. Ejecuta "repos linear login" para consultar tu Backlog.</span>'
          );
          renderAll();
          return;
        }
        if (hasJson) {
          st.shellLines.push(`<span class="t-green">${esc(JSON.stringify({ ok: true, data: { team: st.linear.teamKey, project: st.linear.projectName, issues: st.linear.backlog } }, null, 2))}</span>`);
        } else {
          st.shellLines.push(`<span class="t-bold t-cyan">Backlog Linear · ${esc(st.linear.teamKey)} (${esc(st.linear.projectName)})</span>`);
          st.linear.backlog.forEach((it) => {
            st.shellLines.push(`  <span class="t-cyan">${esc(pad(it.id, 10))}</span> ${esc(it.title)} <span class="t-dim">[${esc(it.priority)}]</span>`);
          });
        }
        renderAll();
        return;
      }
      openLinearTui();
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
            : '<span class="t-dim">[██████████] 5/5 (100%) Sincronizando todas las ramas...</span>\n<span class="t-green">✓ Sync masivo completado: api-gateway (main +2), frontend-web (develop +1).</span>');
          renderAll();
          return;
        }
        openMassSyncConfirmTui();
        return;
      }
      st.repos.forEach((r) => { r.pendingPull = 0; });
      if (!hasJson) {
        st.shellLines.push('<span class="t-dim">[██████████] 5/5 (100%) Sincronizando repos de trabajo...</span>');
      }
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
      if (prSub === 'br' || prSub === 'branches' || prSub === 'prune') {
        if (hasJson) {
          st.shellLines.push(`<span class="t-green">${esc(JSON.stringify({ ok: true, data: { candidates: st.staleBranches, deleted: [] } }, null, 2))}</span>`);
          renderAll();
          return;
        }
        const f = parts.includes('--pr-only') ? 'pr' : parts.includes('--without-pr') ? 'no-pr' : 'all';
        openPrBrTui(f);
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
    if (sub === 'upgrade' || sub === 'self-update') {
      const checkOnly = parts.includes('--check');
      const payload = {
        checked: true,
        updated: false,
        upToDate: true,
        currentVersion: '2.3.0',
        latestVersion: '2.3.0',
        mode: 'binary',
        autoUpdateIntervalHours: 6,
      };
      if (hasJson) {
        st.shellLines.push(`<span class="t-green">${esc(JSON.stringify({ ok: true, data: payload }, null, 2))}</span>`);
      } else if (checkOnly) {
        st.shellLines.push('<span class="t-green">✓ repos v2.3.0 está actualizado (última release: v2.3.0).</span>');
        st.shellLines.push('<span class="t-dim">ℹ Auto-actualización discreta activa en segundo plano cada 6h (REPOS_NO_AUTO_UPDATE=1 para desactivar).</span>');
      } else {
        st.shellLines.push('<span class="t-green">✓ repos v2.3.0 ya está en la última versión.</span>');
      }
      renderAll();
      return;
    }
    if (sub === 'copy' || sub === 'cp') {
      const rawArgs = parts.slice(2).filter((p) => !p.startsWith('-'));
      const toIdx = rawArgs.findIndex((p) => p.toLowerCase() === 'to');
      const originArg = toIdx >= 0 ? rawArgs[0] : rawArgs[0];
      const destRaw = toIdx >= 0 ? rawArgs[toIdx + 1] : rawArgs[1];
      let destRepo = null;
      let destBranch = '';
      let destFolder = '';
      if (destRaw) {
        const cIdx = destRaw.indexOf(':');
        if (cIdx > 0) {
          destRepo = destRaw.slice(0, cIdx);
          const rest = destRaw.slice(cIdx + 1);
          const sIdx = rest.indexOf('/');
          destBranch = sIdx > 0 ? rest.slice(0, sIdx) : rest;
          destFolder = sIdx > 0 ? rest.slice(sIdx + 1) : '';
        } else {
          destRepo = destRaw;
        }
      }
      const mode = parts.includes('--move') ? 'move' : 'copy';
      if (hasJson || (parts.includes('-y') && originArg && destRepo)) {
        const nbIdx = parts.indexOf('--new-branch');
        const targetBranch = nbIdx > 0 && parts[nbIdx + 1] ? parts[nbIdx + 1] : (destBranch || 'main');
        const payload = {
          mode,
          destRepoName: destRepo || 'api-gateway',
          targetBranch,
          createdNewBranch: Boolean(nbIdx > 0 && parts[nbIdx + 1]),
          destSubfolder: destFolder,
          copiedFiles: [destFolder ? `${destFolder}/${originArg || 'utils.ts'}` : (originArg || 'utils.ts')],
          commitMessage: `chore/${mode} ${originArg || 'utils.ts'} from ${st.activeRepo || 'frontend-web'}`,
          pushed: !parts.includes('--no-push'),
        };
        if (hasJson) {
          st.shellLines.push(`<span class="t-green">${esc(JSON.stringify({ ok: true, data: payload }, null, 2))}</span>`);
        } else {
          st.shellLines.push(
            `<span class="t-green">✓ ${payload.copiedFiles.length} archivo(s) ${mode === 'move' ? 'movido(s)' : 'copiado(s)'} → ${esc(payload.destRepoName)}:${esc(payload.targetBranch)}${payload.destSubfolder ? `/${esc(payload.destSubfolder)}` : ''} (sincronizado con remoto).</span>`
          );
        }
        renderAll();
        return;
      }
      openCopyTui({
        originArg,
        destRepo,
        destBranch,
        destFolder,
        mode,
      });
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
        const anyVisible = st.repos.some((r) => r.visible);
        if (!anyVisible && st.cwd.length > 0) {
          setCwdSegments([]);
          exitTui('<span class="t-cyan">↪ Sin sub-repos seleccionados: terminal redirigida al repo raíz (~/acme-workspace).</span>');
          return;
        }
        exitTui('<span class="t-dim">Saliste del panel de repos. Escribe un comando o usa los botones superiores.</span>');
        return;
      }
      if (key === 'ArrowRight' || key === 'Tab') {
        const cats = getDashboardActionCategories();
        if (t.tab === 'view') {
          t.tab = 'download';
        } else if (t.tab === 'download') {
          t.tab = 'actions';
          t.actCat = 0;
        } else if ((t.actCat || 0) < cats.length - 1) {
          t.actCat = (t.actCat || 0) + 1;
        } else {
          t.tab = 'view';
          t.actCat = 0;
        }
        t.actCursor = 0;
        t.status = '';
        renderAll();
        return;
      }
      if (key === 'ArrowLeft') {
        const cats = getDashboardActionCategories();
        if (t.tab === 'view') {
          t.tab = 'actions';
          t.actCat = Math.max(0, cats.length - 1);
        } else if (t.tab === 'download') {
          t.tab = 'view';
        } else if ((t.actCat || 0) > 0) {
          t.actCat = (t.actCat || 0) - 1;
        } else {
          t.tab = 'download';
        }
        t.actCursor = 0;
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
        } else if (key === 'b' || key === 'B') {
          openPrBrTui('pr');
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
        const cats = getDashboardActionCategories();
        const safeCat = Math.min(t.actCat || 0, Math.max(0, cats.length - 1));
        const acts = cats[safeCat] ? cats[safeCat].items : [];
        if (key === 'ArrowUp') {
          t.actCursor = Math.max(0, (t.actCursor || 0) - 1);
        } else if (key === 'ArrowDown') {
          t.actCursor = Math.min(Math.max(0, acts.length - 1), (t.actCursor || 0) + 1);
        } else if (key >= '1' && key <= '9') {
          const idx = Number(key) - 1;
          if (idx < cats.length) {
            t.actCat = idx;
            t.actCursor = 0;
            t.status = '';
          }
        } else if (key === 's' || key === 'S') {
          t.tab = 'download';
          t.status = '';
        } else if (key === 'Enter') {
          const act = acts[Math.min(t.actCursor || 0, Math.max(0, acts.length - 1))];
          if (!act) return;
          if (act.id === 'sync') {
            st.repos.forEach((r) => { r.pendingPull = 0; });
            t.overlay = 'log';
            t.logTitle = `Sync terminado · ${st.repos.length} ok · 0 errores`;
            t.logLines = st.repos.map((r) => `✓ ${pad(r.name, 20)} al día`);
          } else if (act.id === 'sync-all') {
            t.overlay = 'mass-sync';
          } else if (act.id === 'refresh') {
            t.status = `Workspace (${st.rootConfig.workspaceFile}) y .git/info/exclude reaplicados.`;
          } else if (act.id === 'copy') {
            openCopyTui();
            return;
          } else if (act.id === 'select') {
            t.tab = 'download';
            t.status = '';
          } else if (act.id === 'update') {
            const totalRepos = st.repos.length + st.catalogExtras.length;
            t.overlay = 'log';
            t.logTitle = 'Catálogo de GitHub actualizado';
            t.logLines = [`✓ ${totalRepos} repo(s) encontrados en ${st.rootConfig.org} (${st.catalogExtras.length} sin descargar).`];
          } else if (act.id === 'ext') {
            t.overlay = 'log';
            t.logTitle = 'Extensiones recomendadas';
            t.logLines = ['✓ Instaladas desde .vscode/extensions.json (0 errores).'];
          } else if (act.id === 'clean') {
            t.status = 'No hay carpetas locales para limpiar.';
          } else if (act.id === 'prune-branches' || act.id === 'pr-br') {
            openPrBrTui('all');
            return;
          } else if (act.id === 'upgrade') {
            t.overlay = 'log';
            t.logTitle = 'Actualización de repos';
            t.logLines = [
              '✓ repos v2.3.0 ya está en la última versión.',
              'ℹ La CLI comprueba y aplica actualizaciones discretamente en segundo plano cada 6h.',
            ];
          } else if (act.id === 'config') {
            openConfigTui();
            return;
          } else if (act.id === 'linear') {
            openLinearTui();
            return;
          } else if (act.id === 'open') {
            t.status = `Abriendo ${st.rootConfig.workspaceFile} en ${st.rootConfig.editor}...`;
          } else if (act.id === 'docs') {
            t.status = 'Documentación generada: CLI_CONFIG_GUIDE.md';
          } else if (act.id === 'branch') {
            openBranchTui();
            return;
          } else if (act.id === 'focus') {
            openFocusTui();
            return;
          } else if (act.id === 'pr') {
            openPrHubTui();
            return;
          } else if (act.id === 'doctor') {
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

    // --- Linear Panel ---
    if (t.kind === 'linear') {
      if (key === 'Escape' || key === 'q' || key === 'Q') {
        exitTui();
        return;
      }
      if (t.view === 'login' || !st.linear.authenticated) {
        if (key === 'Enter') {
          st.linear.authenticated = true;
          st.rootConfig.linear = { teamKey: st.linear.teamKey, teamName: st.linear.teamName, projectName: st.linear.projectName };
          t.view = 'backlog';
          t.cursor = 0;
          t.status = '✓ Linear conectado y proyecto DEV vinculado.';
          renderAll();
        }
        return;
      }
      if (key === 'ArrowUp') t.cursor = Math.max(0, t.cursor - 1);
      else if (key === 'ArrowDown') t.cursor = Math.min(Math.max(0, st.linear.backlog.length - 1), t.cursor + 1);
      else if (key === 'x' || key === 'X') {
        st.linear.authenticated = false;
        st.rootConfig.linear = null;
        t.view = 'login';
        t.status = '';
      } else if (key === 'Enter') {
        const it = st.linear.backlog[t.cursor];
        if (it) {
          openBranchTui('create', {
            name: suggestSlugFromLinear(it),
            title: `feat/${it.id}: ${it.title}`,
          });
          return;
        }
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
      else if (key === 'ArrowDown') t.cursor = Math.min(5, t.cursor + 1);
      else if (key === 'Enter') {
        if (t.cursor === 0) { openPrReviewTui(); return; }
        if (t.cursor === 1) { openPrInboxTui(); return; }
        if (t.cursor === 2) { openPrReturnedTui(); return; }
        if (t.cursor === 5) { openPrBrTui('all'); return; }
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

    // --- PR Stale Branches (`repos pr br`) ---
    if (t.kind === 'pr-br') {
      const all = st.staleBranches;
      const filtered = t.filter === 'pr' ? all.filter((b) => b.kind !== 'no-pr') : t.filter === 'no-pr' ? all.filter((b) => b.kind === 'no-pr') : all;
      if (key === 'Escape' || key === 'q' || key === 'Q') { exitTui(); return; }
      if (key === 'ArrowRight' || key === 'Tab') {
        t.filter = t.filter === 'all' ? 'pr' : t.filter === 'pr' ? 'no-pr' : 'all';
        t.cursor = 0;
        t.status = '';
      } else if (key === 'ArrowLeft') {
        t.filter = t.filter === 'all' ? 'no-pr' : t.filter === 'no-pr' ? 'pr' : 'all';
        t.cursor = 0;
        t.status = '';
      } else if (key === 'ArrowUp') {
        t.cursor = Math.max(0, (t.cursor || 0) - 1);
      } else if (key === 'ArrowDown') {
        t.cursor = Math.min(Math.max(0, filtered.length - 1), (t.cursor || 0) + 1);
      } else if (key === ' ') {
        const item = filtered[Math.min(t.cursor || 0, Math.max(0, filtered.length - 1))];
        if (item) {
          item.checked = !item.checked;
          t.status = '';
        }
      } else if (key === 'a' || key === 'A') {
        const allChecked = filtered.every((b) => b.checked);
        filtered.forEach((b) => { b.checked = !allChecked; });
        t.status = '';
      } else if (key === 'Enter') {
        const toDelete = all.filter((b) => b.checked);
        if (!toDelete.length) {
          t.status = 'Marca al menos una rama con Espacio (o pulsa Esc/q para salir).';
        } else {
          const names = toDelete.map((b) => b.branch);
          st.staleBranches = all.filter((b) => !b.checked);
          exitTui(`<span class="t-green">✓ Ramas locales borradas (${names.length}): ${esc(names.join(', '))}</span>`);
          return;
        }
      }
      renderAll();
      return;
    }

    // --- Copy / Move 2-panel explorer (`repos copy`) ---
    if (t.kind === 'copy') {
      const destBranches = ['main', 'develop', 'feat/shared-ui'];
      const destFolders = ['', 'src', 'src/shared', 'packages/utils'];
      if (t.step === 'confirm') {
        if (key === 'Escape') { t.step = 'explore'; renderAll(); return; }
        if (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'ArrowUp' || key === 'ArrowDown' || key === ' ') {
          t.createNewBranch = !t.createNewBranch;
          renderAll();
          return;
        }
        if (t.createNewBranch && key === 'Backspace') {
          t.newBranchName = t.newBranchName.slice(0, -1);
          renderAll();
          return;
        }
        if (t.createNewBranch && key.length === 1 && key > ' ') {
          t.newBranchName += key;
          renderAll();
          return;
        }
        if (key === 'Enter') {
          const sel = t.entries.filter((e) => e.checked);
          const targetBranch = t.createNewBranch ? (t.newBranchName || 'feat/copy-files') : t.destBranch;
          const verb = t.mode === 'move' ? 'movido(s)' : 'copiado(s)';
          exitTui(
            `<span class="t-green">✓ ${sel.length} elemento(s) ${verb} → ${esc(t.destRepo)}:${esc(targetBranch)}${t.destFolder ? `/${esc(t.destFolder)}` : ''} · commit creado y sincronizado con origin/${esc(targetBranch)}.</span>`
          );
          return;
        }
        return;
      }

      if (key === 'Escape' || key === 'q' || key === 'Q') { exitTui(); return; }
      if (key === 'Tab') { t.panel = t.panel === 'origin' ? 'dest' : 'origin'; t.status = ''; renderAll(); return; }
      if (key === 'm' || key === 'M') { t.mode = t.mode === 'copy' ? 'move' : 'copy'; t.status = `Modo: ${t.mode === 'move' ? 'MOVER' : 'COPIAR'}`; renderAll(); return; }

      if (t.panel === 'origin') {
        if (key === 'ArrowUp') t.originCursor = Math.max(0, t.originCursor - 1);
        else if (key === 'ArrowDown') t.originCursor = Math.min(t.entries.length - 1, t.originCursor + 1);
        else if (key === ' ') {
          const it = t.entries[t.originCursor];
          if (it) it.checked = !it.checked;
        } else if (key === 'Enter') {
          if (!t.entries.some((e) => e.checked)) t.status = 'Marca al menos un archivo o carpeta con Espacio.';
          else if (!t.destRepo || !t.destBranch) { t.panel = 'dest'; t.status = 'Elige repo y rama destino en el panel derecho.'; }
          else { t.step = 'confirm'; t.status = ''; }
        }
      } else {
        const listLen = t.destLevel === 'repos' ? st.repos.length : t.destLevel === 'branches' ? destBranches.length : destFolders.length;
        if (key === 'ArrowUp') t.destCursor = Math.max(0, t.destCursor - 1);
        else if (key === 'ArrowDown') t.destCursor = Math.min(Math.max(0, listLen - 1), t.destCursor + 1);
        else if (key === 'ArrowLeft') {
          if (t.destLevel === 'folders') { t.destLevel = 'branches'; t.destCursor = 0; }
          else if (t.destLevel === 'branches') { t.destLevel = 'repos'; t.destCursor = 0; }
        } else if (key === 'ArrowRight' || key === ' ' || key === 'Enter') {
          if (t.destLevel === 'repos') {
            const r = st.repos[t.destCursor];
            if (r) { t.destRepo = r.name; t.destLevel = 'branches'; t.destCursor = 0; }
          } else if (t.destLevel === 'branches') {
            const b = destBranches[t.destCursor];
            if (b) { t.destBranch = b; t.destLevel = 'folders'; t.destCursor = 0; }
          } else if (key === ' ') {
            t.destFolder = destFolders[t.destCursor] || '';
          } else if (key === 'Enter') {
            t.destFolder = destFolders[t.destCursor] || '';
            if (!t.entries.some((e) => e.checked)) { t.panel = 'origin'; t.status = 'Marca archivos en ORIGEN con Espacio.'; }
            else { t.step = 'confirm'; t.status = ''; }
          }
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
      const suggestions = ['repos ', 'repos linear', 'repos linear backlog', 'repos linear status', 'repos linear logout', 'repos new branch feat/DEV-104', 'repos delete branch ', 'repos new pr', 'repos branch', 'repos focus', 'repos commit', 'repos to', 'repos review', 'repos inbox', 'repos returned', 'repos pr', 'repos doctor', 'repos config', 'repos sync --all', 'repos list --json', 'repos open '];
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
      if (!chip.dataset.run) return;
      st.tui = null;
      st.inputBuf = '';
      runShellCommand(chip.dataset.run);
      termScreenEl.focus();
    });
  });

  // Product spotlight CTAs that jump straight to the live simulator
  document.querySelectorAll('[data-sim-launch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cmd = btn.dataset.simLaunch;
      if (!cmd) return;
      const simSection = document.getElementById('simulador');
      if (simSection) simSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
      st.tui = null;
      st.inputBuf = '';
      runShellCommand(cmd);
      termScreenEl.focus();
    });
  });

  // VS Code DX Activity Bar interactive switcher
  document.querySelectorAll('[data-act-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const view = btn.dataset.actView || 'explorer';
      st.ext.sidebarView = view;
      if (view === 'kanban') st.activeFile = '__ext_board__';
      else if (view === 'review') st.activeFile = '__ext_explorer__';
      renderIDE();
    });
  });

  // VS Code Extension demo launchers (Circuito / PR Kanban / Visor y Comparador)
  document.querySelectorAll('[data-ext-launch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.extLaunch;
      const simSection = document.getElementById('simulador');
      if (simSection) simSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (target === 'circuit') {
        st.ext.sidebarView = 'circuit';
      } else if (target === 'board') {
        st.ext.sidebarView = 'kanban';
        st.activeFile = '__ext_board__';
      } else {
        st.ext.sidebarView = 'review';
        st.activeFile = '__ext_explorer__';
        st.ext.fileIdx = 0;
        st.ext.cursorLine = 6;
      }
      renderIDE();
    });
  });

  // Status bar PR click opens Panel 2 Tablero PRs in the simulated VS Code editor
  sbPrsEl?.addEventListener('click', () => {
    st.activeFile = '__ext_board__';
    renderIDE();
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

  // Boot directly into requested view via URL query (?run=... or ?ext=...) or default dashboard TUI
  const bootParams = new URLSearchParams(window.location.search);
  const bootExt = bootParams.get('ext');
  const bootRun = bootParams.get('run');
  if (bootExt === 'circuit') {
    openDashboardTui('view');
    st.ext.sidebarView = 'circuit';
    renderIDE();
  } else if (bootExt === 'board') {
    openDashboardTui('view');
    st.ext.sidebarView = 'kanban';
    st.activeFile = '__ext_board__';
    renderIDE();
  } else if (bootExt === 'explorer') {
    openDashboardTui('view');
    st.ext.sidebarView = 'review';
    st.activeFile = '__ext_explorer__';
    st.ext.fileIdx = 0;
    st.ext.cursorLine = 6;
    renderIDE();
  } else if (bootRun) {
    st.tui = null;
    st.inputBuf = '';
    runShellCommand(bootRun);
  } else {
    openDashboardTui('view');
  }
})();
