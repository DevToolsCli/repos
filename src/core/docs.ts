import fs from 'node:fs';
import path from 'node:path';
import { WorkspaceContext } from './types.ts';

export function generateDocsGuide(ctx: WorkspaceContext): { file: string; content: string } {
  const file = path.join(ctx.rootDir, 'CLI_CONFIG_GUIDE.md');
  const org = ctx.config.org || '<tu-organizacion>';
  const self = ctx.rootName;
  const ws = ctx.config.workspaceFile;

  const content = `# Guía de Configuración y Uso de \`repos\`

\`repos\` es una herramienta CLI autocontenida (binario en tu \`PATH\`) con interfaz interactiva compacta (Ink) y soporte **100% sin TTY** (\`--json\`, \`--yes\`, \`--non-interactive\`) para gestionar organizaciones multi-repositorio, ramas, commits, Pull Requests y enfoque de carpetas.

---

## 1. Modos de Operación

1. **Modo A — Workspace con repo unificado (\`repos.config.json\`):**
   - \`repos\` sube por el árbol buscando \`repos.config.json\`.
   - Los sub-repos clonados dentro del repo padre se excluyen automáticamente en \`.git/info/exclude\` para que nunca se suban al repo padre.
2. **Modo B — Sin repo unificado detectado en padres (sub-repo suelto / repos hermanos):**
   - Si no hay \`repos.config.json\` en directorios padres, \`repos\` detecta la organización desde \`origin\` o \`gh repo view\` (o usa \`--org <org>\`).
   - La primera vez que entra en esa organización, **pregunta al desarrollador si la organización ya tiene un repo de unificación**:
     - **Sí existe:** permite elegirlo (de la lista de repos de la org o manualmente), enlaza su \`repos.config.json\` (desde copia local o vía GitHub API) heredando sus reglas (\`ignoreFiles\`, \`commit\`, \`protectedBranches\`, etc.) y opcionalmente lo clona.
     - **No existe:** guarda la preferencia en modo standalone para no volver a preguntar y gestiona repos hermanos.
     - **Crearlo ahora:** ejecuta \`repos init root\`.
   - Sin TTY: \`repos init --root-repo <repo> [--root-path <ruta>] [--clone-root]\`, \`repos init --no-root-repo\` o \`repos init --reset-root\`.
   - El estado local se guarda en \`~/.local/share/repos/orgs/<org>.json\` (o \`%LOCALAPPDATA%\\repos\\orgs\\<org>.json\`).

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
  "focusGuard": "off",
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

### 2.2. \`.repos.json\` (Raíz de cada repo, versionado por repo y rama)
Guarda las carpetas ancladas (\`★\`) para \`repos focus\` y las ramas destino ancladas (\`★\`) para \`repos to\`:
\`\`\`json
{
  "focusPins": [
    "packages/vehiculos",
    "packages/shared"
  ],
  "toPins": [
    "test",
    "staging"
  ]
}
\`\`\`
Al estar versionado en Git, los anclados viajan con cada repositorio y pueden variar por rama.

### 2.3. \`auto.json\` (Raíz de cada sub-repo, versionado)
Ejecuta scripts de \`package.json\` en momentos clave:
- \`commands_down\`: tras \`repos pull\` y durante el auto-pull previo de \`repos commit\`.
- \`commands_commit\`: antes de \`git add\` / \`git commit\` en \`repos commit\`.
- \`commands_up\`: antes de solicitar revisión en \`repos pr review\`.

### 2.4. \`auto-repo.json\` (Raíz de cada sub-repo, versionado)
Define con booleanos el gestor de paquetes a ejecutar automáticamente tras clonar y en \`repos pull\` (toma el primero en \`true\`): \`npm\`, \`pnpm\`, \`yarn\`, \`bun\`, \`pip\`, \`poetry\`, \`uv\`, \`maven\`, \`gradle\`, \`go\`, \`cargo\`, \`dotnet\`.

> **Monorepos Nx (\`nx.json\`):** si un repositorio usa Nx, \`repos\` vigila de forma silenciosa y en segundo plano la huella de dependencias de la raíz y de todos los módulos (\`package.json\` + lockfiles). Al activar visibilidad (\`repos show\`), entrar al repo, enfocarlo (\`repos focus\` / \`repos into\`), cambiar de rama o bajar cambios (\`repos pull\` / \`repos sync\`), ejecuta automáticamente \`npm install\` / \`pnpm install\` / \`yarn install\` / \`bun install\` (según \`auto-repo.json\` o lockfile) en la raíz del repo **solo si falta \`node_modules\` o cambiaron las dependencias**, sin interrumpir la terminal ni ensuciar \`git status\`.

---

## 3. Referencia Rápida de Comandos

### Flags globales (todos los comandos)
\`--non-interactive\` · \`--json\` · \`-y, --yes\` · \`-q, --quiet\` · \`--org <org>\` · \`--help\` · \`--version\`

### Multi-repositorio (primer nivel)
- \`repos\` — Panel interactivo con pestañas (\`[Vista]\` · \`[Descargar]\` · \`[Acciones]\`, navega con \`←\`/\`→\`, sal con \`q\`/\`Esc\`).
- \`repos list\` — Panel/listado de repositorios de trabajo (${self}).
- \`repos select [--add <r...>] [--remove <r...>]\` — Seleccionar y clonar repositorios.
- \`repos show <r...>\` / \`repos hide <r...>\` — Mostrar u ocultar repos en \`.code-workspace\`.
- \`repos sync [--fetch-only] [--all --accept]\`
  - \`--all\`: actualiza **todas las ramas locales** con remoto en todos los repos de trabajo (fast-forward seguro). En TUI muestra advertencia y pide confirmación; sin TTY exige \`--accept\`.
- \`repos update\` · \`repos clean [-y]\` · \`repos ext\` · \`repos refresh\` · \`repos ignore\` · \`repos open [repo]\`

### Uso diario
- \`repos help [cmd]\` — Muestra ayuda general o de un comando.
- \`repos commit [-m <msg>] [--type <t>] [-y] [--allow-sensitive] [--allow-outside-focus] [--no-pull] [--no-hooks] [--on-conflict abort|ours|theirs]\`
- \`repos pull [--no-install] [--no-hooks]\`
- \`repos to [destino] [--mode merge|base|replace] [--from <base>] [--on-conflict abort|theirs|ours] [--allow-dirty] [--pin <rama>] [--unpin <rama>] [--list]\`
  - Por defecto suma (\`merge\`) tu rama actual sobre \`origin/<destino>\` en un worktree temporal sin tocar tu rama ni carpeta; también permite resetear \`<destino>\` desde \`main\` (\`--mode base\`) o reemplazarla (\`--mode replace\`). Ancla ramas destino con \`+\`/\`*\` en \`.repos.json\`.
- \`repos focus [<carpeta>] [--default] [--clear] [--status] [--pin <carpeta>] [--unpin <carpeta>] [--no-cd]\`
  - En TUI: \`→\` entra en subdirectorios, \`←\` sube, \`+\` / \`*\` ancla en \`.repos.json\`, \`-\` fija el **foco inicial compartido de la rama** (\`.repos/focus/<rama>.json\` + commit aislado + push), \`Enter\` enfoca localmente y mueve la terminal, \`u\` unfocus, \`q\`/\`Esc\` salir.
- \`repos into [--no-cd]\` — Sincroniza el foco local con el foco inicial compartido de la rama (\`.repos/focus/<rama>.json\`) y sitúa la terminal en esa carpeta.
- \`repos unfocus [--no-cd]\` — Quita el foco local de la rama actual (incluso si tiene foco inicial) y vuelve a la raíz del repo.
- \`repos doctor [--fix <id|code|all>] [--no-network]\`

### Ramas (\`repos branch\` / atajos \`repos new\` · \`repos delete\`)
- \`repos branch\` / \`repos branch switch [name] [--fetch]\`
- \`repos branch list\`
- \`repos new branch [name]\` (equivalente a \`repos branch new [name]\`) \`[-m <msg>] [--base <branch>] [--title <t>] [--body <txt>] [--body-file <path>] [--no-pr]\`
- \`repos delete branch [name] [-y]\` (equivalente a \`repos branch delete [name] [-y]\`)

### Pull Requests (\`repos pr\` y atajos directos)
- \`repos pr\` — Menú interactivo de PRs (en TUI) o vista del PR actual (sin TTY).
- \`repos new pr\` / \`repos pr create [--title <t>] [--body <txt>] [--body-file <path>] [--base <branch>] [--draft|--ready] [--reviewer <u...>] [--assignee <u...>]\`
- \`repos pr edit [pr] [--title <t>] [--body <txt>] [--body-file <path>] [--base <branch>] [--ready|--draft] [--reviewer <u...>] [--assignee <u...>]\`
- \`repos pr view [pr]\`
- \`repos review\` / \`repos pr review [--reviewer <u>] [--assignee <u>] [--title <t>] [--body <txt>] [--body-file <path>] [--no-hooks]\`
- \`repos inbox\` / \`repos pr inbox [--list] [--merge <pr> --title <t> --body <txt>] [--return <pr> --reason <txt>] [--reject <pr> --reason <txt>] [--open <pr>]\`
- \`repos returned\` / \`repos pr returned [--list] [--resume <pr> --comment <txt>]\`

### Configuración interactiva y por rama (\`repos config\`)
- \`repos config [--repo <root|repo>] [--branch <rama>]\` — Panel TUI de 3 niveles: **1) Repositorio** (\`[root]\` primero y sub-repos abajo) → **2) Rama** → **3) Configuración de esa rama** (\`repos.config.json\` para root; \`auto-repo.json\`, \`auto.json\`, \`.repos.json\` y \`.repos/focus/<rama>.json\` para sub-repos). Crea archivos faltantes, hace commit aislado y sube a \`origin/<rama>\` (usando worktree temporal si editas otra rama).
- \`repos config show [--repo <root|repo>] [--branch <rama>]\` — Muestra la configuración de una rama concreta.
- \`repos config set <clave> <valor> [--repo <root|repo>] [--branch <rama>] [--no-push]\` — Edita/crea una clave, commitea y sube al remoto.
  - Claves de \`[root]\`: \`editor\`, \`focusGuard\` (\`off|warn|block\`), \`commit.separator\`, \`protectedBranches\`, \`exclude\`, \`include\`, \`workspaceFile\`, \`ignoreFiles.<repo>\`.
  - Claves de sub-repo: \`stack\` (\`auto|nx|none\`), \`auto-repo\`, \`auto.commands_up\`, \`auto.commands_down\`, \`auto.commands_commit\`, \`auto.message\`, \`focusPins\`, \`toPins\`, \`focus\`.

### Inicialización, entorno y documentación
- \`repos setup [--check] [--from-gh] [--name <n> --email <e>] [--reset]\` — Verifica/configura \`git\`, \`gh\`, sesión activa en GitHub e identidad Git (\`user.name\`/\`user.email\`). Se ejecuta automáticamente la primera vez que inicias \`repos\`.
- \`repos init [--org <org>] [--root-repo <repo> [--root-path <path>] [--clone-root]] [--no-root-repo] [--reset-root]\`
- \`repos init root [--org <org>] [--name <dir>] [--remote] [--private|--public]\`
- \`repos init auto [-y]\` · \`repos init auto-repo [-y]\`
- \`repos docs\` — Genera o actualiza este archivo \`CLI_CONFIG_GUIDE.md\`.
`;

  fs.writeFileSync(file, content, 'utf8');
  return { file, content };
}
