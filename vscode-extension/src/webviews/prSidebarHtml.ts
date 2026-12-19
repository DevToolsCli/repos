export function buildPrSidebarHtml(nonce: string): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Repos DX · Pull Requests</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: var(--vscode-font-family, "Segoe UI", sans-serif);
      font-size: 12px;
      color: var(--vscode-foreground);
      background: var(--vscode-sideBar-background);
      overflow-x: hidden;
      display: flex;
      flex-direction: column;
      height: 100vh;
    }
    .top {
      position: sticky;
      top: 0;
      z-index: 15;
      background: var(--vscode-sideBar-background);
      border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.22));
      padding: 6px 8px;
      display: flex;
      flex-direction: column;
      gap: 5px;
      flex-shrink: 0;
    }
    .row { display: flex; gap: 4px; align-items: center; }
    .sel {
      flex: 1;
      min-width: 0;
      height: 24px;
      background: var(--vscode-dropdown-background);
      color: var(--vscode-dropdown-foreground);
      border: 1px solid var(--vscode-dropdown-border, rgba(128,128,128,0.35));
      border-radius: 2px;
      padding: 2px 6px;
      font-size: 11.5px;
      font-family: inherit;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      height: 24px;
      background: var(--vscode-button-secondaryBackground);
      color: var(--vscode-button-secondaryForeground);
      border: 1px solid var(--vscode-contrastBorder, rgba(128,128,128,0.25));
      border-radius: 2px;
      padding: 0 7px;
      font-size: 11px;
      font-family: inherit;
      cursor: pointer;
      white-space: nowrap;
    }
    .btn:hover { background: var(--vscode-button-secondaryHoverBackground); }
    .btn-primary {
      flex: 1;
      justify-content: space-between;
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border-color: transparent;
      font-weight: 600;
      padding: 0 8px;
      min-width: 0;
    }
    .btn-primary:hover { background: var(--vscode-button-hoverBackground); }
    .btn-mode { flex: 1; }
    .btn-mode.on {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border-color: transparent;
      font-weight: 600;
    }
    .btn-warn {
      color: var(--vscode-editorWarning-foreground, #cca700);
      border-color: color-mix(in srgb, var(--vscode-editorWarning-foreground, #cca700) 45%, transparent);
    }
    .btn-danger {
      color: var(--vscode-editorError-foreground, #f14c4c);
      border-color: color-mix(in srgb, var(--vscode-editorError-foreground, #f14c4c) 45%, transparent);
    }
    .cta-badges { display: inline-flex; gap: 3px; align-items: center; }
    .cta-pill {
      font-size: 10px;
      font-weight: 700;
      padding: 0 5px;
      border-radius: 3px;
      line-height: 1.5;
    }
    .cta-pill.mine { background: #d29922; color: #111; }
    .cta-pill.open { background: rgba(255,255,255,0.22); color: inherit; }

    .meta-line {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 10.5px;
      color: var(--vscode-descriptionForeground);
    }
    .mono { font-family: var(--vscode-editor-font-family, monospace); }
    .ctx-repo {
      font-family: var(--vscode-editor-font-family, monospace);
      color: var(--vscode-textLink-foreground, #3794ff);
      font-weight: 600;
    }
    .branch-txt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
    .badges { display: inline-flex; gap: 4px; align-items: center; flex-shrink: 0; }
    .b-ok { color: var(--vscode-gitDecoration-addedResourceForeground, #3fb950); font-weight: 600; }
    .b-err { color: var(--vscode-gitDecoration-deletedResourceForeground, #f14c4c); font-weight: 600; }
    .b-warn { color: var(--vscode-editorWarning-foreground, #cca700); font-weight: 600; }

    .counters {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 4px;
      padding: 8px;
      border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.18));
    }
    .tile {
      background: var(--vscode-editorWidget-background, var(--vscode-editor-background));
      border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.24));
      border-radius: 3px;
      padding: 5px 7px;
      cursor: pointer;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 4px;
      user-select: none;
    }
    .tile:hover { border-color: var(--vscode-focusBorder); }
    .tile.mine { border-left: 2px solid var(--vscode-focusBorder, #007acc); }
    .tile-lbl { font-size: 10.5px; color: var(--vscode-descriptionForeground); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tile-val {
      font-size: 10.5px;
      font-weight: 700;
      padding: 0 5px;
      border-radius: 10px;
      background: var(--vscode-badge-background);
      color: var(--vscode-badge-foreground);
    }

    .scroll-body {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
    }
    .sec-hd {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 6px 9px;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--vscode-sideBarSectionHeader-foreground, var(--vscode-descriptionForeground));
      background: var(--vscode-sideBarSectionHeader-background, transparent);
      border-top: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.18));
      border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.18));
      cursor: pointer;
      user-select: none;
    }
    .prog-wrap {
      height: 2px;
      background: rgba(128,128,128,0.2);
      width: 100%;
    }
    .prog-fill {
      height: 100%;
      background: var(--vscode-gitDecoration-addedResourceForeground, #3fb950);
      transition: width 160ms ease;
    }
    .nav-item {
      padding: 5px 9px;
      border-bottom: 1px solid rgba(128,128,128,0.08);
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .nav-item:hover { background: var(--vscode-list-hoverBackground); }
    .nav-item.active {
      background: var(--vscode-list-activeSelectionBackground, rgba(71, 158, 245, 0.22));
      color: var(--vscode-list-activeSelectionForeground, inherit);
    }
    .nav-item.is-viewed { opacity: 0.65; }
    .nav-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 5px;
      min-width: 0;
    }
    .nav-left {
      display: flex;
      align-items: center;
      gap: 5px;
      min-width: 0;
      flex: 1;
    }
    .nav-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 11.5px;
      font-weight: 500;
    }
    .nav-dir {
      font-size: 10px;
      color: var(--vscode-descriptionForeground);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .st-letter { font-weight: 700; width: 12px; text-align: center; flex-shrink: 0; font-size: 10.5px; }
    .st-added { color: var(--vscode-gitDecoration-addedResourceForeground, #3fb950); }
    .st-modified { color: var(--vscode-gitDecoration-modifiedResourceForeground, #3794ff); }
    .st-deleted { color: var(--vscode-gitDecoration-deletedResourceForeground, #f14c4c); }
    .st-renamed { color: var(--vscode-textPreformat-foreground, #c4a0ff); }

    .tag {
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 9.5px;
      padding: 0 4px;
      border-radius: 2px;
      white-space: nowrap;
      font-weight: 600;
      border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.3));
    }
    .tag-added { color: var(--vscode-gitDecoration-addedResourceForeground, #3fb950); }
    .tag-deleted { color: var(--vscode-gitDecoration-deletedResourceForeground, #f14c4c); }
    .tag-infra { color: var(--vscode-editorWarning-foreground, #cca700); }
    .tag-rewrite { color: var(--vscode-textPreformat-foreground, #c4a0ff); }
    .tag-ghost { color: var(--vscode-textLink-foreground, #3794ff); }

    .mini-icon-btn {
      background: transparent;
      border: 1px solid rgba(128,128,128,0.28);
      border-radius: 2px;
      color: var(--vscode-descriptionForeground);
      font-size: 10px;
      padding: 0 4px;
      height: 18px;
      cursor: pointer;
      flex-shrink: 0;
    }
    .mini-icon-btn:hover { border-color: var(--vscode-focusBorder); color: var(--vscode-foreground); }
    .mini-icon-btn.on {
      border-color: var(--vscode-gitDecoration-addedResourceForeground, #3fb950);
      color: var(--vscode-gitDecoration-addedResourceForeground, #3fb950);
      font-weight: 700;
    }

    .footer {
      border-top: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.22));
      background: var(--vscode-sideBar-background);
      padding: 6px 8px;
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 4px;
      flex-shrink: 0;
    }
    .hint {
      padding: 14px 10px;
      text-align: center;
      color: var(--vscode-descriptionForeground);
      font-size: 11.5px;
      line-height: 1.5;
    }
    .link-btn {
      background: transparent;
      border: none;
      color: var(--vscode-textLink-foreground, #3794ff);
      font-size: 11px;
      font-family: inherit;
      cursor: pointer;
      padding: 0;
      margin-top: 6px;
    }
    .link-btn:hover { text-decoration: underline; }
    .rl-box {
      margin: 8px;
      padding: 10px;
      border-radius: 4px;
      background: var(--vscode-editorWidget-background, var(--vscode-editor-background));
      border: 1px solid color-mix(in srgb, var(--vscode-editorWarning-foreground, #cca700) 55%, rgba(128,128,128,0.3));
      border-left: 3px solid var(--vscode-editorWarning-foreground, #cca700);
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .rl-box-title { font-weight: 700; font-size: 11.5px; color: var(--vscode-editorWarning-foreground, #cca700); }
    .rl-box-timer {
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 15px;
      font-weight: 700;
      color: var(--vscode-foreground);
    }
    .rl-box-timer.ready { color: var(--vscode-gitDecoration-addedResourceForeground, #3fb950); }
    .rl-box-desc { font-size: 11px; color: var(--vscode-descriptionForeground); line-height: 1.45; }
    .rl-degraded-note {
      margin: 6px 8px 0;
      padding: 6px 8px;
      border-radius: 3px;
      background: rgba(71, 158, 245, 0.12);
      border: 1px solid rgba(71, 158, 245, 0.35);
      font-size: 10.5px;
      color: var(--vscode-descriptionForeground);
      line-height: 1.4;
    }
    .lin-wrap {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-height: 0;
    }
    .lin-search-row {
      padding: 6px 8px 4px;
    }
    .lin-inp {
      width: 100%;
      height: 23px;
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.35));
      border-radius: 2px;
      padding: 2px 6px;
      font-size: 11px;
      font-family: inherit;
    }
    .lin-list {
      display: flex;
      flex-direction: column;
      padding: 2px 6px 10px;
      gap: 4px;
    }
    .lin-item {
      background: var(--vscode-editorWidget-background, var(--vscode-editor-background));
      border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.22));
      border-left: 2px solid #5e6ad2;
      border-radius: 3px;
      padding: 5px 7px;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .lin-item:hover {
      border-color: var(--vscode-focusBorder);
      background: var(--vscode-list-hoverBackground);
    }
    .lin-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .lin-code {
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 10.5px;
      font-weight: 700;
      color: #8b95ff;
    }
    .lin-prio {
      font-size: 9.5px;
      color: var(--vscode-descriptionForeground);
    }
    .lin-title {
      font-size: 11.5px;
      font-weight: 500;
      line-height: 1.3;
      color: var(--vscode-foreground);
    }
  </style>
</head>
<body>
  <div id="root" style="display:flex;flex-direction:column;height:100vh;">
    <div class="hint">Cargando Pull Requests...</div>
  </div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    let boardState = null;
    let detailState = null;
    let activeFileIdx = 0;
    let compareMode = 'guide';
    let commitsCollapsed = false;
    let viewedFiles = new Set();
    let activeRepoDir = null;
    let activeRepoName = null;
    let activeBranch = '';
    let rlTimer = null;
    let sbRefreshing = false;
    let sbActionBusy = null;
    let linearSearch = '';

    function formatWait(ms) {
      const s = Math.max(0, Math.ceil(ms / 1000));
      if (s === 0) return '0s';
      const h = Math.floor(s / 3600);
      const m = Math.floor((s % 3600) / 60);
      const r = s % 60;
      if (h > 0) return h + 'h ' + String(m).padStart(2, '0') + 'm ' + String(r).padStart(2, '0') + 's';
      if (m > 0) return m + 'm ' + String(r).padStart(2, '0') + 's';
      return r + 's';
    }

    function formatClock(ms) {
      if (!ms) return '--:--';
      try {
        return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      } catch {
        return '--:--';
      }
    }

    function syncRlTicker() {
      if (rlTimer) { clearInterval(rlTimer); rlTimer = null; }
      const rl = boardState && boardState.rateLimit;
      if (!rl) return;
      const tick = () => {
        const cur = boardState && boardState.rateLimit;
        if (!cur) { if (rlTimer) { clearInterval(rlTimer); rlTimer = null; } return; }
        const left = Math.max(0, (cur.resetAt || 0) - Date.now());
        const el = document.getElementById('sb-rl-timer');
        if (el) {
          el.textContent = left <= 0 ? '¡Cuota lista!' : formatWait(left);
          el.classList.toggle('ready', left <= 0);
        }
        const dg = document.getElementById('sb-rl-degraded');
        if (dg) dg.textContent = left <= 0 ? 'lista' : 'en ' + formatWait(left);
      };
      tick();
      rlTimer = setInterval(tick, 1000);
    }

    function esc(s) {
      return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function applyContextMeta(meta) {
      if (!meta) return;
      if (meta.activeRepoDir !== undefined) activeRepoDir = meta.activeRepoDir || null;
      if (meta.activeRepoName !== undefined) activeRepoName = meta.activeRepoName || null;
      if (meta.activeBranch !== undefined) activeBranch = meta.activeBranch || '';
    }

    function fileTagHtml(f) {
      if (f.infra && f.infra.isInfrastructure) return '<span class="tag tag-infra">⚙ Infra</span>';
      if (f.kind === 'added') return '<span class="tag tag-added">+Nuevo</span>';
      if (f.kind === 'deleted') return '<span class="tag tag-deleted">−Elim</span>';
      if (f.kind === 'rewritten-90') return '<span class="tag tag-rewrite">&gt;90%</span>';
      if (f.kind === 'surgical-under-50') return '<span class="tag tag-ghost">Guía</span>';
      return '<span class="tag">' + (f.changePercent || 0) + '%</span>';
    }

    function render() {
      const root = document.getElementById('root');
      if (!boardState && !detailState) {
        root.innerHTML = '<div class="hint">Consultando Pull Requests del workspace...</div>';
        return;
      }

      const cards = (boardState && boardState.cards) ? boardState.cards : [];
      const repos = (boardState && boardState.repos) ? boardState.repos : [];
      const assignedCount = cards.filter((c) => c.column === 'assigned').length;
      const inReviewCount = cards.filter((c) => c.column === 'in_review').length;
      const inProgressCount = cards.filter((c) => c.column === 'in_progress').length;
      const draftsCount = cards.filter((c) => c.column === 'drafts').length;

      const sortedCards = [...cards].sort((a, b) => {
        const score = (c) => {
          let s = 0;
          if (activeRepoDir && c.repoDir === activeRepoDir && activeBranch && c.headRefName === activeBranch) s += 4;
          else if (activeRepoDir && c.repoDir === activeRepoDir) s += 2;
          if (c.assignedToMe) s += 1;
          return s;
        };
        return score(b) - score(a);
      });

      const selectedKey = detailState && detailState.card
        ? detailState.card.repoDir + '::' + detailState.card.number
        : '';

      const prOptions =
        '<option value=""' + (!selectedKey ? ' selected' : '') + '>— Abrir PR en Comparador (' + sortedCards.length + ') —</option>' +
        sortedCards.map((c) => {
          const k = c.repoDir + '::' + c.number;
          const isCur = activeRepoDir && c.repoDir === activeRepoDir && activeBranch && c.headRefName === activeBranch;
          const mark = isCur ? '● ' : c.assignedToMe ? '★ ' : '';
          return '<option value="' + esc(k) + '"' + (k === selectedKey ? ' selected' : '') + '>' +
            esc(mark + '#' + c.number + ' · ' + c.repoName + ' — ' + c.title) +
          '</option>';
        }).join('');

      const topHeaderHtml =
        '<div class="row">' +
          '<button type="button" class="btn btn-primary" id="sb-open-board" title="Mostrar Tablero Kanban de PRs en el editor central">' +
            '<span>⊞ Tablero Kanban</span>' +
            '<span class="cta-badges">' +
              (assignedCount > 0 ? '<span class="cta-pill mine">Míos: ' + assignedCount + '</span>' : '') +
              '<span class="cta-pill open">' + cards.length + '</span>' +
            '</span>' +
          '</button>' +
          '<button type="button" class="btn" id="sb-new-pr" title="Crear nueva rama + PR borrador (UI DX)">+ PR</button>' +
          '<button type="button" class="btn" id="sb-refresh" title="Actualizar PRs"' + (sbRefreshing ? ' disabled' : '') + '>' + (sbRefreshing ? '⏳' : '↻') + '</button>' +
        '</div>' +
        (sortedCards.length > 0
          ? '<div class="row"><select class="sel" id="sb-pr-select" title="Saltar directamente a revisar un PR">' + prOptions + '</select></div>'
          : '');

      // MODE A: Kanban Board active (no PR currently open in comparator)
      if (!detailState) {
        const ctxHtml = activeRepoName
          ? '<div class="meta-line">' +
              '<span class="branch-txt"><span class="ctx-repo">' + esc(activeRepoName) + '</span>' + (activeBranch ? ' · <span class="mono">⎇ ' + esc(activeBranch) + '</span>' : '') + '</span>' +
              (boardState && boardState.me ? '<span class="mono">@' + esc(boardState.me) + '</span>' : '') +
            '</div>'
          : '';

        let bodyHtml = '';
        const rl = boardState && boardState.rateLimit;
        const lin = boardState && boardState.linearBacklog;
        const buildLinearBacklogHtml = () => {
          if (!lin || !lin.enabled) return '';
          const allIssues = Array.isArray(lin.issues) ? lin.issues : [];
          const q = linearSearch.trim().toLowerCase();
          const filteredLin = q
            ? allIssues.filter((it) => (it.identifier + ' ' + it.title + ' ' + (it.branchName || '')).toLowerCase().includes(q))
            : allIssues;
          const itemsHtml = lin.error && allIssues.length === 0
            ? '<div class="hint" style="padding:10px;">⚠ Linear: ' + esc(lin.error) + '</div>'
            : filteredLin.length === 0
              ? '<div class="hint" style="padding:10px;">' + (allIssues.length === 0 ? 'Sin tareas en Backlog.' : 'Sin coincidencias en Backlog.') + '</div>'
              : '<div class="lin-list">' + filteredLin.map((it) =>
                  '<div class="lin-item" data-lin-id="' + esc(it.id) + '" title="Clic para crear rama + PR borrador con ' + esc(it.identifier) + '">' +
                    '<div class="lin-top">' +
                      '<span class="lin-code">' + esc(it.identifier) + '</span>' +
                      (it.priority > 0 ? '<span class="lin-prio">' + esc(it.priorityLabel || '') + '</span>' : '') +
                    '</div>' +
                    '<div class="lin-title">' + esc(it.title) + '</div>' +
                  '</div>'
                ).join('') + '</div>';
          return '<div class="lin-wrap">' +
            '<div class="sec-hd" style="cursor:default;">' +
              '<span>Backlog · ' + esc(lin.projectLabel || 'Linear') + '</span>' +
              '<span style="display:inline-flex;align-items:center;gap:6px;">' +
                '<button type="button" class="mini-icon-btn" id="sb-lin-cfg" title="Configurar Linear (cambiar proyecto o cuenta)">⚙</button>' +
                '<span>' + filteredLin.length + '</span>' +
              '</span>' +
            '</div>' +
            (allIssues.length > 0
              ? '<div class="lin-search-row"><input class="lin-inp" id="sb-lin-search" placeholder="Filtrar código (ej. ' + esc((lin.teamKey || 'TUS') + '-42') + ') o título..." value="' + esc(linearSearch) + '" /></div>'
              : '') +
            itemsHtml +
          '</div>';
        };
        const linearSectionHtml = buildLinearBacklogHtml();

        if (rl && rl.blocked) {
          const left = Math.max(0, (rl.resetAt || 0) - Date.now());
          bodyHtml =
            '<div class="rl-box">' +
              '<div class="rl-box-title">⏳ Límite API de GitHub alcanzado</div>' +
              '<div class="rl-box-timer ' + (left <= 0 ? 'ready' : '') + '" id="sb-rl-timer">' + (left <= 0 ? '¡Cuota lista!' : formatWait(left)) + '</div>' +
              '<div class="rl-box-desc">Reinicio estimado: <strong>' + esc(formatClock(rl.resetAt)) + '</strong>.<br/>' + esc(rl.reason) + '</div>' +
              '<button type="button" class="btn btn-primary" style="justify-content:center;" id="sb-retry-err">↻ Verificar y reintentar</button>' +
            '</div>' +
            linearSectionHtml;
        } else if (boardState && boardState.error && cards.length === 0) {
          bodyHtml =
            '<div class="hint">' +
              '<span class="b-err">⚠ Error consultando PRs:</span><br/>' +
              esc(boardState.error) +
              '<br/><button type="button" class="link-btn" id="sb-retry-err">Reintentar</button>' +
            '</div>' +
            linearSectionHtml;
        } else if (cards.length === 0) {
          bodyHtml =
            (rl && rl.degradedToRest
              ? '<div class="rl-degraded-note">ℹ Modo REST activo (GraphQL en 0 · reinicia <strong id="sb-rl-degraded">en ' + formatWait(Math.max(0, (rl.resetAt || 0) - Date.now())) + '</strong>).</div>'
              : '') +
            (linearSectionHtml
              ? linearSectionHtml
              : '<div class="hint">No hay Pull Requests abiertos en este workspace.<br/>Usa <strong>+ PR</strong> para crear uno desde tu rama actual.<br/><button type="button" class="link-btn" id="sb-connect-linear">Conectar Linear (Backlog opcional)</button></div>');
        } else {
          bodyHtml =
            (rl && rl.degradedToRest
              ? '<div class="rl-degraded-note">ℹ Modo REST activo (GraphQL en 0 · reinicia <strong id="sb-rl-degraded">en ' + formatWait(Math.max(0, (rl.resetAt || 0) - Date.now())) + '</strong>).</div>'
              : '') +
            '<div class="counters">' +
              '<div class="tile mine" data-open-board="1" title="Ver en Tablero Kanban"><span class="tile-lbl">Asignados a mí</span><span class="tile-val">' + assignedCount + '</span></div>' +
              '<div class="tile" data-open-board="1" title="Ver en Tablero Kanban"><span class="tile-lbl">En revisión</span><span class="tile-val">' + inReviewCount + '</span></div>' +
              '<div class="tile" data-open-board="1" title="Ver en Tablero Kanban"><span class="tile-lbl">En proceso</span><span class="tile-val">' + inProgressCount + '</span></div>' +
              '<div class="tile" data-open-board="1" title="Ver en Tablero Kanban"><span class="tile-lbl">Borradores</span><span class="tile-val">' + draftsCount + '</span></div>' +
            '</div>' +
            (linearSectionHtml
              ? linearSectionHtml
              : '<div class="hint">Haz clic en un PR del <strong>Tablero Kanban</strong> (o elígelo arriba) para inspeccionar aquí sus commits, archivos y acciones de revisión.<br/><button type="button" class="link-btn" id="sb-connect-linear">Conectar Linear (Backlog opcional)</button></div>');
        }

        root.innerHTML =
          '<div class="top">' + topHeaderHtml + ctxHtml + '</div>' +
          '<div class="scroll-body">' + bodyHtml + '</div>';

        syncRlTicker();
        bindCommonHandlers(repos);
        document.getElementById('sb-connect-linear')?.addEventListener('click', () => {
          vscode.postMessage({ type: 'openLinearConnect' });
        });
        document.getElementById('sb-lin-cfg')?.addEventListener('click', () => {
          vscode.postMessage({ type: 'openLinearConnect' });
        });
        document.getElementById('sb-lin-search')?.addEventListener('input', (e) => {
          linearSearch = e.target.value;
          render();
          const nextInp = document.getElementById('sb-lin-search');
          if (nextInp) { nextInp.focus(); nextInp.setSelectionRange(linearSearch.length, linearSearch.length); }
        });
        root.querySelectorAll('[data-lin-id]').forEach((el) => {
          el.addEventListener('click', () => {
            const id = el.getAttribute('data-lin-id');
            const issue = lin && Array.isArray(lin.issues) ? lin.issues.find((x) => x.id === id) : null;
            if (!issue) return;
            const targetRepo = activeRepoDir || (repos[0] ? repos[0].dir : '');
            vscode.postMessage({ type: 'createPrFromLinear', issue, repoDir: targetRepo });
          });
        });
        root.querySelectorAll('[data-open-board]').forEach((el) => {
          el.addEventListener('click', () => vscode.postMessage({ type: 'openBoard' }));
        });
        document.getElementById('sb-retry-err')?.addEventListener('click', () => {
          vscode.postMessage({ type: 'refresh' });
        });
        return;
      }

      // MODE B: PR Comparator active — sidebar becomes the native Commits & Changed Files navigator
      const { card, commits, selectedCommitSha, files } = detailState;
      const viewedCount = files.filter((f) => viewedFiles.has(f.filePath)).length;
      const pct = files.length ? Math.round((viewedCount / files.length) * 100) : 0;

      const ciBadge =
        card.ciStatus === 'SUCCESS' ? '<span class="b-ok" title="CI aprobado">✓ CI</span>' :
        card.ciStatus === 'FAILURE' ? '<span class="b-err" title="CI fallando">✖ CI</span>' :
        card.ciStatus === 'PENDING' ? '<span class="b-warn" title="CI pendiente">⏳ CI</span>' : '';
      const confBadge = card.mergeable === 'CONFLICTING' ? '<span class="b-err" title="Conflictos de merge">⚠</span>' : '';

      const commitsHtml = commitsCollapsed ? '' :
        '<div class="nav-item ' + (!selectedCommitSha ? 'active' : '') + '" data-commit="">' +
          '<div class="nav-row"><span class="nav-name">Todos los cambios del PR</span><span class="tag">' + commits.length + '</span></div>' +
        '</div>' +
        commits.map((c) => {
          const badge = c.classification && c.classification.badgeText
            ? '<span class="tag ' + (c.classification.badgeKind === 'only-added' ? 'tag-added' : c.classification.badgeKind === 'infra' ? 'tag-infra' : '') + '">' + esc(c.classification.badgeText) + '</span>'
            : '';
          const headline = c.messageHeadline || '(sin mensaje)';
          return '<div class="nav-item ' + (selectedCommitSha === c.sha ? 'active' : '') + '" data-commit="' + esc(c.sha) + '">' +
            '<div class="nav-row"><span class="nav-name" title="' + esc(headline) + '">' + esc(headline) + '</span>' + badge + '</div>' +
            '<div class="nav-row" style="font-size:10px;color:var(--vscode-descriptionForeground);"><span class="mono">' + esc(c.shortSha) + '</span><span>@' + esc(c.author || '') + '</span></div>' +
          '</div>';
        }).join('');

      const filesHtml = files.length === 0
        ? '<div class="hint">Sin archivos en esta vista.</div>'
        : files.map((f, idx) => {
            const parts = String(f.filePath || '').split('/');
            const base = parts.pop() || f.filePath;
            const dir = parts.join('/');
            const letter = f.status === 'added' ? 'A' : f.status === 'deleted' ? 'D' : f.status === 'renamed' ? 'R' : 'M';
            const isViewed = viewedFiles.has(f.filePath);
            return '<div class="nav-item ' + (idx === activeFileIdx ? 'active' : '') + (isViewed ? ' is-viewed' : '') + '" data-file-idx="' + idx + '">' +
              '<div class="nav-row">' +
                '<div class="nav-left">' +
                  '<span class="st-letter st-' + esc(f.status) + '">' + letter + '</span>' +
                  '<span class="nav-name" title="' + esc(f.filePath) + '">' + esc(base) + '</span>' +
                '</div>' +
                fileTagHtml(f) +
                '<button type="button" class="mini-icon-btn" data-native-diff="' + idx + '" title="Comparar en Diff nativo de VS Code con guía">⇄</button>' +
                '<button type="button" class="mini-icon-btn ' + (isViewed ? 'on' : '') + '" data-toggle-viewed="' + esc(f.filePath) + '" title="Marcar como visto">' + (isViewed ? '✓' : '○') + '</button>' +
              '</div>' +
              (dir ? '<div class="nav-dir mono">' + esc(dir) + '</div>' : '') +
            '</div>';
          }).join('');

      root.innerHTML =
        '<div class="top">' +
          topHeaderHtml +
          '<div class="row">' +
            '<button type="button" class="btn btn-mode ' + (compareMode === 'guide' ? 'on' : '') + '" id="rv-open-guide" title="Abrir Visor con Guía Fantasma en editor central">◎ Guía</button>' +
            '<button type="button" class="btn btn-mode ' + (compareMode === 'split' ? 'on' : '') + '" id="rv-open-split" title="Abrir Comparador Lado a Lado con Guía en editor central">⇄ Lado a Lado</button>' +
          '</div>' +
          '<div class="meta-line">' +
            '<span class="mono branch-txt" title="' + esc(card.headRefName + ' → ' + card.baseRefName) + '">⎇ ' + esc(card.headRefName) + ' → ' + esc(card.baseRefName) + '</span>' +
            '<span class="badges">' + ciBadge + confBadge + '<span class="b-ok">+' + (card.additions || 0) + '</span><span class="b-err">-' + (card.deletions || 0) + '</span></span>' +
          '</div>' +
        '</div>' +
        '<div class="scroll-body">' +
          '<div class="sec-hd" id="rv-toggle-commits">' +
            '<span>' + (commitsCollapsed ? '▸' : '▾') + ' Commits (' + commits.length + ')</span>' +
            '<span>' + (selectedCommitSha ? esc(selectedCommitSha.slice(0, 7)) : 'Todos') + '</span>' +
          '</div>' +
          commitsHtml +
          '<div class="sec-hd" style="cursor:default;">' +
            '<span>Archivos (' + files.length + ')</span>' +
            '<span>' + viewedCount + '/' + files.length + ' vistos</span>' +
          '</div>' +
          '<div class="prog-wrap"><div class="prog-fill" style="width:' + pct + '%;"></div></div>' +
          filesHtml +
        '</div>' +
        (sbActionBusy
          ? '<div class="rl-degraded-note" style="margin:0 8px 6px;display:flex;align-items:center;gap:6px;"><span>🐱</span><span><strong>' +
              esc(sbActionBusy.action === 'merge' ? 'Integrando' : sbActionBusy.action === 'return' ? 'Devolviendo' : 'Rechazando') +
              ' PR #' + sbActionBusy.prNumber + '...</strong></span></div>'
          : '') +
        '<div class="footer">' +
          '<button type="button" class="btn btn-primary" style="justify-content:center;" data-pr-act="merge" title="Integrar PR (squash merge)"' + (sbActionBusy ? ' disabled' : '') + '>✓ Merge</button>' +
          '<button type="button" class="btn btn-warn" data-pr-act="return" title="Devolver PR a borrador"' + (sbActionBusy ? ' disabled' : '') + '>↩ Devolver</button>' +
          '<button type="button" class="btn btn-danger" data-pr-act="reject" title="Rechazar y cerrar PR"' + (sbActionBusy ? ' disabled' : '') + '>✖ Rechazar</button>' +
        '</div>';

      bindCommonHandlers(repos);
      document.getElementById('rv-open-guide')?.addEventListener('click', () => {
        compareMode = 'guide';
        render();
        vscode.postMessage({ type: 'focusCentralReview', viewMode: 'guide', fileIdx: activeFileIdx });
      });
      document.getElementById('rv-open-split')?.addEventListener('click', () => {
        compareMode = 'split';
        render();
        vscode.postMessage({ type: 'focusCentralReview', viewMode: 'split', fileIdx: activeFileIdx });
      });
      document.getElementById('rv-toggle-commits')?.addEventListener('click', () => {
        commitsCollapsed = !commitsCollapsed;
        render();
      });
      root.querySelectorAll('[data-commit]').forEach((el) => {
        el.addEventListener('click', () => {
          const sha = el.getAttribute('data-commit') || null;
          vscode.postMessage({ type: 'selectCommit', commitSha: sha });
        });
      });
      root.querySelectorAll('[data-file-idx]').forEach((el) => {
        el.addEventListener('click', () => {
          activeFileIdx = Number(el.getAttribute('data-file-idx'));
          render();
          vscode.postMessage({ type: 'selectFile', fileIdx: activeFileIdx });
        });
      });
      root.querySelectorAll('[data-native-diff]').forEach((el) => {
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const idx = Number(el.getAttribute('data-native-diff'));
          activeFileIdx = idx;
          render();
          vscode.postMessage({ type: 'openNativeDiffAt', fileIdx: idx });
        });
      });
      root.querySelectorAll('[data-toggle-viewed]').forEach((el) => {
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const fp = el.getAttribute('data-toggle-viewed');
          if (viewedFiles.has(fp)) viewedFiles.delete(fp);
          else viewedFiles.add(fp);
          render();
          vscode.postMessage({ type: 'syncViewed', viewed: [...viewedFiles] });
        });
      });
      root.querySelectorAll('[data-pr-act]').forEach((btn) => {
        btn.addEventListener('click', () => {
          vscode.postMessage({ type: 'prAction', action: btn.getAttribute('data-pr-act') });
        });
      });
    }

    function bindCommonHandlers(repos) {
      document.getElementById('sb-open-board')?.addEventListener('click', () => {
        detailState = null;
        render();
        vscode.postMessage({ type: 'openBoard' });
      });
      document.getElementById('sb-new-pr')?.addEventListener('click', () => {
        const targetRepo = (detailState && detailState.card && detailState.card.repoDir) || activeRepoDir || (repos[0] ? repos[0].dir : '');
        vscode.postMessage({ type: 'createNewPr', repoDir: targetRepo });
      });
      document.getElementById('sb-refresh')?.addEventListener('click', () => {
        if (sbRefreshing) return;
        sbRefreshing = true;
        render();
        vscode.postMessage({ type: 'refresh' });
      });
      document.getElementById('sb-pr-select')?.addEventListener('change', (e) => {
        const val = String(e.target.value || '');
        if (!val) {
          detailState = null;
          render();
          vscode.postMessage({ type: 'openBoard' });
          return;
        }
        const [repoDir, numStr] = val.split('::');
        vscode.postMessage({ type: 'selectPr', repoDir, prNumber: Number(numStr) });
      });
    }

    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (!msg) return;
      if (msg.type === 'boardData') {
        sbRefreshing = false;
        boardState = msg.payload;
        applyContextMeta(msg.payload);
        render();
      } else if (msg.type === 'contextSync') {
        applyContextMeta(msg.payload);
        if (boardState && !detailState) render();
      } else if (msg.type === 'prDetailData') {
        const prevKey = detailState && detailState.card ? detailState.card.repoDir + '::' + detailState.card.number : '';
        const nextKey = msg.payload && msg.payload.card ? msg.payload.card.repoDir + '::' + msg.payload.card.number : '';
        if (prevKey !== nextKey) viewedFiles = new Set();
        detailState = msg.payload;
        activeFileIdx = typeof msg.activeFileIdx === 'number' ? msg.activeFileIdx : 0;
        if (msg.compareMode === 'guide' || msg.compareMode === 'split') {
          compareMode = msg.compareMode;
        }
        render();
      } else if (msg.type === 'clearReviewDetail') {
        detailState = null;
        render();
      } else if (msg.type === 'prActionState') {
        sbActionBusy = msg.status === 'running'
          ? { action: msg.action || 'merge', prNumber: msg.prNumber }
          : null;
        render();
      } else if (msg.type === 'syncReviewUi') {
        if (typeof msg.activeFileIdx === 'number') activeFileIdx = msg.activeFileIdx;
        if (msg.compareMode === 'guide' || msg.compareMode === 'split') compareMode = msg.compareMode;
        if (Array.isArray(msg.viewed)) viewedFiles = new Set(msg.viewed);
        render();
      }
    });

    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
}
