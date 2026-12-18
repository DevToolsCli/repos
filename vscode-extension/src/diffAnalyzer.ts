import fs from 'node:fs';
import path from 'node:path';

export type SmartChangeKind =
  | 'added'
  | 'deleted'
  | 'rewritten-90'
  | 'surgical-under-50'
  | 'moderate';

export interface InfraDetection {
  isInfrastructure: boolean;
  category?: string;
  reason?: string;
}

export interface SuggestedComment {
  id: string;
  tag: string;
  tone: 'ok' | 'warn' | 'idea' | 'question' | 'infra';
  text: string;
}

export interface ParsedDiffHunk {
  index: number;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  headerContext: string;
  removedLines: string[];
  addedLines: string[];
  /** Line numbers in the new file that were added or modified in this hunk */
  changedNewLines: number[];
  /** Anchor line in the new file where a ghost popup should attach (even for pure deletions) */
  anchorNewLine: number;
  summary: string;
  suggestedComments: SuggestedComment[];
}

export interface RewriteSection {
  index: number;
  title: string;
  startLine: number;
  endLine: number;
  addedCount: number;
  removedCount: number;
  preview: string;
}

export interface BrokenReferenceHit {
  file: string;
  line: number;
  text: string;
}

export interface SmartFileAnalysis {
  filePath: string;
  status: 'added' | 'deleted' | 'modified' | 'renamed';
  previousPath?: string;
  kind: SmartChangeKind;
  kindLabel: string;
  additions: number;
  deletions: number;
  totalLines: number;
  changePercent: number;
  infra: InfraDetection;
  hunks: ParsedDiffHunk[];
  sections: RewriteSection[];
  newFileLines: string[];
  oldFileLines: string[];
  fileSuggestedComments: SuggestedComment[];
  brokenRefs?: BrokenReferenceHit[];
  rawPatch: string;
}

export interface CommitFileSummary {
  path: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  isInfrastructure: boolean;
  infraCategory?: string;
}

export interface CommitClassification {
  onlyAdded: boolean;
  onlyDeleted: boolean;
  hasInfrastructure: boolean;
  addedCount: number;
  modifiedCount: number;
  deletedCount: number;
  badgeText: string;
  badgeKind: 'only-added' | 'infra' | 'mixed' | 'empty';
}

const INFRA_RULES: Array<{ test: RegExp; category: string; reason: string }> = [
  { test: /(^|\/)\.github\/(workflows|actions)\//i, category: 'CI/CD & GitHub Actions', reason: 'Pipeline o workflow de integración continua' },
  { test: /(^|\/)(\.gitlab-ci\.yml|Jenkinsfile|azure-pipelines\.ya?ml|\.circleci\/)/i, category: 'CI/CD', reason: 'Configuración de pipeline CI/CD' },
  { test: /(^|\/)(Dockerfile[^/]*|docker-compose[^/]*\.ya?ml|\.dockerignore)$/i, category: 'Contenedores / Docker', reason: 'Imagen o composición de contenedores' },
  { test: /(^|\/)(k8s|kubernetes|helm|charts|terraform|infra|deploy)\//i, category: 'Infraestructura / Deploy', reason: 'Manifiesto o definición de infraestructura' },
  { test: /\.tf(vars)?$/i, category: 'Terraform / IaC', reason: 'Infraestructura como código' },
  { test: /(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|yarn\.lock|bun\.lockb?|Cargo\.toml|Cargo\.lock|go\.mod|go\.sum|pyproject\.toml|requirements.*\.txt)$/i, category: 'Dependencias / Paquetes', reason: 'Manifiesto o lockfile de dependencias' },
  { test: /(^|\/)(tsconfig.*\.json|vite\.config\.[^/]+|webpack\.config\.[^/]+|nx\.json|turbo\.json|Makefile|Justfile|vercel\.json|netlify\.toml)$/i, category: 'Build / Compilador', reason: 'Configuración de compilación o despliegue' },
  { test: /(^|\/)(repos\.config\.json|auto\.json|auto-repo\.json|\.repos\.json|\.vscode\/.*|.*\.code-workspace)$/i, category: 'Workspace / DevTools', reason: 'Configuración de workspace o automatización local' },
  { test: /(^|\/)scripts\/.*\.(sh|ps1|ts|js|mjs)$/i, category: 'Scripts / Automatización', reason: 'Script de build, instalación o despliegue' },
  { test: /(^|\/)\.env(\.example|\.template)?$/i, category: 'Variables de entorno', reason: 'Plantilla o configuración de entorno' },
];

export function detectInfrastructure(filePath: string): InfraDetection {
  const norm = (filePath || '').replace(/\\/g, '/');
  for (const rule of INFRA_RULES) {
    if (rule.test.test(norm)) {
      return {
        isInfrastructure: true,
        category: rule.category,
        reason: rule.reason,
      };
    }
  }
  return { isInfrastructure: false };
}

export function classifyCommitFiles(files: CommitFileSummary[]): CommitClassification {
  let addedCount = 0;
  let modifiedCount = 0;
  let deletedCount = 0;
  let hasInfrastructure = false;

  for (const f of files) {
    if (f.status === 'added') addedCount++;
    else if (f.status === 'deleted') deletedCount++;
    else modifiedCount++;
    if (f.isInfrastructure) hasInfrastructure = true;
  }

  const total = files.length;
  const onlyAdded = total > 0 && addedCount === total;
  const onlyDeleted = total > 0 && deletedCount === total;

  if (total === 0) {
    return {
      onlyAdded: false,
      onlyDeleted: false,
      hasInfrastructure: false,
      addedCount: 0,
      modifiedCount: 0,
      deletedCount: 0,
      badgeText: 'vacío',
      badgeKind: 'empty',
    };
  }

  if (onlyAdded) {
    return {
      onlyAdded: true,
      onlyDeleted: false,
      hasInfrastructure,
      addedCount,
      modifiedCount,
      deletedCount,
      badgeText: `+${addedCount} ${addedCount === 1 ? 'nuevo' : 'nuevos'}${hasInfrastructure ? ' · infra' : ''}`,
      badgeKind: 'only-added',
    };
  }

  const parts: string[] = [];
  if (addedCount > 0) parts.push(`+${addedCount}`);
  if (modifiedCount > 0) parts.push(`~${modifiedCount}`);
  if (deletedCount > 0) parts.push(`-${deletedCount}`);
  if (hasInfrastructure) parts.push('infra');

  return {
    onlyAdded: false,
    onlyDeleted,
    hasInfrastructure,
    addedCount,
    modifiedCount,
    deletedCount,
    badgeText: parts.join(' '),
    badgeKind: hasInfrastructure ? 'infra' : 'mixed',
  };
}

function buildHunkSuggestedComments(
  filePath: string,
  hunk: { removedLines: string[]; addedLines: string[]; headerContext: string; anchorNewLine: number },
  infra: InfraDetection
): SuggestedComment[] {
  const baseName = filePath.split('/').pop() || filePath;
  const loc = hunk.headerContext
    ? `${baseName}:${hunk.anchorNewLine} (${hunk.headerContext})`
    : `${baseName}:${hunk.anchorNewLine}`;
  const comments: SuggestedComment[] = [];

  if (infra.isInfrastructure) {
    comments.push({
      id: 'infra-check',
      tag: '⚙ Infra',
      tone: 'infra',
      text: `En ${loc}: cambio de infraestructura (${infra.category}). ¿Se validó el impacto en CI/CD y entornos locales?`,
    });
  }

  if (hunk.removedLines.length > 0 && hunk.addedLines.length > 0) {
    comments.push({
      id: 'ok-change',
      tag: '✓ Claro',
      tone: 'ok',
      text: `En ${loc}: cambio limpio y fácil de seguir (${hunk.removedLines.length} → ${hunk.addedLines.length} líneas).`,
    });
    comments.push({
      id: 'why-change',
      tag: '❓ Motivo',
      tone: 'question',
      text: `En ${loc}: ¿puedes confirmar por qué se reemplazó la lógica anterior y si cubre los casos borde existentes?`,
    });
    comments.push({
      id: 'edge-case',
      tag: '⚠ Caso borde',
      tone: 'warn',
      text: `En ${loc}: revisar manejo de nulos/errores en este ajuste y añadir test si aplica.`,
    });
  } else if (hunk.addedLines.length > 0) {
    comments.push({
      id: 'ok-add',
      tag: '✓ Bien',
      tone: 'ok',
      text: `En ${loc}: bloque nuevo bien integrado (+${hunk.addedLines.length} líneas).`,
    });
    comments.push({
      id: 'idea-extract',
      tag: '💡 Refactor',
      tone: 'idea',
      text: `En ${loc}: sugerencia — considerar extraer esta lógica en una función auxiliar reutilizable.`,
    });
  } else if (hunk.removedLines.length > 0) {
    comments.push({
      id: 'confirm-del',
      tag: '⚠ Eliminado',
      tone: 'warn',
      text: `En ${loc}: se eliminaron ${hunk.removedLines.length} línea(s). Confirmar que ningún flujo dependía de este bloque.`,
    });
  }

  return comments;
}

export function parseUnifiedPatch(
  rawPatch: string,
  filePath: string,
  infra: InfraDetection
): ParsedDiffHunk[] {
  if (!rawPatch || !rawPatch.trim()) return [];
  const lines = rawPatch.split(/\r?\n/);
  const hunks: ParsedDiffHunk[] = [];
  let cur: {
    oldStart: number;
    oldCount: number;
    newStart: number;
    newCount: number;
    headerContext: string;
    removedLines: string[];
    addedLines: string[];
    changedNewLines: number[];
    firstChangeNewLine: number | null;
  } | null = null;
  let newLineNum = 0;

  const flush = () => {
    if (!cur) return;
    if (cur.removedLines.length === 0 && cur.addedLines.length === 0) {
      cur = null;
      return;
    }
    const anchorNewLine = cur.firstChangeNewLine ?? Math.max(1, cur.newStart);
    let summary: string;
    if (cur.removedLines.length > 0 && cur.addedLines.length > 0) {
      summary = `Reemplaza ${cur.removedLines.length} línea(s) por ${cur.addedLines.length} línea(s)`;
    } else if (cur.addedLines.length > 0) {
      summary = `Agrega ${cur.addedLines.length} línea(s) nueva(s)`;
    } else {
      summary = `Elimina ${cur.removedLines.length} línea(s)`;
    }
    if (cur.headerContext) {
      summary += ` en ${cur.headerContext}`;
    }

    hunks.push({
      index: hunks.length,
      oldStart: cur.oldStart,
      oldCount: cur.oldCount,
      newStart: cur.newStart,
      newCount: cur.newCount,
      headerContext: cur.headerContext,
      removedLines: cur.removedLines,
      addedLines: cur.addedLines,
      changedNewLines: cur.changedNewLines,
      anchorNewLine,
      summary,
      suggestedComments: buildHunkSuggestedComments(
        filePath,
        {
          removedLines: cur.removedLines,
          addedLines: cur.addedLines,
          headerContext: cur.headerContext,
          anchorNewLine,
        },
        infra
      ),
    });
    cur = null;
  };

  for (const line of lines) {
    const headerMatch = line.match(/^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@(.*)$/);
    if (headerMatch) {
      flush();
      const oldStart = Number(headerMatch[1]);
      const oldCount = headerMatch[2] !== undefined ? Number(headerMatch[2]) : 1;
      const newStart = Number(headerMatch[3]);
      const newCount = headerMatch[4] !== undefined ? Number(headerMatch[4]) : 1;
      const headerContext = (headerMatch[5] || '').trim();
      newLineNum = newStart;
      cur = {
        oldStart,
        oldCount,
        newStart,
        newCount,
        headerContext,
        removedLines: [],
        addedLines: [],
        changedNewLines: [],
        firstChangeNewLine: null,
      };
      continue;
    }

    if (!cur) continue;
    if (line.startsWith('---') || line.startsWith('+++') || line.startsWith('diff --git') || line.startsWith('\\ No newline')) {
      continue;
    }

    if (line.startsWith('+')) {
      cur.addedLines.push(line.slice(1));
      cur.changedNewLines.push(newLineNum);
      if (cur.firstChangeNewLine === null) cur.firstChangeNewLine = newLineNum;
      newLineNum++;
    } else if (line.startsWith('-')) {
      cur.removedLines.push(line.slice(1));
      if (cur.firstChangeNewLine === null) cur.firstChangeNewLine = Math.max(1, newLineNum);
    } else {
      // Context line (' ' prefix or plain)
      newLineNum++;
    }
  }
  flush();
  return hunks;
}

function extractRewriteSections(newLines: string[], hunks: ParsedDiffHunk[]): RewriteSection[] {
  if (newLines.length === 0) return [];
  const symbolRegex = /^\s*(export\s+)?(async\s+)?(function|class|interface|type|const|let|def|fn|pub\s+fn|struct|enum|module|describe|test)\s+([A-Za-z0-9_$]+)/;
  const markers: Array<{ line: number; title: string }> = [];

  for (let i = 0; i < newLines.length; i++) {
    const m = newLines[i].match(symbolRegex);
    if (m) {
      markers.push({ line: i + 1, title: `${m[3]} ${m[4]}` });
    }
  }

  // Fallback to even chunks of ~40 lines if file has no obvious top-level symbols
  if (markers.length === 0) {
    const chunkSize = 40;
    const sections: RewriteSection[] = [];
    for (let start = 1; start <= newLines.length; start += chunkSize) {
      const end = Math.min(newLines.length, start + chunkSize - 1);
      const preview = newLines.slice(start - 1, Math.min(end, start + 2)).join('\n');
      sections.push({
        index: sections.length,
        title: `Bloque L${start}–L${end}`,
        startLine: start,
        endLine: end,
        addedCount: end - start + 1,
        removedCount: 0,
        preview,
      });
    }
    return sections;
  }

  const sections: RewriteSection[] = [];
  if (markers[0].line > 1) {
    const end = markers[0].line - 1;
    sections.push({
      index: sections.length,
      title: 'Cabecera e imports',
      startLine: 1,
      endLine: end,
      addedCount: end,
      removedCount: 0,
      preview: newLines.slice(0, Math.min(3, end)).join('\n'),
    });
  }

  for (let i = 0; i < markers.length; i++) {
    const start = markers[i].line;
    const end = i + 1 < markers.length ? markers[i + 1].line - 1 : newLines.length;
    const overlappingHunks = hunks.filter(
      (h) => h.anchorNewLine >= start && h.anchorNewLine <= end
    );
    const addedCount =
      overlappingHunks.reduce((a, h) => a + h.addedLines.length, 0) || end - start + 1;
    const removedCount = overlappingHunks.reduce((a, h) => a + h.removedLines.length, 0);
    sections.push({
      index: sections.length,
      title: markers[i].title,
      startLine: start,
      endLine: end,
      addedCount,
      removedCount,
      preview: newLines.slice(start - 1, Math.min(end, start + 2)).join('\n'),
    });
  }
  return sections;
}

export function analyzeFileDiff(params: {
  filePath: string;
  status: 'added' | 'deleted' | 'modified' | 'renamed';
  previousPath?: string;
  rawPatch: string;
  oldContent?: string;
  newContent?: string;
  additions?: number;
  deletions?: number;
}): SmartFileAnalysis {
  const infra = detectInfrastructure(params.filePath);
  const oldFileLines = params.oldContent ? params.oldContent.split(/\r?\n/) : [];
  const newFileLines = params.newContent ? params.newContent.split(/\r?\n/) : [];
  const hunks = parseUnifiedPatch(params.rawPatch, params.filePath, infra);

  const additions =
    params.additions ??
    (params.status === 'added' && newFileLines.length > 0
      ? newFileLines.length
      : hunks.reduce((a, h) => a + h.addedLines.length, 0));
  const deletions =
    params.deletions ??
    (params.status === 'deleted' && oldFileLines.length > 0
      ? oldFileLines.length
      : hunks.reduce((a, h) => a + h.removedLines.length, 0));

  const baseLineCount = Math.max(oldFileLines.length, newFileLines.length, additions + deletions, 1);

  let kind: SmartChangeKind;
  let changePercent: number;
  let kindLabel: string;

  if (params.status === 'added') {
    kind = 'added';
    changePercent = 100;
    kindLabel = infra.isInfrastructure
      ? `Nuevo archivo · Infraestructura (${infra.category})`
      : 'Nuevo archivo agregado';
  } else if (params.status === 'deleted') {
    kind = 'deleted';
    changePercent = 100;
    kindLabel = infra.isInfrastructure
      ? `Archivo eliminado · Infraestructura (${infra.category})`
      : 'Archivo eliminado';
  } else {
    const denom = Math.max(oldFileLines.length || baseLineCount, 1);
    const changedVolume = Math.max(additions, deletions);
    changePercent = Math.min(100, Math.round((changedVolume / denom) * 100));

    if (changePercent >= 90) {
      kind = 'rewritten-90';
      kindLabel = `Reescritura mayoritaria (${changePercent}% cambiado · vista parte por parte)`;
    } else if (changePercent < 50) {
      kind = 'surgical-under-50';
      kindLabel = `Modificación puntual (${changePercent}% cambiado · asistente fantasma)`;
    } else {
      kind = 'moderate';
      kindLabel = `Modificación moderada (${changePercent}% cambiado)`;
    }
  }

  const sections =
    kind === 'rewritten-90' || kind === 'moderate' || kind === 'added'
      ? extractRewriteSections(newFileLines, hunks)
      : [];

  const fileSuggestedComments: SuggestedComment[] = [];
  const baseName = params.filePath.split('/').pop() || params.filePath;

  if (kind === 'added') {
    if (infra.isInfrastructure) {
      fileSuggestedComments.push({
        id: 'new-infra',
        tag: '⚙ Revisar infra',
        tone: 'infra',
        text: `Nuevo archivo de infraestructura "${params.filePath}" (${infra.category}). Confirmar compatibilidad en CI y entorno local.`,
      });
    }
    fileSuggestedComments.push({
      id: 'new-ok',
      tag: '✓ Aprobado',
      tone: 'ok',
      text: `Nuevo archivo "${baseName}" (+${additions} líneas) con estructura clara.`,
    });
    fileSuggestedComments.push({
      id: 'new-tests',
      tag: '💡 Tests',
      tone: 'idea',
      text: `Nuevo archivo "${baseName}": considerar agregar pruebas unitarias cubriendo los casos principales.`,
    });
  } else if (kind === 'deleted') {
    if (infra.isInfrastructure) {
      fileSuggestedComments.push({
        id: 'del-infra',
        tag: '⚙ Alerta infra',
        tone: 'infra',
        text: `Se eliminó el archivo de infraestructura "${params.filePath}" (${infra.category}). Verificar pipelines y scripts dependientes.`,
      });
    }
    fileSuggestedComments.push({
      id: 'del-refs',
      tag: '⚠ Referencias',
      tone: 'warn',
      text: `Archivo "${baseName}" eliminado (-${deletions} líneas). Confirmar que no queden imports o referencias rotas.`,
    });
    fileSuggestedComments.push({
      id: 'del-ok',
      tag: '✓ Limpieza OK',
      tone: 'ok',
      text: `Eliminación limpia de "${baseName}", sin residuos.`,
    });
  } else if (kind === 'rewritten-90') {
    fileSuggestedComments.push({
      id: 'rw-compat',
      tag: '⚠ Compatibilidad',
      tone: 'warn',
      text: `"${baseName}" fue reescrito en ${changePercent}%. Validar compatibilidad hacia atrás con los consumidores actuales.`,
    });
    fileSuggestedComments.push({
      id: 'rw-ok',
      tag: '✓ Reescritura clara',
      tone: 'ok',
      text: `La nueva implementación de "${baseName}" simplifica el flujo y queda bien organizada por bloques.`,
    });
  } else {
    fileSuggestedComments.push({
      id: 'mod-ok',
      tag: '✓ Cambios claros',
      tone: 'ok',
      text: `Cambios puntuales en "${baseName}" (+${additions} / -${deletions}) verificados sin observaciones.`,
    });
    fileSuggestedComments.push({
      id: 'mod-q',
      tag: '❓ Aclaración',
      tone: 'question',
      text: `En "${baseName}": ¿podrías detallar el comportamiento esperado frente a datos vacíos o errores?`,
    });
  }

  return {
    filePath: params.filePath,
    status: params.status,
    previousPath: params.previousPath,
    kind,
    kindLabel,
    additions,
    deletions,
    totalLines: Math.max(newFileLines.length, oldFileLines.length),
    changePercent,
    infra,
    hunks,
    sections,
    newFileLines,
    oldFileLines,
    fileSuggestedComments,
    rawPatch: params.rawPatch,
  };
}

export function buildGitHubSuggestionBlock(proposedCode: string, note?: string): string {
  const cleanCode = proposedCode.replace(/\r\n/g, '\n');
  const block = `\`\`\`suggestion\n${cleanCode}\n\`\`\``;
  return note && note.trim() ? `${note.trim()}\n\n${block}` : block;
}

const SCAN_SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  'out',
  '.next',
  '.nuxt',
  '.turbo',
  'coverage',
  'target',
  '.venv',
]);

const CODE_EXTS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs',
  '.py', '.go', '.rs', '.java', '.kt', '.cs',
  '.vue', '.svelte', '.css', '.scss', '.html', '.json', '.yml', '.yaml',
]);

/**
 * Scans a repository for remaining import/require/path references to a deleted or moved file.
 * Bounded to keep execution instant (<50ms) even in medium/large repos.
 */
export function findBrokenReferencesForFile(
  repoDir: string,
  removedRelPath: string,
  maxHits = 15
): BrokenReferenceHit[] {
  if (!repoDir || !removedRelPath || !fs.existsSync(repoDir)) return [];
  const normRemoved = removedRelPath.replace(/\\/g, '/');
  const baseWithExt = path.posix.basename(normRemoved);
  const ext = path.posix.extname(baseWithExt);
  const stem = ext ? baseWithExt.slice(0, -ext.length) : baseWithExt;
  if (!stem || stem === 'index' || stem.length < 2) return [];

  const escapedStem = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const importPattern = new RegExp(
    `(?:from\\s+['"\`][^'"\`]*\\b${escapedStem}(?:\\.[a-z0-9]+)?['"\`]|require\\(\\s*['"\`][^'"\`]*\\b${escapedStem}(?:\\.[a-z0-9]+)?['"\`]\\s*\\)|import\\s+['"\`][^'"\`]*\\b${escapedStem}(?:\\.[a-z0-9]+)?['"\`])`,
    'i'
  );

  const hits: BrokenReferenceHit[] = [];
  let filesScanned = 0;
  const MAX_FILES = 500;

  const walk = (dir: string, depth: number) => {
    if (depth > 6 || hits.length >= maxHits || filesScanned >= MAX_FILES) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (hits.length >= maxHits || filesScanned >= MAX_FILES) return;
      if (ent.isDirectory()) {
        if (SCAN_SKIP_DIRS.has(ent.name)) continue;
        walk(path.join(dir, ent.name), depth + 1);
      } else if (ent.isFile()) {
        const fileExt = path.extname(ent.name).toLowerCase();
        if (!CODE_EXTS.has(fileExt)) continue;
        const full = path.join(dir, ent.name);
        const rel = path.relative(repoDir, full).replace(/\\/g, '/');
        if (rel === normRemoved) continue;
        filesScanned++;
        try {
          const stat = fs.statSync(full);
          if (stat.size > 256 * 1024) continue;
          const content = fs.readFileSync(full, 'utf8');
          if (!content.includes(stem)) continue;
          const lines = content.split(/\r?\n/);
          for (let i = 0; i < lines.length; i++) {
            if (importPattern.test(lines[i])) {
              hits.push({ file: rel, line: i + 1, text: lines[i].trim().slice(0, 110) });
              if (hits.length >= maxHits) return;
            }
          }
        } catch {
          /* ignore unreadable */
        }
      }
    }
  };

  walk(repoDir, 0);
  return hits;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const COMMON_KEYWORDS = new Set([
  'import', 'export', 'from', 'default', 'as', 'const', 'let', 'var', 'function', 'async', 'await',
  'return', 'if', 'else', 'for', 'while', 'switch', 'case', 'break', 'continue', 'try', 'catch',
  'finally', 'throw', 'new', 'class', 'extends', 'implements', 'interface', 'type', 'enum',
  'public', 'private', 'protected', 'readonly', 'static', 'true', 'false', 'null', 'undefined',
  'def', 'elif', 'pass', 'with', 'lambda', 'None', 'True', 'False', 'pub', 'fn', 'struct', 'impl',
  'match', 'use', 'mod', 'package', 'func', 'defer', 'go', 'chan', 'select', 'typeof', 'instanceof',
]);

/**
 * Lightweight zero-dependency single-line syntax highlighter returning safe HTML.
 */
export function highlightCodeLine(line: string, filePath = ''): string {
  if (!line) return '';
  const ext = path.extname(filePath).toLowerCase();
  const isHashCommentLang = ext === '.py' || ext === '.sh' || ext === '.yml' || ext === '.yaml' || ext === '.toml' || ext === '.rb';

  let out = '';
  let i = 0;
  const n = line.length;

  while (i < n) {
    const ch = line[i];
    const next = line[i + 1] || '';

    // Line comments (// or #)
    if ((ch === '/' && next === '/') || (isHashCommentLang && ch === '#')) {
      out += `<span class="tok-com">${escapeHtml(line.slice(i))}</span>`;
      break;
    }

    // Block comment on same line /* ... */
    if (ch === '/' && next === '*') {
      const end = line.indexOf('*/', i + 2);
      const slice = end >= 0 ? line.slice(i, end + 2) : line.slice(i);
      out += `<span class="tok-com">${escapeHtml(slice)}</span>`;
      i += slice.length;
      continue;
    }

    // Strings ('...', "...", `...`)
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      let j = i + 1;
      while (j < n) {
        if (line[j] === '\\') { j += 2; continue; }
        if (line[j] === quote) { j++; break; }
        j++;
      }
      out += `<span class="tok-str">${escapeHtml(line.slice(i, j))}</span>`;
      i = j;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch) && (i === 0 || !/[A-Za-z0-9_$]/.test(line[i - 1]))) {
      let j = i + 1;
      while (j < n && /[0-9a-fA-Fx._]/.test(line[j])) j++;
      out += `<span class="tok-num">${escapeHtml(line.slice(i, j))}</span>`;
      i = j;
      continue;
    }

    // Identifiers / Keywords / Types
    if (/[A-Za-z_$]/.test(ch)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_$]/.test(line[j])) j++;
      const word = line.slice(i, j);
      if (COMMON_KEYWORDS.has(word)) {
        out += `<span class="tok-kw">${escapeHtml(word)}</span>`;
      } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word)) {
        out += `<span class="tok-type">${escapeHtml(word)}</span>`;
      } else {
        out += escapeHtml(word);
      }
      i = j;
      continue;
    }

    out += escapeHtml(ch);
    i++;
  }

  return out;
}
