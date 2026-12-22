#!/usr/bin/env bash
# Instalador local de pruebas de "repos" para Linux.
# Uso:
#   ./scripts/install-local.sh                  Instala dist/repos en ~/.local/bin/repos (compila si falta)
#   ./scripts/install-local.sh --rebuild        Recompila dist/repos antes de instalar
#   ./scripts/install-local.sh --link           Enlaza (symlink) ~/.local/bin/repos -> dist/repos (ideal para pruebas)
#   ./scripts/install-local.sh --add-path       Agrega ~/.local/bin al PATH en ~/.bashrc o ~/.zshrc si falta
#   ./scripts/install-local.sh --clean-legacy   Elimina alias viejos de git (repos, rama, docs, repo) y binario gyt previo
#   ./scripts/install-local.sh --uninstall      Desinstala ~/.local/bin/repos

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"
BIN_SRC="$PROJECT_DIR/dist/repos"
VSIX_SRC="$PROJECT_DIR/dist/repos-vscode.vsix"
INSTALL_DIR="${REPOS_INSTALL_DIR:-$HOME/.local/bin}"
BIN_DEST="$INSTALL_DIR/repos"

REBUILD=0
NO_BUILD=0
USE_LINK=0
ADD_PATH=0
SHELL_HOOK=0
NO_VSCODE="${REPOS_NO_VSCODE:-0}"
CLEAN_LEGACY=0
UNINSTALL=0

usage() {
  cat <<'EOF'
Uso: ./scripts/install-local.sh [opciones]

Opciones:
  -r, --rebuild       Recompila dist/repos antes de instalar
      --no-build      No compila aunque falte dist/repos
  -l, --link          Crea symlink hacia dist/repos (cada build actualiza repos al instante)
      --shell-hook    Agrega eval "$(repos shell-init ...)" en ~/.bashrc o ~/.zshrc para cd nativo en focus
      --add-path      Añade ~/.local/bin al PATH en ~/.bashrc / ~/.zshrc si no está
      --clean-legacy  Elimina alias antiguos de git (git repos, git rama, git docs) y ~/.local/bin/gyt
      --uninstall     Elimina ~/.local/bin/repos
  -h, --help          Muestra esta ayuda
EOF
}

for arg in "$@"; do
  case "$arg" in
    -r|--rebuild) REBUILD=1 ;;
    --no-build) NO_BUILD=1 ;;
    -l|--link) USE_LINK=1 ;;
    --shell-hook) SHELL_HOOK=1 ;;
    --add-path) ADD_PATH=1 ;;
    --no-vscode) NO_VSCODE=1 ;;
    --clean-legacy) CLEAN_LEGACY=1 ;;
    --uninstall) UNINSTALL=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Opción desconocida: $arg" >&2; usage; exit 2 ;;
  esac
done

clean_legacy_aliases() {
  for a in repos rama docs repo; do
    val="$(git config --global --get "alias.$a" 2>/dev/null || true)"
    if [[ "$val" == *"repos.js"* || "$val" == *"repos-launcher"* ]]; then
      git config --global --unset "alias.$a" || true
      echo "✓ Alias legacy eliminado: git $a"
    fi
  done
  local old_dir="${XDG_DATA_HOME:-$HOME/.local/share}/repos-cli"
  if [[ -d "$old_dir" ]]; then
    rm -rf "$old_dir"
    echo "✓ Carpeta legacy eliminada: $old_dir"
  fi
  if [[ -e "$INSTALL_DIR/gyt" || -L "$INSTALL_DIR/gyt" ]]; then
    rm -f "$INSTALL_DIR/gyt"
    echo "✓ Binario anterior eliminado: $INSTALL_DIR/gyt"
  fi
}

if [[ "$UNINSTALL" -eq 1 ]]; then
  if [[ -e "$BIN_DEST" || -L "$BIN_DEST" ]]; then
    rm -f "$BIN_DEST"
    echo "✓ Desinstalado: $BIN_DEST"
  else
    echo "ℹ No estaba instalado en $BIN_DEST"
  fi
  [[ "$CLEAN_LEGACY" -eq 1 ]] && clean_legacy_aliases

  if [[ "$NO_VSCODE" != "1" && "$NO_VSCODE" != "true" ]]; then
    for ed in code code-insiders cursor windsurf agy codium; do
      if command -v "$ed" >/dev/null 2>&1; then
        if "$ed" --uninstall-extension "devtoolscli.devtoolscli-repos" >/dev/null 2>&1; then
          echo "✓ Extensión VS Code desinstalada de $ed"
        fi
      fi
    done
  fi
  exit 0
fi

# Compilar si se pidió --rebuild o si aún no existe dist/repos
if [[ "$REBUILD" -eq 1 || ( ! -f "$BIN_SRC" && "$NO_BUILD" -eq 0 ) ]]; then
  if ! command -v bun >/dev/null 2>&1; then
    echo "Error: no se encontró 'bun' en el PATH para compilar $BIN_SRC." >&2
    exit 1
  fi
  echo "→ Compilando binario Linux (dist/repos) y extensión VS Code (dist/repos-vscode.vsix)..."
  (cd "$PROJECT_DIR" && bun run build:linux && bun run build:vscode)
fi

if [[ ! -f "$BIN_SRC" ]]; then
  echo "Error: no existe el binario compilado en $BIN_SRC. Ejecuta con --rebuild o 'bun run build:linux'." >&2
  exit 1
fi

mkdir -p "$INSTALL_DIR"
rm -f "$BIN_DEST"

if [[ "$USE_LINK" -eq 1 ]]; then
  ln -s "$BIN_SRC" "$BIN_DEST"
  chmod +x "$BIN_SRC"
  echo "✓ Symlink instalado: $BIN_DEST -> $BIN_SRC"
else
  cp "$BIN_SRC" "$BIN_DEST"
  chmod 755 "$BIN_DEST"
  echo "✓ Binario instalado en: $BIN_DEST"
fi

[[ "$CLEAN_LEGACY" -eq 1 ]] && clean_legacy_aliases

if [[ "$NO_VSCODE" != "1" && "$NO_VSCODE" != "true" && -f "$VSIX_SRC" ]]; then
  for ed in code code-insiders cursor windsurf agy codium; do
    if command -v "$ed" >/dev/null 2>&1; then
      if "$ed" --install-extension "$VSIX_SRC" --force >/dev/null 2>&1; then
        echo "✓ Extensión VS Code instalada/actualizada en $ed"
      fi
    fi
  done
fi

# Verificar PATH
PATH_LINE="export PATH=\"$INSTALL_DIR:\$PATH\""
if [[ ":$PATH:" != *":$INSTALL_DIR:"* ]]; then
  if [[ "$ADD_PATH" -eq 1 ]]; then
    SHELL_RC="$HOME/.bashrc"
    [[ "${SHELL:-}" == *zsh ]] && SHELL_RC="$HOME/.zshrc"
    if ! grep -Fq "$INSTALL_DIR" "$SHELL_RC" 2>/dev/null; then
      printf '\n# repos CLI\n%s\n' "$PATH_LINE" >> "$SHELL_RC"
      echo "✓ PATH agregado a $SHELL_RC"
    fi
    echo "→ Ejecuta: source $SHELL_RC"
  else
    echo ""
    echo "⚠ $INSTALL_DIR no está en tu PATH actual."
    echo "  Ejecuta este script con --add-path, o agrega manualmente a tu ~/.bashrc / ~/.zshrc:"
    echo "    $PATH_LINE"
  fi
fi

if [[ "$SHELL_HOOK" -eq 1 ]]; then
  SHELL_NAME="bash"
  SHELL_RC="$HOME/.bashrc"
  if [[ "${SHELL:-}" == *zsh ]]; then
    SHELL_NAME="zsh"
    SHELL_RC="$HOME/.zshrc"
  fi
  HOOK_LINE="eval \"\$(repos shell-init $SHELL_NAME)\""
  if ! grep -Fq "repos shell-init" "$SHELL_RC" 2>/dev/null; then
    printf '\n# repos CLI (cd nativo al hacer focus/unfocus)\n%s\n' "$HOOK_LINE" >> "$SHELL_RC"
    echo "✓ Hook de shell agregado a $SHELL_RC"
  else
    echo "✓ Hook de shell ya presente en $SHELL_RC"
  fi
  echo "→ Recarga tu terminal: source $SHELL_RC"
fi

echo "✓ Versión instalada: $("$BIN_DEST" --version)"
echo "→ Prueba ahora con: repos help"
