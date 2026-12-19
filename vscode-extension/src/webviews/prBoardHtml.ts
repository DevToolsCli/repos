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

    /* ---------- NATIVE DX CREATE BRANCH + PR MODAL ---------- */
    .dx-modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 40;
      background: rgba(0, 0, 0, 0.52);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 18px;
    }
    .dx-modal {
      width: 100%;
      max-width: 580px;
      max-height: 90vh;
      display: flex;
      flex-direction: column;
      background: var(--vscode-editorWidget-background, var(--vscode-sideBar-background));
      border: 1px solid var(--vscode-editorWidget-border, var(--vscode-focusBorder));
      border-radius: 5px;
      box-shadow: 0 12px 36px var(--vscode-widget-shadow, rgba(0, 0, 0, 0.45));
      overflow: hidden;
    }
    .dx-modal-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 10px 14px;
      background: var(--vscode-editorGroupHeader-tabsBackground, var(--vscode-sideBar-background));
      border-bottom: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.22));
    }
    .dx-modal-body {
      padding: 14px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 11px;
    }
    .dx-modal-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 10px 14px;
      background: var(--vscode-sideBar-background);
      border-top: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.22));
    }
    .dx-flow-steps {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 6px;
    }
    .dx-step {
      background: var(--vscode-editor-background);
      border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.24));
      border-radius: 3px;
      padding: 6px 8px;
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .dx-step-lbl {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--vscode-textLink-foreground, #3794ff);
    }
    .dx-step-val {
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 10.5px;
      color: var(--vscode-descriptionForeground);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .dx-field-row {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }
    @media (max-width: 520px) {
      .dx-field-row, .dx-flow-steps { grid-template-columns: 1fr; }
    }
    .dx-field {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .dx-label {
      font-size: 11px;
      font-weight: 600;
      color: var(--vscode-foreground);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }
    .dx-prefix-row {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }
    .dx-prefix-chip {
      background: var(--vscode-editor-background);
      color: var(--vscode-descriptionForeground);
      border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.32));
      border-radius: 3px;
      padding: 1px 6px;
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 10.5px;
      cursor: pointer;
    }
    .dx-prefix-chip:hover { border-color: var(--vscode-focusBorder); color: var(--vscode-foreground); }
    .dx-prefix-chip.on {
      background: rgba(71, 158, 245, 0.2);
      border-color: var(--vscode-focusBorder, #3794ff);
      color: var(--vscode-foreground);
      font-weight: 600;
    }
    .dx-hint-err { color: var(--vscode-editorError-foreground, #f14c4c); font-size: 11px; }
    .dx-hint-warn { color: var(--vscode-editorWarning-foreground, #cca700); font-size: 11px; }
    .dx-adv summary {
      cursor: pointer;
      font-size: 11px;
      color: var(--vscode-descriptionForeground);
      user-select: none;
    }
    .dx-adv[open] summary { margin-bottom: 6px; color: var(--vscode-foreground); }
    .btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .lin-ac-box {
      background: var(--vscode-editor-background);
      border: 1px solid rgba(94, 106, 210, 0.45);
      border-radius: 4px;
      padding: 6px 8px;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .lin-ac-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 10.5px;
      color: var(--vscode-descriptionForeground);
    }
    .lin-ac-badge {
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 10px;
      font-weight: 700;
      padding: 1px 6px;
      border-radius: 3px;
      background: rgba(94, 106, 210, 0.22);
      border: 1px solid rgba(94, 106, 210, 0.55);
      color: #9ba4ff;
    }
    .lin-ac-list {
      display: flex;
      flex-direction: column;
      gap: 3px;
      max-height: 118px;
      overflow-y: auto;
    }
    .lin-ac-item {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 4px 6px;
      border-radius: 3px;
      cursor: pointer;
      border: 1px solid transparent;
      font-size: 11.5px;
    }
    .lin-ac-item:hover, .lin-ac-item.is-selected {
      background: var(--vscode-list-hoverBackground);
      border-color: rgba(94, 106, 210, 0.55);
    }
    .lin-ac-code {
      font-family: var(--vscode-editor-font-family, monospace);
      font-weight: 700;
      font-size: 11px;
      color: #8b95ff;
      flex-shrink: 0;
    }
    .lin-ac-title {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      flex: 1;
      color: var(--vscode-foreground);
    }

    /* ---------- DEDICATED GITHUB RATE LIMIT VIEW ---------- */
    .rl-stage {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px 16px;
      overflow: auto;
    }
    .rl-card {
      width: 100%;
      max-width: 560px;
      background: var(--vscode-sideBar-background);
      border: 1px solid color-mix(in srgb, var(--vscode-editorWarning-foreground, #cca700) 50%, var(--vscode-panel-border, rgba(128,128,128,0.3)));
      border-top: 3px solid var(--vscode-editorWarning-foreground, #cca700);
      border-radius: 5px;
      padding: 20px 22px;
      display: flex;
      flex-direction: column;
      gap: 14px;
      box-shadow: 0 8px 28px var(--vscode-widget-shadow, rgba(0,0,0,0.28));
    }
    .rl-head {
      display: flex;
      align-items: flex-start;
      gap: 12px;
    }
    .rl-icon {
      width: 36px;
      height: 36px;
      border-radius: 6px;
      background: color-mix(in srgb, var(--vscode-editorWarning-foreground, #cca700) 18%, transparent);
      border: 1px solid color-mix(in srgb, var(--vscode-editorWarning-foreground, #cca700) 45%, transparent);
      color: var(--vscode-editorWarning-foreground, #cca700);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 18px;
      flex-shrink: 0;
    }
    .rl-title { font-size: 15px; font-weight: 700; margin: 0 0 3px; }
    .rl-desc { font-size: 12.5px; color: var(--vscode-descriptionForeground); line-height: 1.5; margin: 0; }
    .rl-timer-box {
      background: var(--vscode-editor-background);
      border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.25));
      border-radius: 4px;
      padding: 12px 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .rl-countdown {
      font-family: var(--vscode-editor-font-family, monospace);
      font-size: 22px;
      font-weight: 700;
      color: var(--vscode-editorWarning-foreground, #e3b341);
      letter-spacing: 0.02em;
    }
    .rl-countdown.ready { color: var(--vscode-gitDecoration-addedResourceForeground, #3fb950); }
    .rl-quotas {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }
    @media (max-width: 480px) { .rl-quotas { grid-template-columns: 1fr; } }
    .rl-quota {
      background: var(--vscode-editor-background);
      border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.22));
      border-radius: 4px;
      padding: 9px 11px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .rl-quota-top {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11px;
      font-weight: 600;
    }
    .rl-bar {
      height: 5px;
      border-radius: 3px;
      background: rgba(128,128,128,0.2);
      overflow: hidden;
    }
    .rl-bar-fill { height: 100%; background: #3fb950; transition: width 200ms ease; }
    .rl-bar-fill.empty { background: #f85149; }
    .rl-bar-fill.low { background: #e3b341; }
    .rl-tips {
      background: var(--vscode-editor-background);
      border-left: 2px solid var(--vscode-focusBorder, #3794ff);
      padding: 8px 11px;
      font-size: 11.5px;
      color: var(--vscode-descriptionForeground);
      line-height: 1.5;
      border-radius: 0 3px 3px 0;
    }
    .rl-actions {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }
    .rl-degraded-bar {
      margin: 10px 14px 0;
      padding: 7px 11px;
      border-radius: 4px;
      background: rgba(71, 158, 245, 0.12);
      border: 1px solid rgba(71, 158, 245, 0.4);
      color: var(--vscode-foreground);
      font-size: 11.5px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
    }

    /* ---------- NON-BLOCKING FLOATING KITTEN PROGRESS WIDGET ---------- */
    .cat-loader {
      position: fixed;
      bottom: 54px;
      right: 16px;
      z-index: 48;
      width: 320px;
      max-width: calc(100vw - 32px);
      background: var(--vscode-notifications-background, var(--vscode-editorWidget-background, #252526));
      border: 1px solid var(--vscode-focusBorder, #3794ff);
      border-radius: 6px;
      box-shadow: 0 8px 26px var(--vscode-widget-shadow, rgba(0, 0, 0, 0.42));
      overflow: hidden;
      display: flex;
      flex-direction: column;
      pointer-events: auto;
    }
    .cat-loader.is-done {
      border-color: var(--vscode-gitDecoration-addedResourceForeground, #3fb950);
    }
    .cat-loader-row {
      display: flex;
      align-items: center;
      gap: 11px;
      padding: 10px 12px 9px;
    }
    .cat-svg-wrap {
      width: 46px;
      height: 46px;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: 8px;
      background: color-mix(in srgb, var(--vscode-focusBorder, #3794ff) 12%, transparent);
    }
    .cat-loader.is-done .cat-svg-wrap {
      background: rgba(63, 185, 80, 0.16);
    }
    .cat-body-anim { transform-origin: 24px 30px; animation: catBob 1.1s ease-in-out infinite; }
    .cat-tail-anim { transform-origin: 36px 33px; animation: catTail 0.9s ease-in-out infinite alternate; }
    .cat-eye-anim { transform-origin: center; animation: catBlink 3.2s infinite; }
    @keyframes catBob {
      0%, 100% { transform: translateY(0px); }
      50% { transform: translateY(-2.2px); }
    }
    @keyframes catTail {
      0% { transform: rotate(-14deg); }
      100% { transform: rotate(16deg); }
    }
    @keyframes catBlink {
      0%, 44%, 48%, 100% { transform: scaleY(1); }
      46% { transform: scaleY(0.12); }
    }
    .cat-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
    .cat-title {
      font-size: 12px;
      font-weight: 700;
      color: var(--vscode-foreground);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .cat-sub {
      font-size: 11px;
      color: var(--vscode-descriptionForeground);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .cat-bar {
      height: 3px;
      width: 100%;
      background: rgba(128, 128, 128, 0.22);
      position: relative;
      overflow: hidden;
    }
    .cat-bar-runner {
      position: absolute;
      top: 0;
      bottom: 0;
      width: 38%;
      background: var(--vscode-focusBorder, #3794ff);
      border-radius: 2px;
      animation: catSlide 1.25s ease-in-out infinite;
    }
    .cat-loader.is-done .cat-bar-runner {
      left: 0;
      width: 100%;
      background: var(--vscode-gitDecoration-addedResourceForeground, #3fb950);
      animation: none;
    }
    @keyframes catSlide {
      0% { left: -40%; }
      100% { left: 105%; }
    }
  </style>
</head>
<body>
  <div id="root" style="display:flex;flex-direction:column;height:100vh;">
    <div class="empty-stage">Cargando Tablero de Pull Requests...</div>
  </div>
  <div id="create-pr-modal-host"></div>
  <div id="linear-modal-host"></div>
  <div id="cat-progress-host"></div>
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
    let rateLimitTickTimer = null;
    let boardRefreshing = false;
    let prActionBusy = null; // { status: 'running' | 'done', action, prNumber, repoName, message?, startedAt }
    let catTickTimer = null;
    let catHideTimer = null;
    let linearModal = {
      open: false,
      submitting: false,
      authenticated: false,
      viewer: null,
      maskedKey: null,
      linkedProject: null,
      teams: [],
      teamsError: '',
      settingsUrl: 'https://linear.app/settings/account/security',
      apiKeyInput: '',
      selectedTeamId: '',
      selectedProjectId: '',
      error: '',
    };
    let createPrModal = {
      open: false,
      submitting: false,
      repos: [],
      meta: null,
      repoDir: '',
      baseBranch: '',
      branch: '',
      prTitle: '',
      prBody: '',
      commitMessage: '',
      error: '',
      linearIssues: [],
      linearProjectLabel: '',
      linearQuery: '',
      selectedLinearId: '',
    };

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

    function formatWaitDuration(ms) {
      const totalSec = Math.max(0, Math.ceil(ms / 1000));
      if (totalSec === 0) return '0s';
      const hrs = Math.floor(totalSec / 3600);
      const mins = Math.floor((totalSec % 3600) / 60);
      const secs = totalSec % 60;
      if (hrs > 0) return hrs + 'h ' + String(mins).padStart(2, '0') + 'm ' + String(secs).padStart(2, '0') + 's';
      if (mins > 0) return mins + 'm ' + String(secs).padStart(2, '0') + 's';
      return secs + 's';
    }

    function formatClockTime(epochMs) {
      if (!epochMs) return '--:--';
      try {
        return new Date(epochMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      } catch {
        return '--:--';
      }
    }

    function stopRateLimitTicker() {
      if (rateLimitTickTimer) {
        clearInterval(rateLimitTickTimer);
        rateLimitTickTimer = null;
      }
    }

    function startRateLimitTicker() {
      stopRateLimitTicker();
      const rl = boardState && boardState.rateLimit;
      if (!rl) return;
      const updateTick = () => {
        const curRl = boardState && boardState.rateLimit;
        if (!curRl) { stopRateLimitTicker(); return; }
        const remainingMs = Math.max(0, (curRl.resetAt || 0) - Date.now());
        const cdEl = document.getElementById('rl-countdown');
        if (cdEl) {
          if (remainingMs <= 0) {
            cdEl.textContent = '¡Listo para reintentar!';
            cdEl.classList.add('ready');
          } else {
            cdEl.textContent = formatWaitDuration(remainingMs);
            cdEl.classList.remove('ready');
          }
        }
        const subEl = document.getElementById('rl-degraded-cd');
        if (subEl) {
          subEl.textContent = remainingMs <= 0 ? 'reiniciada (clic en Actualizar)' : 'en ' + formatWaitDuration(remainingMs);
        }
        if (curRl.graphql) {
          const gqlEl = document.getElementById('rl-gql-wait');
          if (gqlEl) {
            const gMs = Math.max(0, curRl.graphql.resetAt - Date.now());
            gqlEl.textContent = gMs <= 0 ? 'Reiniciado' : 'Reinicia en ' + formatWaitDuration(gMs) + ' (' + formatClockTime(curRl.graphql.resetAt) + ')';
          }
        }
        if (curRl.core) {
          const restEl = document.getElementById('rl-rest-wait');
          if (restEl) {
            const cMs = Math.max(0, curRl.core.resetAt - Date.now());
            restEl.textContent = cMs <= 0 ? 'Reiniciado' : 'Reinicia en ' + formatWaitDuration(cMs) + ' (' + formatClockTime(curRl.core.resetAt) + ')';
          }
        }
      };
      updateTick();
      rateLimitTickTimer = setInterval(updateTick, 1000);
    }

    function renderQuotaBoxHtml(title, bucket, waitId) {
      if (!bucket) {
        return '<div class="rl-quota">' +
          '<div class="rl-quota-top"><span>' + esc(title) + '</span><span class="muted">Sin datos</span></div>' +
          '<div class="muted" style="font-size:10.5px;">No se pudo leer el detalle de esta cuota.</div>' +
        '</div>';
      }
      const pct = bucket.limit > 0 ? Math.min(100, Math.max(0, Math.round((bucket.remaining / bucket.limit) * 100))) : 0;
      const fillCls = bucket.remaining === 0 ? 'empty' : pct < 15 ? 'low' : '';
      const waitMs = Math.max(0, bucket.resetAt - Date.now());
      return '<div class="rl-quota">' +
        '<div class="rl-quota-top">' +
          '<span>' + esc(title) + '</span>' +
          '<span class="mono">' + bucket.remaining.toLocaleString() + ' / ' + bucket.limit.toLocaleString() + '</span>' +
        '</div>' +
        '<div class="rl-bar"><div class="rl-bar-fill ' + fillCls + '" style="width:' + (bucket.remaining === 0 ? 100 : pct) + '%;"></div></div>' +
        '<div class="muted" style="font-size:10.5px;" id="' + waitId + '">' +
          (waitMs <= 0 ? 'Reiniciado' : 'Reinicia en ' + formatWaitDuration(waitMs) + ' (' + formatClockTime(bucket.resetAt) + ')') +
        '</div>' +
      '</div>';
    }

    function renderBoard() {
      const root = document.getElementById('root');
      if (!boardState) {
        stopRateLimitTicker();
        root.innerHTML = '<div class="empty-stage">Consultando Pull Requests en GitHub...</div>';
        return;
      }
      const { me, cards, repos, rateLimit } = boardState;
      const isCurBranchPr = (c) => Boolean(activeRepoDir && activeBranch && c.repoDir === activeRepoDir && c.headRefName === activeBranch);

      // Dedicated Rate Limit View when GitHub API quota is exhausted and board cannot load
      if (rateLimit && rateLimit.blocked) {
        const waitMs = Math.max(0, (rateLimit.resetAt || 0) - Date.now());
        root.innerHTML =
          '<div class="topbar">' +
            '<div class="topbar-left">' +
              '<span class="dx-pill">DX</span>' +
              '<span class="title">Repos · Panel de Pull Requests</span>' +
              (activeBranch ? '<span class="repo-pill">⎇ ' + esc(activeBranch) + '</span>' : '') +
              (me ? '<span class="muted">(@' + esc(me) + ')</span>' : '') +
            '</div>' +
            '<div class="topbar-right">' +
              '<button type="button" class="btn" id="board-refresh"' + (boardRefreshing ? ' disabled' : '') + '>' + (boardRefreshing ? '⏳ Verificando...' : '↻ Verificar cuota') + '</button>' +
            '</div>' +
          '</div>' +
          '<div class="rl-stage">' +
            '<div class="rl-card">' +
              '<div class="rl-head">' +
                '<div class="rl-icon">⏳</div>' +
                '<div>' +
                  '<h2 class="rl-title">Límite de puntos de la API de GitHub alcanzado</h2>' +
                  '<p class="rl-desc">' + esc(rateLimit.reason) + '</p>' +
                '</div>' +
              '</div>' +
              '<div class="rl-timer-box">' +
                '<div>' +
                  '<div class="muted" style="font-size:11px;text-transform:uppercase;letter-spacing:0.04em;">Tiempo estimado de espera</div>' +
                  '<div class="rl-countdown ' + (waitMs <= 0 ? 'ready' : '') + '" id="rl-countdown">' +
                    (waitMs <= 0 ? '¡Listo para reintentar!' : formatWaitDuration(waitMs)) +
                  '</div>' +
                '</div>' +
                '<div style="text-align:right;">' +
                  '<div class="muted" style="font-size:11px;">Próximo reinicio</div>' +
                  '<div class="mono" style="font-size:13px;font-weight:600;">' + esc(formatClockTime(rateLimit.resetAt)) + '</div>' +
                  (me ? '<div class="muted mono" style="font-size:10.5px;">Cuenta: @' + esc(me) + '</div>' : '') +
                '</div>' +
              '</div>' +
              '<div class="rl-quotas">' +
                renderQuotaBoxHtml('GitHub GraphQL', rateLimit.graphql, 'rl-gql-wait') +
                renderQuotaBoxHtml('GitHub REST (core)', rateLimit.core, 'rl-rest-wait') +
              '</div>' +
              '<div class="rl-tips">' +
                '<strong>Qué puedes hacer mientras esperas:</strong> tus operaciones locales de Git (<code>repos commit</code>, <code>repos focus</code>, <code>repos branch</code> y el grafo local de Circuito) siguen funcionando con normalidad. Cuando el contador llegue a cero, pulsa <strong>Reintentar ahora</strong>.' +
              '</div>' +
              '<div class="rl-actions">' +
                '<span class="muted" style="font-size:11px;">Consultar <code>/rate_limit</code> es gratuito y no consume puntos.</span>' +
                '<button type="button" class="btn btn-primary" id="rl-retry-btn"' + (boardRefreshing ? ' disabled' : '') + '>' + (boardRefreshing ? '⏳ Verificando...' : '↻ Verificar cuota y reintentar') + '</button>' +
              '</div>' +
            '</div>' +
          '</div>';

        const triggerRefresh = () => {
          if (boardRefreshing) return;
          boardRefreshing = true;
          renderBoard();
          vscode.postMessage({ type: 'refreshBoard' });
        };
        document.getElementById('board-refresh')?.addEventListener('click', triggerRefresh);
        document.getElementById('rl-retry-btn')?.addEventListener('click', triggerRefresh);
        startRateLimitTicker();
        return;
      }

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
                  '<span>' + (c.commitsCount > 0 ? c.commitsCount + ' commits' : '') + (c.commentsCount ? (c.commitsCount > 0 ? ' · ' : '') + '💬' + c.commentsCount : '') + '</span>' +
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

      const degradedRestHtml = rateLimit && rateLimit.degradedToRest
        ? '<div class="rl-degraded-bar">' +
            '<span>ℹ <strong>Modo respaldo REST activo:</strong> tu cuota GraphQL de GitHub llegó a 0 (se reinicia <strong id="rl-degraded-cd">en ' + formatWaitDuration(Math.max(0, (rateLimit.resetAt || 0) - Date.now())) + '</strong> · ' + esc(formatClockTime(rateLimit.resetAt)) + '). El tablero sigue operando con tu cuota REST' + (rateLimit.core ? ' (' + rateLimit.core.remaining.toLocaleString() + '/' + rateLimit.core.limit.toLocaleString() + ')' : '') + '.</span>' +
            '<button type="button" class="btn btn-xs" id="board-retry-gql">↻ Actualizar</button>' +
          '</div>'
        : '';

      const errorBannerHtml = boardState.error
        ? '<div class="broken-callout" style="margin:10px 14px 0;flex-direction:row;align-items:center;justify-content:space-between;">' +
            '<span>⚠ No se pudieron cargar los PRs desde GitHub: ' + esc(boardState.error) + '</span>' +
            '<button type="button" class="btn btn-xs" id="board-retry-err">Reintentar</button>' +
          '</div>'
        : '';

      const hiddenByFilterHtml = !boardState.error && filtered.length === 0 && (cards || []).length > 0 && (repoFilter !== 'all' || onlyCurrentBranch)
        ? '<div class="infra-callout" style="margin:10px 14px 0;justify-content:space-between;">' +
            '<span>Hay ' + cards.length + ' PR(s) abiertos en otros repos/ramas del workspace ocultos por el filtro actual.</span>' +
            '<button type="button" class="btn btn-xs" id="board-show-all-scope">Ver todos los repos</button>' +
          '</div>'
        : '';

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
            '<button type="button" class="btn" id="board-refresh"' + (boardRefreshing ? ' disabled' : '') + '>' + (boardRefreshing ? '⏳ Actualizando...' : '↻ Actualizar') + '</button>' +
          '</div>' +
        '</div>' +
        degradedRestHtml +
        errorBannerHtml +
        hiddenByFilterHtml +
        '<div class="board-grid">' + colsHtml + '</div>';

      if (rateLimit && rateLimit.degradedToRest) {
        startRateLimitTicker();
      } else {
        stopRateLimitTicker();
      }

      const triggerBoardRefresh = () => {
        if (boardRefreshing) return;
        boardRefreshing = true;
        renderBoard();
        vscode.postMessage({ type: 'refreshBoard' });
      };

      document.getElementById('board-retry-gql')?.addEventListener('click', triggerBoardRefresh);
      document.getElementById('board-retry-err')?.addEventListener('click', triggerBoardRefresh);
      document.getElementById('board-show-all-scope')?.addEventListener('click', () => {
        repoFilter = 'all';
        onlyCurrentBranch = false;
        searchFilter = '';
        renderBoard();
      });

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
      document.getElementById('board-refresh')?.addEventListener('click', triggerBoardRefresh);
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
            '<button class="btn btn-primary" id="btn-pr-merge"' + (prActionBusy && prActionBusy.status === 'running' ? ' disabled' : '') + '>✓ Integrar (Squash)</button>' +
            '<button class="btn btn-warn" id="btn-pr-return"' + (prActionBusy && prActionBusy.status === 'running' ? ' disabled' : '') + '>↩ Devolver</button>' +
            '<button class="btn btn-danger" id="btn-pr-reject"' + (prActionBusy && prActionBusy.status === 'running' ? ' disabled' : '') + '>✖ Rechazar</button>' +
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
          vscode.postMessage({ type: 'reviewUiSync', activeFileIdx, compareMode });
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
        vscode.postMessage({ type: 'reviewUiSync', activeFileIdx, viewed: [...viewedFiles] });
        renderExplorer();
      });
      document.getElementById('btn-next-file')?.addEventListener('click', () => {
        if (!files.length) return;
        activeFileIdx = Math.min(files.length - 1, safeFileIdx + 1);
        cursorLine = files[activeFileIdx]?.hunks?.[0]?.anchorNewLine || 1;
        suggestionOpen = false;
        vscode.postMessage({ type: 'reviewUiSync', activeFileIdx, viewed: [...viewedFiles] });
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

    function buildBranchFromLinearIssue(issue, currentInput) {
      const m = String(currentInput || '').trim().match(/^([a-z0-9_-]+\\/)/i);
      const prefix = m ? m[1] : 'feat/';
      if (issue.branchName && issue.branchName.trim()) {
        const raw = issue.branchName.trim();
        if (m) {
          const tail = raw.includes('/') ? raw.split('/').slice(1).join('-') : raw;
          return prefix + tail;
        }
        return raw;
      }
      const slug = String(issue.title || '')
        .normalize('NFD')
        .replace(/[\\u0300-\\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 42);
      return prefix + String(issue.identifier || '').toLowerCase() + (slug ? '-' + slug : '');
    }

    function injectLinearCodeInTitle(currentTitle, issue) {
      const trimmed = String(currentTitle || '').trim();
      const id = String(issue.identifier || '');
      if (!trimmed) return (issue.title + ' ' + id).trim();
      const upper = trimmed.toUpperCase();
      if (upper.includes(id.toUpperCase())) return trimmed;
      return trimmed + ' ' + id;
    }

    function filterModalLinearIssues(issues, rawQuery) {
      if (!Array.isArray(issues) || issues.length === 0) return [];
      const q = String(rawQuery || '').trim().toLowerCase();
      if (!q) return issues.slice(0, 6);
      const lastTok = q.split(/[\\s/]+/).pop() || q;
      const scored = [];
      for (const it of issues) {
        const idL = String(it.identifier || '').toLowerCase();
        const numP = idL.split('-').pop() || '';
        const tL = String(it.title || '').toLowerCase();
        const bL = String(it.branchName || '').toLowerCase();
        let sc = 0;
        if (idL === q || idL === lastTok) sc = 100;
        else if (idL.startsWith(lastTok) || idL.startsWith(q)) sc = 90;
        else if (numP && (numP === lastTok || numP.startsWith(lastTok))) sc = 80;
        else if (idL.includes(lastTok)) sc = 70;
        else if (tL.includes(q)) sc = 60;
        else if (tL.includes(lastTok) || bL.includes(lastTok)) sc = 45;
        if (sc > 0) scored.push({ it, sc });
      }
      scored.sort((a, b) => b.sc - a.sc || a.it.identifier.localeCompare(b.it.identifier));
      return scored.slice(0, 6).map((x) => x.it);
    }

    function applyLinearIssueToModal(issue) {
      if (!issue) return;
      createPrModal.selectedLinearId = issue.identifier;
      createPrModal.branch = buildBranchFromLinearIssue(issue, createPrModal.branch);
      createPrModal.prTitle = injectLinearCodeInTitle(createPrModal.prTitle, issue);
      if (!createPrModal.prBody.trim() && issue.url) {
        createPrModal.prBody = 'Linear: ' + issue.identifier + ' (' + issue.url + ')';
      }
      const brInp = document.getElementById('cpm-branch');
      if (brInp) brInp.value = createPrModal.branch;
      const tiInp = document.getElementById('cpm-title');
      if (tiInp) tiInp.value = createPrModal.prTitle;
      const bdInp = document.getElementById('cpm-body');
      if (bdInp) bdInp.value = createPrModal.prBody;
      updateCreatePrDynamicPreview();
      updateModalLinearSuggestions(createPrModal.linearQuery);
    }

    function updateModalLinearSuggestions(queryOverride) {
      const listEl = document.getElementById('cpm-lin-list');
      const badgeEl = document.getElementById('cpm-lin-badge');
      if (badgeEl) {
        badgeEl.textContent = createPrModal.selectedLinearId
          ? '✓ ' + createPrModal.selectedLinearId
          : (createPrModal.linearProjectLabel || 'Linear Backlog');
      }
      if (!listEl) return;
      const q = queryOverride !== undefined ? queryOverride : createPrModal.linearQuery;
      const matches = filterModalLinearIssues(createPrModal.linearIssues, q);
      if (matches.length === 0) {
        listEl.innerHTML = '<div class="muted" style="font-size:11px;padding:3px 4px;">Sin coincidencias en Backlog.</div>';
        return;
      }
      listEl.innerHTML = matches.map((it) => {
        const isSel = createPrModal.selectedLinearId === it.identifier;
        return '<div class="lin-ac-item ' + (isSel ? 'is-selected' : '') + '" data-cpm-lin-id="' + esc(it.id) + '" title="Clic para autocompletar rama y título con ' + esc(it.identifier) + '">' +
          '<span class="lin-ac-code">' + esc(it.identifier) + '</span>' +
          '<span class="lin-ac-title">' + esc(it.title) + '</span>' +
        '</div>';
      }).join('');
      listEl.querySelectorAll('[data-cpm-lin-id]').forEach((el) => {
        el.addEventListener('click', () => {
          const id = el.getAttribute('data-cpm-lin-id');
          const picked = (createPrModal.linearIssues || []).find((x) => x.id === id);
          if (picked) applyLinearIssueToModal(picked);
        });
      });
    }

    function validateNewBranchName(name, meta) {
      const b = String(name || '').trim();
      if (!b) return { valid: false, reason: '' };
      if (/\\s/.test(b)) return { valid: false, reason: 'El nombre de la rama no puede contener espacios.' };
      if (b.startsWith('/') || b.endsWith('/') || b.endsWith('.') || b.includes('..') || b.includes('@{') || /[~^:?*[\\\\]/.test(b)) {
        return { valid: false, reason: 'Contiene caracteres no permitidos en nombres de rama Git.' };
      }
      if (meta && Array.isArray(meta.branches) && meta.branches.includes(b)) {
        return { valid: false, reason: 'La rama "' + b + '" ya existe en local.' };
      }
      if (meta && Array.isArray(meta.remoteBranches) && meta.remoteBranches.includes(b)) {
        return { valid: false, reason: 'La rama "' + b + '" ya existe en origin.' };
      }
      return { valid: true, reason: '' };
    }

    function updateCreatePrDynamicPreview() {
      const m = createPrModal;
      const meta = m.meta;
      const cleanBr = m.branch.trim();
      const base = m.baseBranch || (meta && meta.currentBranch) || 'main';
      const sep = (meta && meta.commitSeparator) || '/';
      const v = validateNewBranchName(cleanBr, meta);

      const s1 = document.getElementById('cpm-step-1');
      const s2 = document.getElementById('cpm-step-2');
      const s3 = document.getElementById('cpm-step-3');
      if (s1) s1.textContent = 'git checkout -b ' + (cleanBr || '<rama>') + ' ' + base;
      if (s2) s2.textContent = 'push -u origin ' + (cleanBr || '<rama>');
      if (s3) s3.textContent = (cleanBr || '<rama>') + ' → ' + base;

      const titleInp = document.getElementById('cpm-title');
      if (titleInp) titleInp.placeholder = cleanBr || 'Título del Pull Request (por defecto el nombre de la rama)';
      const msgInp = document.getElementById('cpm-commit-msg');
      if (msgInp) msgInp.placeholder = 'chore' + sep + 'init ' + (cleanBr || '<rama>');

      const brErr = document.getElementById('cpm-branch-err');
      if (brErr) {
        brErr.textContent = v.reason || '';
        brErr.style.display = v.reason ? 'block' : 'none';
      }

      const submitBtn = document.getElementById('cpm-submit');
      if (submitBtn) {
        const blockedByStage = Boolean(meta && meta.hasStagedChanges);
        submitBtn.disabled = m.submitting || blockedByStage || !v.valid;
      }

      document.querySelectorAll('[data-branch-prefix]').forEach((chip) => {
        const pfx = chip.getAttribute('data-branch-prefix') || '';
        chip.classList.toggle('on', cleanBr.startsWith(pfx));
      });
    }

    function submitCreateBranchPrModal() {
      const m = createPrModal;
      if (m.submitting) return;
      const v = validateNewBranchName(m.branch, m.meta);
      if (!v.valid || (m.meta && m.meta.hasStagedChanges)) {
        updateCreatePrDynamicPreview();
        return;
      }
      m.submitting = true;
      m.error = '';
      renderCreatePrModal();
      vscode.postMessage({
        type: 'submitCreateBranchPr',
        payload: {
          repoDir: m.repoDir,
          branch: m.branch.trim(),
          baseBranch: m.baseBranch || undefined,
          prTitle: m.prTitle.trim() || undefined,
          prBody: m.prBody.trim() || undefined,
          commitMessage: m.commitMessage.trim() || undefined,
        },
      });
    }

    function renderCreatePrModal(focusBranch = false) {
      const host = document.getElementById('create-pr-modal-host');
      if (!host) return;
      const m = createPrModal;
      if (!m.open) {
        host.innerHTML = '';
        return;
      }

      const meta = m.meta;
      const repos = m.repos && m.repos.length ? m.repos : ((boardState && boardState.repos) || []);
      const branches = (meta && meta.branches && meta.branches.length) ? meta.branches : [m.baseBranch || 'main'];
      const base = m.baseBranch || branches[0] || 'main';
      const cleanBr = m.branch.trim();
      const sep = (meta && meta.commitSeparator) || '/';
      const v = validateNewBranchName(cleanBr, meta);
      const blockedByStage = Boolean(meta && meta.hasStagedChanges);

      const repoOpts = repos.map((r) =>
        '<option value="' + esc(r.dir) + '"' + (r.dir === m.repoDir ? ' selected' : '') + '>' +
          esc(r.name) + ' (' + esc(r.currentBranch) + ')' +
        '</option>'
      ).join('');

      const baseOpts = branches.map((b) =>
        '<option value="' + esc(b) + '"' + (b === base ? ' selected' : '') + '>' +
          esc(b) + (meta && b === meta.currentBranch ? ' (actual)' : '') +
        '</option>'
      ).join('');

      const prefixes = ['feat/', 'fix/', 'refactor/', 'chore/', 'docs/'];
      const prefixChipsHtml = prefixes.map((p) =>
        '<button type="button" class="dx-prefix-chip ' + (cleanBr.startsWith(p) ? 'on' : '') + '" data-branch-prefix="' + esc(p) + '">' + esc(p) + '</button>'
      ).join('');

      const stageBannerHtml = blockedByStage
        ? '<div class="broken-callout"><strong>⚠ Cambios en stage detectados:</strong> Haz commit o ejecuta <code>git restore --staged .</code> antes de crear la rama en este repositorio.</div>'
        : meta && meta.dirtyCount > 0
          ? '<div class="dx-hint-warn">ℹ Hay ' + meta.dirtyCount + ' cambio(s) sin stage en este repo; se conservarán en tu árbol de trabajo al cambiar a la nueva rama.</div>'
          : '';

      const linearBoxHtml = Array.isArray(m.linearIssues) && m.linearIssues.length > 0
        ? '<div class="lin-ac-box">' +
            '<div class="lin-ac-head">' +
              '<span>Autocompletar tarea Linear (Backlog · Tab o clic)</span>' +
              '<span class="lin-ac-badge" id="cpm-lin-badge">' + esc(m.selectedLinearId ? '✓ ' + m.selectedLinearId : (m.linearProjectLabel || 'Linear')) + '</span>' +
            '</div>' +
            '<input class="input" id="cpm-lin-search" placeholder="Buscar por código (ej. TUS-42) o título en Backlog..." value="' + esc(m.linearQuery) + '"' + (m.submitting ? ' disabled' : '') + ' />' +
            '<div class="lin-ac-list" id="cpm-lin-list"></div>' +
          '</div>'
        : '';

      const submitErrHtml = m.error
        ? '<div class="broken-callout"><strong>✖ No se pudo crear la rama / PR:</strong> ' + esc(m.error) + '</div>'
        : '';

      host.innerHTML =
        '<div class="dx-modal-backdrop" id="cpm-backdrop">' +
          '<div class="dx-modal" role="dialog" aria-modal="true" aria-label="Nueva Rama y Pull Request">' +
            '<div class="dx-modal-head">' +
              '<div style="display:flex;align-items:center;gap:8px;">' +
                '<span class="dx-pill">DX</span>' +
                '<span class="title">Nueva Rama + Pull Request</span>' +
              '</div>' +
              '<button type="button" class="btn btn-xs" id="cpm-close" title="Cerrar (Esc)"' + (m.submitting ? ' disabled' : '') + '>×</button>' +
            '</div>' +
            '<div class="dx-modal-body">' +
              '<div class="dx-flow-steps">' +
                '<div class="dx-step"><span class="dx-step-lbl">1 · Crear rama</span><span class="dx-step-val" id="cpm-step-1">git checkout -b ' + esc(cleanBr || '<rama>') + ' ' + esc(base) + '</span></div>' +
                '<div class="dx-step"><span class="dx-step-lbl">2 · Publicar</span><span class="dx-step-val" id="cpm-step-2">push -u origin ' + esc(cleanBr || '<rama>') + '</span></div>' +
                '<div class="dx-step"><span class="dx-step-lbl">3 · PR Borrador</span><span class="dx-step-val" id="cpm-step-3">' + esc(cleanBr || '<rama>') + ' → ' + esc(base) + '</span></div>' +
              '</div>' +
              '<div class="dx-field-row">' +
                '<div class="dx-field">' +
                  '<label class="dx-label" for="cpm-repo">Repositorio</label>' +
                  '<select class="select" id="cpm-repo"' + (m.submitting ? ' disabled' : '') + '>' + repoOpts + '</select>' +
                '</div>' +
                '<div class="dx-field">' +
                  '<label class="dx-label" for="cpm-base">Rama base (origen)</label>' +
                  '<select class="select" id="cpm-base"' + (m.submitting ? ' disabled' : '') + '>' + baseOpts + '</select>' +
                '</div>' +
              '</div>' +
              stageBannerHtml +
              linearBoxHtml +
              '<div class="dx-field">' +
                '<label class="dx-label" for="cpm-branch"><span>Nombre de la nueva rama *</span><span class="muted" style="font-weight:400;">Ligada al PR</span></label>' +
                '<div class="dx-prefix-row">' + prefixChipsHtml + '</div>' +
                '<input class="input mono" id="cpm-branch" placeholder="ej. feat/login-oauth o fix/page-login-rename" value="' + esc(m.branch) + '"' + (m.submitting ? ' disabled' : '') + ' />' +
                '<div class="dx-hint-err" id="cpm-branch-err" style="display:' + (v.reason ? 'block' : 'none') + ';">' + esc(v.reason) + '</div>' +
              '</div>' +
              '<div class="dx-field">' +
                '<label class="dx-label" for="cpm-title"><span>Título del Pull Request</span><span class="muted" style="font-weight:400;">Opcional</span></label>' +
                '<input class="input" id="cpm-title" placeholder="' + esc(cleanBr || 'Título del Pull Request (por defecto el nombre de la rama)') + '" value="' + esc(m.prTitle) + '"' + (m.submitting ? ' disabled' : '') + ' />' +
              '</div>' +
              '<div class="dx-field">' +
                '<label class="dx-label" for="cpm-body"><span>Descripción del PR</span><span class="muted" style="font-weight:400;">Markdown / Ticket (opcional)</span></label>' +
                '<textarea class="textarea" id="cpm-body" rows="3" placeholder="Describe el objetivo de esta rama o agrega referencia del ticket (ej. TUS-42)..."' + (m.submitting ? ' disabled' : '') + '>' + esc(m.prBody) + '</textarea>' +
              '</div>' +
              '<details class="dx-adv"' + (m.commitMessage ? ' open' : '') + '>' +
                '<summary>Opciones avanzadas (mensaje del commit inicial)</summary>' +
                '<div class="dx-field">' +
                  '<input class="input mono" id="cpm-commit-msg" placeholder="' + esc('chore' + sep + 'init ' + (cleanBr || '<rama>')) + '" value="' + esc(m.commitMessage) + '"' + (m.submitting ? ' disabled' : '') + ' />' +
                '</div>' +
              '</details>' +
              submitErrHtml +
            '</div>' +
            '<div class="dx-modal-foot">' +
              '<span class="muted" style="font-size:11px;">Ctrl+Enter para crear · Esc para cancelar</span>' +
              '<div style="display:flex;gap:6px;">' +
                '<button type="button" class="btn" id="cpm-cancel"' + (m.submitting ? ' disabled' : '') + '>Cancelar</button>' +
                '<button type="button" class="btn btn-primary" id="cpm-submit"' + (m.submitting || blockedByStage || !v.valid ? ' disabled' : '') + '>' +
                  (m.submitting ? '⏳ Creando rama y PR...' : '✓ Crear rama y PR') +
                '</button>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</div>';

      const closeModal = () => {
        if (createPrModal.submitting) return;
        createPrModal.open = false;
        createPrModal.error = '';
        renderCreatePrModal();
      };

      document.getElementById('cpm-backdrop')?.addEventListener('click', (ev) => {
        if (ev.target && ev.target.id === 'cpm-backdrop') closeModal();
      });
      document.getElementById('cpm-close')?.addEventListener('click', closeModal);
      document.getElementById('cpm-cancel')?.addEventListener('click', closeModal);
      document.getElementById('cpm-submit')?.addEventListener('click', submitCreateBranchPrModal);

      document.getElementById('cpm-repo')?.addEventListener('change', (e) => {
        createPrModal.repoDir = e.target.value;
        createPrModal.error = '';
        vscode.postMessage({ type: 'inspectRepoForCreatePr', repoDir: createPrModal.repoDir });
      });
      document.getElementById('cpm-base')?.addEventListener('change', (e) => {
        createPrModal.baseBranch = e.target.value;
        updateCreatePrDynamicPreview();
      });
      document.getElementById('cpm-branch')?.addEventListener('input', (e) => {
        createPrModal.branch = e.target.value;
        updateCreatePrDynamicPreview();
        if (createPrModal.linearIssues.length > 0 && !createPrModal.linearQuery) {
          updateModalLinearSuggestions(createPrModal.branch);
        }
      });
      document.getElementById('cpm-branch')?.addEventListener('keydown', (e) => {
        if (e.key === 'Tab' && createPrModal.linearIssues.length > 0) {
          const matches = filterModalLinearIssues(createPrModal.linearIssues, createPrModal.linearQuery || createPrModal.branch);
          if (matches.length > 0 && !createPrModal.selectedLinearId) {
            e.preventDefault();
            applyLinearIssueToModal(matches[0]);
            return;
          }
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          submitCreateBranchPrModal();
        }
      });
      document.getElementById('cpm-title')?.addEventListener('input', (e) => {
        createPrModal.prTitle = e.target.value;
        if (createPrModal.linearIssues.length > 0 && !createPrModal.linearQuery) {
          updateModalLinearSuggestions(createPrModal.prTitle);
        }
      });
      document.getElementById('cpm-title')?.addEventListener('keydown', (e) => {
        if (e.key === 'Tab' && createPrModal.linearIssues.length > 0) {
          const matches = filterModalLinearIssues(createPrModal.linearIssues, createPrModal.linearQuery || createPrModal.prTitle);
          if (matches.length > 0 && !createPrModal.selectedLinearId) {
            e.preventDefault();
            applyLinearIssueToModal(matches[0]);
          }
        }
      });
      document.getElementById('cpm-lin-search')?.addEventListener('input', (e) => {
        createPrModal.linearQuery = e.target.value;
        updateModalLinearSuggestions(createPrModal.linearQuery);
      });
      document.getElementById('cpm-lin-search')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === 'Tab') {
          const matches = filterModalLinearIssues(createPrModal.linearIssues, createPrModal.linearQuery);
          if (matches.length > 0) {
            e.preventDefault();
            applyLinearIssueToModal(matches[0]);
            document.getElementById('cpm-branch')?.focus();
          }
        }
      });
      if (createPrModal.linearIssues.length > 0) {
        updateModalLinearSuggestions(createPrModal.linearQuery);
      }
      document.getElementById('cpm-body')?.addEventListener('input', (e) => {
        createPrModal.prBody = e.target.value;
      });
      document.getElementById('cpm-commit-msg')?.addEventListener('input', (e) => {
        createPrModal.commitMessage = e.target.value;
      });

      host.querySelectorAll('[data-branch-prefix]').forEach((chip) => {
        chip.addEventListener('click', () => {
          const pfx = chip.getAttribute('data-branch-prefix') || '';
          const stripped = createPrModal.branch.replace(/^(feat|fix|refactor|chore|docs)\\//, '');
          createPrModal.branch = pfx + stripped;
          const inp = document.getElementById('cpm-branch');
          if (inp) {
            inp.value = createPrModal.branch;
            inp.focus();
            inp.setSelectionRange(inp.value.length, inp.value.length);
          }
          updateCreatePrDynamicPreview();
        });
      });

      if (focusBranch) {
        const inp = document.getElementById('cpm-branch');
        if (inp) inp.focus();
      }
    }

    function renderLinearConnectModal() {
      const host = document.getElementById('linear-modal-host');
      if (!host) return;
      const lm = linearModal;
      if (!lm.open) {
        host.innerHTML = '';
        return;
      }

      const selTeam = (lm.teams || []).find((t) => t.id === lm.selectedTeamId) || (lm.teams && lm.teams[0]) || null;
      if (selTeam && !lm.selectedTeamId) lm.selectedTeamId = selTeam.id;

      const teamOpts = (lm.teams || []).map((t) =>
        '<option value="' + esc(t.id) + '"' + (selTeam && t.id === selTeam.id ? ' selected' : '') + '>' +
          esc(t.key + ' · ' + t.name + ' (' + (t.projects ? t.projects.length : 0) + ' proyectos)') +
        '</option>'
      ).join('');

      const projOpts =
        '<option value=""' + (!lm.selectedProjectId ? ' selected' : '') + '>(Todo el Backlog del equipo' + (selTeam ? ' ' + esc(selTeam.key) : '') + ')</option>' +
        ((selTeam && selTeam.projects) ? selTeam.projects : []).map((p) =>
          '<option value="' + esc(p.id) + '"' + (p.id === lm.selectedProjectId ? ' selected' : '') + '>' +
            esc(p.name) +
          '</option>'
        ).join('');

      const errHtml = lm.error || lm.teamsError
        ? '<div class="broken-callout"><strong>⚠ Linear:</strong> ' + esc(lm.error || lm.teamsError) + '</div>'
        : '';

      const step1Html =
        '<div class="lin-ac-box" style="padding:10px 12px;gap:7px;">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
            '<strong style="font-size:12px;">Paso 1 · Crea tu Personal API Key en Linear</strong>' +
            '<button type="button" class="btn btn-xs btn-primary" id="lm-open-url">↗ Abrir Personal API keys</button>' +
          '</div>' +
          '<ol style="margin:0;padding-left:18px;font-size:11.5px;line-height:1.55;color:var(--vscode-descriptionForeground);">' +
            '<li>Ve a <strong>Open Preferences</strong> → <strong>Security &amp; Access</strong> → <strong>Personal API keys</strong>.</li>' +
            '<li>Haz clic en <strong>New API key</strong>.</li>' +
            '<li><strong>Nombre (Label):</strong> pon algo identificable, ej. <code>repos-cli</code>.</li>' +
            '<li><strong>Permissions:</strong> selecciona <code>Full access</code>.</li>' +
            '<li><strong>Team access:</strong> selecciona <code>All teams</code> y crea la clave.</li>' +
          '</ol>' +
        '</div>';

      const step2Html = lm.authenticated
        ? '<div class="dx-step" style="border-color:rgba(63,185,80,0.5);background:rgba(63,185,80,0.08);padding:9px 11px;">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
              '<span style="font-size:12px;font-weight:600;color:#3fb950;">✓ Sesión de Linear conectada' + (lm.viewer && lm.viewer.name ? ' · ' + esc(lm.viewer.name) : '') + '</span>' +
              '<button type="button" class="btn btn-xs" id="lm-logout"' + (lm.submitting ? ' disabled' : '') + '>Cerrar sesión / cambiar clave</button>' +
            '</div>' +
            '<div class="muted mono" style="font-size:10.5px;">' + esc((lm.viewer && lm.viewer.email) || lm.maskedKey || 'API Key guardada localmente') + '</div>' +
          '</div>'
        : '<div class="dx-field">' +
            '<label class="dx-label" for="lm-key"><span>Paso 2 · Pega tu Personal API Key</span><span class="muted" style="font-weight:400;">Se guarda solo en tu equipo (nunca en Git)</span></label>' +
            '<div style="display:flex;gap:6px;">' +
              '<input type="password" class="input mono" id="lm-key" style="flex:1;" placeholder="lin_api_..." value="' + esc(lm.apiKeyInput) + '"' + (lm.submitting ? ' disabled' : '') + ' />' +
              '<button type="button" class="btn btn-primary" id="lm-submit-key"' + (lm.submitting ? ' disabled' : '') + '>' + (lm.submitting ? '⏳ Validando...' : '✓ Conectar') + '</button>' +
            '</div>' +
          '</div>';

      const step3Html = lm.authenticated
        ? '<div class="dx-field" style="border-top:1px solid var(--vscode-panel-border, rgba(128,128,128,0.22));padding-top:10px;gap:8px;">' +
            '<div class="dx-label"><span>Paso 3 · Vincular proyecto de Linear al workspace raíz</span><span class="muted" style="font-weight:400;">Se guarda en repos.config.json</span></div>' +
            (lm.teams && lm.teams.length > 0
              ? '<div class="dx-field-row">' +
                  '<div class="dx-field">' +
                    '<label class="dx-label" for="lm-team">Equipo</label>' +
                    '<select class="select" id="lm-team"' + (lm.submitting ? ' disabled' : '') + '>' + teamOpts + '</select>' +
                  '</div>' +
                  '<div class="dx-field">' +
                    '<label class="dx-label" for="lm-project">Proyecto</label>' +
                    '<select class="select" id="lm-project"' + (lm.submitting ? ' disabled' : '') + '>' + projOpts + '</select>' +
                  '</div>' +
                '</div>' +
                '<div style="display:flex;justify-content:flex-end;gap:6px;">' +
                  (lm.linkedProject ? '<button type="button" class="btn btn-warn" id="lm-unlink"' + (lm.submitting ? ' disabled' : '') + '>Desvincular</button>' : '') +
                  '<button type="button" class="btn btn-primary" id="lm-save-project"' + (lm.submitting ? ' disabled' : '') + '>' + (lm.submitting ? '⏳ Guardando...' : '✓ Vincular proyecto y activar Backlog') + '</button>' +
                '</div>'
              : '<div class="muted" style="font-size:11.5px;">No se encontraron equipos accesibles en esta cuenta de Linear.</div>') +
          '</div>'
        : '';

      host.innerHTML =
        '<div class="dx-modal-backdrop" id="lm-backdrop">' +
          '<div class="dx-modal" role="dialog" aria-modal="true" aria-label="Conectar Linear en Repos DX">' +
            '<div class="dx-modal-head">' +
              '<div style="display:flex;align-items:center;gap:8px;">' +
                '<span class="lin-ac-badge">LINEAR</span>' +
                '<span class="title">Conectar Linear · Backlog y autocompletado</span>' +
              '</div>' +
              '<button type="button" class="btn btn-xs" id="lm-close" title="Cerrar (Esc)"' + (lm.submitting ? ' disabled' : '') + '>×</button>' +
            '</div>' +
            '<div class="dx-modal-body">' +
              '<div class="muted" style="font-size:11.5px;line-height:1.45;">Integración 100% opcional: consulta solo tus tareas en <strong>Backlog</strong> para mostrarlas en la barra lateral de Pull Requests y autocompletar códigos (ej. <code>TUS-42</code>) al crear ramas y PRs.</div>' +
              (!lm.authenticated ? step1Html : '') +
              step2Html +
              step3Html +
              errHtml +
            '</div>' +
            '<div class="dx-modal-foot">' +
              '<span class="muted" style="font-size:11px;">También disponible en terminal con <code>repos linear</code></span>' +
              '<button type="button" class="btn" id="lm-cancel"' + (lm.submitting ? ' disabled' : '') + '>Cerrar</button>' +
            '</div>' +
          '</div>' +
        '</div>';

      const closeLm = () => {
        if (linearModal.submitting) return;
        linearModal.open = false;
        linearModal.error = '';
        renderLinearConnectModal();
      };
      document.getElementById('lm-backdrop')?.addEventListener('click', (ev) => {
        if (ev.target && ev.target.id === 'lm-backdrop') closeLm();
      });
      document.getElementById('lm-close')?.addEventListener('click', closeLm);
      document.getElementById('lm-cancel')?.addEventListener('click', closeLm);
      document.getElementById('lm-open-url')?.addEventListener('click', () => {
        vscode.postMessage({ type: 'openLinearSettingsUrl' });
      });
      document.getElementById('lm-key')?.addEventListener('input', (e) => {
        linearModal.apiKeyInput = e.target.value;
      });
      const submitKey = () => {
        const k = linearModal.apiKeyInput.trim();
        if (!k || linearModal.submitting) return;
        linearModal.submitting = true;
        linearModal.error = '';
        renderLinearConnectModal();
        vscode.postMessage({ type: 'linearSubmitKey', apiKey: k });
      };
      document.getElementById('lm-submit-key')?.addEventListener('click', submitKey);
      document.getElementById('lm-key')?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); submitKey(); }
      });
      document.getElementById('lm-logout')?.addEventListener('click', () => {
        linearModal.submitting = true;
        renderLinearConnectModal();
        vscode.postMessage({ type: 'linearLogout' });
      });
      document.getElementById('lm-team')?.addEventListener('change', (e) => {
        linearModal.selectedTeamId = e.target.value;
        linearModal.selectedProjectId = '';
        renderLinearConnectModal();
      });
      document.getElementById('lm-project')?.addEventListener('change', (e) => {
        linearModal.selectedProjectId = e.target.value;
      });
      document.getElementById('lm-save-project')?.addEventListener('click', () => {
        if (!selTeam || linearModal.submitting) return;
        const proj = (selTeam.projects || []).find((p) => p.id === linearModal.selectedProjectId) || null;
        linearModal.submitting = true;
        linearModal.error = '';
        renderLinearConnectModal();
        vscode.postMessage({
          type: 'linearLinkProject',
          project: {
            teamId: selTeam.id,
            teamKey: selTeam.key,
            teamName: selTeam.name,
            projectId: proj ? proj.id : null,
            projectName: proj ? proj.name : null,
          },
        });
      });
      document.getElementById('lm-unlink')?.addEventListener('click', () => {
        if (linearModal.submitting) return;
        linearModal.submitting = true;
        renderLinearConnectModal();
        vscode.postMessage({ type: 'linearLinkProject', project: null });
      });
    }

    window.addEventListener('keydown', (e) => {
      if (linearModal.open) {
        if (e.key === 'Escape' && !linearModal.submitting) {
          e.preventDefault();
          linearModal.open = false;
          linearModal.error = '';
          renderLinearConnectModal();
        }
        return;
      }
      if (createPrModal.open) {
        if (e.key === 'Escape' && !createPrModal.submitting) {
          e.preventDefault();
          createPrModal.open = false;
          createPrModal.error = '';
          renderCreatePrModal();
        } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          submitCreateBranchPrModal();
        }
        return;
      }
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

    function buildKittenSvg(happy) {
      const eyesHtml = happy
        ? '<path d="M16 25 Q18.5 22.5 21 25" fill="none" stroke="#1e1e1e" stroke-width="1.8" stroke-linecap="round"/>' +
          '<path d="M27 25 Q29.5 22.5 32 25" fill="none" stroke="#1e1e1e" stroke-width="1.8" stroke-linecap="round"/>'
        : '<g class="cat-eye-anim"><circle cx="18.5" cy="24.5" r="2.1" fill="#1e1e1e"/><circle cx="19.1" cy="23.8" r="0.65" fill="#fff"/></g>' +
          '<g class="cat-eye-anim"><circle cx="29.5" cy="24.5" r="2.1" fill="#1e1e1e"/><circle cx="30.1" cy="23.8" r="0.65" fill="#fff"/></g>';
      return '<svg viewBox="0 0 48 48" width="42" height="42" aria-hidden="true">' +
        '<path class="cat-tail-anim" d="M35 35 Q43 32 42 23 Q41.5 20 39 21" fill="none" stroke="#f0a85c" stroke-width="3.6" stroke-linecap="round"/>' +
        '<g class="cat-body-anim">' +
          '<polygon points="12,21 14,9 22,16" fill="#f0a85c" stroke="#c87d34" stroke-width="1.2" stroke-linejoin="round"/>' +
          '<polygon points="14.2,18.2 15.2,12 19.6,16" fill="#f7a8b8"/>' +
          '<polygon points="36,21 34,9 26,16" fill="#f0a85c" stroke="#c87d34" stroke-width="1.2" stroke-linejoin="round"/>' +
          '<polygon points="33.8,18.2 32.8,12 28.4,16" fill="#f7a8b8"/>' +
          '<ellipse cx="24" cy="28" rx="13.5" ry="12" fill="#f5b873" stroke="#c87d34" stroke-width="1.2"/>' +
          '<path d="M21 17 L21.8 20 M24 16.5 L24 20.5 M27 17 L26.2 20" stroke="#c87d34" stroke-width="1.3" stroke-linecap="round"/>' +
          eyesHtml +
          '<polygon points="22.5,27.5 25.5,27.5 24,29.4" fill="#f27d95"/>' +
          '<path d="M21.2 30.2 Q22.6 31.8 24 30 Q25.4 31.8 26.8 30.2" fill="none" stroke="#8a5220" stroke-width="1.3" stroke-linecap="round"/>' +
          '<path d="M9.5 26.5 L15 27.2 M9.5 29.8 L15 29.2 M38.5 26.5 L33 27.2 M38.5 29.8 L33 29.2" stroke="#8a5220" stroke-width="1.1" stroke-linecap="round" opacity="0.75"/>' +
          '<ellipse cx="18.5" cy="38.5" rx="3.2" ry="2.2" fill="#fff4e6" stroke="#c87d34" stroke-width="1"/>' +
          '<ellipse cx="29.5" cy="38.5" rx="3.2" ry="2.2" fill="#fff4e6" stroke="#c87d34" stroke-width="1"/>' +
        '</g>' +
      '</svg>';
    }

    function renderCatProgress() {
      const host = document.getElementById('cat-progress-host');
      if (!host) return;
      if (catTickTimer) { clearInterval(catTickTimer); catTickTimer = null; }
      if (!prActionBusy) {
        host.innerHTML = '';
        return;
      }
      const isDone = prActionBusy.status === 'done';
      const verbRunning =
        prActionBusy.action === 'merge' ? 'Integrando' :
        prActionBusy.action === 'return' ? 'Devolviendo' : 'Rechazando';
      const verbDone =
        prActionBusy.action === 'merge' ? '¡Integrado!' :
        prActionBusy.action === 'return' ? 'PR devuelto' : 'PR rechazado';
      const elapsedSec = Math.max(0, Math.floor((Date.now() - (prActionBusy.startedAt || Date.now())) / 1000));
      const title = isDone
        ? '✓ PR #' + prActionBusy.prNumber + ' · ' + verbDone
        : verbRunning + ' PR #' + prActionBusy.prNumber + '...';
      const sub = isDone
        ? (prActionBusy.message || 'Operación completada')
        : (prActionBusy.action === 'merge' ? 'Squash merge en ' : 'Aplicando en ') + esc(prActionBusy.repoName || 'repo') + ' · ' + elapsedSec + 's';

      host.innerHTML =
        '<div class="cat-loader ' + (isDone ? 'is-done' : '') + '" role="status" aria-live="polite">' +
          '<div class="cat-loader-row">' +
            '<div class="cat-svg-wrap">' + buildKittenSvg(isDone) + '</div>' +
            '<div class="cat-info">' +
              '<div class="cat-title">' + esc(title) + '</div>' +
              '<div class="cat-sub" id="cat-sub-txt">' + sub + '</div>' +
            '</div>' +
            '<button type="button" class="btn btn-xs" id="cat-dismiss-btn" title="Ocultar aviso (la operación continúa)">×</button>' +
          '</div>' +
          '<div class="cat-bar"><div class="cat-bar-runner"></div></div>' +
        '</div>';

      document.getElementById('cat-dismiss-btn')?.addEventListener('click', () => {
        if (catHideTimer) { clearTimeout(catHideTimer); catHideTimer = null; }
        if (catTickTimer) { clearInterval(catTickTimer); catTickTimer = null; }
        host.innerHTML = '';
      });

      if (!isDone) {
        catTickTimer = setInterval(() => {
          const el = document.getElementById('cat-sub-txt');
          if (!el || !prActionBusy || prActionBusy.status !== 'running') {
            if (catTickTimer) { clearInterval(catTickTimer); catTickTimer = null; }
            return;
          }
          const sec = Math.max(0, Math.floor((Date.now() - prActionBusy.startedAt) / 1000));
          const prefix = prActionBusy.action === 'merge' ? 'Squash merge en ' : 'Aplicando en ';
          el.textContent = prefix + (prActionBusy.repoName || 'repo') + ' · ' + sec + 's';
        }, 1000);
      }
    }

    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (msg.type === 'boardData') {
        const wasManual = boardRefreshing;
        boardRefreshing = false;
        boardState = msg.payload;
        applyContextMeta(msg.payload);
        if (mode === 'board') renderBoard();
        if (wasManual) {
          if (boardState.rateLimit && boardState.rateLimit.blocked) {
            showToast('⏳ Límite de API aún activo');
          } else if (boardState.error) {
            showToast('✖ ' + boardState.error);
          } else {
            const cnt = (boardState.cards || []).length;
            showToast('✓ Tablero actualizado (' + cnt + ' PR' + (cnt === 1 ? '' : 's') + ')');
          }
        }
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
      } else if (msg.type === 'openCreatePrModal') {
        const meta = msg.meta || null;
        const initIssue = msg.initialIssue || null;
        const linIssues = Array.isArray(msg.linearIssues)
          ? msg.linearIssues
          : (boardState && boardState.linearBacklog && boardState.linearBacklog.enabled ? boardState.linearBacklog.issues : []);
        const linLabel = msg.linearProjectLabel || (boardState && boardState.linearBacklog ? boardState.linearBacklog.projectLabel : '');
        createPrModal = {
          open: true,
          submitting: false,
          repos: Array.isArray(msg.repos) ? msg.repos : ((boardState && boardState.repos) || []),
          meta,
          repoDir: (meta && meta.repoDir) || activeRepoDir || '',
          baseBranch: (meta && (meta.currentBranch || (meta.branches && meta.branches[0]))) || 'main',
          branch: initIssue ? buildBranchFromLinearIssue(initIssue, '') : '',
          prTitle: initIssue ? injectLinearCodeInTitle('', initIssue) : '',
          prBody: initIssue && initIssue.url ? 'Linear: ' + initIssue.identifier + ' (' + initIssue.url + ')' : '',
          commitMessage: '',
          error: '',
          linearIssues: linIssues || [],
          linearProjectLabel: linLabel || '',
          linearQuery: '',
          selectedLinearId: initIssue ? initIssue.identifier : '',
        };
        renderCreatePrModal(true);
      } else if (msg.type === 'createPrRepoMeta') {
        if (createPrModal.open && msg.meta) {
          createPrModal.meta = msg.meta;
          createPrModal.repoDir = msg.meta.repoDir;
          createPrModal.baseBranch = msg.meta.currentBranch || (msg.meta.branches && msg.meta.branches[0]) || 'main';
          renderCreatePrModal(false);
        }
      } else if (msg.type === 'createBranchPrResult') {
        const res = msg.result || { ok: false, message: 'Error desconocido' };
        createPrModal.submitting = false;
        if (res.ok) {
          createPrModal.open = false;
          createPrModal.error = '';
          mode = 'board';
          renderCreatePrModal();
          renderBoard();
          showToast('✓ ' + res.message);
        } else {
          createPrModal.error = res.message || 'No se pudo crear la rama y el PR.';
          renderCreatePrModal(false);
        }
      } else if (msg.type === 'openLinearConnectModal') {
        const p = msg.payload || {};
        linearModal = {
          open: true,
          submitting: false,
          authenticated: Boolean(p.authenticated),
          viewer: p.viewer || null,
          maskedKey: p.maskedKey || null,
          linkedProject: p.linkedProject || null,
          teams: Array.isArray(p.teams) ? p.teams : [],
          teamsError: p.teamsError || '',
          settingsUrl: p.settingsUrl || 'https://linear.app/settings/account/security',
          apiKeyInput: '',
          selectedTeamId: (p.linkedProject && p.linkedProject.teamId) || (p.teams && p.teams[0] ? p.teams[0].id : ''),
          selectedProjectId: (p.linkedProject && p.linkedProject.projectId) || '',
          error: '',
        };
        renderLinearConnectModal();
      } else if (msg.type === 'linearKeyResult') {
        linearModal.submitting = false;
        if (!msg.ok) {
          linearModal.error = msg.error || 'No se pudo validar la API Key.';
          renderLinearConnectModal();
        } else {
          const p = msg.payload || {};
          linearModal = {
            ...linearModal,
            authenticated: true,
            viewer: p.viewer || null,
            maskedKey: p.maskedKey || null,
            linkedProject: p.linkedProject || null,
            teams: Array.isArray(p.teams) ? p.teams : [],
            teamsError: p.teamsError || '',
            apiKeyInput: '',
            selectedTeamId: (p.linkedProject && p.linkedProject.teamId) || (p.teams && p.teams[0] ? p.teams[0].id : ''),
            selectedProjectId: (p.linkedProject && p.linkedProject.projectId) || '',
            error: '',
          };
          renderLinearConnectModal();
          if (msg.message) showToast('✓ ' + msg.message);
        }
      } else if (msg.type === 'linearLinkResult') {
        linearModal.submitting = false;
        if (!msg.ok) {
          linearModal.error = msg.error || 'No se pudo guardar la vinculación.';
          renderLinearConnectModal();
        } else {
          linearModal.open = false;
          linearModal.error = '';
          renderLinearConnectModal();
          showToast('✓ ' + (msg.message || 'Linear configurado.'));
        }
      } else if (msg.type === 'prActionState') {
        if (catHideTimer) { clearTimeout(catHideTimer); catHideTimer = null; }
        if (msg.status === 'running') {
          prActionBusy = {
            status: 'running',
            action: msg.action || 'merge',
            prNumber: msg.prNumber,
            repoName: msg.repoName || '',
            startedAt: Date.now(),
          };
          renderCatProgress();
          if (mode === 'explorer' && detailState) renderExplorer();
        } else if (msg.status === 'done') {
          prActionBusy = {
            status: 'done',
            action: msg.action || 'merge',
            prNumber: msg.prNumber,
            repoName: msg.repoName || '',
            message: msg.message || '',
            startedAt: Date.now(),
          };
          renderCatProgress();
          catHideTimer = setTimeout(() => {
            prActionBusy = null;
            renderCatProgress();
          }, 3200);
        } else {
          prActionBusy = null;
          renderCatProgress();
          if (mode === 'explorer' && detailState) renderExplorer();
          showToast('✖ ' + (msg.message || 'No se pudo completar la acción.'));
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
