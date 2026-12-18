export function buildCircuitSidebarHtml(nonce: string): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Repos DX · Circuito</title>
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
    .sticky-top {
      position: sticky;
      top: 0;
      z-index: 20;
      background: var(--vscode-sideBar-background);
      border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.22));
      padding: 6px 8px;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .repo-bar {
      display: flex;
      gap: 4px;
      align-items: center;
    }
    .repo-select, .filter-input {
      flex: 1;
      min-width: 0;
      background: var(--vscode-dropdown-background);
      color: var(--vscode-dropdown-foreground);
      border: 1px solid var(--vscode-dropdown-border, rgba(128,128,128,0.35));
      border-radius: 3px;
      padding: 3px 6px;
      font-size: 11.5px;
      font-family: inherit;
      height: 24px;
    }
    .filter-input {
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
    }
    .tool-btn {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 24px;
      height: 24px;
      padding: 0 6px;
      background: var(--vscode-button-secondaryBackground);
      color: var(--vscode-button-secondaryForeground);
      border: 1px solid var(--vscode-contrastBorder, rgba(128,128,128,0.25));
      border-radius: 3px;
      cursor: pointer;
      font-size: 11.5px;
      font-family: inherit;
      white-space: nowrap;
    }
    .tool-btn:hover { background: var(--vscode-button-secondaryHoverBackground); }
    .tool-btn.active {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border-color: transparent;
    }
    .tool-dot {
      position: absolute;
      top: 2px;
      right: 2px;
      width: 5px;
      height: 5px;
      border-radius: 50%;
      background: var(--vscode-focusBorder, #3794ff);
    }
    .tool-btn.active .tool-dot {
      background: var(--vscode-button-foreground);
    }
    .meta-strip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 10.5px;
      color: var(--vscode-descriptionForeground);
      min-height: 18px;
      padding: 0 1px;
    }
    .meta-left {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .meta-branch {
      font-family: var(--vscode-editor-font-family, monospace);
      color: var(--vscode-foreground);
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 120px;
    }
    .meta-right {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }
    .micro-pill {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 1px 5px;
      border-radius: 3px;
      font-size: 10px;
      font-family: var(--vscode-editor-font-family, monospace);
      border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.3));
      background: var(--vscode-editorWidget-background, var(--vscode-editor-background));
      color: var(--vscode-foreground);
      cursor: pointer;
      white-space: nowrap;
      max-width: 110px;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .micro-pill:hover { border-color: var(--vscode-focusBorder); }
    .micro-pill.focus { color: var(--vscode-textLink-foreground, #3794ff); }
    .micro-pill.warn {
      background: rgba(210, 153, 34, 0.16);
      border-color: rgba(210, 153, 34, 0.5);
      color: #e3b341;
      font-weight: 600;
    }
    .micro-pill.filter {
      background: rgba(71, 158, 245, 0.18);
      border-color: var(--vscode-focusBorder, #479ef5);
      color: var(--vscode-foreground);
    }
    .drawer {
      background: var(--vscode-editorWidget-background, var(--vscode-editor-background));
      border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.24));
      border-radius: 3px;
      padding: 6px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .action-group {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .group-lbl {
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--vscode-descriptionForeground);
      padding-left: 1px;
    }
    .quick-actions {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 4px;
    }
    .qa-btn {
      background: var(--vscode-sideBar-background);
      color: var(--vscode-foreground);
      border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.26));
      border-radius: 3px;
      padding: 3px 4px;
      font-size: 10.5px;
      font-family: inherit;
      cursor: pointer;
      text-align: center;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .qa-btn:hover {
      border-color: var(--vscode-focusBorder);
      background: var(--vscode-list-hoverBackground);
    }
    .search-row {
      display: flex;
      gap: 4px;
      align-items: center;
    }
    .filter-chips {
      display: flex;
      gap: 3px;
      flex-wrap: wrap;
    }
    .fchip {
      background: var(--vscode-sideBar-background);
      color: var(--vscode-descriptionForeground);
      border: 1px solid rgba(128,128,128,0.26);
      border-radius: 3px;
      padding: 1px 6px;
      font-size: 10px;
      font-family: inherit;
      cursor: pointer;
    }
    .fchip.active {
      background: rgba(71, 158, 245, 0.22);
      border-color: var(--vscode-focusBorder, #479ef5);
      color: var(--vscode-foreground);
      font-weight: 600;
    }
    .circuit-wrap { position: relative; padding: 2px 0 24px; }
    .circuit-canvas { position: relative; }
    .circuit-svg { position: absolute; left: 0; top: 0; pointer-events: none; }
    .commit-row {
      position: relative;
      display: flex;
      flex-direction: column;
      border-bottom: 1px solid rgba(128,128,128,0.08);
    }
    .commit-head {
      display: flex;
      align-items: center;
      min-height: 36px;
      padding-right: 8px;
      cursor: pointer;
      gap: 6px;
    }
    .commit-head:hover { background: var(--vscode-list-hoverBackground); }
    .commit-head.is-head { background: rgba(71, 158, 245, 0.1); }
    .commit-main {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 4px 0;
    }
    .commit-line1 { display: flex; align-items: center; gap: 5px; min-width: 0; }
    .commit-subj {
      font-weight: 500;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
    }
    .commit-line2 {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px;
      font-size: 10.5px;
      color: var(--vscode-descriptionForeground);
    }
    .ref-chip {
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 10px;
      padding: 0 5px;
      border-radius: 3px;
      background: rgba(71, 158, 245, 0.18);
      border: 1px solid rgba(71, 158, 245, 0.45);
      color: var(--vscode-foreground);
      max-width: 120px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ref-chip.head-ref {
      background: rgba(63, 185, 80, 0.22);
      border-color: rgba(63, 185, 80, 0.6);
      font-weight: 600;
    }
    .pr-chip {
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 10px;
      padding: 0 5px;
      border-radius: 3px;
      cursor: pointer;
      border: 1px solid transparent;
      font-weight: 600;
    }
    .pr-chip.open { background: rgba(63, 185, 80, 0.2); border-color: #3fb950; color: #3fb950; }
    .pr-chip.draft { background: rgba(160, 160, 160, 0.18); border-color: #888; color: var(--vscode-descriptionForeground); }
    .pr-chip.merged { background: rgba(163, 113, 247, 0.22); border-color: #a371f7; color: #c4a0ff; }
    .pr-chip.closed { background: rgba(248, 81, 73, 0.18); border-color: #f85149; color: #f85149; }
    .cls-badge {
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 10px;
      padding: 0 5px;
      border-radius: 3px;
      white-space: nowrap;
    }
    .cls-only-added {
      background: rgba(63, 185, 80, 0.2);
      border: 1px solid rgba(63, 185, 80, 0.55);
      color: #3fb950;
      font-weight: 600;
    }
    .cls-infra {
      background: rgba(210, 153, 34, 0.2);
      border: 1px solid rgba(210, 153, 34, 0.55);
      color: #e3b341;
      font-weight: 600;
    }
    .cls-mixed { background: rgba(128, 128, 128, 0.16); color: var(--vscode-descriptionForeground); }
    .commit-files {
      padding: 4px 8px 8px 24px;
      background: var(--vscode-editor-background);
      border-top: 1px dashed rgba(128,128,128,0.22);
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .file-row {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 2px 5px;
      border-radius: 3px;
      cursor: pointer;
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 11px;
    }
    .file-row:hover { background: var(--vscode-list-hoverBackground); }
    .f-st { font-weight: 700; width: 12px; text-align: center; }
    .f-st.added { color: #3fb950; }
    .f-st.modified { color: #479ef5; }
    .f-st.deleted { color: #f85149; }
    .f-st.renamed { color: #a371f7; }
    .f-path { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .f-infra {
      font-size: 9.5px;
      padding: 0 4px;
      border-radius: 3px;
      background: rgba(210, 153, 34, 0.2);
      color: #e3b341;
    }
    .ctx-menu {
      position: fixed;
      z-index: 100;
      min-width: 190px;
      background: var(--vscode-menu-background, #252526);
      color: var(--vscode-menu-foreground, #ccc);
      border: 1px solid var(--vscode-menu-border, #454545);
      border-radius: 5px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      padding: 4px;
      display: none;
      flex-direction: column;
      gap: 2px;
    }
    .ctx-item {
      background: transparent;
      color: inherit;
      border: none;
      border-radius: 3px;
      text-align: left;
      padding: 5px 8px;
      font-size: 11.5px;
      font-family: inherit;
      cursor: pointer;
    }
    .ctx-item:hover {
      background: var(--vscode-menu-selectionBackground, #094771);
      color: var(--vscode-menu-selectionForeground, #fff);
    }
    .ctx-sep {
      height: 1px;
      background: rgba(128,128,128,0.22);
      margin: 2px 4px;
    }
    .empty {
      padding: 16px 12px;
      text-align: center;
      color: var(--vscode-descriptionForeground);
      line-height: 1.5;
    }
  </style>
</head>
<body>
  <div id="app">
    <div class="empty">Cargando circuito de ramas y commits...</div>
  </div>
  <div id="ctx-menu" class="ctx-menu"></div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    let state = null;
    let expandedSha = null;
    let filterMode = 'all'; // 'all' | 'head' | 'new' | 'infra' | 'pr'
    let queryText = '';
    let actionsOpen = false;
    let filterOpen = false;

    const LANE_W = 14;
    const ROW_H = 40;
    const PAD_L = 12;

    const FILTER_LABELS = {
      all: 'Todos',
      head: 'Mi rama',
      new: '+Nuevos',
      infra: 'Infra',
      pr: 'PRs',
    };

    function esc(s) {
      return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function hideCtxMenu() {
      const m = document.getElementById('ctx-menu');
      if (m) m.style.display = 'none';
    }

    function showCtxMenu(x, y, node) {
      const m = document.getElementById('ctx-menu');
      if (!m || !state || !state.activeRepo) return;
      const repoDir = state.activeRepo.dir;
      const branchRefs = (node.refs || [])
        .map((r) => r.replace(/^HEAD\\s*->\\s*/, '').trim())
        .filter((r) => r && !r.startsWith('tag:') && r !== 'origin/HEAD');
      const primaryBranch = branchRefs.find((r) => !r.startsWith('origin/')) || branchRefs[0] || '';

      const items = [];
      if (primaryBranch) {
        items.push({ label: '⎇ Cambiar a "' + primaryBranch + '"', action: () => vscode.postMessage({ type: 'checkoutBranch', repoDir, branch: primaryBranch }) });
        items.push({ label: '→ Enviar cambios (repos to)', action: () => vscode.postMessage({ type: 'runCli', command: 'repos to', repoDir }) });
        if (primaryBranch !== 'main' && primaryBranch !== 'master') {
          items.push({ label: '🗑 Borrar rama "' + primaryBranch + '"', action: () => vscode.postMessage({ type: 'runCli', command: 'repos delete branch ' + primaryBranch, repoDir }) });
        }
        items.push({ sep: true });
      }
      items.push({ label: '📋 Copiar SHA (' + node.shortSha + ')', action: () => vscode.postMessage({ type: 'copyText', text: node.sha }) });
      if (!node.isHead) {
        items.push({ label: '🍒 Cherry-pick a rama actual', action: () => vscode.postMessage({ type: 'cherryPick', repoDir, sha: node.sha }) });
      }
      if (node.pr) {
        items.push({ label: '↗ Abrir PR #' + node.pr.number + ' en Explorador', action: () => vscode.postMessage({ type: 'openPrDetail', repoDir, prNumber: node.pr.number }) });
      }

      m.innerHTML = '';
      for (const it of items) {
        if (it.sep) {
          const d = document.createElement('div');
          d.className = 'ctx-sep';
          m.appendChild(d);
        } else {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'ctx-item';
          btn.textContent = it.label;
          btn.addEventListener('click', () => {
            hideCtxMenu();
            it.action();
          });
          m.appendChild(btn);
        }
      }
      m.style.display = 'flex';
      const maxX = Math.max(8, window.innerWidth - 200);
      const maxY = Math.max(8, window.innerHeight - 190);
      m.style.left = Math.min(x, maxX) + 'px';
      m.style.top = Math.min(y, maxY) + 'px';
    }

    window.addEventListener('click', hideCtxMenu);
    window.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideCtxMenu(); });

    function tracePath(x1, y1, x2, y2) {
      if (x1 === x2) return 'M ' + x1 + ' ' + y1 + ' L ' + x2 + ' ' + y2;
      const dx = x2 - x1;
      const step = Math.min(8, Math.abs(dx));
      const sx = dx > 0 ? 1 : -1;
      const bendY = y1 + step;
      if (Math.abs(dx) <= step) {
        return 'M ' + x1 + ' ' + y1 + ' L ' + x2 + ' ' + bendY + ' L ' + x2 + ' ' + y2;
      }
      return 'M ' + x1 + ' ' + y1 + ' L ' + (x1 + sx * step) + ' ' + bendY + ' L ' + x2 + ' ' + bendY + ' L ' + x2 + ' ' + y2;
    }

    function render() {
      const root = document.getElementById('app');
      if (!state) {
        root.innerHTML = '<div class="empty">Escaneando repositorios del workspace...</div>';
        return;
      }
      const { repos, activeRepo, layout, staleBranchCount } = state;
      if (!repos || repos.length === 0 || !activeRepo) {
        root.innerHTML = '<div class="empty">No se detectaron repositorios Git en el workspace actual.<br/>Abre un proyecto o <code>.code-workspace</code>.</div>';
        return;
      }

      const repoOptions = repos
        .map((r) => '<option value="' + esc(r.dir) + '"' + (r.dir === activeRepo.dir ? ' selected' : '') + '>' + esc(r.name) + ' (' + esc(r.currentBranch) + ')</option>')
        .join('');

      const metaSync = [
        activeRepo.ahead ? '↑' + activeRepo.ahead : '',
        activeRepo.behind ? '↓' + activeRepo.behind : '',
        activeRepo.dirtyCount ? '●' + activeRepo.dirtyCount : 'limpio',
      ].filter(Boolean).join(' · ');

      const allNodes = layout.nodes || [];
      const isFiltered = filterMode !== 'all' || Boolean(queryText.trim());
      const q = queryText.trim().toLowerCase();

      const headLane = (allNodes.find((n) => n.isHead) || { lane: 0 }).lane;
      const nodes = allNodes.filter((n) => {
        if (filterMode === 'head' && n.lane !== headLane) return false;
        if (filterMode === 'new' && !(n.classification && n.classification.onlyAdded)) return false;
        if (filterMode === 'infra' && !(n.classification && n.classification.hasInfrastructure)) return false;
        if (filterMode === 'pr' && !n.pr) return false;
        if (q) {
          const hay = (n.subject + ' ' + n.author + ' ' + n.shortSha + ' ' + (n.refs || []).join(' ')).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      const showSvg = !expandedSha && !isFiltered;
      const lanesWidth = showSvg ? Math.max(24, PAD_L + Math.min(layout.laneCount, 6) * LANE_W + 8) : 10;
      const svgHeight = Math.max(ROW_H, nodes.length * ROW_H + 12);
      const yOf = (row) => row * ROW_H + 19;
      const xOf = (lane) => PAD_L + Math.min(lane, 5) * LANE_W;

      let svgParts = [];
      if (showSvg) {
        for (const e of layout.edges || []) {
          const d = tracePath(xOf(e.fromLane), yOf(e.fromRow), xOf(e.toLane), yOf(e.toRow));
          svgParts.push(
            '<path d="' + d + '" fill="none" stroke="' + e.color + '" stroke-width="' + (e.isMerge ? '1.7' : '2.1') + '" stroke-linecap="round" stroke-linejoin="round" opacity="' + (e.isMerge ? '0.82' : '0.95') + '" />'
          );
        }
        for (const n of nodes) {
          const cx = xOf(n.lane);
          const cy = yOf(n.row);
          if (n.isHead) {
            svgParts.push('<circle cx="' + cx + '" cy="' + cy + '" r="7" fill="none" stroke="' + n.color + '" stroke-width="1.4" opacity="0.55" />');
          }
          const r = n.classification && n.classification.onlyAdded ? 4.8 : 4.2;
          svgParts.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="var(--vscode-sideBar-background)" stroke="' + n.color + '" stroke-width="2.3" />');
          if (n.isHead || (n.classification && n.classification.onlyAdded)) {
            svgParts.push('<circle cx="' + cx + '" cy="' + cy + '" r="1.8" fill="' + n.color + '" />');
          }
        }
      }

      const rowsHtml = nodes.map((n) => {
        const isExpanded = expandedSha === n.sha;
        const refChips = (n.refs || []).slice(0, 2).map((ref) => {
          const isHeadRef = ref.includes('HEAD');
          const clean = ref.replace(/^HEAD\\s*->\\s*/, '');
          return '<span class="ref-chip ' + (isHeadRef ? 'head-ref' : '') + '">' + esc(clean) + '</span>';
        }).join('');

        let prChip = '';
        if (n.pr) {
          const cls = n.pr.state === 'MERGED' ? 'merged' : n.pr.state === 'CLOSED' ? 'closed' : n.pr.isDraft ? 'draft' : 'open';
          const lbl = '#' + n.pr.number + (n.pr.isDraft ? ' draft' : n.pr.state === 'MERGED' ? ' merged' : '');
          prChip = '<button type="button" class="pr-chip ' + cls + '" data-open-pr="' + n.pr.number + '" title="' + esc(n.pr.title) + '">' + esc(lbl) + '</button>';
        }

        const clsInfo = n.classification || { badgeText: '', badgeKind: 'empty' };
        const clsClass = clsInfo.badgeKind === 'only-added' ? 'cls-only-added' : clsInfo.badgeKind === 'infra' ? 'cls-infra' : 'cls-mixed';
        const clsBadge = clsInfo.badgeText
          ? '<span class="cls-badge ' + clsClass + '" title="Archivos afectados en este commit">' + esc(clsInfo.badgeText) + '</span>'
          : '';

        let filesHtml = '';
        if (isExpanded) {
          const fileRows = (n.files || []).length === 0
            ? '<div style="opacity:0.65;font-size:11px;">(commit vacío o sin archivos)</div>'
            : (n.files || []).map((f) => {
                const letter = f.status === 'added' ? 'A' : f.status === 'deleted' ? 'D' : f.status === 'renamed' ? 'R' : 'M';
                const infraTag = f.isInfrastructure ? '<span class="f-infra" title="' + esc(f.infraCategory || 'Infra') + '">⚙ infra</span>' : '';
                return '<div class="file-row" data-diff-sha="' + esc(n.sha) + '" data-diff-file="' + esc(f.path) + '" data-diff-status="' + esc(f.status) + '">' +
                  '<span class="f-st ' + f.status + '">' + letter + '</span>' +
                  '<span class="f-path" title="' + esc(f.path) + '">' + esc(f.path) + '</span>' +
                  infraTag +
                '</div>';
              }).join('');
          filesHtml = '<div class="commit-files">' + fileRows + '</div>';
        }

        return '<div class="commit-row">' +
          '<div class="commit-head ' + (n.isHead ? 'is-head' : '') + '" data-toggle-sha="' + esc(n.sha) + '" data-ctx-sha="' + esc(n.sha) + '" style="padding-left:' + lanesWidth + 'px;min-height:' + ROW_H + 'px;" title="Clic: ver archivos · Clic derecho: menú de rama/commit">' +
            '<div class="commit-main">' +
              '<div class="commit-line1">' +
                '<span class="commit-subj" title="' + esc(n.subject) + '">' + esc(n.subject) + '</span>' +
                clsBadge +
              '</div>' +
              '<div class="commit-line2">' +
                '<span>' + esc(n.shortSha) + '</span>' +
                refChips +
                prChip +
                '<span>' + esc(n.relativeDate) + '</span>' +
              '</div>' +
            '</div>' +
          '</div>' +
          filesHtml +
        '</div>';
      }).join('');

      const activeFilterSummary = [
        filterMode !== 'all' ? (FILTER_LABELS[filterMode] || filterMode) : '',
        queryText.trim() ? '"' + queryText.trim().slice(0, 12) + '"' : '',
      ].filter(Boolean).join(' · ');

      const focusPill = activeRepo.focus
        ? '<button type="button" class="micro-pill focus" id="btn-focus-meta" title="Focus activo: ' + esc(activeRepo.focus) + ' · Clic para cambiar">◎ ' + esc(activeRepo.focus) + '</button>'
        : '';

      const stalePill = staleBranchCount > 0
        ? '<button type="button" class="micro-pill warn" id="btn-stale-prune" title="' + staleBranchCount + ' rama(s) locales sin remoto · Clic para limpiar con repos pr br">⚠ ' + staleBranchCount + '</button>'
        : '';

      const filterBadgePill = isFiltered && !filterOpen
        ? '<button type="button" class="micro-pill filter" id="btn-clear-filter" title="Quitar filtro activo">' + esc(activeFilterSummary) + ' ×</button>'
        : '';

      const actionsDrawerHtml = actionsOpen
        ? '<div class="drawer">' +
            '<div class="action-group">' +
              '<div class="group-lbl">Ramas &amp; Flujo</div>' +
              '<div class="quick-actions">' +
                '<button type="button" class="qa-btn" data-cli="repos new branch" title="Crear nueva rama + PR draft">+ Rama</button>' +
                '<button type="button" class="qa-btn" data-cli="repos commit" title="Asistente de commit y push">Commit</button>' +
                '<button type="button" class="qa-btn" data-cli="repos sync" title="Sincronizar repositorio">Sync</button>' +
              '</div>' +
            '</div>' +
            '<div class="action-group">' +
              '<div class="group-lbl">Workspace &amp; Limpieza</div>' +
              '<div class="quick-actions">' +
                '<button type="button" class="qa-btn" data-cli="repos focus" title="Gestionar focus de carpeta">Focus</button>' +
                '<button type="button" class="qa-btn" data-cli="repos copy" title="Copiar/mover archivos entre repos o ramas">Copy</button>' +
                '<button type="button" class="qa-btn" data-cli="repos pr br" title="Limpiar ramas locales sin remoto">PR br</button>' +
              '</div>' +
            '</div>' +
          '</div>'
        : '';

      const filterDrawerHtml = filterOpen
        ? '<div class="drawer">' +
            '<div class="search-row">' +
              '<input class="filter-input" id="circuit-search" placeholder="Filtrar commits, ramas o autor..." value="' + esc(queryText) + '" />' +
              (isFiltered ? '<button type="button" class="tool-btn" id="btn-clear-filter-in" title="Limpiar búsqueda y filtro">×</button>' : '') +
            '</div>' +
            '<div class="filter-chips">' +
              '<button type="button" class="fchip ' + (filterMode === 'all' ? 'active' : '') + '" data-fmode="all">Todos</button>' +
              '<button type="button" class="fchip ' + (filterMode === 'head' ? 'active' : '') + '" data-fmode="head">Mi rama</button>' +
              '<button type="button" class="fchip ' + (filterMode === 'new' ? 'active' : '') + '" data-fmode="new">+Nuevos</button>' +
              '<button type="button" class="fchip ' + (filterMode === 'infra' ? 'active' : '') + '" data-fmode="infra">⚙ Infra</button>' +
              '<button type="button" class="fchip ' + (filterMode === 'pr' ? 'active' : '') + '" data-fmode="pr">PRs</button>' +
            '</div>' +
          '</div>'
        : '';

      root.innerHTML =
        '<div class="sticky-top">' +
          '<div class="repo-bar">' +
            '<select class="repo-select" id="repo-select" title="Seleccionar repositorio del workspace">' + repoOptions + '</select>' +
            '<button type="button" class="tool-btn ' + (actionsOpen ? 'active' : '') + '" id="btn-toggle-actions" title="Acciones rápidas CLI (agrupadas)">⚡</button>' +
            '<button type="button" class="tool-btn ' + (filterOpen ? 'active' : '') + '" id="btn-toggle-filter" title="Buscar y filtrar commits">⌕' + (isFiltered ? '<span class="tool-dot"></span>' : '') + '</button>' +
            '<button type="button" class="tool-btn" id="btn-refresh" title="Actualizar circuito">↻</button>' +
          '</div>' +
          '<div class="meta-strip">' +
            '<div class="meta-left">' +
              '<span class="meta-branch" title="' + esc(activeRepo.currentBranch) + '">⎇ ' + esc(activeRepo.currentBranch) + '</span>' +
              '<span>' + esc(metaSync) + '</span>' +
            '</div>' +
            '<div class="meta-right">' +
              filterBadgePill +
              focusPill +
              stalePill +
            '</div>' +
          '</div>' +
          actionsDrawerHtml +
          filterDrawerHtml +
        '</div>' +
        '<div class="circuit-wrap">' +
          (nodes.length === 0
            ? '<div class="empty">Sin commits coincidentes con el filtro actual.</div>'
            : '<div class="circuit-canvas">' +
                (showSvg ? '<svg class="circuit-svg" width="' + lanesWidth + '" height="' + svgHeight + '">' + svgParts.join('') + '</svg>' : '') +
                rowsHtml +
              '</div>') +
        '</div>';

      document.getElementById('repo-select')?.addEventListener('change', (e) => {
        expandedSha = null;
        vscode.postMessage({ type: 'selectRepo', repoDir: e.target.value });
      });
      document.getElementById('btn-refresh')?.addEventListener('click', () => {
        vscode.postMessage({ type: 'refresh' });
      });
      document.getElementById('btn-toggle-actions')?.addEventListener('click', () => {
        actionsOpen = !actionsOpen;
        if (actionsOpen) filterOpen = false;
        render();
      });
      document.getElementById('btn-toggle-filter')?.addEventListener('click', () => {
        filterOpen = !filterOpen;
        if (filterOpen) actionsOpen = false;
        render();
        if (filterOpen) {
          const inp = document.getElementById('circuit-search');
          if (inp) { inp.focus(); inp.setSelectionRange(queryText.length, queryText.length); }
        }
      });
      document.getElementById('btn-stale-prune')?.addEventListener('click', () => {
        vscode.postMessage({ type: 'runCli', command: 'repos pr br', repoDir: activeRepo.dir });
      });
      document.getElementById('btn-focus-meta')?.addEventListener('click', () => {
        vscode.postMessage({ type: 'runCli', command: 'repos focus', repoDir: activeRepo.dir });
      });
      const clearFilter = () => {
        filterMode = 'all';
        queryText = '';
        render();
      };
      document.getElementById('btn-clear-filter')?.addEventListener('click', clearFilter);
      document.getElementById('btn-clear-filter-in')?.addEventListener('click', clearFilter);

      const searchEl = document.getElementById('circuit-search');
      searchEl?.addEventListener('input', (e) => {
        queryText = e.target.value;
        render();
        const nextInp = document.getElementById('circuit-search');
        if (nextInp) { nextInp.focus(); nextInp.setSelectionRange(queryText.length, queryText.length); }
      });
      root.querySelectorAll('[data-fmode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          filterMode = btn.getAttribute('data-fmode') || 'all';
          render();
        });
      });
      root.querySelectorAll('[data-cli]').forEach((btn) => {
        btn.addEventListener('click', () => {
          actionsOpen = false;
          vscode.postMessage({ type: 'runCli', command: btn.getAttribute('data-cli'), repoDir: activeRepo.dir });
          render();
        });
      });
      root.querySelectorAll('[data-open-pr]').forEach((btn) => {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          vscode.postMessage({ type: 'openPrDetail', repoDir: activeRepo.dir, prNumber: Number(btn.getAttribute('data-open-pr')) });
        });
      });
      root.querySelectorAll('[data-toggle-sha]').forEach((el) => {
        el.addEventListener('click', () => {
          const sha = el.getAttribute('data-toggle-sha');
          expandedSha = expandedSha === sha ? null : sha;
          render();
        });
        el.addEventListener('contextmenu', (ev) => {
          ev.preventDefault();
          const sha = el.getAttribute('data-ctx-sha');
          const node = allNodes.find((n) => n.sha === sha);
          if (node) showCtxMenu(ev.clientX, ev.clientY, node);
        });
      });
      root.querySelectorAll('[data-diff-sha]').forEach((el) => {
        el.addEventListener('click', (ev) => {
          ev.stopPropagation();
          vscode.postMessage({
            type: 'openCommitFileDiff',
            repoDir: activeRepo.dir,
            sha: el.getAttribute('data-diff-sha'),
            filePath: el.getAttribute('data-diff-file'),
            status: el.getAttribute('data-diff-status'),
          });
        });
      });
    }

    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (msg.type === 'circuitData') {
        const prevDir = state && state.activeRepo ? state.activeRepo.dir : null;
        const nextDir = msg.payload && msg.payload.activeRepo ? msg.payload.activeRepo.dir : null;
        if (prevDir && nextDir && prevDir !== nextDir) {
          expandedSha = null;
        }
        state = msg.payload;
        render();
      }
    });

    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
}
