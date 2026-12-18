export function buildPrReviewSidebarHtml(nonce: string): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Repos DX · Visor PR</title>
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
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border-color: transparent;
      font-weight: 600;
    }
    .btn-primary:hover { background: var(--vscode-button-hoverBackground); }
    .btn-warn {
      color: var(--vscode-editorWarning-foreground, #cca700);
      border-color: color-mix(in srgb, var(--vscode-editorWarning-foreground, #cca700) 45%, transparent);
    }
    .btn-danger {
      color: var(--vscode-editorError-foreground, #f14c4c);
      border-color: color-mix(in srgb, var(--vscode-editorError-foreground, #f14c4c) 45%, transparent);
    }
    .meta-line {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 10.5px;
      color: var(--vscode-descriptionForeground);
    }
    .mono { font-family: var(--vscode-editor-font-family, monospace); }
    .branch-txt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
    .badges { display: inline-flex; gap: 4px; align-items: center; flex-shrink: 0; }
    .b-ok { color: var(--vscode-gitDecoration-addedResourceForeground, #3fb950); font-weight: 600; }
    .b-err { color: var(--vscode-gitDecoration-deletedResourceForeground, #f14c4c); font-weight: 600; }
    .b-warn { color: var(--vscode-editorWarning-foreground, #cca700); font-weight: 600; }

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
    .empty {
      padding: 16px 10px;
      text-align: center;
      color: var(--vscode-descriptionForeground);
      font-size: 11.5px;
      line-height: 1.5;
    }
  </style>
</head>
<body>
  <div id="root" style="display:flex;flex-direction:column;height:100vh;">
    <div class="empty">Cargando Visor y Comparador de PRs...</div>
  </div>
  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    let boardState = null;
    let detailState = null;
    let activeFileIdx = 0;
    let commitsCollapsed = false;
    let viewedFiles = new Set();

    function esc(s) {
      return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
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
      const cards = (boardState && boardState.cards) ? boardState.cards : [];
      const activeRepoDir = boardState && boardState.activeRepoDir;
      const activeBranch = boardState && boardState.activeBranch;

      if (!boardState && !detailState) {
        root.innerHTML = '<div class="empty">Consultando Pull Requests del workspace...</div>';
        return;
      }

      if (cards.length === 0 && !detailState) {
        root.innerHTML =
          '<div class="top"><div class="row">' +
            '<button type="button" class="btn btn-primary" id="rv-open-board">Abrir Tablero Kanban</button>' +
            '<button type="button" class="btn" id="rv-refresh" title="Actualizar">↻</button>' +
          '</div></div>' +
          '<div class="empty">No hay Pull Requests abiertos para inspeccionar en este workspace.</div>';
        document.getElementById('rv-open-board')?.addEventListener('click', () => vscode.postMessage({ type: 'openBoard' }));
        document.getElementById('rv-refresh')?.addEventListener('click', () => vscode.postMessage({ type: 'refresh' }));
        return;
      }

      const sortedCards = [...cards].sort((a, b) => {
        const aCur = (activeRepoDir && a.repoDir === activeRepoDir && activeBranch && a.headRefName === activeBranch) ? 2 : (activeRepoDir && a.repoDir === activeRepoDir ? 1 : 0);
        const bCur = (activeRepoDir && b.repoDir === activeRepoDir && activeBranch && b.headRefName === activeBranch) ? 2 : (activeRepoDir && b.repoDir === activeRepoDir ? 1 : 0);
        return bCur - aCur;
      });

      const selectedKey = detailState && detailState.card
        ? detailState.card.repoDir + '::' + detailState.card.number
        : '';

      const prOptions = sortedCards.map((c) => {
        const k = c.repoDir + '::' + c.number;
        const mark = (activeRepoDir && c.repoDir === activeRepoDir && activeBranch && c.headRefName === activeBranch) ? '● ' : '';
        return '<option value="' + esc(k) + '"' + (k === selectedKey ? ' selected' : '') + '>' +
          esc(mark + '#' + c.number + ' · ' + c.repoName + ' — ' + c.title) +
        '</option>';
      }).join('');

      if (!detailState) {
        root.innerHTML =
          '<div class="top">' +
            '<div class="row">' +
              '<select class="sel" id="rv-pr-select">' + prOptions + '</select>' +
              '<button type="button" class="btn" id="rv-refresh" title="Actualizar">↻</button>' +
            '</div>' +
          '</div>' +
          '<div class="empty">Cargando commits y cambios del PR...</div>';
        document.getElementById('rv-pr-select')?.addEventListener('change', (e) => {
          const [repoDir, numStr] = String(e.target.value).split('::');
          vscode.postMessage({ type: 'selectPr', repoDir, prNumber: Number(numStr) });
        });
        document.getElementById('rv-refresh')?.addEventListener('click', () => vscode.postMessage({ type: 'refresh' }));
        return;
      }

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
        ? '<div class="empty">Sin archivos en esta vista.</div>'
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
          '<div class="row">' +
            '<select class="sel" id="rv-pr-select" title="Seleccionar PR para revisar">' + prOptions + '</select>' +
            '<button type="button" class="btn" id="rv-refresh" title="Actualizar PR y commits">↻</button>' +
          '</div>' +
          '<div class="row">' +
            '<button type="button" class="btn btn-primary" id="rv-open-guide" title="Abrir Visor con Guía Fantasma en editor central">◎ Guía</button>' +
            '<button type="button" class="btn" id="rv-open-split" title="Abrir Comparador Lado a Lado con Guía en editor central">⇄ Lado a Lado</button>' +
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
        '<div class="footer">' +
          '<button type="button" class="btn btn-primary" data-pr-act="merge" title="Integrar PR (squash merge)">✓ Merge</button>' +
          '<button type="button" class="btn btn-warn" data-pr-act="return" title="Devolver PR a borrador">↩ Devolver</button>' +
          '<button type="button" class="btn btn-danger" data-pr-act="reject" title="Rechazar y cerrar PR">✖ Rechazar</button>' +
        '</div>';

      document.getElementById('rv-pr-select')?.addEventListener('change', (e) => {
        const [repoDir, numStr] = String(e.target.value).split('::');
        vscode.postMessage({ type: 'selectPr', repoDir, prNumber: Number(numStr) });
      });
      document.getElementById('rv-refresh')?.addEventListener('click', () => {
        vscode.postMessage({ type: 'refresh' });
      });
      document.getElementById('rv-open-guide')?.addEventListener('click', () => {
        vscode.postMessage({ type: 'focusCentralReview', viewMode: 'guide', fileIdx: activeFileIdx });
      });
      document.getElementById('rv-open-split')?.addEventListener('click', () => {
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

    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (!msg) return;
      if (msg.type === 'boardData') {
        boardState = msg.payload;
        render();
      } else if (msg.type === 'prDetailData') {
        const prevKey = detailState && detailState.card ? detailState.card.repoDir + '::' + detailState.card.number : '';
        const nextKey = msg.payload && msg.payload.card ? msg.payload.card.repoDir + '::' + msg.payload.card.number : '';
        if (prevKey !== nextKey) viewedFiles = new Set();
        detailState = msg.payload;
        activeFileIdx = typeof msg.activeFileIdx === 'number' ? msg.activeFileIdx : 0;
        render();
      } else if (msg.type === 'syncReviewUi') {
        if (typeof msg.activeFileIdx === 'number') activeFileIdx = msg.activeFileIdx;
        if (Array.isArray(msg.viewed)) viewedFiles = new Set(msg.viewed);
        render();
      }
    });

    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
}
