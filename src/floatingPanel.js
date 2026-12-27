import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const PANEL_CORNERS_UUID = 'panel-corners@aunetx';
const HIDETOPBAR_UUID = 'hidetopbar@mathieu.bidon.ca';
const STYLE_CLASS = 'rms-floating-topbar';

export class FloatingPanel {
    constructor(settings) {
        this._settings = settings;
        this._applied = false;
        this._disabledPanelCorners = false;
        this._monitorsId = 0;
        this._scaleId = 0;
        this._panelYId = 0;
        this._realignTimerId = 0;
        this._realigning = false;
        this._lastHealMs = 0;
        this._watchersAttached = false;
    }

    _attachWatchers() {
        if (this._watchersAttached)
            return;
        this._watchersAttached = true;

        if (Main.layoutManager) {
            this._monitorsId = Main.layoutManager.connect('monitors-changed', () => {
                if (this._applied)
                    Main.layoutManager.panelBox.queue_relayout();
                this._scheduleRealign(250);
            });
        }

        try {
            const themeCtx = St.ThemeContext.get_for_stage(global.stage);
            this._scaleId = themeCtx.connect('notify::scale-factor', () => {
                if (this._applied)
                    Main.layoutManager.panelBox.queue_relayout();
                this._scheduleRealign(250);
            });
        } catch (_e) {
            this._scaleId = 0;
        }

        const panelBox = Main.layoutManager?.panelBox;
        if (panelBox) {
            this._panelYId = panelBox.connect('notify::y', () => {
                if (this._realigning)
                    return;
                const mon = Main.layoutManager?.primaryMonitor;
                if (mon && panelBox.y > mon.y + 1)
                    this._scheduleRealign(150);
            });
        }
    }

    _detachWatchers() {
        if (this._realignTimerId) {
            GLib.source_remove(this._realignTimerId);
            this._realignTimerId = 0;
        }
        if (this._monitorsId && Main.layoutManager) {
            try {
                Main.layoutManager.disconnect(this._monitorsId);
            } catch (_e) {
                // Already disconnected
            }
        }
        this._monitorsId = 0;

        if (this._scaleId) {
            try {
                St.ThemeContext.get_for_stage(global.stage).disconnect(this._scaleId);
            } catch (_e) {
                // Already disconnected
            }
        }
        this._scaleId = 0;

        if (this._panelYId && Main.layoutManager?.panelBox) {
            try {
                Main.layoutManager.panelBox.disconnect(this._panelYId);
            } catch (_e) {
                // Already disconnected
            }
        }
        this._panelYId = 0;
        this._watchersAttached = false;
    }

    _scheduleRealign(delayMs = 200) {
        if (this._realignTimerId) {
            GLib.source_remove(this._realignTimerId);
            this._realignTimerId = 0;
        }
        this._realignTimerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delayMs, () => {
            this._realignTimerId = 0;
            this._realignPanelBox();
            return GLib.SOURCE_REMOVE;
        });
    }

    /**
     * Guards against Hide Top Bar caching a stale PanelBox.y after monitor unplug
     * or display scale changes (e.g. eDP-1 shifting from y=90 back to y=0).
     */
    _realignPanelBox() {
        if (this._realigning)
            return;
        const nowMs = GLib.get_monotonic_time() / 1000;
        if (nowMs - this._lastHealMs < 1000)
            return;

        const mon = Main.layoutManager?.primaryMonitor;
        const panelBox = Main.layoutManager?.panelBox;
        if (!mon || !panelBox || panelBox.y <= mon.y + 1)
            return;

        this._realigning = true;
        this._lastHealMs = nowMs;
        let htbWasEnabled = false;
        try {
            const htb = Main.extensionManager?.lookup?.(HIDETOPBAR_UUID);
            htbWasEnabled = Boolean(htb && htb.state === 1 /* ENABLED */);
            if (htbWasEnabled) {
                try {
                    Main.extensionManager.disableExtension(HIDETOPBAR_UUID);
                } catch (_e) {
                    // Non-fatal
                }
            }

            panelBox.remove_all_transitions();
            panelBox.set_position(mon.x, mon.y);
            panelBox.set_size(mon.width, -1);
            panelBox.queue_relayout();

            if (htbWasEnabled) {
                try {
                    Main.extensionManager.enableExtension(HIDETOPBAR_UUID);
                } catch (_e) {
                    // Non-fatal
                }
            }
        } finally {
            this._realigning = false;
        }
    }

    apply() {
        const enabled = this._settings.get_boolean('floating-panel');
        if (enabled && !this._applied) {
            Main.panel.add_style_class_name(STYLE_CLASS);
            this._applied = true;
            this._syncPanelCorners(true);
            this._attachWatchers();
            Main.layoutManager.panelBox.queue_relayout();
            this._scheduleRealign(250);
        } else if (!enabled && this._applied) {
            this._detachWatchers();
            Main.panel.remove_style_class_name(STYLE_CLASS);
            this._applied = false;
            this._syncPanelCorners(false);
            Main.layoutManager.panelBox.queue_relayout();
        } else if (enabled) {
            this._syncPanelCorners(true);
            this._attachWatchers();
            Main.layoutManager.panelBox.queue_relayout();
            this._scheduleRealign(250);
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
        this._detachWatchers();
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
