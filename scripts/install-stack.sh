#!/usr/bin/env bash
set -euo pipefail

# Refract my Shell — Opt-in full companion stack installer
# Installs Refract my Shell + recommended GNOME Shell companion extensions
# and applies calibrated Liquid Glass / intellihide defaults.

REPO_SLUG="undecimer/refract-my-shell"
RMS_UUID="refract-my-shell@undecimer.github.io"
ASSUME_YES=0
NO_OPTIONAL=0
PROFILE=""

while [[ $# -gt 0 ]]; do
    case "$1" in
        -y|--yes) ASSUME_YES=1; shift ;;
        --no-optional) NO_OPTIONAL=1; shift ;;
        --profile)
            PROFILE="${2:-}"
            if [[ "$PROFILE" != "auto" && "$PROFILE" != "quality" && "$PROFILE" != "balanced" && "$PROFILE" != "eco" ]]; then
                echo "Error: --profile must be one of: auto, quality, balanced, eco" >&2
                exit 1
            fi
            shift 2
            ;;
        -h|--help)
            cat <<'EOF'
Usage: install-stack.sh [OPTIONS]

Installs Refract my Shell and its recommended GNOME Shell companion stack:
  Core:     Blur my Shell, Hide Top Bar, Dash to Dock, Rounded Window Corners Native
  Optional: Astra Monitor

Options:
  -y, --yes                       Skip confirmation prompt
  --no-optional                   Skip optional extensions (Astra Monitor)
  --profile <auto|quality|balanced|eco> Set performance mode before syncing Blur my Shell
  -h, --help                      Show this help message
EOF
            exit 0
            ;;
        *)
            echo "Unknown option: $1" >&2
            exit 1
            ;;
    esac
done

for cmd in curl python3 gnome-extensions gnome-shell dconf; do
    if ! command -v "$cmd" >/dev/null 2>&1; then
        echo "Error: required tool '$cmd' not found." >&2
        exit 1
    fi
done

SHELL_VERSION="$(gnome-shell --version | grep -oE '[0-9]+' | head -n1)"
if [[ -z "$SHELL_VERSION" ]]; then
    echo "Error: could not detect GNOME Shell version." >&2
    exit 1
fi

CORE_UUIDS=(
    "blur-my-shell@aunetx"
    "hidetopbar@mathieu.bidon.ca"
    "dash-to-dock@micxgx.gmail.com"
    "rounded-window-corners@ztrahmet.github.io"
)

OPTIONAL_UUIDS=(
    "monitor@astraext.github.io"
)

ALL_COMPANIONS=("${CORE_UUIDS[@]}")
if [[ "$NO_OPTIONAL" -eq 0 ]]; then
    ALL_COMPANIONS+=("${OPTIONAL_UUIDS[@]}")
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
IN_REPO=0
if [[ -f "$REPO_ROOT/metadata.json" && -f "$REPO_ROOT/src/companionSync.js" ]]; then
    IN_REPO=1
fi

echo "=== Refract my Shell — Full Companion Stack Installer ==="
echo "Detected GNOME Shell: $SHELL_VERSION"
echo "Extensions to ensure:"
echo "  - $RMS_UUID (Refract my Shell)"
for uuid in "${ALL_COMPANIONS[@]}"; do
    echo "  - $uuid"
done
echo

if [[ "$ASSUME_YES" -eq 0 ]]; then
    read -r -p "Proceed? [Y/n] " reply
    if [[ "${reply:-Y}" =~ ^[Nn]$ ]]; then
        echo "Aborted."
        exit 0
    fi
fi

TMP_DIR="$(mktemp -d -t refract-my-shell-stack.XXXXXX)"
trap 'rm -rf "$TMP_DIR"' EXIT

is_installed() {
    local uuid="$1"
    [[ -f "$HOME/.local/share/gnome-shell/extensions/$uuid/metadata.json" || \
       -f "/usr/share/gnome-shell/extensions/$uuid/metadata.json" ]]
}

install_ego_extension() {
    local uuid="$1"
    if is_installed "$uuid"; then
        echo "[OK] $uuid already installed."
        return 0
    fi

    echo "[..] Fetching metadata for $uuid (GNOME $SHELL_VERSION)..."
    local info_json
    info_json="$(curl -fsSL "https://extensions.gnome.org/extension-info/?uuid=${uuid}&shell_version=${SHELL_VERSION}")"
    local dl_path
    dl_path="$(python3 -c 'import sys, json; print(json.load(sys.stdin).get("download_url") or "")' <<<"$info_json")"

    if [[ -z "$dl_path" ]]; then
        echo "[WARN] No compatible release found for $uuid on GNOME $SHELL_VERSION — skipping." >&2
        return 0
    fi

    local zip_path="$TMP_DIR/${uuid}.zip"
    curl -fsSL "https://extensions.gnome.org${dl_path}" -o "$zip_path"
    gnome-extensions install --force "$zip_path"
    echo "[OK] Installed $uuid."
}

# 1. Install Refract my Shell
if [[ "$IN_REPO" -eq 1 ]]; then
    echo "[..] Installing Refract my Shell from local checkout..."
    make -C "$REPO_ROOT" install
    echo "[OK] Installed $RMS_UUID from source."
else
    echo "[..] Downloading latest Refract my Shell release from GitHub..."
    rel_url="$(curl -fsSL "https://api.github.com/repos/${REPO_SLUG}/releases/latest" | \
        python3 -c '
import sys, json
data = json.load(sys.stdin)
for a in data.get("assets", []):
    if a.get("name", "").endswith(".shell-extension.zip"):
        print(a["browser_download_url"])
        break
')"
    if [[ -z "$rel_url" ]]; then
        echo "Error: could not find .shell-extension.zip in latest GitHub release." >&2
        exit 1
    fi
    rms_zip="$TMP_DIR/${RMS_UUID}.shell-extension.zip"
    curl -fsSL "$rel_url" -o "$rms_zip"
    gnome-extensions install --force "$rms_zip"
    echo "[OK] Installed $RMS_UUID from release."
fi

# 2. Install companion extensions
for uuid in "${ALL_COMPANIONS[@]}"; do
    install_ego_extension "$uuid"
done

# 3. Apply Hide Top Bar recommended intellihide defaults
if is_installed "hidetopbar@mathieu.bidon.ca"; then
    echo "[..] Configuring Hide Top Bar (intellihide)..."
    dconf write /org/gnome/shell/extensions/hidetopbar/enable-intellihide true
    dconf write /org/gnome/shell/extensions/hidetopbar/enable-active-window false
    dconf write /org/gnome/shell/extensions/hidetopbar/mouse-sensitive true
    dconf write /org/gnome/shell/extensions/hidetopbar/mouse-sensitive-fullscreen-window false
    dconf write /org/gnome/shell/extensions/hidetopbar/show-in-overview true
    dconf write /org/gnome/shell/extensions/hidetopbar/hot-corner true
    echo "[OK] Hide Top Bar configured."
fi

# 4. Apply optional performance profile & sync Blur my Shell pipelines
EXT_DIR="$HOME/.local/share/gnome-shell/extensions/$RMS_UUID"
if [[ -n "$PROFILE" && -d "$EXT_DIR/schemas" ]] && command -v gsettings >/dev/null 2>&1; then
    echo "[..] Setting Refract my Shell performance profile to '$PROFILE'..."
    gsettings --schemadir "$EXT_DIR/schemas" set org.gnome.shell.extensions.refract-my-shell performance-profile "$PROFILE" || true
fi
if is_installed "blur-my-shell@aunetx" && command -v gjs >/dev/null 2>&1 && [[ -f "$EXT_DIR/src/companionSync.js" ]]; then
    echo "[..] Syncing calibrated Liquid Glass pipelines to Blur my Shell..."
    cat > "$TMP_DIR/sync_bms.mjs" <<EOF
import Gio from 'gi://Gio';
import { syncBlurMyShell } from 'file://${EXT_DIR}/src/companionSync.js';

const source = Gio.SettingsSchemaSource.new_from_directory(
    '${EXT_DIR}/schemas',
    Gio.SettingsSchemaSource.get_default(),
    false
);
const schema = source.lookup('org.gnome.shell.extensions.refract-my-shell', true);
const settings = Gio.Settings.new_full(schema, null, null);
const res = syncBlurMyShell(settings);
print((res.ok ? '[OK] ' : '[WARN] ') + res.message);
EOF
    gjs -m "$TMP_DIR/sync_bms.mjs" || echo "[WARN] Could not auto-sync Blur my Shell; click 'Sync All' inside Preferences."
fi

# 5. Enable installed extensions safely
for uuid in "$RMS_UUID" "${ALL_COMPANIONS[@]}"; do
    if is_installed "$uuid"; then
        gnome-extensions enable "$uuid" 2>/dev/null || true
    fi
done

echo
echo "=== Done! ==="
echo "On Wayland, log out and back in so GNOME Shell activates newly installed extensions."
echo "You can adjust every setting (and re-sync companions) anytime in Refract my Shell preferences."
