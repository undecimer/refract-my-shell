import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const PANEL_CORNERS_UUID = 'panel-corners@aunetx';
const STYLE_CLASS = 'lgs-floating-topbar';

export class FloatingPanel {
    constructor(settings) {
        this._settings = settings;
        this._applied = false;
        this._disabledPanelCorners = false;
    }

    apply() {
        const enabled = this._settings.get_boolean('floating-panel');
        if (enabled && !this._applied) {
            Main.panel.add_style_class_name(STYLE_CLASS);
            this._applied = true;
            this._syncPanelCorners(true);
            Main.layoutManager.panelBox.queue_relayout();
        } else if (!enabled && this._applied) {
            Main.panel.remove_style_class_name(STYLE_CLASS);
            this._applied = false;
            this._syncPanelCorners(false);
            Main.layoutManager.panelBox.queue_relayout();
        } else if (enabled) {
            this._syncPanelCorners(true);
            Main.layoutManager.panelBox.queue_relayout();
        }
    }

    _syncPanelCorners(floating) {
        const shouldDisable = floating && this._settings.get_boolean('disable-panel-corners');
        const ext = Main.extensionManager?.lookup?.(PANEL_CORNERS_UUID);
        if (!ext)
            return;

        if (shouldDisable && ext.state === 1 /* ENABLED */) {
            try {
                Main.extensionManager.disableExtension(PANEL_CORNERS_UUID);
                this._disabledPanelCorners = true;
            } catch (_e) {
                // Non-fatal if extension manager rejects programmatic toggle
            }
        } else if (!shouldDisable && this._disabledPanelCorners) {
            try {
                Main.extensionManager.enableExtension(PANEL_CORNERS_UUID);
            } catch (_e) {
                // Non-fatal
            }
            this._disabledPanelCorners = false;
        }
    }

    destroy() {
        if (this._applied) {
            Main.panel.remove_style_class_name(STYLE_CLASS);
            this._applied = false;
            Main.layoutManager.panelBox.queue_relayout();
        }
        if (this._disabledPanelCorners) {
            try {
                Main.extensionManager?.enableExtension?.(PANEL_CORNERS_UUID);
            } catch (_e) {
                // Non-fatal
            }
            this._disabledPanelCorners = false;
        }
    }
}
