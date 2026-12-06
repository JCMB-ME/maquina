#!/usr/bin/env bash
# Maquina en Omarchy (Arch + Hyprland).
#   ./linux/omarchy.sh deps     comprueba las herramientas y dice qué instalar
#   ./linux/omarchy.sh dev      arranca la app en modo desarrollo (recarga en caliente)
#   ./linux/omarchy.sh build    compila el binario de producción
#   ./linux/omarchy.sh install  compila e instala en ~/.local (lanzador de apps incluido)
#   ./linux/omarchy.sh uninstall
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# El disco del proyecto es NTFS: la compilación de Rust va a ext4, mucho más rápida y sin problemas de permisos.
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/.cache/maquina-omarchy/target}"
# Render: Hyprland dibuja con la AMD (Mesa) y la NVIDIA solo saca la imagen por HDMI. Si WebKit elige la NVIDIA
# (glvnd la prefiere) su DMA-BUF falla y hay que apagarlo, que es lentísimo. Con Mesa forzado va por la GPU rápida.
# MAQUINA_SAFE_RENDER=1 vuelve al modo lento pero seguro.
if [[ -n "${MAQUINA_SAFE_RENDER:-}" ]]; then
  export WEBKIT_DISABLE_DMABUF_RENDERER=1
elif [[ -f /usr/share/glvnd/egl_vendor.d/50_mesa.json ]]; then
  export __EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/50_mesa.json
fi
# .cargo/config.toml apunta a un libclang local de Windows; en Arch está en /usr/lib (paquete clang).
export LIBCLANG_PATH="${LIBCLANG_PATH:-/usr/lib}"
# bindgen + clang 23 genera structs opacos para whisper.cpp; los bindings incluidos en whisper-rs-sys son correctos en x86_64 Linux.
export WHISPER_DONT_GENERATE_BINDINGS=1

BIN_DIR="$HOME/.local/bin"
LIB_DIR="$HOME/.local/lib/maquina"
APP_DIR="$HOME/.local/share/applications"
ICON_DIR="$HOME/.local/share/icons/hicolor"

need() {
  local missing=() pkgs=()
  for pair in "cargo:rustup" "pnpm:pnpm" "clang:clang" "cmake:cmake" "node:nodejs"; do
    command -v "${pair%%:*}" >/dev/null || { missing+=("${pair%%:*}"); pkgs+=("${pair##*:}"); }
  done
  for pc in webkit2gtk-4.1 ayatana-appindicator3-0.1 alsa; do
    pkg-config --exists "$pc" 2>/dev/null || { missing+=("$pc"); case $pc in
      webkit2gtk-4.1) pkgs+=(webkit2gtk-4.1);; ayatana*) pkgs+=(libayatana-appindicator);; alsa) pkgs+=(alsa-lib);; esac; }
  done
  if ((${#missing[@]})); then
    echo "Faltan: ${missing[*]}"
    echo "Instala con:  sudo pacman -S --needed ${pkgs[*]} && rustup default stable"
    return 1
  fi
  if ! cargo --version >/dev/null 2>&1; then
    echo "rustup está instalado pero sin toolchain:  rustup default stable"; return 1
  fi
  echo "Todo listo: $(cargo --version), pnpm $(pnpm --version), node $(node --version)"
}

js_deps() {
  cd "$ROOT"
  [[ -d node_modules ]] || pnpm install --frozen-lockfile || pnpm install
}

case "${1:-}" in
  deps) need ;;
  dev) need; js_deps; cd "$ROOT" && pnpm tauri dev ;;
  build) need; js_deps; cd "$ROOT" && pnpm tauri build --no-bundle
         echo "Binario: $CARGO_TARGET_DIR/release/maquina" ;;
  install)
    "$0" build
    bin="$CARGO_TARGET_DIR/release/maquina"
    [[ -x "$bin" ]] || { echo "No encuentro $bin"; exit 1; }
    mkdir -p "$BIN_DIR" "$LIB_DIR" "$APP_DIR" "$ICON_DIR/128x128/apps" "$ICON_DIR/256x256/apps" "$ICON_DIR/32x32/apps"
    install -m755 "$bin" "$LIB_DIR/maquina"
    cat > "$BIN_DIR/maquina" <<'SH'
#!/usr/bin/env bash
# WebKit por la AMD (Mesa), la GPU con la que dibuja Hyprland. MAQUINA_SAFE_RENDER=1 = modo lento pero seguro.
if [[ -n "${MAQUINA_SAFE_RENDER:-}" ]]; then export WEBKIT_DISABLE_DMABUF_RENDERER=1
elif [[ -f /usr/share/glvnd/egl_vendor.d/50_mesa.json ]]; then export __EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/50_mesa.json; fi
exec "$HOME/.local/lib/maquina/maquina" "$@"
SH
    chmod 755 "$BIN_DIR/maquina"
    install -m644 "$ROOT/src-tauri/icons/32x32.png" "$ICON_DIR/32x32/apps/maquina.png"
    install -m644 "$ROOT/src-tauri/icons/128x128.png" "$ICON_DIR/128x128/apps/maquina.png"
    install -m644 "$ROOT/src-tauri/icons/128x128@2x.png" "$ICON_DIR/256x256/apps/maquina.png"
    sed "s|@BIN@|$BIN_DIR/maquina|" "$ROOT/linux/maquina.desktop" > "$APP_DIR/maquina.desktop"
    command -v update-desktop-database >/dev/null && update-desktop-database "$APP_DIR" || true
    echo "Instalada. Ábrela desde el lanzador (Super+Espacio → Maquina) o con: maquina"
    ;;
  uninstall)
    rm -f "$BIN_DIR/maquina" "$APP_DIR/maquina.desktop" "$ICON_DIR"/*/apps/maquina.png
    rm -rf "$LIB_DIR"
    echo "Desinstalada (tus datos en ~/.local/share/dev.maquina.workspace se conservan)." ;;
  *) sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
