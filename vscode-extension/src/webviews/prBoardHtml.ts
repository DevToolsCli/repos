export function buildPrBoardAndExplorerHtml(nonce: string): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Repos · Tablero y Explorador de PRs</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 0;
      font-family: var(--vscode-font-family, "Segoe UI", sans-serif);
      font-size: 13px;
      color: var(--vscode-foreground);
      background: var(--vscode-editor-background);
      height: 100vh;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 8px 14px;
      background: var(--vscode-editorGroupHeader-tabsBackground, var(--vscode-sideBar-background));
      border-bottom: 1px solid var(--vscode-panel-border, var(--vscode-editorGroup-border, rgba(128,128,128,0.22)));
      flex-shrink: 0;
      flex-wrap: wrap;
    }
    .topbar-left, .topbar-right {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .title {
      font-size: 13px;
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    .dx-pill {
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.05em;
      padding: 1px 6px;
      border-radius: 2px;
      background: var(--vscode-badge-background);
      color: var(--vscode-badge-foreground);
    }
    .muted { color: var(--vscode-descriptionForeground); font-size: 12px; }
    .btn {
      background: var(--vscode-button-secondaryBackground);
      color: var(--vscode-button-secondaryForeground);
      border: 1px solid var(--vscode-contrastBorder, rgba(128,128,128,0.24));
      border-radius: 2px;
      padding: 4px 10px;
      font-size: 12px;
      font-family: inherit;
      cursor: pointer;
    }
    .btn:hover { background: var(--vscode-button-secondaryHoverBackground); }
    .btn-xs { padding: 2px 7px; font-size: 11px; }
    .btn-primary {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border-color: transparent;
      font-weight: 600;
    }
    .btn-primary:hover { background: var(--vscode-button-hoverBackground); }
    .btn-warn {
      background: color-mix(in srgb, var(--vscode-editorWarning-foreground, #cca700) 16%, transparent);
      border-color: color-mix(in srgb, var(--vscode-editorWarning-foreground, #cca700) 55%, transparent);
      color: var(--vscode-editorWarning-foreground, #cca700);
    }
    .btn-danger {
      background: color-mix(in srgb, var(--vscode-editorError-foreground, #f14c4c) 16%, transparent);
      border-color: color-mix(in srgb, var(--vscode-editorError-foreground, #f14c4c) 55%, transparent);
      color: var(--vscode-editorError-foreground, #f14c4c);
    }
    .input, .select, .textarea {
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      border: 1px solid var(--vscode-input-border, rgba(128,128,128,0.35));
      border-radius: 2px;
      padding: 4px 8px;
      font-size: 12px;
      font-family: inherit;
    }
    .input:focus, .select:focus, .textarea:focus {
      outline: 1px solid var(--vscode-focusBorder);
      outline-offset: -1px;
    }
    .textarea {
      width: 100%;
      font-family: var(--vscode-editor-font-family, monospace);
      resize: vertical;
      min-height: 58px;
    }

    /* ---------- PANEL 2: KANBAN PR BOARD ---------- */
    .board-grid {
      flex: 1;
      display: grid;
      grid-template-columns: repeat(4, minmax(220px, 1fr));
      gap: 12px;
      padding: 14px;
      overflow: auto;
    }
    @media (max-width: 980px) { .board-grid { grid-template-columns: repeat(2, minmax(220px, 1fr)); } }
    @media (max-width: 580px) { .board-grid { grid-template-columns: 1fr; } }
    .board-col {
      background: var(--vscode-sideBar-background);
      border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.22));
      border-radius: 4px;
      display: flex;
      flex-direction: column;
      min-height: 220px;
      overflow: hidden;
    }
    .board-col.col-assigned {
      border-top: 2px solid var(--vscode-focusBorder, #007acc);
    }
    .col-head {
      padding: 8px 10px;
      border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.2));
      background: var(--vscode-sideBarSectionHeader-background, transparent);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-weight: 600;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .col-count {
      font-size: 10.5px;
      padding: 1px 6px;
      border-radius: 10px;
      background: var(--vscode-badge-background);
      color: var(--vscode-badge-foreground);
    }
    .col-body {
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      overflow-y: auto;
      flex: 1;
    }
    .pr-card {
      background: var(--vscode-editorWidget-background, var(--vscode-editor-background));
      border: 1px solid var(--vscode-editorWidget-border, var(--vscode-panel-border, rgba(128,128,128,0.26)));
      border-radius: 4px;
      padding: 9px 10px;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 6px;
      transition: border-color 120ms ease;
    }
    .pr-card:hover { border-color: var(--vscode-focusBorder); }
    .pr-card-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 11px;
      color: var(--vscode-descriptionForeground);
    }
    .repo-pill {
      font-family: var(--vscode-editor-font-family, monospace);
      padding: 1px 6px;
      border-radius: 3px;
      background: rgba(71, 158, 245, 0.16);
      color: #479ef5;
      font-weight: 600;
    }
    .pr-card-title { font-weight: 600; font-size: 12.5px; line-height: 1.35; }
    .pr-card-branch {
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 11px;
      color: var(--vscode-descriptionForeground);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .pr-card-badges { display: flex; flex-wrap: wrap; gap: 4px; }
    .ci-pill {
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 10px;
      padding: 1px 5px;
      border-radius: 3px;
      font-weight: 600;
    }
    .ci-ok { background: rgba(63, 185, 80, 0.18); color: #3fb950; border: 1px solid rgba(63, 185, 80, 0.45); }
    .ci-fail { background: rgba(248, 81, 73, 0.18); color: #f85149; border: 1px solid rgba(248, 81, 73, 0.45); }
    .ci-pend { background: rgba(210, 153, 34, 0.18); color: #e3b341; border: 1px solid rgba(210, 153, 34, 0.45); }
    .pr-card-stats {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 11px;
      color: var(--vscode-descriptionForeground);
      border-top: 1px solid rgba(128,128,128,0.14);
      padding-top: 6px;
    }
    .add-stat { color: #3fb950; font-weight: 600; }
    .del-stat { color: #f85149; font-weight: 600; }

    /* ---------- PANEL 3: GRANULAR PR SMART EXPLORER ---------- */
    .explorer-shell {
      flex: 1;
      display: grid;
      grid-template-columns: 280px minmax(0, 1fr);
      min-height: 0;
      overflow: hidden;
    }
    .explorer-shell.no-inner-sidebar {
      grid-template-columns: minmax(0, 1fr);
    }
    .breadcrumbs {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 4px 12px;
      font-size: 11.5px;
      background: var(--vscode-breadcrumb-background, var(--vscode-editor-background));
      color: var(--vscode-breadcrumb-foreground, var(--vscode-descriptionForeground));
      border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.18));
      flex-shrink: 0;
      flex-wrap: wrap;
    }
    .bc-path {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-width: 0;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .bc-sep { opacity: 0.5; }
    .bc-cur { color: var(--vscode-breadcrumb-focusForeground, var(--vscode-foreground)); font-weight: 600; }
    .mode-seg {
      display: inline-flex;
      border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.3));
      border-radius: 2px;
      overflow: hidden;
    }
    .mode-seg button {
      background: var(--vscode-editorWidget-background, var(--vscode-sideBar-background));
      color: var(--vscode-descriptionForeground);
      border: none;
      padding: 2px 8px;
      font-size: 11px;
      font-family: inherit;
      cursor: pointer;
    }
    .mode-seg button:hover { color: var(--vscode-foreground); background: var(--vscode-list-hoverBackground); }
    .mode-seg button.on {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      font-weight: 600;
    }
    .split-diff {
      flex: 1;
      overflow: auto;
      font-family: var(--vscode-editor-font-family, "Cascadia Code", monospace);
      font-size: 12px;
      line-height: 1.5;
    }
    .split-head {
      position: sticky;
      top: 0;
      z-index: 5;
      display: grid;
      grid-template-columns: 1fr 1fr;
      background: var(--vscode-editorGroupHeader-tabsBackground, var(--vscode-sideBar-background));
      border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.22));
      font-family: var(--vscode-font-family, "Segoe UI", sans-serif);
      font-size: 11px;
      font-weight: 600;
      color: var(--vscode-descriptionForeground);
    }
    .split-head > div {
      padding: 4px 10px;
      border-right: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.2));
    }
    .split-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      cursor: pointer;
    }
    .split-row:hover { filter: brightness(1.06); }
    .split-row.is-cursor {
      outline: 1px solid var(--vscode-focusBorder, #007acc);
      outline-offset: -1px;
    }
    .split-cell {
      display: flex;
      min-width: 0;
      border-right: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.16));
      padding-right: 8px;
    }
    .split-cell.del { background: var(--vscode-diffEditor-removedLineBackground, rgba(248, 81, 73, 0.14)); }
    .split-cell.add { background: var(--vscode-diffEditor-insertedLineBackground, rgba(63, 185, 80, 0.14)); }
    .split-cell.empty { background: var(--vscode-diffEditor-diagonalFill, rgba(128,128,128,0.06)); }
    .split-ln {
      width: 42px;
      text-align: right;
      padding-right: 8px;
      color: var(--vscode-editorLineNumber-foreground, #6e7681);
      user-select: none;
      flex-shrink: 0;
    }
    .split-code { white-space: pre; overflow: hidden; text-overflow: ellipsis; flex: 1; }
    @media (max-width: 820px) {
      .explorer-shell { grid-template-columns: 1fr; grid-template-rows: 230px minmax(0, 1fr); }
    }
    .exp-sidebar {
      background: var(--vscode-sideBar-background);
      border-right: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.22));
      display: flex;
      flex-direction: column;
      min-height: 0;
      overflow: hidden;
    }
    .exp-section-title {
      padding: 7px 10px;
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--vscode-descriptionForeground);
      border-bottom: 1px solid rgba(128,128,128,0.18);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .progress-bar-wrap {
      height: 3px;
      background: rgba(128,128,128,0.2);
      width: 100%;
    }
    .progress-bar-fill {
      height: 100%;
      background: #3fb950;
      transition: width 180ms ease;
    }
    .commit-list {
      max-height: 33%;
      overflow-y: auto;
      border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.25));
    }
    .file-list { flex: 1; overflow-y: auto; }
    .nav-item {
      padding: 6px 10px;
      cursor: pointer;
      border-bottom: 1px solid rgba(128,128,128,0.08);
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .nav-item:hover { background: var(--vscode-list-hoverBackground); }
    .nav-item.active {
      background: var(--vscode-list-activeSelectionBackground, rgba(71, 158, 245, 0.22));
      color: var(--vscode-list-activeSelectionForeground, inherit);
    }
    .nav-item.is-viewed { opacity: 0.68; }
    .nav-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      min-width: 0;
    }
    .nav-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 12px;
      font-weight: 500;
    }
    .viewed-chk {
      font-size: 11px;
      padding: 0 4px;
      border-radius: 3px;
      border: 1px solid rgba(128,128,128,0.35);
      background: transparent;
      color: var(--vscode-descriptionForeground);
      cursor: pointer;
    }
    .viewed-chk.on {
      background: rgba(63, 185, 80, 0.2);
      border-color: #3fb950;
      color: #3fb950;
      font-weight: 700;
    }
    .mono { font-family: var(--vscode-editor-font-family, monospace); }
    .tag {
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 10px;
      padding: 1px 5px;
      border-radius: 3px;
      white-space: nowrap;
      font-weight: 600;
    }
    .tag-added { background: rgba(63, 185, 80, 0.2); color: #3fb950; border: 1px solid rgba(63, 185, 80, 0.45); }
    .tag-deleted { background: rgba(248, 81, 73, 0.2); color: #f85149; border: 1px solid rgba(248, 81, 73, 0.45); }
    .tag-infra { background: rgba(210, 153, 34, 0.22); color: #e3b341; border: 1px solid rgba(210, 153, 34, 0.55); }
    .tag-rewrite { background: rgba(163, 113, 247, 0.22); color: #c4a0ff; border: 1px solid rgba(163, 113, 247, 0.5); }
    .tag-ghost { background: rgba(71, 158, 245, 0.2); color: #58a6ff; border: 1px solid rgba(71, 158, 245, 0.5); }

    .exp-stage { display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
    .smart-banner {
      padding: 10px 14px;
      border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.22));
      background: var(--vscode-sideBar-background);
      display: flex;
      flex-direction: column;
      gap: 7px;
      flex-shrink: 0;
    }
    .smart-banner-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
    }
    .infra-callout {
      padding: 7px 10px;
      border-radius: 5px;
      background: rgba(210, 153, 34, 0.14);
      border: 1px solid rgba(210, 153, 34, 0.5);
      color: #e3b341;
      font-size: 12px;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .broken-callout {
      padding: 7px 10px;
      border-radius: 5px;
      background: rgba(248, 81, 73, 0.14);
      border: 1px solid rgba(248, 81, 73, 0.5);
      color: #ff9492;
      font-size: 12px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .section-pills { display: flex; flex-wrap: wrap; gap: 6px; }
    .section-pill {
      background: var(--vscode-editor-background);
      border: 1px solid rgba(163, 113, 247, 0.45);
      color: var(--vscode-foreground);
      border-radius: 4px;
      padding: 3px 8px;
      font-size: 11px;
      cursor: pointer;
    }
    .section-pill:hover { background: rgba(163, 113, 247, 0.22); border-color: #a371f7; }
    .suggest-bar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .suggest-chip {
      border-radius: 4px;
      padding: 3px 8px;
      font-size: 11px;
      cursor: pointer;
      border: 1px solid rgba(128,128,128,0.35);
      background: var(--vscode-editor-background);
      color: var(--vscode-foreground);
    }
    .suggest-chip:hover { border-color: var(--vscode-focusBorder); background: var(--vscode-list-hoverBackground); }
    .suggest-chip.tone-ok { border-color: rgba(63,185,80,0.5); color: #3fb950; }
    .suggest-chip.tone-warn { border-color: rgba(210,153,34,0.55); color: #e3b341; }
    .suggest-chip.tone-infra { border-color: rgba(210,153,34,0.7); color: #e3b341; }
    .suggest-chip.tone-idea { border-color: rgba(163,113,247,0.55); color: #c4a0ff; }
    .suggest-chip.tone-question { border-color: rgba(71,158,245,0.55); color: #58a6ff; }

    /* Code viewport + Minimap + Ghost Popup */
    .code-stage-wrap {
      flex: 1;
      position: relative;
      display: flex;
      min-height: 0;
      overflow: hidden;
    }
    .code-scroll {
      flex: 1;
      overflow: auto;
      font-family: var(--vscode-editor-font-family, "Cascadia Code", monospace);
      font-size: 12.5px;
      line-height: 1.55;
      padding: 8px 0 60px;
    }
    .minimap {
      width: 14px;
      background: rgba(128,128,128,0.06);
      border-left: 1px solid rgba(128,128,128,0.16);
      position: relative;
      flex-shrink: 0;
      cursor: pointer;
    }
    .mm-tick {
      position: absolute;
      left: 2px;
      right: 2px;
      height: 3px;
      border-radius: 1px;
    }
    .mm-add { background: #3fb950; }
    .mm-del { background: #f85149; }
    .mm-cur { background: #58a6ff; height: 4px; left: 0; right: 0; }
    .code-line {
      display: flex;
      align-items: flex-start;
      padding: 0 12px 0 0;
      cursor: pointer;
      position: relative;
    }
    .code-line:hover { background: rgba(128,128,128,0.08); }
    .code-line.is-cursor {
      background: rgba(71, 158, 245, 0.14);
      outline: 1px solid rgba(71, 158, 245, 0.35);
    }
    .code-line.is-changed { background: rgba(63, 185, 80, 0.11); }
    .code-line.is-changed.is-cursor { background: rgba(63, 185, 80, 0.22); }
    .code-line.is-deleted-line { background: rgba(248, 81, 73, 0.11); color: var(--vscode-descriptionForeground); }
    .ln-gutter {
      width: 50px;
      text-align: right;
      padding-right: 10px;
      color: var(--vscode-editorLineNumber-foreground, #6e7681);
      user-select: none;
      flex-shrink: 0;
    }
    .chg-bar { width: 14px; text-align: center; flex-shrink: 0; user-select: none; font-weight: 700; }
    .chg-bar.add { color: #3fb950; }
    .chg-bar.del { color: #f85149; }
    .chg-bar.anchor { color: #58a6ff; }
    .ln-text { white-space: pre; flex: 1; }

    /* Syntax tokens (clean Dark/Light contrast) */
    .tok-kw { color: #c586c0; font-weight: 500; }
    .tok-str { color: #ce9178; }
    .tok-num { color: #b5cea8; }
    .tok-com { color: #6a9955; font-style: italic; }
    .tok-type { color: #4ec9b0; }

    /* Translucent Floating Ghost Popup Card with Directional Arrow (native VS Code widget style) */
    .ghost-dock {
      width: 365px;
      max-width: 45%;
      border-left: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.26));
      background: var(--vscode-sideBar-background);
      padding: 10px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 10px;
      flex-shrink: 0;
    }
    .ghost-card {
      position: relative;
      border-radius: 4px;
      border: 1px solid var(--vscode-editorWidget-border, var(--vscode-focusBorder));
      background: var(--vscode-editorWidget-background, var(--vscode-editor-background));
      box-shadow: 0 4px 16px var(--vscode-widget-shadow, rgba(0, 0, 0, 0.28));
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .ghost-arrow { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 600; color: var(--vscode-textLink-foreground, #3794ff); }
    .ghost-diff-box {
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 11.5px;
      line-height: 1.45;
      border-radius: 3px;
      overflow-x: auto;
      padding: 6px 8px;
      white-space: pre;
    }
    .ghost-before {
      background: var(--vscode-diffEditor-removedLineBackground, rgba(248, 81, 73, 0.14));
      border: 1px dashed var(--vscode-gitDecoration-deletedResourceForeground, rgba(248, 81, 73, 0.5));
      color: var(--vscode-gitDecoration-deletedResourceForeground, #f14c4c);
      text-decoration: line-through;
    }
    .ghost-after {
      background: var(--vscode-diffEditor-insertedLineBackground, rgba(63, 185, 80, 0.14));
      border: 1px solid var(--vscode-gitDecoration-addedResourceForeground, rgba(63, 185, 80, 0.5));
      color: var(--vscode-gitDecoration-addedResourceForeground, #3fb950);
    }
    .ghost-flow-arrow { text-align: center; font-size: 12px; color: #58a6ff; font-weight: 700; line-height: 1; }
    .ghost-actions { display: flex; flex-wrap: wrap; gap: 5px; }
    .pending-box {
      border-radius: 6px;
      border: 1px solid rgba(210, 153, 34, 0.45);
      background: rgba(210, 153, 34, 0.1);
      padding: 8px;
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 11.5px;
    }

    .comment-bar {
      border-top: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.25));
      background: var(--vscode-sideBar-background);
      padding: 8px 12px;
      display: flex;
      gap: 8px;
      align-items: center;
      flex-shrink: 0;
      flex-wrap: wrap;
    }
    .comment-bar input { flex: 1; min-width: 180px; }
    .toast {
      position: fixed;
      bottom: 54px;
      right: 16px;
      z-index: 50;
      background: var(--vscode-notifications-background, #252526);
      border: 1px solid var(--vscode-focusBorder, #479ef5);
      color: var(--vscode-foreground);
      padding: 8px 12px;
      border-radius: 5px;
      font-size: 12px;
      box-shadow: 0 6px 20px rgba(0,0,0,0.35);
    }
    .pr-card.current-branch {
      border-color: rgba(63, 185, 80, 0.7);
      border-left: 3px solid #3fb950;
      background: rgba(63, 185, 80, 0.08);
    }
    .cur-br-pill {
      display: inline-flex;
      align-items: center;
      font-size: 10px;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 3px;
      background: rgba(63, 185, 80, 0.22);
      border: 1px solid rgba(63, 185, 80, 0.6);
      color: #3fb950;
    }
    .btn.active-toggle {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border-color: transparent;
    }
    .empty-stage { padding: 32px; text-align: center; color: var(--vscode-descriptionForeground); }
  </style>
</head>
<body>
  <div id="root" style="display:flex;flex-direction:column;height:100vh;">
    <div class="empty-stage">Cargando Tablero de Pull Requests...</div>
  </div>
  <div id="toast" class="toast" style="display:none;"></div>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    let mode = 'board'; // 'board' | 'explorer'
    let compareMode = 'guide'; // 'guide' | 'split'
    let showInnerSidebar = true;
    let boardState = null;
    let detailState = null;
    let repoFilter = 'all';
    let searchFilter = '';
    let onlyCurrentBranch = false;
    let initializedScope = false;
    let activeRepoDir = null;
    let activeRepoName = null;
    let activeBranch = '';
    let activeFileIdx = 0;
    let cursorLine = 1;
    let commentDraft = '';
    let viewedFiles = new Set();
    let pendingComments = [];
    let suggestionOpen = false;
    let suggestionText = '';
    let toastTimer = null;

    const KW = new Set([
      'import','export','from','default','as','const','let','var','function','async','await',
      'return','if','else','for','while','switch','case','break','continue','try','catch',
      'finally','throw','new','class','extends','implements','interface','type','enum',
      'public','private','protected','readonly','static','true','false','null','undefined',
      'def','elif','pass','with','lambda','None','True','False','pub','fn','struct','impl','func'
    ]);

    function esc(s) {
      return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function highlightLine(line, filePath) {
      if (!line) return '';
      const isHash = /\.(py|sh|ya?ml|toml)$/i.test(filePath || '');
      let out = '';
      let i = 0;
      const n = line.length;
      while (i < n) {
        const ch = line[i];
        const next = line[i + 1] || '';
        if ((ch === '/' && next === '/') || (isHash && ch === '#')) {
          out += '<span class="tok-com">' + esc(line.slice(i)) + '</span>';
          break;
        }
        if (ch === '"' || ch === "'" || ch === '\`') {
          let j = i + 1;
          while (j < n) {
            if (line[j] === '\\\\') { j += 2; continue; }
            if (line[j] === ch) { j++; break; }
            j++;
          }
          out += '<span class="tok-str">' + esc(line.slice(i, j)) + '</span>';
          i = j;
          continue;
        }
        if (/[0-9]/.test(ch) && (i === 0 || !/[A-Za-z0-9_$]/.test(line[i - 1]))) {
          let j = i + 1;
          while (j < n && /[0-9a-fA-Fx._]/.test(line[j])) j++;
          out += '<span class="tok-num">' + esc(line.slice(i, j)) + '</span>';
          i = j;
          continue;
        }
        if (/[A-Za-z_$]/.test(ch)) {
          let j = i + 1;
          while (j < n && /[A-Za-z0-9_$]/.test(line[j])) j++;
          const w = line.slice(i, j);
          if (KW.has(w)) out += '<span class="tok-kw">' + esc(w) + '</span>';
          else if (/^[A-Z][A-Za-z0-9_]*$/.test(w)) out += '<span class="tok-type">' + esc(w) + '</span>';
          else out += esc(w);
          i = j;
          continue;
        }
        out += esc(ch);
        i++;
      }
      return out;
    }

    function showToast(msg) {
      const el = document.getElementById('toast');
      if (!el) return;
      el.textContent = msg;
      el.style.display = 'block';
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { el.style.display = 'none'; }, 3500);
    }

    function findHunkForLine(file, lineNum) {
      if (!file || !file.hunks || file.hunks.length === 0) return null;
      for (const h of file.hunks) {
        if (h.changedNewLines && h.changedNewLines.includes(lineNum)) return h;
        const start = Math.max(1, h.anchorNewLine - 2);
        const end = h.anchorNewLine + Math.max(2, h.newCount);
        if (lineNum >= start && lineNum <= end) return h;
      }
      let best = file.hunks[0];
      let bestDist = Math.abs(best.anchorNewLine - lineNum);
      for (const h of file.hunks) {
        const d = Math.abs(h.anchorNewLine - lineNum);
        if (d < bestDist) { best = h; bestDist = d; }
      }
      return best;
    }

    function renderBoard() {
      const root = document.getElementById('root');
      if (!boardState) {
        root.innerHTML = '<div class="empty-stage">Consultando Pull Requests en GitHub...</div>';
        return;
      }
      const { me, cards, repos } = boardState;
      const isCurBranchPr = (c) => Boolean(activeRepoDir && activeBranch && c.repoDir === activeRepoDir && c.headRefName === activeBranch);
      const filtered = (cards || []).filter((c) => {
        if (repoFilter !== 'all' && c.repoDir !== repoFilter && c.repoName !== repoFilter) return false;
        if (onlyCurrentBranch && activeBranch && c.headRefName !== activeBranch) return false;
        if (searchFilter) {
          const q = searchFilter.toLowerCase();
          return (
            c.title.toLowerCase().includes(q) ||
            c.headRefName.toLowerCase().includes(q) ||
            c.repoName.toLowerCase().includes(q) ||
            String(c.number).includes(q)
          );
        }
        return true;
      });

      const sortCurrentFirst = (arr) =>
        [...arr].sort((a, b) => (isCurBranchPr(b) ? 1 : 0) - (isCurBranchPr(a) ? 1 : 0));

      const cols = [
        { id: 'drafts', title: 'Borradores', items: sortCurrentFirst(filtered.filter((c) => c.column === 'drafts')), showNewBtn: true },
        { id: 'in_progress', title: 'En proceso', items: sortCurrentFirst(filtered.filter((c) => c.column === 'in_progress')) },
        { id: 'in_review', title: 'En revisión', items: sortCurrentFirst(filtered.filter((c) => c.column === 'in_review')) },
        { id: 'assigned', title: 'Asignados a mí', items: sortCurrentFirst(filtered.filter((c) => c.column === 'assigned')), accent: true },
      ];

      const repoOpts = '<option value="all"' + (repoFilter === 'all' ? ' selected' : '') + '>Todos los repos (' + repos.length + ')</option>' +
        repos.map((r) => '<option value="' + esc(r.dir) + '"' + (repoFilter === r.dir ? ' selected' : '') + '>' + esc(r.name) + ' (' + esc(r.currentBranch) + ')</option>').join('');

      const colsHtml = cols.map((col) => {
        const cardsHtml = col.items.length === 0
          ? '<div class="muted" style="padding:12px;text-align:center;">Sin PRs en esta columna</div>'
          : col.items.map((c) => {
              const curMatch = isCurBranchPr(c);
              const ciBadge =
                c.ciStatus === 'SUCCESS' ? '<span class="ci-pill ci-ok">✓ CI</span>' :
                c.ciStatus === 'FAILURE' ? '<span class="ci-pill ci-fail">✖ CI</span>' :
                c.ciStatus === 'PENDING' ? '<span class="ci-pill ci-pend">⏳ CI</span>' : '';
              const confBadge = c.mergeable === 'CONFLICTING'
                ? '<span class="ci-pill ci-fail">⚠ Conflictos</span>'
                : '';
              const curBadge = curMatch
                ? '<span class="cur-br-pill" title="PR de la rama activa en la consola">● Rama actual</span>'
                : '';
              return '<div class="pr-card ' + (curMatch ? 'current-branch' : '') + '" data-open-card="' + esc(c.repoDir) + '::' + c.number + '">' +
                '<div class="pr-card-top">' +
                  '<span class="repo-pill">' + esc(c.repoName) + '</span>' +
                  '<span>#' + c.number + ' · @' + esc(c.author) + '</span>' +
                '</div>' +
                '<div class="pr-card-title">' + esc(c.title) + '</div>' +
                '<div class="pr-card-branch">' + esc(c.headRefName) + ' → ' + esc(c.baseRefName) + '</div>' +
                (curBadge || ciBadge || confBadge ? '<div class="pr-card-badges">' + curBadge + ciBadge + confBadge + '</div>' : '') +
                '<div class="pr-card-stats">' +
                  '<span><span class="add-stat">+' + c.additions + '</span> <span class="del-stat">-' + c.deletions + '</span> · ' + c.changedFiles + ' arch.</span>' +
                  '<span>' + c.commitsCount + ' commits' + (c.commentsCount ? ' · 💬' + c.commentsCount : '') + '</span>' +
                '</div>' +
              '</div>';
            }).join('');

        return '<div class="board-col ' + (col.accent ? 'col-assigned' : '') + '">' +
          '<div class="col-head">' +
            '<span>' + esc(col.title) + '</span>' +
            '<span style="display:flex;align-items:center;gap:6px;">' +
              (col.showNewBtn ? '<button type="button" class="btn btn-xs" id="btn-new-pr">+ PR</button>' : '') +
              '<span class="col-count">' + col.items.length + '</span>' +
            '</span>' +
          '</div>' +
          '<div class="col-body">' + cardsHtml + '</div>' +
        '</div>';
      }).join('');

      root.innerHTML =
        '<div class="topbar">' +
          '<div class="topbar-left">' +
            '<span class="dx-pill">DX</span>' +
            '<span class="title">Repos · Panel de Pull Requests</span>' +
            (activeBranch ? '<span class="repo-pill" title="Rama activa detectada en consola">⎇ ' + esc(activeBranch) + '</span>' : '') +
            (me ? '<span class="muted">(@' + esc(me) + ')</span>' : '') +
          '</div>' +
          '<div class="topbar-right">' +
            '<select class="select" id="board-repo-filter">' + repoOpts + '</select>' +
            (activeBranch ? '<button type="button" class="btn ' + (onlyCurrentBranch ? 'active-toggle' : '') + '" id="board-only-branch" title="Mostrar solo PRs de la rama activa en consola (' + esc(activeBranch) + ')">Solo rama actual</button>' : '') +
            '<input class="input" id="board-search" placeholder="Filtrar título, rama o #PR..." value="' + esc(searchFilter) + '" />' +
            '<button class="btn" id="board-refresh">↻ Actualizar</button>' +
          '</div>' +
        '</div>' +
        '<div class="board-grid">' + colsHtml + '</div>';

      document.getElementById('board-repo-filter')?.addEventListener('change', (e) => {
        repoFilter = e.target.value;
        onlyCurrentBranch = false;
        renderBoard();
      });
      document.getElementById('board-only-branch')?.addEventListener('click', () => {
        onlyCurrentBranch = !onlyCurrentBranch;
        if (onlyCurrentBranch && activeRepoDir) repoFilter = activeRepoDir;
        renderBoard();
      });
      document.getElementById('board-search')?.addEventListener('input', (e) => {
        searchFilter = e.target.value;
        renderBoard();
      });
      document.getElementById('board-refresh')?.addEventListener('click', () => {
        vscode.postMessage({ type: 'refreshBoard' });
      });
      document.getElementById('btn-new-pr')?.addEventListener('click', () => {
        const targetRepo = repos.find((r) => repoFilter !== 'all' && (r.dir === repoFilter || r.name === repoFilter)) || repos[0];
        if (targetRepo) vscode.postMessage({ type: 'createNewPr', repoDir: targetRepo.dir });
      });
      root.querySelectorAll('[data-open-card]').forEach((el) => {
        el.addEventListener('click', () => {
          const [repoDir, numStr] = el.getAttribute('data-open-card').split('::');
          const card = (boardState.cards || []).find((c) => c.repoDir === repoDir && c.number === Number(numStr));
          if (card) {
            mode = 'explorer';
            detailState = null;
            activeFileIdx = 0;
            cursorLine = 1;
            viewedFiles = new Set();
            pendingComments = [];
            suggestionOpen = false;
            renderExplorer();
            vscode.postMessage({ type: 'loadPrDetail', card, commitSha: null });
          }
        });
      });
    }

    function fileKindTag(f) {
      if (f.kind === 'added') {
        return '<span class="tag tag-added">NUEVO</span>' + (f.infra.isInfrastructure ? ' <span class="tag tag-infra">⚙ INFRA</span>' : '');
      }
      if (f.kind === 'deleted') {
        return '<span class="tag tag-deleted">ELIMINADO</span>' + (f.infra.isInfrastructure ? ' <span class="tag tag-infra">⚙ INFRA</span>' : '');
      }
      if (f.kind === 'rewritten-90') return '<span class="tag tag-rewrite">&gt;90% REESCRITO</span>';
      if (f.kind === 'surgical-under-50') return '<span class="tag tag-ghost">&lt;50% FANTASMA</span>';
      return '<span class="tag tag-ghost">' + f.changePercent + '% MOD</span>';
    }

    function buildSplitRows(file) {
      const oldLines = file.oldFileLines || [];
      const newLines = file.newFileLines || [];
      if (file.kind === 'added') {
        return newLines.map((txt, i) => ({
          oldLn: '', oldTxt: '', oldCls: 'empty',
          newLn: i + 1, newTxt: txt, newCls: 'add', anchor: i + 1,
        }));
      }
      if (file.kind === 'deleted') {
        return oldLines.map((txt, i) => ({
          oldLn: i + 1, oldTxt: txt, oldCls: 'del',
          newLn: '', newTxt: '', newCls: 'empty', anchor: i + 1,
        }));
      }
      const hunks = [...(file.hunks || [])].sort((a, b) => a.oldStart - b.oldStart);
      if (hunks.length === 0) {
        const len = Math.max(oldLines.length, newLines.length);
        const rows = [];
        for (let i = 0; i < len; i++) {
          rows.push({
            oldLn: i < oldLines.length ? i + 1 : '',
            oldTxt: oldLines[i] ?? '',
            oldCls: '',
            newLn: i < newLines.length ? i + 1 : '',
            newTxt: newLines[i] ?? '',
            newCls: '',
            anchor: i + 1,
          });
        }
        return rows;
      }

      const rows = [];
      let oIdx = 1;
      let nIdx = 1;
      for (const h of hunks) {
        const ctxEndNew = Math.max(nIdx, h.newStart);
        while (nIdx < ctxEndNew && (oIdx <= oldLines.length || nIdx <= newLines.length)) {
          rows.push({
            oldLn: oIdx <= oldLines.length ? oIdx : '',
            oldTxt: oldLines[oIdx - 1] ?? '',
            oldCls: '',
            newLn: nIdx <= newLines.length ? nIdx : '',
            newTxt: newLines[nIdx - 1] ?? '',
            newCls: '',
            anchor: nIdx,
          });
          oIdx++;
          nIdx++;
        }
        const rem = h.removedLines || [];
        const add = h.addedLines || [];
        const pairLen = Math.max(rem.length, add.length);
        for (let k = 0; k < pairLen; k++) {
          const hasOld = k < rem.length;
          const hasNew = k < add.length;
          const curOldLn = hasOld ? oIdx++ : '';
          const curNewLn = hasNew ? nIdx++ : '';
          rows.push({
            oldLn: curOldLn,
            oldTxt: hasOld ? rem[k] : '',
            oldCls: hasOld ? 'del' : 'empty',
            newLn: curNewLn,
            newTxt: hasNew ? add[k] : '',
            newCls: hasNew ? 'add' : 'empty',
            anchor: typeof curNewLn === 'number' ? curNewLn : h.anchorNewLine,
          });
        }
      }
      while (oIdx <= oldLines.length || nIdx <= newLines.length) {
        rows.push({
          oldLn: oIdx <= oldLines.length ? oIdx : '',
          oldTxt: oldLines[oIdx - 1] ?? '',
          oldCls: '',
          newLn: nIdx <= newLines.length ? nIdx : '',
          newTxt: newLines[nIdx - 1] ?? '',
          newCls: '',
          anchor: nIdx <= newLines.length ? nIdx : Math.max(1, newLines.length),
        });
        oIdx++;
        nIdx++;
      }
      return rows;
    }

    function renderExplorer() {
      const root = document.getElementById('root');
      if (!detailState) {
        root.innerHTML =
          '<div class="topbar">' +
            '<div class="topbar-left"><button class="btn" id="btn-back-board">← Tablero PRs</button><span class="title">Cargando detalle del PR...</span></div>' +
          '</div>' +
          '<div class="empty-stage">Analizando commits, archivos, infraestructura, referencias y diferencias inteligentes...</div>';
        document.getElementById('btn-back-board')?.addEventListener('click', () => { mode = 'board'; renderBoard(); });
        return;
      }

      const { card, headSha, commits, files, comments, selectedCommitSha } = detailState;
      const safeFileIdx = Math.min(activeFileIdx, Math.max(0, files.length - 1));
      const activeFile = files[safeFileIdx] || null;
      const viewedCount = files.filter((f) => viewedFiles.has(f.filePath)).length;
      const viewedPct = files.length > 0 ? Math.round((viewedCount / files.length) * 100) : 0;

      const allCommitsActive = selectedCommitSha === null;
      const commitRowsHtml =
        '<div class="nav-item ' + (allCommitsActive ? 'active' : '') + '" data-select-commit="">' +
          '<div class="nav-row"><span class="nav-name">Todos los cambios del PR</span><span class="tag tag-ghost">' + commits.length + '</span></div>' +
        '</div>' +
        commits.map((c) => {
          const isAct = selectedCommitSha === c.sha;
          const badgeCls = c.classification.badgeKind === 'only-added' ? 'tag-added' : c.classification.badgeKind === 'infra' ? 'tag-infra' : 'tag-ghost';
          return '<div class="nav-item ' + (isAct ? 'active' : '') + '" data-select-commit="' + esc(c.sha) + '">' +
            '<div class="nav-row">' +
              '<span class="nav-name" title="' + esc(c.messageHeadline) + '">' + esc(c.messageHeadline) + '</span>' +
              '<span class="tag ' + badgeCls + '">' + esc(c.classification.badgeText) + '</span>' +
            '</div>' +
            '<div class="muted mono" style="font-size:10.5px;">' + esc(c.shortSha) + ' · @' + esc(c.author) + '</div>' +
          '</div>';
        }).join('');

      const fileRowsHtml = files.length === 0
        ? '<div class="muted" style="padding:12px;">Sin archivos modificados en esta selección.</div>'
        : files.map((f, idx) => {
            const isAct = idx === safeFileIdx;
            const isViewed = viewedFiles.has(f.filePath);
            const shortName = f.filePath.split('/').pop() || f.filePath;
            return '<div class="nav-item ' + (isAct ? 'active ' : '') + (isViewed ? 'is-viewed' : '') + '" data-select-file="' + idx + '">' +
              '<div class="nav-row">' +
                '<span class="nav-name mono" title="' + esc(f.filePath) + '">' + esc(shortName) + '</span>' +
                '<span style="display:flex;align-items:center;gap:4px;">' +
                  '<span class="muted">+' + f.additions + ' -' + f.deletions + '</span>' +
                  '<button type="button" class="viewed-chk ' + (isViewed ? 'on' : '') + '" data-toggle-viewed="' + esc(f.filePath) + '" title="Marcar como revisado (tecla v)">' + (isViewed ? '✓' : '○') + '</button>' +
                '</span>' +
              '</div>' +
              '<div class="nav-row">' +
                '<span class="muted mono" style="font-size:10px;overflow:hidden;text-overflow:ellipsis;">' + esc(f.filePath) + '</span>' +
                '<span>' + fileKindTag(f) + '</span>' +
              '</div>' +
            '</div>';
          }).join('');

      let stageHtml = '<div class="empty-stage">Selecciona un archivo en la columna izquierda para inspeccionar sus cambios.</div>';
      if (activeFile) {
        const isGhostMode = activeFile.kind === 'surgical-under-50' || activeFile.kind === 'moderate';
        const isRewrite90 = activeFile.kind === 'rewritten-90';
        const isViewedCur = viewedFiles.has(activeFile.filePath);
        const activeHunk = isGhostMode ? findHunkForLine(activeFile, cursorLine) : null;

        const changedSet = new Set();
        const anchorSet = new Set();
        for (const h of activeFile.hunks || []) {
          anchorSet.add(h.anchorNewLine);
          for (const ln of h.changedNewLines || []) changedSet.add(ln);
        }

        const infraCallout = activeFile.infra.isInfrastructure
          ? '<div class="infra-callout"><strong>⚙ Modificación de infraestructura detectada:</strong> ' +
              esc(activeFile.infra.category) + ' — ' + esc(activeFile.infra.reason || '') +
            '</div>'
          : '';

        const brokenRefs = activeFile.brokenRefs || [];
        const brokenCallout = brokenRefs.length > 0
          ? '<div class="broken-callout">' +
              '<strong>⚠ Posibles referencias / imports huérfanos detectados (' + brokenRefs.length + '):</strong>' +
              brokenRefs.slice(0, 4).map((b) =>
                '<div class="mono" style="font-size:11px;">• ' + esc(b.file) + ':' + b.line + ' — ' + esc(b.text) + '</div>'
              ).join('') +
            '</div>'
          : '';

        const sectionsHtml = (isRewrite90 || activeFile.kind === 'added') && activeFile.sections.length > 0
          ? '<div><div class="muted" style="margin-bottom:4px;">' +
              (isRewrite90 ? 'Navegación parte por parte (&gt;90% modificado):' : 'Secciones del archivo nuevo:') +
            '</div><div class="section-pills">' +
            activeFile.sections.map((s) =>
              '<button type="button" class="section-pill" data-jump-line="' + s.startLine + '">' +
                esc(s.title) + ' (L' + s.startLine + '–' + s.endLine + ')' +
              '</button>'
            ).join('') +
            '</div></div>'
          : '';

        const fileSuggestHtml = (activeFile.fileSuggestedComments || []).length > 0
          ? '<div class="suggest-bar">' +
              '<span class="muted">Comentarios sugeridos:</span>' +
              activeFile.fileSuggestedComments.map((sc) =>
                '<button type="button" class="suggest-chip tone-' + sc.tone + '" data-insert-comment="' + esc(sc.text) + '" title="' + esc(sc.text) + '">' + esc(sc.tag) + '</button>'
              ).join('') +
            '</div>'
          : '';

        const linesToRender = activeFile.kind === 'deleted' ? activeFile.oldFileLines : activeFile.newFileLines;
        const totalLinesCount = Math.max(1, linesToRender.length);
        const codeLinesHtml = linesToRender.length === 0
          ? '<div class="empty-stage">Sin contenido textual disponible (archivo binario o vacío).</div>'
          : linesToRender.map((txt, idx) => {
              const ln = idx + 1;
              const isCur = ln === cursorLine;
              const isChg = activeFile.kind === 'added' || changedSet.has(ln);
              const isAnchor = anchorSet.has(ln);
              const isDel = activeFile.kind === 'deleted';
              const barChar = isDel ? '−' : isChg ? '+' : isAnchor ? '◀' : '';
              const barCls = isDel ? 'del' : isChg ? 'add' : isAnchor ? 'anchor' : '';
              return '<div class="code-line ' + (isCur ? 'is-cursor ' : '') + (isChg && !isDel ? 'is-changed ' : '') + (isDel ? 'is-deleted-line ' : '') + '" data-code-line="' + ln + '" id="code-ln-' + ln + '">' +
                '<span class="ln-gutter">' + ln + '</span>' +
                '<span class="chg-bar ' + barCls + '">' + barChar + '</span>' +
                '<span class="ln-text">' + highlightLine(txt, activeFile.filePath) + '</span>' +
              '</div>';
            }).join('');

        // Interactive change minimap ticks
        const mmTicks = [];
        for (const h of activeFile.hunks || []) {
          const pct = Math.min(98, Math.max(1, (h.anchorNewLine / totalLinesCount) * 100));
          const cls = h.addedLines.length > 0 ? 'mm-add' : 'mm-del';
          mmTicks.push('<div class="mm-tick ' + cls + '" style="top:' + pct.toFixed(1) + '%;" title="Ir a L' + h.anchorNewLine + '"></div>');
        }
        const curPct = Math.min(98, Math.max(0, ((cursorLine - 1) / totalLinesCount) * 100));
        mmTicks.push('<div class="mm-tick mm-cur" style="top:' + curPct.toFixed(1) + '%;"></div>');

        let ghostDockHtml = '';
        if (isGhostMode && activeFile.hunks.length > 0) {
          const h = activeHunk || activeFile.hunks[0];
          const hunkNum = h.index + 1;
          const totalHunks = activeFile.hunks.length;
          const beforeHtml = h.removedLines.length > 0
            ? '<div><div class="muted" style="margin-bottom:3px;">Antes había:</div><div class="ghost-diff-box ghost-before">' + esc(h.removedLines.join('\\n')) + '</div></div>'
            : '<div class="muted">Inserción pura (no existía contenido previo aquí)</div>';
          const afterHtml = h.addedLines.length > 0
            ? '<div class="ghost-flow-arrow">↓</div><div><div class="muted" style="margin-bottom:3px;">Ahora cambió a:</div><div class="ghost-diff-box ghost-after">' + esc(h.addedLines.join('\\n')) + '</div></div>'
            : '<div class="ghost-flow-arrow">↓</div><div class="muted">Bloque eliminado en esta posición</div>';
          const hunkCommentsHtml = (h.suggestedComments || []).map((sc) =>
            '<button type="button" class="suggest-chip tone-' + sc.tone + '" data-insert-comment="' + esc(sc.text) + '" title="' + esc(sc.text) + '">' + esc(sc.tag) + '</button>'
          ).join('');

          const suggestEditorHtml = suggestionOpen
            ? '<div style="display:flex;flex-direction:column;gap:5px;border-top:1px solid rgba(128,128,128,0.2);padding-top:6px;">' +
                '<div class="muted">Sugerencia aplicable (<code>&#96;&#96;&#96;suggestion</code>) en L' + h.anchorNewLine + ':</div>' +
                '<textarea class="textarea" id="suggestion-ta">' + esc(suggestionText) + '</textarea>' +
                '<div style="display:flex;gap:5px;">' +
                  '<button type="button" class="btn btn-xs btn-primary" id="btn-send-suggestion">Enviar en L' + h.anchorNewLine + '</button>' +
                  '<button type="button" class="btn btn-xs" id="btn-queue-suggestion">+ Cola</button>' +
                  '<button type="button" class="btn btn-xs" id="btn-cancel-suggestion">Cancelar</button>' +
                '</div>' +
              '</div>'
            : '';

          const pendingBoxHtml = pendingComments.length > 0
            ? '<div class="pending-box">' +
                '<div style="display:flex;justify-content:space-between;align-items:center;">' +
                  '<strong>Revisión pendiente (' + pendingComments.length + ')</strong>' +
                  '<button type="button" class="btn btn-xs" id="btn-clear-pending">Limpiar</button>' +
                '</div>' +
                pendingComments.slice(0, 3).map((pc) => '<div class="mono" style="font-size:10.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">• ' + esc(pc.path.split('/').pop()) + ':' + pc.line + ' — ' + esc(pc.body) + '</div>').join('') +
                '<div style="display:flex;gap:5px;flex-wrap:wrap;">' +
                  '<button type="button" class="btn btn-xs btn-primary" data-submit-review="COMMENT">Enviar comentarios</button>' +
                  '<button type="button" class="btn btn-xs" data-submit-review="APPROVE">✓ Aprobar</button>' +
                  '<button type="button" class="btn btn-xs btn-warn" data-submit-review="REQUEST_CHANGES">↩ Pedir cambios</button>' +
                '</div>' +
              '</div>'
            : '';

          ghostDockHtml =
            '<aside class="ghost-dock">' +
              '<div style="display:flex;align-items:center;justify-content:space-between;">' +
                '<span class="ghost-arrow">◀ Asistente Fantasma · L' + h.anchorNewLine + '</span>' +
                '<span style="display:flex;gap:4px;">' +
                  '<button type="button" class="btn btn-xs" id="btn-prev-hunk">◀</button>' +
                  '<span class="muted" style="align-self:center;">' + hunkNum + '/' + totalHunks + '</span>' +
                  '<button type="button" class="btn btn-xs" id="btn-next-hunk">▶</button>' +
                '</span>' +
              '</div>' +
              '<div class="ghost-card">' +
                '<div style="font-weight:600;font-size:12px;">' + esc(h.summary) + '</div>' +
                beforeHtml +
                afterHtml +
                '<div class="ghost-actions">' +
                  '<button type="button" class="btn btn-xs btn-primary" id="btn-inline-comment" data-hunk-line="' + h.anchorNewLine + '">💬 Comentar L' + h.anchorNewLine + '</button>' +
                  '<button type="button" class="btn btn-xs" id="btn-queue-inline" data-hunk-line="' + h.anchorNewLine + '">+ Cola review</button>' +
                  '<button type="button" class="btn btn-xs" id="btn-open-suggestion">✎ Sugerir código</button>' +
                '</div>' +
                suggestEditorHtml +
                '<div style="border-top:1px solid rgba(128,128,128,0.2);padding-top:6px;">' +
                  '<div class="muted" style="margin-bottom:5px;">Comentarios pregenerados:</div>' +
                  '<div class="suggest-bar">' + hunkCommentsHtml + '</div>' +
                '</div>' +
              '</div>' +
              pendingBoxHtml +
            '</aside>';
        }

        let mainViewportHtml = '';
        if (compareMode === 'split') {
          const splitRows = buildSplitRows(activeFile);
          const splitHtml = splitRows.length === 0
            ? '<div class="empty-stage">Sin contenido textual disponible para comparar.</div>'
            : splitRows.map((r) => {
                const isCur = r.anchor === cursorLine;
                return '<div class="split-row ' + (isCur ? 'is-cursor' : '') + '" data-code-line="' + r.anchor + '" id="code-ln-' + r.anchor + '">' +
                  '<div class="split-cell ' + r.oldCls + '">' +
                    '<span class="split-ln">' + r.oldLn + '</span>' +
                    '<span class="split-code">' + (r.oldTxt ? highlightLine(r.oldTxt, activeFile.filePath) : '') + '</span>' +
                  '</div>' +
                  '<div class="split-cell ' + r.newCls + '">' +
                    '<span class="split-ln">' + r.newLn + '</span>' +
                    '<span class="split-code">' + (r.newTxt ? highlightLine(r.newTxt, activeFile.filePath) : '') + '</span>' +
                  '</div>' +
                '</div>';
              }).join('');
          mainViewportHtml =
            '<div class="split-diff" id="code-scroll">' +
              '<div class="split-head">' +
                '<div>Base (' + esc(selectedCommitSha ? selectedCommitSha.slice(0, 7) + '^' : card.baseRefName) + ')</div>' +
                '<div>Cambios (' + esc(selectedCommitSha ? selectedCommitSha.slice(0, 7) : card.headRefName) + ')</div>' +
              '</div>' +
              splitHtml +
            '</div>';
        } else {
          mainViewportHtml = '<div class="code-scroll" id="code-scroll">' + codeLinesHtml + '</div>';
        }

        const commitLabel = selectedCommitSha ? selectedCommitSha.slice(0, 7) : 'Todos los commits';
        const breadcrumbsHtml =
          '<div class="breadcrumbs">' +
            '<div class="bc-path mono">' +
              '<span>' + esc(card.repoName) + '</span>' +
              '<span class="bc-sep">›</span>' +
              '<span>PR #' + card.number + '</span>' +
              '<span class="bc-sep">›</span>' +
              '<span>' + esc(commitLabel) + '</span>' +
              '<span class="bc-sep">›</span>' +
              '<span class="bc-cur">' + esc(activeFile.filePath) + '</span>' +
            '</div>' +
            '<div style="display:flex;align-items:center;gap:6px;">' +
              '<div class="mode-seg" title="Alternar vista de comparación con guía">' +
                '<button type="button" class="' + (compareMode === 'guide' ? 'on' : '') + '" data-cmp-mode="guide">◎ Guía</button>' +
                '<button type="button" class="' + (compareMode === 'split' ? 'on' : '') + '" data-cmp-mode="split">⇄ Lado a Lado</button>' +
              '</div>' +
              '<button type="button" class="btn btn-xs" id="btn-native-diff" title="Abrir en el Diff nativo de VS Code (con guía inline y hover)">Diff nativo</button>' +
            '</div>' +
          '</div>';

        stageHtml =
          breadcrumbsHtml +
          '<div class="smart-banner">' +
            '<div class="smart-banner-head">' +
              '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
                fileKindTag(activeFile) +
                '<span class="muted">' + esc(activeFile.kindLabel) + '</span>' +
              '</div>' +
              '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
                '<button type="button" class="btn btn-xs ' + (isViewedCur ? 'btn-primary' : '') + '" id="btn-mark-viewed">' + (isViewedCur ? '✓ Visto' : '○ Marcar visto (v)') + '</button>' +
                '<button type="button" class="btn btn-xs" id="btn-prev-file">◀ Archivo</button>' +
                '<button type="button" class="btn btn-xs" id="btn-next-file">Archivo ▶</button>' +
              '</div>' +
            '</div>' +
            infraCallout +
            brokenCallout +
            sectionsHtml +
            fileSuggestHtml +
          '</div>' +
          '<div class="code-stage-wrap">' +
            mainViewportHtml +
            '<div class="minimap" id="code-minimap" title="Minimapa de cambios (clic para saltar)">' + mmTicks.join('') + '</div>' +
            ghostDockHtml +
          '</div>';
      }

      root.innerHTML =
        '<div class="topbar">' +
          '<div class="topbar-left">' +
            '<button class="btn" id="btn-back-board">← Tablero PRs</button>' +
            '<button class="btn btn-xs ' + (showInnerSidebar ? 'active-toggle' : '') + '" id="btn-toggle-inner-sb" title="Mostrar u ocultar panel interno de commits/archivos (también disponible en la barra lateral Visor PR)">◧ Lista</button>' +
            '<span class="repo-pill">' + esc(card.repoName) + '</span>' +
            '<span class="title">#' + card.number + ' ' + esc(card.title) + '</span>' +
            '<span class="muted mono">(' + esc(card.headRefName) + ' → ' + esc(card.baseRefName) + ')</span>' +
          '</div>' +
          '<div class="topbar-right">' +
            '<button class="btn btn-primary" id="btn-pr-merge">✓ Integrar (Squash)</button>' +
            '<button class="btn btn-warn" id="btn-pr-return">↩ Devolver</button>' +
            '<button class="btn btn-danger" id="btn-pr-reject">✖ Rechazar</button>' +
          '</div>' +
        '</div>' +
        '<div class="explorer-shell ' + (showInnerSidebar ? '' : 'no-inner-sidebar') + '">' +
          (showInnerSidebar
            ? '<aside class="exp-sidebar">' +
                '<div class="exp-section-title"><span>Commits (' + commits.length + ')</span><span class="muted">Alt+←/→</span></div>' +
                '<div class="commit-list">' + commitRowsHtml + '</div>' +
                '<div class="exp-section-title"><span>Archivos (' + viewedCount + '/' + files.length + ' vistos)</span><span class="muted">v · n/p</span></div>' +
                '<div class="progress-bar-wrap"><div class="progress-bar-fill" style="width:' + viewedPct + '%;"></div></div>' +
                '<div class="file-list">' + fileRowsHtml + '</div>' +
              '</aside>'
            : '') +
          '<section class="exp-stage">' +
            stageHtml +
            '<div class="comment-bar">' +
              '<span class="muted">💬 ' + comments.length + '</span>' +
              '<input class="input" id="pr-comment-input" placeholder="Comentario para PR #' + card.number + ' (o usa botones de línea / pregenerados)..." value="' + esc(commentDraft) + '" />' +
              '<button class="btn btn-primary" id="btn-post-comment">Comentar PR</button>' +
            '</div>' +
          '</section>' +
        '</div>';

      // Bindings
      document.getElementById('btn-back-board')?.addEventListener('click', () => {
        mode = 'board';
        vscode.postMessage({ type: 'reviewUiSync', mode: 'board' });
        renderBoard();
      });
      document.getElementById('btn-toggle-inner-sb')?.addEventListener('click', () => {
        showInnerSidebar = !showInnerSidebar;
        renderExplorer();
      });
      root.querySelectorAll('[data-cmp-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          compareMode = btn.getAttribute('data-cmp-mode') || 'guide';
          renderExplorer();
        });
      });
      document.getElementById('btn-pr-merge')?.addEventListener('click', () => vscode.postMessage({ type: 'prAction', action: 'merge', card }));
      document.getElementById('btn-pr-return')?.addEventListener('click', () => vscode.postMessage({ type: 'prAction', action: 'return', card, draft: commentDraft }));
      document.getElementById('btn-pr-reject')?.addEventListener('click', () => vscode.postMessage({ type: 'prAction', action: 'reject', card, draft: commentDraft }));
      document.getElementById('btn-native-diff')?.addEventListener('click', () => {
        if (!activeFile) return;
        vscode.postMessage({
          type: 'openPrNativeDiff',
          repoDir: card.repoDir,
          baseRef: selectedCommitSha ? selectedCommitSha + '^' : 'origin/' + card.baseRefName,
          headRef: selectedCommitSha || 'origin/' + card.headRefName,
          filePath: activeFile.filePath,
          previousPath: activeFile.previousPath,
          status: activeFile.status,
        });
      });
      document.getElementById('btn-mark-viewed')?.addEventListener('click', () => toggleViewedActive());
      document.getElementById('btn-prev-file')?.addEventListener('click', () => {
        if (!files.length) return;
        activeFileIdx = Math.max(0, safeFileIdx - 1);
        cursorLine = files[activeFileIdx]?.hunks?.[0]?.anchorNewLine || 1;
        suggestionOpen = false;
        renderExplorer();
      });
      document.getElementById('btn-next-file')?.addEventListener('click', () => {
        if (!files.length) return;
        activeFileIdx = Math.min(files.length - 1, safeFileIdx + 1);
        cursorLine = files[activeFileIdx]?.hunks?.[0]?.anchorNewLine || 1;
        suggestionOpen = false;
        renderExplorer();
      });
      document.getElementById('btn-prev-hunk')?.addEventListener('click', () => jumpHunk(-1));
      document.getElementById('btn-next-hunk')?.addEventListener('click', () => jumpHunk(1));

      // Minimap click jumps smoothly to proportional line
      document.getElementById('code-minimap')?.addEventListener('click', (ev) => {
        if (!activeFile) return;
        const rect = ev.currentTarget.getBoundingClientRect();
        const ratio = Math.min(1, Math.max(0, (ev.clientY - rect.top) / Math.max(1, rect.height)));
        const total = Math.max(1, (activeFile.kind === 'deleted' ? activeFile.oldFileLines.length : activeFile.newFileLines.length));
        cursorLine = Math.max(1, Math.round(ratio * total));
        renderExplorer();
        scrollLineIntoView(cursorLine);
      });

      // Inline line-anchored comment & pending review queue
      document.getElementById('btn-inline-comment')?.addEventListener('click', (ev) => {
        if (!activeFile) return;
        const lineNum = Number(ev.currentTarget.getAttribute('data-hunk-line')) || cursorLine;
        const body = commentDraft.trim();
        if (!body) {
          showToast('Escribe o elige un comentario pregenerado primero.');
          document.getElementById('pr-comment-input')?.focus();
          return;
        }
        vscode.postMessage({
          type: 'postInlineComment',
          repoDir: card.repoDir,
          prNumber: card.number,
          commitSha: headSha,
          filePath: activeFile.filePath,
          line: lineNum,
          body,
        });
      });

      document.getElementById('btn-queue-inline')?.addEventListener('click', (ev) => {
        if (!activeFile) return;
        const lineNum = Number(ev.currentTarget.getAttribute('data-hunk-line')) || cursorLine;
        const body = commentDraft.trim();
        if (!body) {
          showToast('Escribe o elige un comentario pregenerado para encolar.');
          document.getElementById('pr-comment-input')?.focus();
          return;
        }
        pendingComments.push({ path: activeFile.filePath, line: lineNum, body });
        commentDraft = '';
        showToast('Añadido a la cola de revisión (' + pendingComments.length + ')');
        renderExplorer();
      });

      document.getElementById('btn-open-suggestion')?.addEventListener('click', () => {
        if (!activeFile) return;
        const h = findHunkForLine(activeFile, cursorLine);
        suggestionText = h && h.addedLines ? h.addedLines.join('\\n') : '';
        suggestionOpen = !suggestionOpen;
        renderExplorer();
      });
      document.getElementById('suggestion-ta')?.addEventListener('input', (e) => { suggestionText = e.target.value; });
      document.getElementById('btn-cancel-suggestion')?.addEventListener('click', () => { suggestionOpen = false; renderExplorer(); });
      document.getElementById('btn-send-suggestion')?.addEventListener('click', () => {
        if (!activeFile) return;
        const h = findHunkForLine(activeFile, cursorLine);
        const lineNum = h ? h.anchorNewLine : cursorLine;
        const body = (commentDraft.trim() ? commentDraft.trim() + '\\n\\n' : '') + '\`\`\`suggestion\\n' + suggestionText + '\\n\`\`\`';
        suggestionOpen = false;
        vscode.postMessage({
          type: 'postInlineComment',
          repoDir: card.repoDir,
          prNumber: card.number,
          commitSha: headSha,
          filePath: activeFile.filePath,
          line: lineNum,
          body,
        });
      });
      document.getElementById('btn-queue-suggestion')?.addEventListener('click', () => {
        if (!activeFile) return;
        const h = findHunkForLine(activeFile, cursorLine);
        const lineNum = h ? h.anchorNewLine : cursorLine;
        const body = (commentDraft.trim() ? commentDraft.trim() + '\\n\\n' : '') + '\`\`\`suggestion\\n' + suggestionText + '\\n\`\`\`';
        pendingComments.push({ path: activeFile.filePath, line: lineNum, body });
        commentDraft = '';
        suggestionOpen = false;
        showToast('Sugerencia añadida a la cola de revisión (' + pendingComments.length + ')');
        renderExplorer();
      });
      document.getElementById('btn-clear-pending')?.addEventListener('click', () => {
        pendingComments = [];
        renderExplorer();
      });
      root.querySelectorAll('[data-submit-review]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const eventType = btn.getAttribute('data-submit-review');
          vscode.postMessage({
            type: 'submitPendingReview',
            repoDir: card.repoDir,
            prNumber: card.number,
            event: eventType,
            summary: commentDraft.trim(),
            comments: pendingComments,
          });
        });
      });

      root.querySelectorAll('[data-toggle-viewed]').forEach((btn) => {
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const fp = btn.getAttribute('data-toggle-viewed');
          if (viewedFiles.has(fp)) viewedFiles.delete(fp);
          else viewedFiles.add(fp);
          vscode.postMessage({ type: 'reviewUiSync', activeFileIdx, viewed: [...viewedFiles] });
          renderExplorer();
        });
      });
      root.querySelectorAll('[data-select-commit]').forEach((el) => {
        el.addEventListener('click', () => {
          const sha = el.getAttribute('data-select-commit') || null;
          activeFileIdx = 0;
          cursorLine = 1;
          suggestionOpen = false;
          vscode.postMessage({ type: 'loadPrDetail', card, commitSha: sha });
        });
      });
      root.querySelectorAll('[data-select-file]').forEach((el) => {
        el.addEventListener('click', () => {
          activeFileIdx = Number(el.getAttribute('data-select-file')) || 0;
          const f = files[activeFileIdx];
          cursorLine = f && f.hunks && f.hunks[0] ? f.hunks[0].anchorNewLine : 1;
          suggestionOpen = false;
          vscode.postMessage({ type: 'reviewUiSync', activeFileIdx, viewed: [...viewedFiles] });
          renderExplorer();
          scrollLineIntoView(cursorLine);
        });
      });
      root.querySelectorAll('[data-jump-line]').forEach((el) => {
        el.addEventListener('click', () => {
          cursorLine = Number(el.getAttribute('data-jump-line')) || 1;
          renderExplorer();
          scrollLineIntoView(cursorLine);
        });
      });
      root.querySelectorAll('[data-code-line]').forEach((el) => {
        el.addEventListener('click', () => {
          cursorLine = Number(el.getAttribute('data-code-line')) || 1;
          renderExplorer();
        });
      });
      root.querySelectorAll('[data-insert-comment]').forEach((el) => {
        el.addEventListener('click', () => {
          const txt = el.getAttribute('data-insert-comment') || '';
          commentDraft = commentDraft ? commentDraft + ' ' + txt : txt;
          const inp = document.getElementById('pr-comment-input');
          if (inp) { inp.value = commentDraft; inp.focus(); }
          showToast('Comentario pregenerado insertado');
        });
      });

      const commentInput = document.getElementById('pr-comment-input');
      commentInput?.addEventListener('input', (e) => { commentDraft = e.target.value; });
      commentInput?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && commentDraft.trim()) {
          vscode.postMessage({ type: 'postPrComment', repoDir: card.repoDir, prNumber: card.number, body: commentDraft.trim() });
        }
      });
      document.getElementById('btn-post-comment')?.addEventListener('click', () => {
        if (!commentDraft.trim()) { showToast('Escribe o elige un comentario primero.'); return; }
        vscode.postMessage({ type: 'postPrComment', repoDir: card.repoDir, prNumber: card.number, body: commentDraft.trim() });
      });
    }

    function toggleViewedActive() {
      if (!detailState) return;
      const f = detailState.files[Math.min(activeFileIdx, Math.max(0, detailState.files.length - 1))];
      if (!f) return;
      if (viewedFiles.has(f.filePath)) viewedFiles.delete(f.filePath);
      else viewedFiles.add(f.filePath);
      vscode.postMessage({ type: 'reviewUiSync', activeFileIdx, viewed: [...viewedFiles] });
      renderExplorer();
    }

    function scrollLineIntoView(ln) {
      requestAnimationFrame(() => {
        const el = document.getElementById('code-ln-' + ln);
        if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      });
    }

    function jumpHunk(dir) {
      if (!detailState) return;
      const f = detailState.files[Math.min(activeFileIdx, Math.max(0, detailState.files.length - 1))];
      if (!f || !f.hunks || f.hunks.length === 0) return;
      const cur = findHunkForLine(f, cursorLine);
      const idx = cur ? cur.index : 0;
      const nextIdx = (idx + dir + f.hunks.length) % f.hunks.length;
      cursorLine = f.hunks[nextIdx].anchorNewLine;
      renderExplorer();
      scrollLineIntoView(cursorLine);
    }

    window.addEventListener('keydown', (e) => {
      if (mode !== 'explorer' || !detailState) return;
      if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')) return;
      const files = detailState.files || [];
      const f = files[Math.min(activeFileIdx, Math.max(0, files.length - 1))];
      if (!f) return;
      const maxLine = Math.max(1, (f.kind === 'deleted' ? f.oldFileLines.length : f.newFileLines.length));

      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        cursorLine = Math.min(maxLine, cursorLine + 1);
        renderExplorer();
        scrollLineIntoView(cursorLine);
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        cursorLine = Math.max(1, cursorLine - 1);
        renderExplorer();
        scrollLineIntoView(cursorLine);
      } else if (e.key === 'n' || e.key === ']') {
        e.preventDefault();
        jumpHunk(1);
      } else if (e.key === 'p' || e.key === '[') {
        e.preventDefault();
        jumpHunk(-1);
      } else if (e.key === 'v' || e.key === 'V') {
        e.preventDefault();
        toggleViewedActive();
      } else if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        const list = [null, ...(detailState.commits || []).map((c) => c.sha)];
        const idx = list.indexOf(detailState.selectedCommitSha);
        vscode.postMessage({ type: 'loadPrDetail', card: detailState.card, commitSha: list[(idx + 1) % list.length] });
      } else if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        const list = [null, ...(detailState.commits || []).map((c) => c.sha)];
        const idx = list.indexOf(detailState.selectedCommitSha);
        vscode.postMessage({ type: 'loadPrDetail', card: detailState.card, commitSha: list[(idx - 1 + list.length) % list.length] });
      }
    });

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

    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (msg.type === 'boardData') {
        boardState = msg.payload;
        applyContextMeta(msg.payload);
        if (mode === 'board') renderBoard();
      } else if (msg.type === 'contextSync') {
        applyContextMeta(msg.payload);
        if (mode === 'board' && boardState) renderBoard();
      } else if (msg.type === 'prDetailData') {
        detailState = msg.payload;
        mode = 'explorer';
        if (msg.compareMode === 'guide' || msg.compareMode === 'split') {
          compareMode = msg.compareMode;
        }
        if (typeof msg.hideInnerSidebar === 'boolean') {
          showInnerSidebar = !msg.hideInnerSidebar;
        }
        activeFileIdx = typeof msg.activeFileIdx === 'number'
          ? Math.min(msg.activeFileIdx, Math.max(0, (detailState.files || []).length - 1))
          : 0;
        const firstFile = detailState.files && detailState.files[activeFileIdx];
        cursorLine = firstFile && firstFile.hunks && firstFile.hunks[0] ? firstFile.hunks[0].anchorNewLine : 1;
        renderExplorer();
      } else if (msg.type === 'setReviewSelection') {
        if (msg.compareMode === 'guide' || msg.compareMode === 'split') {
          compareMode = msg.compareMode;
        }
        if (typeof msg.hideInnerSidebar === 'boolean') {
          showInnerSidebar = !msg.hideInnerSidebar;
        }
        if (Array.isArray(msg.viewed)) {
          viewedFiles = new Set(msg.viewed);
        }
        if (detailState && typeof msg.activeFileIdx === 'number') {
          activeFileIdx = Math.min(msg.activeFileIdx, Math.max(0, (detailState.files || []).length - 1));
          const f = detailState.files && detailState.files[activeFileIdx];
          cursorLine = f && f.hunks && f.hunks[0] ? f.hunks[0].anchorNewLine : 1;
          mode = 'explorer';
          renderExplorer();
          scrollLineIntoView(cursorLine);
        } else if (detailState && mode === 'explorer') {
          renderExplorer();
        }
      } else if (msg.type === 'switchToBoard') {
        mode = 'board';
        if (boardState) renderBoard();
      } else if (msg.type === 'commentPosted') {
        if (msg.ok) {
          commentDraft = '';
          if (msg.clearedPending) pendingComments = [];
          showToast('✓ ' + msg.message);
          if (detailState) {
            vscode.postMessage({ type: 'loadPrDetail', card: detailState.card, commitSha: detailState.selectedCommitSha });
          }
        } else {
          showToast('✖ ' + msg.message);
        }
      } else if (msg.type === 'toast') {
        showToast(msg.message);
      }
    });

    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
}
