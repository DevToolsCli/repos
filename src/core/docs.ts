import fs from 'node:fs';
import path from 'node:path';
import { WorkspaceContext } from './types.ts';

export function generateDocsGuide(ctx: WorkspaceContext): { file: string; content: string } {
  const file = path.join(ctx.rootDir, 'CLI_CONFIG_GUIDE.md');
  const org = ctx.config.org || '<tu-organizacion>';
  const self = ctx.rootName;
  const ws = ctx.config.workspaceFile;

  const content = `# Guía de Configuración y Uso de \`gyt\`

\`gyt\` es una herramienta CLI autocontenida (binario en tu \`PATH\`) con interfaz interactiva compacta (Ink) y soporte **100% sin TTY** (\`--json\`, \`--yes\`, \`--non-interactive\`) para gestionar organizaciones multi-repositorio, ramas, commits, Pull Requests y enfoque de carpetas.

---

## 1. Modos de Operación

1. **Modo A — Workspace con repo unificado (\`repos.config.json\`):**
   - \`gyt\` sube por el árbol buscando \`repos.config.json\`.
   - Los sub-repos clonados dentro del repo padre se excluyen automáticamente en \`.git/info/exclude\` para que nunca se suban al repo padre.
2. **Modo B — Sin repo unificado detectado en padres (sub-repo suelto / repos hermanos):**
   - Si no hay \`repos.config.json\` en directorios padres, \`gyt\` detecta la organización desde \`origin\` o \`gh repo view\` (o usa \`--org <org>\`).
   - La primera vez que entra en esa organización, **pregunta al desarrollador si la organización ya tiene un repo de unificación**:
     - **Sí existe:** permite elegirlo (de la lista de repos de la org o manualmente), enlaza su \`repos.config.json\` (desde copia local o vía GitHub API) heredando sus reglas (\`ignoreFiles\`, \`commit\`, \`protectedBranches\`, etc.) y opcionalmente lo clona.
     - **No existe:** guarda la preferencia en modo standalone para no volver a preguntar y gestiona repos hermanos.
     - **Crearlo ahora:** ejecuta \`gyt init root\`.
   - Sin TTY: \`gyt init --root-repo <repo> [--root-path <ruta>] [--clone-root]\`, \`gyt init --no-root-repo\` o \`gyt init --reset-root\`.
   - El estado local se guarda en \`~/.local/share/gyt/orgs/<org>.json\` (o \`%LOCALAPPDATA%\\gyt\\orgs\\<org>.json\`).

---

## 2. Archivos de Configuración

### 2.1. \`repos.config.json\` (Raíz del repo padre, versionado)
\`\`\`json
{
  "org": "${org}",
  "workspaceFile": "${ws}",
  "exclude": [],
  "include": null,
  "editor": "code",
  "protectedBranches": ["main", "master"],
  "ignoreFiles": {
    "*": [],
    "frontend-web": ["vite.config.ts"]
  },
  "commit": {
    "separator": "/",
    "types": [
      { "type": "feat", "description": "Nueva funcionalidad" },
      { "type": "fix", "description": "Corrección de un error" },
      { "type": "docs", "description": "Cambios solo en documentación" },
      { "type": "refactor", "description": "Reestructura el código sin cambiar comportamiento" },
      { "type": "chore", "description": "Mantenimiento" }
    ]
  }
}
\`\`\`

### 2.2. \`.gyt.json\` (Raíz de cada repo, versionado por repo y rama)
Guarda las carpetas ancladas (\`★\`) para el explorador interactivo de \`gyt focus\`:
\`\`\`json
{
  "focusPins": [
    "packages/vehiculos",
    "packages/shared"
  ]
}
\`\`\`
Al estar versionado en Git, los anclados viajan con cada repositorio y pueden variar por rama.

### 2.3. \`auto.json\` (Raíz de cada sub-repo, versionado)
Ejecuta scripts de \`package.json\` en momentos clave:
- \`commands_down\`: tras \`gyt pull\` y durante el auto-pull previo de \`gyt commit\`.
- \`commands_commit\`: antes de \`git add\` / \`git commit\` en \`gyt commit\`.
- \`commands_up\`: antes de solicitar revisión en \`gyt pr review\`.

### 2.4. \`auto-repo.json\` (Raíz de cada sub-repo, versionado)
Define con booleanos el gestor de paquetes a ejecutar automáticamente tras clonar y en \`gyt pull\` (toma el primero en \`true\`): \`npm\`, \`pnpm\`, \`yarn\`, \`bun\`, \`pip\`, \`poetry\`, \`uv\`, \`maven\`, \`gradle\`, \`go\`, \`cargo\`, \`dotnet\`.

---

## 3. Referencia Rápida de Comandos

### Flags globales (todos los comandos)
\`--non-interactive\` · \`--json\` · \`-y, --yes\` · \`-q, --quiet\` · \`--org <org>\` · \`--help\` · \`--version\`

### Uso diario
- \`gyt\` — Panel interactivo contextual.
- \`gyt help [cmd]\` — Muestra ayuda general o de un comando.
- \`gyt commit [-m <msg>] [--type <t>] [-y] [--allow-sensitive] [--no-pull] [--no-hooks] [--on-conflict abort|ours|theirs]\`
- \`gyt pull [--no-install] [--no-hooks]\`
- \`gyt focus [<carpeta>] [--clear] [--status] [--pin <carpeta>] [--unpin <carpeta>]\`
  - En TUI: \`→\` entra en subdirectorios, \`←\` sube, \`+\` / \`*\` ancla/desancla en \`.gyt.json\`, \`Enter\` enfoca.
- \`gyt unfocus\` — Quita el foco de la rama actual.
- \`gyt doctor [--fix <id|code|all>] [--no-network]\`

### Ramas (\`gyt branch\`)
- \`gyt branch\` / \`gyt branch switch [name] [--fetch]\`
- \`gyt branch list\`
- \`gyt branch new <name> [-m <msg>] [--base <branch>] [--title <t>] [--body <txt>] [--body-file <path>] [--no-pr]\`
- \`gyt branch delete [name] [-y]\`

### Pull Requests (\`gyt pr\`)
- \`gyt pr create [--title <t>] [--body <txt>] [--body-file <path>] [--base <branch>] [--draft|--ready] [--reviewer <u...>] [--assignee <u...>]\`
- \`gyt pr edit [pr] [--title <t>] [--body <txt>] [--body-file <path>] [--base <branch>] [--ready|--draft] [--reviewer <u...>] [--assignee <u...>]\`
- \`gyt pr view [pr]\`
- \`gyt pr review [--reviewer <u>] [--assignee <u>] [--title <t>] [--body <txt>] [--body-file <path>] [--no-hooks]\`
- \`gyt pr inbox [--list] [--merge <pr> --title <t> --body <txt>] [--return <pr> --reason <txt>] [--reject <pr> --reason <txt>] [--open <pr>]\`
- \`gyt pr returned [--list] [--resume <pr> --comment <txt>]\`

### Multi-repo (\`gyt repo\`)
- \`gyt repo\` — Menú interactivo de repositorios (${self}).
- \`gyt repo select [--add <r...>] [--remove <r...>]\`
- \`gyt repo show <r...>\` / \`gyt repo hide <r...>\`
- \`gyt repo sync [--fetch-only] [--all --accept]\`
  - \`--all\`: actualiza **todas las ramas locales** con remoto en todos los repos de trabajo (fast-forward seguro). En TUI muestra advertencia y pide confirmación; sin TTY exige \`--accept\`.
- \`gyt repo update\` · \`gyt repo clean [-y]\` · \`gyt repo ext\` · \`gyt repo refresh\` · \`gyt repo ignore\` · \`gyt repo open [repo]\`

### Inicialización y documentación
- \`gyt init [--org <org>] [--root-repo <repo> [--root-path <path>] [--clone-root]] [--no-root-repo] [--reset-root]\`
- \`gyt init root [--org <org>] [--name <dir>] [--remote] [--private|--public]\`
- \`gyt init auto [-y]\` · \`gyt init auto-repo [-y]\`
- \`gyt docs\` — Genera o actualiza este archivo \`CLI_CONFIG_GUIDE.md\`.
`;

  fs.writeFileSync(file, content, 'utf8');
  return { file, content };
}
