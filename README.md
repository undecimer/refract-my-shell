# Liquid Glass Shell

A focused GNOME Shell (48–51) extension that unifies desktop glassmorphism and physical neumorphic styling in one configurable package — built to pair cleanly with **Blur my Shell** and **Hide Top Bar**.

## Features

- **Floating Top Bar:** Detaches `#panel` into a pill with configurable top/side/bottom margins, corner radius, hairline border, and borderless child button highlights.
- **Physical Glass-Neumorphism Controls:**
  - **OFF Quick Settings toggles:** Carved, recessed glass wells with subtle inner shadow.
  - **ON Quick Settings toggles:** Raised, backlit translucent accent glass keys that automatically follow GNOME's accent color (`-st-accent-color`).
  - **Momentary circular buttons:** Softly raised glass pills in Quick Settings and **Astra Monitor** footer popups.
  - **Recessed subpanels:** Prevents nested Blur my Shell double-rims on `.quick-toggle-menu` via `bms-popup-blur-skip` and styles them as smoked-glass chambers with backlit header icons.
- **Distinct Stacked Notifications:** Raised frosted-glass cards with clean vertical spacing and progressive depth dimming for `:second-in-stack` and `:lower-in-stack` notifications.
- **Optional Per-Element GLSL Refraction:** Lightweight rounded-rectangle SDF optical edge bend + hairline top-biased Fresnel specular rim + subtle chromatic dispersion for notifications, active top bar pills, and (opt-in) active Quick Settings toggles.
- **1-Click Blur my Shell Sync:** Preferences button to install/update calibrated `Liquid Glass (Dark)` and `Liquid Glass (Dark Panel)` pipelines and recommended settings (`static-blur=false`, `popup/blur-submenus=false`, rounded panel corners, auto dark/light mode).

## Architecture

```
liquid-glass-shell/
├── metadata.json
├── extension.js                 # Main lifecycle & live GSettings wiring
├── prefs.js                     # GTK4 / Libadwaita preferences window
├── schemas/                     # GSettings schema
└── src/
    ├── floatingPanel.js         # Top bar floating class & panel-corners helper
    ├── styleGenerator.js        # Dynamic St CSS generator & hot-reloader
    ├── glassEffect.js           # Safe Clutter.ShaderEffect optical glass effect
    ├── elementRefraction.js     # Tracks notifications, active pill, subpanels & toggles
    ├── bmsSync.js               # Blur my Shell pipeline/settings sync helper
    └── shaders/
        └── glass_refraction.glsl
```

## Installation

```bash
make install
```

On Wayland, log out and back in after the first install, then enable **Liquid Glass Shell** in Extension Manager or run:

```bash
gnome-extensions enable liquid-glass-shell@undecimer.github.io
```

### Pairing with Blur my Shell & Hide Top Bar

1. Open **Liquid Glass Shell** preferences → **Refraction & Sync** → click **Sync Blur my Shell Pipelines**.
2. Optionally install **Hide Top Bar** (`hidetopbar@mathieu.bidon.ca`) so the floating top bar auto-hides when a window is maximized.

### Syncing to Another Machine (e.g. Fedora Laptop)

```bash
git clone https://github.com/undecimer/liquid-glass-shell.git
cd liquid-glass-shell
make install
```

## License

MIT
