<p align="center">
  <img src="assets/banner.png" alt="Refract my Shell">
</p>

<p align="center">
  A Liquid Glass companion extension for <strong>GNOME Shell 48–51</strong> — floating top bar, physical glass-neumorphic controls, distinct frosted notifications, per-element GLSL optical refraction, and 1-click companion stack sync.
</p>

<p align="center">
  <a href="https://github.com/undecimer/refract-my-shell/releases/latest"><img src="https://img.shields.io/github/v/release/undecimer/refract-my-shell?style=flat-square&color=3584e4" alt="Latest Release"></a>
  <img src="https://img.shields.io/badge/GNOME%20Shell-48%E2%80%9351-4a86cf?style=flat-square&logo=gnome&logoColor=white" alt="GNOME Shell 48–51">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/undecimer/refract-my-shell?style=flat-square" alt="MIT License"></a>
</p>

---

**Refract my Shell** pairs cleanly with [Blur my Shell](https://github.com/aunetx/blur-my-shell) (the name is a friendly nod to it!) and turns the GNOME desktop into a cohesive optical glass experience. It also degrades gracefully when used on its own.

## Features

- **Floating Top Bar Pill:** Detaches `#panel` from the screen edges with configurable top/side/bottom margins, corner radius, hairline border, and borderless glassy button highlights (automatically suppresses `panel-corners@aunetx` conflicts and auto-heals stale **Hide Top Bar** `panelBox.y` offsets after multi-monitor unplugs or display scale changes).
- **Physical Glass-Neumorphism:**
  - **OFF Quick Settings toggles:** Carved, recessed glass wells with subtle inner shadow.
  - **ON Quick Settings toggles:** Raised, backlit translucent accent glass keys that automatically follow GNOME's accent color (`-st-accent-color`).
  - **Momentary circular buttons:** Softly raised glass pills in Quick Settings and **Astra Monitor** footer popups.
  - **Recessed subpanels:** Adds `bms-popup-blur-skip` on `.quick-toggle-menu` so Blur my Shell never draws a nested double-rim inside subpanels.
- **Distinct Stacked Notifications:** Raised frosted-glass cards with clean spacing and progressive depth dimming for `:second-in-stack` and `:lower-in-stack` notifications.
- **Optional Per-Element GLSL Refraction:** Lightweight rounded-rectangle SDF optical edge bend, top-biased Fresnel specular rim, and subtle chromatic dispersion for notifications, active top bar pills, and (opt-in) active Quick Settings toggles.
- **Automatic GNOME Power-Mode Switching (Default: `auto`) & Manual Overrides:**
  - Watches `org.freedesktop.UPower.PowerProfiles` D-Bus (with `net.hadess.PowerProfiles` & `Gio.PowerProfileMonitor` fallbacks) and live-syncs both Refract my Shell shaders and Blur my Shell (`auto-sync-bms-mode`):
    - **Performance → `quality`:** Real-time dynamic Liquid Glass blur (`static-blur=false`) + full GLSL optical refraction.
    - **Balanced → `balanced`:** Wallpaper-cached static blur (`static-blur=true`) + lightweight transient notification refraction (zero persistent top-bar/toggle FBOs).
    - **Power Saver → `eco`:** Opaque Libadwaita smoked-glass top bar & matching standalone dock (`style-dock-fallback`), zero shaders, zero blur (`blur=false`).
  - You can also force `quality`, `balanced`, or `eco` manually anytime in **Refract my Shell → Refraction → Performance mode**.
- **Analytical SDF Refraction & Paint Optimizations:** Exact analytical rounded-box gradient (no 4-tap finite-difference SDF evaluations), interior early-exit fast path (skips ~80% of interior pixels), cached border-radius lookups, dirty-checked shader uniforms, and automatic FBO release when actors hide or unmap.
- **Companion Stack Detection & 1-Click Sync:** Built-in **Companion Stack** preferences page that detects installed companion extensions, links directly to `extensions.gnome.org`, and syncs calibrated **Blur my Shell** pipelines + **Hide Top Bar** intellihide defaults in one click (and works cleanly standalone without Blur my Shell).

## Companion Stack

Refract my Shell works independently, or pairs with these extensions for the complete desktop look:

| Extension | Role | Required? | Auto-Sync |
| --- | --- | :---: | :---: |
| [Blur my Shell](https://extensions.gnome.org/extension/3193/blur-my-shell/) (`v80+`) | Dynamic Liquid Glass blur & refraction for dock, top bar, and popups | Recommended | Yes (pipelines + settings) |
| [Hide Top Bar](https://extensions.gnome.org/extension/545/hide-top-bar/) | Auto-hides the floating top bar when a window is maximized | Recommended | Yes (intellihide) |
| [Dash to Dock](https://extensions.gnome.org/extension/307/dash-to-dock/) | Floating rounded dock paired with Liquid Glass blur | Recommended | — |
| [Rounded Window Corners Native](https://extensions.gnome.org/extension/10809/rounded-window-corners-native/) | Matches GTK, Qt, Chromium/Electron, Firefox, and Wine windows to Libadwaita corners | Recommended | — |
| [Astra Monitor](https://extensions.gnome.org/extension/6682/astra-monitor/) | Optional hardware monitor whose footer buttons are styled to match | Optional | — |

> **Laptop / iGPU note:** Dynamic blur (`static-blur=false`) in Blur my Shell and per-element GLSL refraction look great on discrete GPUs, but can add GPU overhead on ultra-low-power laptops. You can toggle GLSL refraction off directly in **Refract my Shell → Refraction**, or use Blur my Shell's lightweight static blur mode.

## Installation

### 1. From GitHub Releases (Recommended)

Download `refract-my-shell@undecimer.github.io.shell-extension.zip` from the [latest release](https://github.com/undecimer/refract-my-shell/releases/latest) and run:

```bash
gnome-extensions install --force refract-my-shell@undecimer.github.io.shell-extension.zip
```

On Wayland, log out and back in after the first install, then enable **Refract my Shell** in Extension Manager or run:

```bash
gnome-extensions enable refract-my-shell@undecimer.github.io
```

### 2. From Source

```bash
git clone https://github.com/undecimer/refract-my-shell.git
cd refract-my-shell
make install
```

### 3. Full Companion Stack (1-Command Opt-In)

To install Refract my Shell together with the recommended companion extensions from `extensions.gnome.org` and automatically apply calibrated **Blur my Shell** and **Hide Top Bar** settings:

```bash
./scripts/install-stack.sh
```

Useful flags:
- `--no-optional` — skip Astra Monitor
- `-y` / `--yes` — skip confirmation prompt

## Architecture

```
refract-my-shell/
├── metadata.json
├── extension.js                  # Main lifecycle & live GSettings wiring
├── prefs.js                      # GTK4 / Libadwaita preferences (4 pages)
├── Makefile                      # compile-schemas, install, pack, install-stack
├── assets/
│   ├── icon.svg                  # Optical prism-droplet icon (vector source)
│   └── icon.png                  # 512×512 preview render
├── schemas/
│   └── org.gnome.shell.extensions.refract-my-shell.gschema.xml
├── scripts/
│   └── install-stack.sh          # Opt-in full companion stack installer
└── src/
    ├── floatingPanel.js          # Top bar floating class & panel-corners helper
    ├── styleGenerator.js         # Dynamic St CSS generator & hot-reloader
    ├── glassEffect.js            # Safe Clutter.ShaderEffect optical glass effect
    ├── elementRefraction.js      # Tracks notifications, active pill, subpanels & toggles
    ├── companionSync.js          # Blur my Shell & Hide Top Bar sync + stack detector
    └── shaders/
        └── glass_refraction.glsl
```

## License

[MIT](LICENSE)
