<div align="center">

![repos — Multi-repo & Branch/PR CLI](./images/banner.png)

# repos

**CLI autocontenida para flujos multi-repositorio, ramas, commits, Pull Requests y enfoque de carpetas.**

Construida con **TypeScript + React (Ink) + Bun** · Binario único para **Linux** y **Windows** · **TUI compacta** para terminales de poca altura · **Soporte 100% sin TTY** (`--json`, `--yes`, `--non-interactive`).

[![Release](https://img.shields.io/github/v/release/DevToolsCli/repos?style=flat-square&color=0ea5e9)](https://github.com/DevToolsCli/repos/releases)
[![Platforms](https://img.shields.io/badge/platforms-Linux%20%7C%20Windows-10b981?style=flat-square)](#instalación)
[![Runtime](https://img.shields.io/badge/built%20with-Bun%20%2B%20Ink-f59e0b?style=flat-square)](#desarrollo-y-pruebas)

Parte de [**DevToolsCli**](https://github.com/DevToolsCli) · [Documentación](https://devtoolscli.github.io/repos/) · [Catálogo de herramientas](https://devtoolscli.github.io/.github/)

</div>

---

## ¿Qué es `repos`?

`repos` reemplaza los alias manuales de Git y los flujos repetitivos de equipos multi-repositorio por una sola herramienta rápida, portable y sin dependencias de Node en runtime:

- **Un solo binario autocontenido** (`repos` / `repos.exe`) listo para instalar en tu `PATH`.
- **TUI compacta en Ink (React)** pensada para terminales integradas con poca altura (8–14 filas), con pestañas navegables por flechas (`←` / `→`), salida rápida (`q` / `Esc`) y scroll dinámico.
- **100% automatizable sin TTY**: todas las operaciones aceptan flags explícitos, devuelven `--json` estructurado y códigos de salida predecibles para scripts, CI o agentes.
- **Funciona con o sin repositorio padre**: se adapta tanto a organizaciones con un workspace unificado (`repos.config.json`) como a repositorios sueltos (detectando la organización desde GitHub y preguntando si existe un repo de unificación).

---

## Instalación

> **Requisitos previos en el sistema:** `git`, GitHub CLI (`gh`) autenticado e identidad Git (`user.name` y `user.email`). La primera vez que inicias `repos`, valida automáticamente estos 4 requisitos y te guía para iniciar sesión o configurar tu identidad si falta algo (también disponible en cualquier momento con `repos setup`).

### Opción 1: Descargar binario desde Releases *(recomendada)*

Descarga el binario correspondiente en [Releases](https://github.com/DevToolsCli/repos/releases):

- **Linux (x64):**
  ```bash
  mkdir -p ~/.local/bin
  mv ~/Downloads/repos ~/.local/bin/repos
  chmod +x ~/.local/bin/repos
  repos --version
  ```
- **Windows (x64, PowerShell):**
  ```powershell
  New-Item -ItemType Directory -Force "$env:LOCALAPPDATA\repos\bin" | Out-Null
  Move-Item "$HOME\Downloads\repos.exe" "$env:LOCALAPPDATA\repos\bin\repos.exe"
  [Environment]::SetEnvironmentVariable("Path", $env:Path + ";$env:LOCALAPPDATA\repos\bin", "User")
  repos --version
  ```

### Opción 2: Compilar e instalar desde el código fuente

Requiere [Bun](https://bun.sh):

```bash
git clone https://github.com/DevToolsCli/repos.git
cd repos
bun install
bun run build                  # genera dist/repos (Linux) y dist/repos.exe (Windows)
./scripts/install-local.sh -l  # en Linux: symlink en ~/.local/bin/repos
# o multiplataforma:
bun run install:bin
```

*(Si migraste desde alias antiguos de Git `git repos`/`git rama`/`git docs`, puedes limpiarlos automáticamente con `--clean-legacy`.)*

### Integración de shell (para cambiar de carpeta en `focus` / `into` / `unfocus`)

Para que la terminal actual se sitúe directamente en la carpeta enfocada sin abrir un subshell nuevo, añade una línea a tu perfil de shell:

```bash
# Bash (~/.bashrc)
eval "$(repos shell-init bash)"

# Zsh (~/.zshrc)
eval "$(repos shell-init zsh)"
```

```powershell
# PowerShell ($PROFILE)
Invoke-Expression (repos shell-init powershell)
```

*(En Linux también puedes configurarlo automáticamente con `./scripts/install-local.sh --shell-hook`.)*

### Extensión de VS Code (`devtoolscli.devtoolscli-repos`) — Solo extensión y perfiles

Puedes instalar **solo la extensión de VS Code** sin npm (detecta tu editor `code`, `code-insiders`, `cursor`, `windsurf`, `agy` o `codium` y tus perfiles de VS Code para preguntarte en cuál instalarla):

```bash
# Linux / macOS
curl -fsSL https://devtoolscli.github.io/repos/install-vscode.sh | bash
```

```powershell
# Windows (PowerShell, sin | iex)
curl.exe -fsSL https://devtoolscli.github.io/repos/install-vscode.ps1 -o "$env:TEMP\install-vscode.ps1"; powershell -NoProfile -ExecutionPolicy Bypass -File "$env:TEMP\install-vscode.ps1"
```

```cmd
:: Windows (CMD)
curl.exe -fsSL https://devtoolscli.github.io/repos/install-vscode.ps1 -o "%TEMP%\install-vscode.ps1" && powershell -NoProfile -ExecutionPolicy Bypass -File "%TEMP%\install-vscode.ps1"
```

O gestionarla directamente desde la CLI con soporte de perfiles (`--profile`, `--select-profile`, `--all-profiles`, `--editor`):

```bash
repos --select-profile
repos --install-vscode --profile "mi-perfil"
repos --vscode-status --profile "mi-perfil"
repos --uninstall-vscode --profile "mi-perfil"
```

---

## Modos de operación

`repos` detecta automáticamente cómo está organizada tu carpeta de trabajo:

```mermaid
flowchart LR
    START["Ejecutas repos"] --> HAS{"¿Existe repos.config.json<br/>en esta carpeta o padres?"}
    HAS -->|"Sí"| MODEA["Modo A: Workspace unificado<br/>Sub-repos dentro del padre<br/>Excluidos en .git/info/exclude"]
    HAS -->|"No"| ORG["Detecta org desde origin / gh"]
    ORG --> ASK{"¿Primera vez en esta org?"}
    ASK -->|"Sí"| PROMPT["Pregunta si existe repo<br/>de unificación en la org"]
    PROMPT -->|"Sí existe"| LINK["Enlaza su repos.config.json<br/>(local o GitHub) y/o lo clona"]
    PROMPT -->|"No existe"| MODEB["Modo B: Standalone<br/>Repos hermanos + estado en usuario"]
    PROMPT -->|"Crearlo ahora"| ROOT["repos init root<br/>Crea repo padre + protección"]
```

![Asistente de inicialización y detección de repo de unificación](./images/tui-init.png)

- **Modo A (con repo unificado):** lee `repos.config.json` del padre, gestiona `<proyecto>.code-workspace` y mantiene excluidos los sub-repos en `.git/info/exclude` para que nunca se suban por error al padre.
- **Modo B (sin repo unificado):** al entrar a un repo suelto de una organización, te pregunta si ya existe un repo de unificación (para heredar sus reglas de commit, ramas protegidas e `ignoreFiles`), si deseas trabajar en standalone, o si prefieres crear el repo unificado en ese instante con `repos init root`.

---

## Guía de uso

### 1. Panel multi-repositorio (`repos` / `repos list`)

Abre el panel compacto con 3 pestañas navegables con **`←` / `→`** (`[Vista]` · `[Descargar]` · `[Acciones]`) y salida rápida con **`q` / `Esc`**:
- **`[Vista]`**: mostrar/ocultar repos en `.code-workspace` (`Espacio`), abrir el workspace en la **misma ventana** (`o`, o `--new-window`), abrir terminal en el repo/focus (`t`), abrir bandeja de PRs (`p`) y filtrar (`/`). Muestra en vivo el conteo de ramas (`Nr`), cambios pendientes de subir (`↑N`), remotos por bajar (`↓M`) y PRs asignados (`PR:K`).
- **`[Descargar]`**: seleccionar y clonar repos de la organización con progreso en vivo y ejecución automática de `auto-repo.json`.
- **`[Acciones]`**: acceso navegable a sincronización, limpieza, extensiones, docs, configuración de unificación y acciones del repo actual.

![Panel multi-repositorio de repos](./images/tui-repos.png)

```bash
repos                         # Panel interactivo principal
repos list                    # Panel / listado de repositorios de trabajo
repos select                  # Seleccionar y clonar repos de la org (auto-ejecuta auto-repo.json)
repos update                  # Actualizar catálogo desde GitHub
repos sync                    # Fetch + pull --ff-only paralelo en repos de trabajo
repos sync --fetch-only       # Solo fetch
repos clean                   # Eliminar carpetas locales de repos borrados o desmarcados
repos open [repo]             # Abrir .code-workspace o terminal en un repo
repos ext                     # Instalar extensiones recomendadas (.vscode/extensions.json)
repos refresh                 # Reaplicar enfoque por rama al .code-workspace
```

#### Actualización masiva de todas las ramas (`repos sync --all`)

Actualiza **todas las ramas locales con remoto** en todos tus repositorios de trabajo usando `fetch --all --prune` + fast-forward seguro (omite automáticamente ramas divergidas o con cambios locales sin destruir tu trabajo).

![Advertencia de actualización masiva en TUI](./images/tui-sync-all.png)

```bash
repos sync --all              # En TUI muestra advertencia y pide confirmación
repos sync --all --accept     # Modo directo / sin TTY (obligatorio pasar --accept)
```

---

### 2. Ramas y Commits (`repos branch`, `repos commit`, `repos pull`)

![Selector interactivo de ramas](./images/tui-branch.png)

```bash
repos branch                     # Cambiar/borrar ramas (Tab), nueva (Ctrl+N), focus (Ctrl+F), fetch (Ctrl+R)
repos new branch [rama]          # Crea rama + commit vacío + push -u + PR borrador (alias de repos branch new)
repos delete branch [rama] -y    # Elimina rama en local y en origin (alias de repos branch delete)
repos branch list                # Listar ramas locales y remotas con estado (↑ pendientes)
repos branch switch <rama>       # Cambiar de rama (admite --fetch)
```

![Asistente de commit y resolución de conflictos](./images/tui-commit.png)

**`repos commit`** ejecuta el flujo completo en un paso:
1. Auto-pull de la rama origen (si hay conflictos, abre un asistente para abrir en editor, usar `ours`/`theirs`, continuar o abortar) y ejecuta `commands_down` de `auto.json`.
2. Protege archivos locales declarados en `ignoreFiles` de `repos.config.json` (excepto si estás en la rama base), bloquea secretos (`.env`, `*.pem`, llaves SSH) y valida `focusGuard` (`off` | `warn` | `block`, omitible con `--allow-outside-focus`).
3. Normaliza o guía el mensaje según `commit.separator` y `commit.types`.
4. Ejecuta `commands_commit` de `auto.json`, hace `add` + `commit` + `push` y pasa el PR de borrador a listo (*ready*).

```bash
repos commit                                       # Guía interactiva con preview
repos commit -m "feat/agrega filtro de búsqueda"   # Directo
repos commit --type fix -m "corrige timeout"       # Con tipo separado
repos pull                                         # Pull + auto-repo.json + commands_down
repos pull --no-install --no-hooks                 # Solo git pull
repos to                                           # Enviar/sumar cambios a una rama destino (ej. test) con anclados (+/*)
repos to test                                      # Sumar rama actual sobre origin/test (o resetear desde main / reemplazar)
```

---

### 3. Enfoque de carpetas (`repos focus` y `repos unfocus`)

Asocia una subcarpeta del repositorio a la rama actual para que VS Code (`.code-workspace`) y la apertura de terminal (`t`) apunten directamente al módulo en el que trabajas.

![Explorador de directorios de repos focus con anclados](./images/tui-focus.png)

**Navegación interactiva (solo directorios):**
- `↑` / `↓`: mover selección.
- `→`: entrar en el subdirectorio seleccionado · `←`: subir al directorio padre.
- `+` o `*`: anclar/desanclar en **`.repos.json`** (`★`).
- `-`: establecer el **foco inicial compartido de la rama** (crea `.repos/focus/<rama>.json`, hace commit aislado de ese archivo y lo sube al remoto). Si otro desarrollador abre esa rama sin foco local, usa ese foco automáticamente; si ya tiene foco local, lo respeta.
- `Enter`: aplicar foco local y situar la terminal en la carpeta · `u`: quitar foco (`unfocus`) · `q`/`Esc`: salir.

```bash
repos focus                         # Explorador interactivo
repos focus packages/vehiculos      # Enfoque local directo (y mueve terminal)
repos focus packages/vehiculos --default  # Fija foco inicial versionado de la rama + commit + push
repos into                          # Sincroniza tu foco local con el foco inicial de la rama
repos focus --pin packages/shared   # Anclar carpeta en .repos.json
repos focus --status                # Ver foco local, foco inicial y anclados
repos unfocus                       # Quitar el foco local y volver a la raíz del repo
```

---

### 4. Ciclo completo de Pull Requests (`repos pr`)

Soporte completo para **título y descripción (`--body` / `--body-file`)**, revisión, integración squash y retomado de PRs devueltos.

![Bandeja de Pull Requests en repos pr](./images/tui-pr.png)

```bash
repos pr                                                                      # Menú interactivo de PRs
repos new pr [--title <t>] [--body <txt>] [--body-file <path>] [--draft|--ready]  # Equivalente a repos pr create
repos pr edit [pr] [--title <t>] [--body <txt>] [--body-file <path>] [--ready|--draft]
repos pr view [pr]
repos review [--reviewer <u>] [--assignee <u>] [--title <t>] [--body <txt>]   # Atajo de repos pr review
repos inbox      # Atajo de repos pr inbox: abrir, integrar (squash), devolver o rechazar
repos returned   # Atajo de repos pr returned: ver comentario del revisor y retomar PRs devueltos/cerrados
```

---

### 5. Diagnóstico y recuperación (`repos doctor`)

Analiza bloqueos `.lock`, identidad de Git, conflictos en curso, `HEAD` desacoplado, secretos sin ignorar, credenciales/permisos de GitHub, divergencias y rechazos de push (`GH006`, `GH013`, `GH001`), proponiendo soluciones aplicables en un Enter.

![Diagnóstico y soluciones asistidas en repos doctor](./images/tui-doctor.png)

```bash
repos doctor                  # Diagnóstico interactivo con menú de soluciones
repos doctor --no-network     # Solo comprobaciones locales
repos doctor --fix <id|all>   # Aplicar soluciones directamente sin TTY
```

---

### 6. Panel de configuración por repo y rama (`repos config`)

Configura de forma interactiva en **3 niveles** con un **cuadro informativo lateral** que describe en vivo qué hace cada opción seleccionada, tanto para el repositorio padre **`[root]`** (primero en la lista) como para cada **sub-repositorio** y **rama**:
1. Elige el repositorio (`[root]` primero, luego los sub-repos descargados).
2. Elige la rama (locales y remotas).
3. Edita la configuración correspondiente con ayuda contextual al costado:
   - **`[root]` (`repos.config.json`):** `editor`, `focusGuard` (`off` | `warn` | `block`), `commit.separator`, `protectedBranches`, `exclude`, `ignoreFiles`, `workspaceFile`.
   - **Sub-repo:** `stack / framework` (`auto` detección automática por defecto | `nx` | `none`), `auto-repo.json` (con detección automática del gestor), `auto.json` (`commands_down`, `commands_commit`, `commands_up`, `message`), `.repos.json` (`focusPins`, `toPins`) y `.repos/focus/<rama>.json`.
4. Al guardar, **crea los archivos si no existen**, hace un **commit aislado** únicamente de esos archivos y los **sube a `origin/<rama>`** (si editas una rama distinta a la actual, usa un worktree temporal sin tocar tu rama ni tus cambios sin guardar).

```bash
repos config                                                          # Panel TUI interactivo (3 niveles + cuadro informativo)
repos config show --repo root --branch main --json                    # Ver configuración del root
repos config set focusGuard warn --repo root --branch main            # Activar aviso al commitear fuera de focus
repos config set stack nx --repo mi-monorepo --branch main            # Configurar stack explícito (auto|nx|none)
repos config set auto-repo pnpm --repo mi-monorepo --branch develop   # Configurar auto-repo.json en otra rama y subir
```

---

### 7. Sincronización silenciosa de dependencias raíz en monorepos Nx

En repositorios que usan **Nx** (detectados automáticamente por `nx.json` / `package.json` con `stack: "auto"`, o forzados con `stack: "nx"` en `repos config`), `repos` mantiene actualizadas las dependencias de la **raíz del monorepo** en segundo plano sin interrumpir al desarrollador:

- Usa el gestor configurado en `auto-repo.json` (`pnpm`, `npm`, `yarn`, `bun`), o el detectado por `packageManager` / lockfiles.
- Calcula una huella SHA-256 de la raíz (`package.json`, lockfiles, `pnpm-workspace.yaml`, `nx.json`) y de **todos los `package.json` de los módulos internos** (`apps/*`, `libs/*`, `packages/*`), guardando el estado en `.git/repos-nx-install.json` (nunca ensucia `git status`).
- Si falta `node_modules` o cambiaron dependencias en la raíz o en **otro módulo**, ejecuta `npm install` / `pnpm install` silenciosamente en segundo plano al activar visibilidad (`repos show`), entrar al repo, enfocarlo (`repos focus` / `repos into`), cambiar de rama o bajar cambios (`repos pull` / `repos sync`). Si ya está actualizado, no ejecuta nada.
- Puede desactivarse por repo configurando `stack: "none"` en `repos config`.

---

## Modo sin TTY (Scripts, CI y Agentes)

Cuando `repos` se ejecuta sin terminal interactiva (o con `--non-interactive` / `REPOS_NON_INTERACTIVE=1`), **nunca monta Ink ni se queda esperando entrada**. Inyecta `GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never` y `GIT_EDITOR=true`.

### Flags globales
| Flag | Efecto |
| :--- | :--- |
| `--non-interactive` | Fuerza ejecución headless incluso dentro de una terminal. |
| `--json` | Salida estructurada `{ "ok": true, "data": ... }` o `{ "ok": false, "error": ... }`. |
| `-y, --yes` | Confirma automáticamente operaciones protegidas o destructivas. |
| `-q, --quiet` | Suprime la salida informativa. |
| `--org <org>` | Define o sobreescribe la organización de GitHub. |

### Ejemplos sin TTY
```bash
# Listar repos activos en JSON
repos list --json

# Crear rama + PR con título y descripción desde archivo Markdown
repos new branch feat/login --title "Login OAuth" --body-file ./pr-desc.md --json

# Commit completo sin interacción resolviendo conflictos con estrategia definida
repos commit -m "feat/agrega guard jwt" --on-conflict abort --json

# Solicitar review actualizando descripción y sin hooks
repos review --reviewer @lider --body "Listo para QA" --no-hooks --json

# Integrar o devolver un PR desde la bandeja
repos inbox --merge 42 --title "feat/login (#42)" --json
repos inbox --return 42 --reason "Falta test unitario del guard" --json
repos returned --resume 42 --comment "Tests agregados" --json

# Enlazar repo de unificación existente o marcar standalone
repos init --org mi-org --root-repo mi-org-workspace --clone-root --json
repos init --org mi-org --no-root-repo --json

# Crear un repo padre unificado nuevo con protección de sub-repos
repos init root --org mi-org --name mi-workspace --remote --json

# Enviar cambios a una rama de pruebas (sumar, resetear desde main o reemplazar)
repos to test --json
repos to test --mode base --json
repos to test --mode replace --json
repos to --pin test --json

# Actualización masiva de todas las ramas en todos los repos
repos sync --all --accept --json
```

### Códigos de salida
| Código | Significado |
| :---: | :--- |
| `0` | Operación completada con éxito |
| `1` | Error de ejecución (Git, GitHub CLI, red, permisos, script fallido) |
| `2` | Error de uso o argumentos/confirmaciones faltantes (`--accept`, `-y`, `--message`, etc.) |
| `3` | Conflictos detectados que requieren resolución |

---

## Archivos de configuración

| Archivo | Ubicación | Propósito |
| :--- | :--- | :--- |
| `repos.config.json` | Raíz del repo padre | Org, workspace, editor, `focusGuard`, ramas protegidas, `ignoreFiles` y reglas de commit. |
| `.repos.json` | Raíz de cada repo | Stack/framework (`auto`/`nx`/`none`), carpetas ancladas (`★`) para `repos focus` y ramas destino (`toPins`) para `repos to`. |
| `.repos/focus/<rama>.json` | Raíz de cada repo | Foco inicial compartido de una rama específica (evita colisiones entre ramas). |
| `auto.json` | Raíz de cada repo | Scripts `npm run` automáticos (`commands_down`, `commands_commit`, `commands_up`). |
| `auto-repo.json` | Raíz de cada repo | Instalador automático tras clonar y en `repos pull` (`npm`, `pnpm`, `yarn`, `bun`, `pip`, `poetry`, `uv`, `maven`, `gradle`, `go`, `cargo`, `dotnet`). |

Consulta la guía completa en [CLI_CONFIG_GUIDE.md](./CLI_CONFIG_GUIDE.md) o regénérala en tu proyecto con `repos docs`.

---

## Desarrollo y pruebas

```bash
bun install            # Instalar dependencias
bun run dev -- help    # Ejecutar en desarrollo
bun run typecheck      # Verificar tipos TypeScript
bun test               # Ejecutar suite de tests (unitarios + integración con binario compilado)
bun run build          # Compilar dist/repos (Linux x64) y dist/repos.exe (Windows x64)
```
