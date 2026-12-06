# gyt

CLI autocontenida (binario único para **Linux** y **Windows**) con interfaz interactiva compacta en **Ink (React)** y soporte **100% sin TTY** (`--json`, `--yes`, `--non-interactive`) para gestionar organizaciones multi-repositorio, ramas, commits, Pull Requests y enfoque de carpetas.

## Instalación rápida

### Desde Releases (binario autocontenido)
Descarga el binario de tu plataforma desde la sección **Releases** (`gyt` para Linux x64 o `gyt.exe` para Windows x64) y colócalo en tu `PATH`:

- **Linux:** `~/.local/bin/gyt` (`chmod +x ~/.local/bin/gyt`)
- **Windows:** `%LOCALAPPDATA%\gyt\bin\gyt.exe`

### Compilar desde fuente (requiere [Bun](https://bun.sh))
```bash
bun install
bun run build          # genera dist/gyt y dist/gyt.exe
bun run install:bin    # instala el binario en tu PATH
```

> Requisitos de runtime en el sistema: `git` y GitHub CLI (`gh`).

## Modos de trabajo

1. **Modo A — Workspace con repo padre unificado (`repos.config.json`):**
   - Los sub-repos clonados dentro del repo padre se excluyen automáticamente en `.git/info/exclude` para que nunca se suban al padre.
2. **Modo B — Sin repo padre (sub-repo suelto / repos hermanos):**
   - Detecta la organización desde `origin` o `gh`.
   - Pregunta si la organización ya tiene un repo de unificación (para heredar su `repos.config.json` local/remoto o clonarlo), si trabajará en standalone, o si deseas crear un repo padre con `gyt init root`.

## Comandos principales

```bash
gyt                           # Panel interactivo contextual
gyt help [cmd]                # Ayuda general o de un comando

# Uso diario
gyt commit [-m "<tipo>/<msg>"] [--no-pull] [--no-hooks] [--on-conflict abort|ours|theirs]
gyt pull [--no-install] [--no-hooks]
gyt focus [<carpeta>]         # Explorador de directorios (→ entrar, ← subir, +/* anclar en .gyt.json)
gyt unfocus                   # Quita el foco de la rama actual
gyt doctor [--fix <id|all>]   # Diagnóstico y soluciones asistidas

# Ramas
gyt branch                    # Selector interactivo de ramas
gyt branch new <rama> [--title <t>] [--body <txt>] [--body-file <path>] [--no-pr]
gyt branch delete <rama> [-y]
gyt branch list

# Pull Requests
gyt pr create [--title <t>] [--body <txt>] [--body-file <path>] [--draft|--ready]
gyt pr edit [pr] [--title <t>] [--body <txt>] [--body-file <path>]
gyt pr view [pr]
gyt pr review [--reviewer <u>] [--assignee <u>] [--title <t>] [--body <txt>]
gyt pr inbox [--list | --merge <pr> | --return <pr> --reason <txt> | --reject <pr>]
gyt pr returned [--list | --resume <pr>]

# Multi-repositorio
gyt repo                      # Panel de repos (visibilidad en .code-workspace, terminal, sync)
gyt repo select [--add <r...>] [--remove <r...>]
gyt repo sync [--fetch-only]
gyt repo sync --all --accept  # Actualización masiva de todas las ramas (warning en TUI / --accept sin TTY)
gyt repo update | clean | ext | refresh | ignore | open

# Inicialización y documentación
gyt init [--root-repo <repo> | --no-root-repo | --reset-root]
gyt init root --org <org> [--remote]
gyt init auto | auto-repo
gyt docs                      # Genera CLI_CONFIG_GUIDE.md
```

Ver [CLI_CONFIG_GUIDE.md](./CLI_CONFIG_GUIDE.md) para la referencia completa de archivos de configuración (`repos.config.json`, `.gyt.json`, `auto.json`, `auto-repo.json`).

## Desarrollo y pruebas

```bash
bun run typecheck
bun test
```
