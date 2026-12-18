export function buildPrSidebarHtml(nonce: string): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Repos DX · PR Kanban</title>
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
    }
    .row { display: flex; gap: 4px; align-items: center; }
    .btn {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      height: 24px;
      background: var(--vscode-button-secondaryBackground);
      color: var(--vscode-button-secondaryForeground);
      border: 1px solid var(--vscode-contrastBorder, rgba(128,128,128,0.25));
      border-radius: 3px;
      padding: 0 7px;
      font-size: 11px;
      font-family: inherit;
      cursor: pointer;
      white-space: nowrap;
    }
    .btn:hover { background: var(--vscode-button-secondaryHoverBackground); }
    .btn.active {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border-color: transparent;
    }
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
    .dot {
      position: absolute;
      top: 2px;
      right: 2px;
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: var(--vscode-focusBorder, #3794ff);
    }
    .btn.active .dot { background: var(--vscode-button-foreground); }
    .ctx-strip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      font-size: 10.5px;
      color: var(--vscode-descriptionForeground);
      min-height: 19px;
    }
    .ctx-left {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      min-width: 0;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
      cursor: pointer;
    }
    .ctx-repo {
      font-family: var(--vscode-editor-font-family, monospace);
      color: var(--vscode-textLink-foreground, #3794ff);
      font-weight: 600;
    }
    .ctx-branch {
      font-family: var(--vscode-editor-font-family, monospace);
      color: var(--vscode-foreground);
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ctx-actions {
      display: inline-flex;
      gap: 3px;
      flex-shrink: 0;
    }
    .mini-chip {
      background: var(--vscode-editorWidget-background, var(--vscode-editor-background));
      color: var(--vscode-descriptionForeground);
      border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.3));
      border-radius: 3px;
      padding: 1px 5px;
      font-size: 10px;
      font-family: inherit;
      cursor: pointer;
      white-space: nowrap;
    }
    .mini-chip:hover { border-color: var(--vscode-focusBorder); color: var(--vscode-foreground); }
    .mini-chip.active {
      background: rgba(71, 158, 245, 0.22);
      border-color: var(--vscode-focusBorder, #3794ff);
      color: var(--vscode-foreground);
      font-weight: 600;
    }
    .drawer {
      background: var(--vscode-editorWidget-background, var(--vscode-editor-background));
      border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.24));
      border-radius: 3px;
      padding: 5px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .sel, .inp {
      width: 100%;
      height: 23px;
      background: var(--vscode-dropdown-background);
      color: var(--vscode-dropdown-foreground);
      border: 1px solid var(--vscode-dropdown-border, rgba(128,128,128,0.35));
      border-radius: 3px;
      padding: 2px 6px;
      font-size: 11px;
      font-family: inherit;
    }
    .inp {
      flex: 1;
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
    }
    .counters {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 4px;
      padding: 6px 8px;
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
    .tile.selected {
      border-color: var(--vscode-focusBorder, #007acc);
      background: rgba(71, 158, 245, 0.16);
    }
    .tile-lbl { font-size: 10.5px; color: var(--vscode-descriptionForeground); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .tile.selected .tile-lbl { color: var(--vscode-foreground); font-weight: 600; }
    .tile-val {
      font-size: 10.5px;
      font-weight: 700;
      padding: 0 5px;
      border-radius: 10px;
      background: var(--vscode-badge-background);
      color: var(--vscode-badge-foreground);
    }
    .filter-strip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 4px 8px;
      font-size: 10.5px;
      color: var(--vscode-descriptionForeground);
      border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.14));
    }
    .link-btn {
      background: transparent;
      border: none;
      color: var(--vscode-textLink-foreground, #3794ff);
      font-size: 10.5px;
      font-family: inherit;
      cursor: pointer;
      padding: 0;
    }
    .link-btn:hover { text-decoration: underline; }
    .sec-hd {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 7px 9px 4px;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--vscode-descriptionForeground);
    }
    .list { display: flex; flex-direction: column; padding: 0 6px 8px; gap: 5px; }
    .item {
      background: var(--vscode-editorWidget-background, var(--vscode-editor-background));
      border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.22));
      border-radius: 3px;
      padding: 6px 8px;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .item:hover { border-color: var(--vscode-focusBorder); background: var(--vscode-list-hoverBackground); }
    .item.assigned { border-left: 2px solid var(--vscode-focusBorder, #007acc); }
    .item.current-branch {
      border-color: rgba(63, 185, 80, 0.7);
      border-left: 3px solid #3fb950;
      background: rgba(63, 185, 80, 0.08);
    }
    .cur-br-pill {
      display: inline-flex;
      align-items: center;
      font-size: 9.5px;
      font-weight: 700;
      padding: 0 5px;
      border-radius: 3px;
      background: rgba(63, 185, 80, 0.22);
      border: 1px solid rgba(63, 185, 80, 0.6);
      color: #3fb950;
      white-space: nowrap;
    }
    .item-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 10.5px;
      color: var(--vscode-descriptionForeground);
      gap: 6px;
    }
    .repo {
      font-family: var(--vscode-editor-font-family, monospace);
      color: var(--vscode-textLink-foreground, #3794ff);
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .badges { display: inline-flex; gap: 3px; align-items: center; flex-shrink: 0; }
    .b-ok { color: #3fb950; font-weight: 600; }
    .b-err { color: #f85149; font-weight: 600; }
    .b-warn { color: #e3b341; font-weight: 600; }
    .item-title { font-weight: 600; font-size: 11.5px; line-height: 1.3; }
    .item-sub {
      display: flex;
      justify-content: space-between;
      gap: 6px;
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 10px;
      color: var(--vscode-descriptionForeground);
    }
    .branch-txt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
    .diff-stat { flex-shrink: 0; }
    .diff-add { color: #3fb950; }
    .diff-del { color: #f85149; }
    .empty { padding: 14px 10px; text-align: center; color: var(--vscode-descriptionForeground); font-size: 11.5px; line-height: 1.45; }
  </style>
</head>
<body>
  <div id="root"><div class="empty">Cargando Tablero de PRs...</div></div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    let boardState = null;
    let selectedCol = 'all'; // 'all' | 'drafts' | 'in_progress' | 'in_review' | 'assigned'
    let repoFilter = 'all';
    let queryText = '';
    let filterOpen = false;
    let onlyCurrentBranch = false;
    let initializedScope = false;
    let activeRepoDir = null;
    let activeRepoName = null;
    let activeBranch = '';

    const COL_META = [
      { id: 'assigned', label: 'Asignados a mí' },
      { id: 'in_review', label: 'En revisión' },
      { id: 'in_progress', label: 'En proceso' },
      { id: 'drafts', label: 'Borradores' },
    ];

    function esc(s) {
      return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function isCurrentBranchPr(c) {
      return Boolean(activeRepoDir && activeBranch && c.repoDir === activeRepoDir && c.headRefName === activeBranch);
    }

    function applyContextMeta(meta) {
      if (!meta) return;
      const prevRepo = activeRepoDir;
      if (meta.activeRepoDir !== undefined) activeRepoDir = meta.activeRepoDir || null;
      if (meta.activeRepoName !== undefined) activeRepoName = meta.activeRepoName || null;
      if (meta.activeBranch !== undefined) activeBranch = meta.activeBranch || '';

      if (activeRepoDir && (meta.syncRepoFilter || !initializedScope)) {
        repoFilter = activeRepoDir;
        initializedScope = true;
        if (prevRepo && prevRepo !== activeRepoDir) {
          onlyCurrentBranch = false;
        }
      }
    }

    function renderCard(c) {
      const matchCur = isCurrentBranchPr(c);
      const ciBadge =
        c.ciStatus === 'SUCCESS' ? '<span class="b-ok" title="CI aprobado">✓</span>' :
        c.ciStatus === 'FAILURE' ? '<span class="b-err" title="CI fallando">✖</span>' :
        c.ciStatus === 'PENDING' ? '<span class="b-warn" title="CI en curso">⏳</span>' : '';
      const confBadge = c.mergeable === 'CONFLICTING' ? '<span class="b-err" title="Conflictos de merge">⚠</span>' : '';
      const brBadge = matchCur ? '<span class="cur-br-pill" title="Corresponde a la rama activa en consola">● Rama actual</span>' : '';
      return '<div class="item ' + (matchCur ? 'current-branch' : c.column === 'assigned' ? 'assigned' : '') + '" data-open-pr="' + esc(c.repoDir) + '::' + c.number + '" title="Clic para abrir PR #' + c.number + ' en el Explorador Inteligente">' +
        '<div class="item-top">' +
          '<span class="repo">' + esc(c.repoName) + '</span>' +
          '<span class="badges">' + brBadge + ciBadge + confBadge + '<span>#' + c.number + '</span></span>' +
        '</div>' +
        '<div class="item-title">' + esc(c.title) + '</div>' +
        '<div class="item-sub">' +
          '<span class="branch-txt">' + esc(c.headRefName) + ' → ' + esc(c.baseRefName) + '</span>' +
          '<span class="diff-stat"><span class="diff-add">+' + (c.additions || 0) + '</span> <span class="diff-del">-' + (c.deletions || 0) + '</span></span>' +
        '</div>' +
      '</div>';
    }

    function render() {
      const root = document.getElementById('root');
      if (!boardState) {
        root.innerHTML = '<div class="empty">Consultando Pull Requests del workspace...</div>';
        return;
      }
      const allCards = boardState.cards || [];
      const repos = boardState.repos || [];
      const q = queryText.trim().toLowerCase();
      const hasSearchFilter = Boolean(q) || (repoFilter !== 'all' && repoFilter !== activeRepoDir);

      const scopedCards = allCards.filter((c) => {
        if (repoFilter !== 'all' && c.repoDir !== repoFilter) return false;
        if (onlyCurrentBranch && activeBranch && c.headRefName !== activeBranch) return false;
        if (q) {
          const hay = ('#' + c.number + ' ' + c.title + ' ' + c.repoName + ' ' + c.headRefName + ' ' + (c.author || '')).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const sortWithCurrentFirst = (arr) =>
        [...arr].sort((a, b) => (isCurrentBranchPr(b) ? 1 : 0) - (isCurrentBranchPr(a) ? 1 : 0));

      const byCol = {
        drafts: sortWithCurrentFirst(scopedCards.filter((c) => c.column === 'drafts')),
        in_progress: sortWithCurrentFirst(scopedCards.filter((c) => c.column === 'in_progress')),
        in_review: sortWithCurrentFirst(scopedCards.filter((c) => c.column === 'in_review')),
        assigned: sortWithCurrentFirst(scopedCards.filter((c) => c.column === 'assigned')),
      };

      const repoOptions =
        '<option value="all"' + (repoFilter === 'all' ? ' selected' : '') + '>Todos los repos (' + repos.length + ')</option>' +
        repos.map((r) => '<option value="' + esc(r.dir) + '"' + (repoFilter === r.dir ? ' selected' : '') + '>' + esc(r.name) + ' (' + esc(r.currentBranch) + ')</option>').join('');

      const filterDrawerHtml = filterOpen
        ? '<div class="drawer">' +
            (repos.length > 1 ? '<select class="sel" id="sb-repo-filter">' + repoOptions + '</select>' : '') +
            '<div class="row">' +
              '<input class="inp" id="sb-search" placeholder="Buscar PR, rama o autor..." value="' + esc(queryText) + '" />' +
              (queryText || repoFilter !== 'all' ? '<button type="button" class="btn" id="sb-clear-search" title="Mostrar todos los repos y limpiar búsqueda">×</button>' : '') +
            '</div>' +
          '</div>'
        : '';

      const isScopedToConsole = Boolean(activeRepoDir && repoFilter === activeRepoDir);
      const ctxStripHtml = activeRepoName
        ? '<div class="ctx-strip">' +
            '<span class="ctx-left" id="sb-focus-console" title="Sincronizado con consola: ' + esc(activeRepoName) + ' (' + esc(activeBranch) + ') · Clic para filtrar a este repo">' +
              '<span class="ctx-repo">' + esc(isScopedToConsole ? activeRepoName : 'Todos (' + repos.length + ')') + '</span>' +
              (activeBranch ? '<span class="ctx-branch">· ⎇ ' + esc(activeBranch) + '</span>' : '') +
            '</span>' +
            '<span class="ctx-actions">' +
              (activeBranch ? '<button type="button" class="mini-chip ' + (onlyCurrentBranch ? 'active' : '') + '" id="sb-only-branch" title="Mostrar solo PRs de la rama actual (' + esc(activeBranch) + ')">Rama</button>' : '') +
              (repos.length > 1 ? '<button type="button" class="mini-chip ' + (repoFilter === 'all' ? 'active' : '') + '" id="sb-toggle-all-repos" title="Alternar entre el repo de consola y todos los repos">' + (repoFilter === 'all' ? 'Solo repo' : 'Todos') + '</button>' : '') +
            '</span>' +
          '</div>'
        : '';

      const columnsToShow = selectedCol === 'all'
        ? COL_META.filter((m) => byCol[m.id].length > 0)
        : COL_META.filter((m) => m.id === selectedCol);

      let listHtml = '';
      if (scopedCards.length === 0) {
        listHtml = '<div class="empty">' +
          (onlyCurrentBranch
            ? 'No hay PR abierto para la rama <code>' + esc(activeBranch) + '</code>.'
            : 'No hay Pull Requests abiertos' + (repoFilter !== 'all' ? ' en este repositorio.' : ' en el workspace.')) +
          (onlyCurrentBranch
            ? '<br/><button type="button" class="link-btn" id="sb-reset-branch-filter" style="margin-top:6px;">Ver todos los PRs del repo</button>'
            : repoFilter !== 'all' && repos.length > 1
              ? '<br/><button type="button" class="link-btn" id="sb-reset-repo-filter" style="margin-top:6px;">Ver todos los repos del workspace</button>'
              : '') +
        '</div>';
      } else if (columnsToShow.length === 0) {
        listHtml = '<div class="empty">Sin PRs en esta columna.</div>';
      } else {
        listHtml = columnsToShow.map((m) => {
          const items = byCol[m.id];
          return '<div class="sec-hd"><span>' + esc(m.label) + '</span><span>' + items.length + '</span></div>' +
            '<div class="list">' +
              (items.length ? items.map(renderCard).join('') : '<div class="empty">Sin PRs en "' + esc(m.label) + '".</div>') +
            '</div>';
        }).join('');
      }

      const activeColLabel = selectedCol !== 'all' ? (COL_META.find((m) => m.id === selectedCol)?.label || '') : '';

      root.innerHTML =
        '<div class="top">' +
          '<div class="row">' +
            '<button type="button" class="btn btn-primary" id="sb-open-central" title="Abrir tablero Kanban completo en el editor central">' +
              '<span>Tablero de PRs</span>' +
              '<span class="cta-badges">' +
                (byCol.assigned.length > 0 ? '<span class="cta-pill mine">Míos: ' + byCol.assigned.length + '</span>' : '') +
                '<span class="cta-pill open">' + scopedCards.length + '</span>' +
              '</span>' +
            '</button>' +
            '<button type="button" class="btn" id="sb-new-pr" title="Crear nuevo PR (repos new pr)">+ PR</button>' +
            '<button type="button" class="btn ' + (filterOpen ? 'active' : '') + '" id="sb-toggle-filter" title="Filtrar por repo o texto">⌕' + (hasSearchFilter ? '<span class="dot"></span>' : '') + '</button>' +
            '<button type="button" class="btn" id="sb-refresh" title="Actualizar PRs">↻</button>' +
          '</div>' +
          ctxStripHtml +
          filterDrawerHtml +
        '</div>' +
        '<div class="counters">' +
          '<div class="tile ' + (selectedCol === 'drafts' ? 'selected' : '') + '" data-col="drafts" title="Filtrar Borradores"><span class="tile-lbl">Borradores</span><span class="tile-val">' + byCol.drafts.length + '</span></div>' +
          '<div class="tile ' + (selectedCol === 'in_progress' ? 'selected' : '') + '" data-col="in_progress" title="Filtrar En proceso"><span class="tile-lbl">En proceso</span><span class="tile-val">' + byCol.in_progress.length + '</span></div>' +
          '<div class="tile ' + (selectedCol === 'in_review' ? 'selected' : '') + '" data-col="in_review" title="Filtrar En revisión"><span class="tile-lbl">En revisión</span><span class="tile-val">' + byCol.in_review.length + '</span></div>' +
          '<div class="tile mine ' + (selectedCol === 'assigned' ? 'selected' : '') + '" data-col="assigned" title="Filtrar Asignados a mí"><span class="tile-lbl">Asignados a mí</span><span class="tile-val">' + byCol.assigned.length + '</span></div>' +
        '</div>' +
        (activeColLabel
          ? '<div class="filter-strip"><span>Columna: <strong>' + esc(activeColLabel) + '</strong></span><button type="button" class="link-btn" id="sb-show-all-cols">Ver todas</button></div>'
          : '') +
        listHtml;

      document.getElementById('sb-open-central')?.addEventListener('click', () => {
        vscode.postMessage({ type: 'openBoard' });
      });
      document.getElementById('sb-new-pr')?.addEventListener('click', () => {
        const targetRepo = repoFilter !== 'all' ? repoFilter : (activeRepoDir || (repos[0] ? repos[0].dir : ''));
        vscode.postMessage({ type: 'createNewPr', repoDir: targetRepo });
      });
      document.getElementById('sb-toggle-filter')?.addEventListener('click', () => {
        filterOpen = !filterOpen;
        render();
        if (filterOpen) {
          const inp = document.getElementById('sb-search');
          if (inp) { inp.focus(); inp.setSelectionRange(queryText.length, queryText.length); }
        }
      });
      document.getElementById('sb-refresh')?.addEventListener('click', () => {
        vscode.postMessage({ type: 'refresh' });
      });
      document.getElementById('sb-focus-console')?.addEventListener('click', () => {
        if (activeRepoDir) {
          repoFilter = activeRepoDir;
          render();
        }
      });
      document.getElementById('sb-only-branch')?.addEventListener('click', () => {
        onlyCurrentBranch = !onlyCurrentBranch;
        if (onlyCurrentBranch && activeRepoDir) repoFilter = activeRepoDir;
        render();
      });
      document.getElementById('sb-toggle-all-repos')?.addEventListener('click', () => {
        if (repoFilter === 'all' && activeRepoDir) {
          repoFilter = activeRepoDir;
        } else {
          repoFilter = 'all';
          onlyCurrentBranch = false;
        }
        render();
      });
      document.getElementById('sb-reset-branch-filter')?.addEventListener('click', () => {
        onlyCurrentBranch = false;
        render();
      });
      document.getElementById('sb-reset-repo-filter')?.addEventListener('click', () => {
        repoFilter = 'all';
        onlyCurrentBranch = false;
        render();
      });
      document.getElementById('sb-repo-filter')?.addEventListener('change', (e) => {
        repoFilter = e.target.value;
        onlyCurrentBranch = false;
        render();
      });
      document.getElementById('sb-search')?.addEventListener('input', (e) => {
        queryText = e.target.value;
        render();
        const nextInp = document.getElementById('sb-search');
        if (nextInp) { nextInp.focus(); nextInp.setSelectionRange(queryText.length, queryText.length); }
      });
      document.getElementById('sb-clear-search')?.addEventListener('click', () => {
        repoFilter = 'all';
        queryText = '';
        onlyCurrentBranch = false;
        render();
      });
      document.getElementById('sb-show-all-cols')?.addEventListener('click', () => {
        selectedCol = 'all';
        render();
      });
      root.querySelectorAll('[data-col]').forEach((el) => {
        el.addEventListener('click', () => {
          const col = el.getAttribute('data-col');
          selectedCol = selectedCol === col ? 'all' : col;
          render();
        });
      });
      root.querySelectorAll('[data-open-pr]').forEach((el) => {
        el.addEventListener('click', () => {
          const [repoDir, numStr] = el.getAttribute('data-open-pr').split('::');
          vscode.postMessage({ type: 'openPrDetail', repoDir, prNumber: Number(numStr) });
        });
      });
    }

    window.addEventListener('message', (event) => {
      if (!event.data) return;
      if (event.data.type === 'boardData') {
        boardState = event.data.payload;
        applyContextMeta(event.data.payload);
        render();
      } else if (event.data.type === 'contextSync') {
        applyContextMeta(event.data.payload);
        if (boardState) render();
      }
    });

    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
}
