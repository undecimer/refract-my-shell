import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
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
        this._panelXId = 0;
        this._realignTimerId = 0;
        this._pendingForceReset = false;
        this._realigning = false;
        this._lastHealMs = 0;
        this._watchersAttached = false;
        this._bmsConnections = new Map(); // actor -> { ids: Set<number>, cleanupId: number }
        this._bmsWatchedContainers = new WeakSet();
        this._bmsHandoffActors = new Set();
        this._bmsSharpActors = new Set();
    }

    _connectBms(actor, signal, callback) {
        if (!actor || typeof actor.connect !== 'function')
            return;
        try {
            let entry = this._bmsConnections.get(actor);
            if (!entry) {
                entry = { ids: new Set(), cleanupId: 0 };
                if (actor instanceof GObject.Object
                    && actor.constructor?.$gtype
                    && GObject.signal_lookup('destroy', actor.constructor.$gtype) !== 0) {
                    entry.cleanupId = actor.connect('destroy', () => {
                        this._bmsConnections.delete(actor);
                        this._bmsHandoffActors.delete(actor);
                        this._bmsSharpActors.delete(actor);
                    });
                }
                this._bmsConnections.set(actor, entry);
            }
            const id = actor.connect(signal, callback);
            entry.ids.add(id);
        } catch (_e) {
            // Non-fatal
        }
    }

    _watchContainerOnce(actor, callback) {
        if (!actor || this._bmsWatchedContainers.has(actor))
            return;
        this._bmsWatchedContainers.add(actor);
        this._connectBms(actor, 'child-added', callback);
    }

    _findChildByName(parent, name) {
        if (!parent || typeof parent.get_children !== 'function')
            return null;
        return parent.get_children().find(c => c.get_name?.() === name) ?? null;
    }

    _suppressBmsActor(actor, trackedSet, shouldSuppressFn) {
        if (!actor)
            return;
        if (!trackedSet.has(actor))
            trackedSet.add(actor);
        if (!this._bmsWatchedContainers.has(actor)) {
            this._bmsWatchedContainers.add(actor);
            this._connectBms(actor, 'notify::opacity', () => {
                const target = shouldSuppressFn() ? 0 : 255;
                if (actor.opacity !== target)
                    actor.opacity = target;
            });
        }
        const target = shouldSuppressFn() ? 0 : 255;
        if (actor.opacity !== target)
            actor.opacity = target;
    }

    _syncBmsOverviewClip() {
        if (!this._applied)
            return;

        const panelBox = Main.layoutManager?.panelBox;
        if (panelBox) {
            this._watchContainerOnce(panelBox, () => this._syncBmsOverviewClip());
            const bgGroup = this._findChildByName(panelBox, 'bms-panel-backgroundgroup');
            if (bgGroup) {
                this._watchContainerOnce(bgGroup, () => this._syncBmsOverviewClip());
                const bgWidget = this._findChildByName(bgGroup, 'bms-panel-blurred-widget');
                if (bgWidget) {
                    this._watchContainerOnce(bgWidget, () => this._syncBmsOverviewClip());
                    const children = bgWidget.get_children();
                    const contentActor = children.find(c => c._bms_live_input === true) ?? null;

                    if (contentActor && !this._bmsWatchedContainers.has(contentActor)) {
                        this._bmsWatchedContainers.add(contentActor);
                        this._connectBms(contentActor, 'notify::opacity', () => this._syncBmsOverviewClip());
                    }

                    for (const child of children) {
                        if (child.get_name?.() !== 'bms-panel-overview-handoff')
                            continue;
                        this._suppressBmsActor(
                            child,
                            this._bmsHandoffActors,
                            () => this._applied && (!contentActor || contentActor.opacity >= 250)
                        );
                    }
                }
            }
        }

        const overviewGroup = Main.layoutManager?.overviewGroup;
        if (overviewGroup) {
            this._watchContainerOnce(overviewGroup, () => this._syncBmsOverviewClip());
            const ovBgs = this._findChildByName(overviewGroup, 'bms-overview-backgrounds');
            if (ovBgs) {
                this._watchContainerOnce(ovBgs, () => this._syncBmsOverviewClip());
                const backdrops = this._findChildByName(ovBgs, 'bms-overview-panel-backdrops');
                if (backdrops) {
                    this._watchContainerOnce(backdrops, () => this._syncBmsOverviewClip());
                    for (const child of backdrops.get_children()) {
                        if (child.get_name?.() !== 'bms-overview-panel-wallpaper')
                            continue;
                        this._suppressBmsActor(
                            child,
                            this._bmsSharpActors,
                            () => this._applied
                        );
                    }
                }
            }
        }
    }

    _cleanupBmsOverviewClip() {
        for (const [actor, entry] of this._bmsConnections.entries()) {
            for (const id of entry.ids) {
                try {
                    actor.disconnect(id);
                } catch (_e) {
                    // Already destroyed
                }
            }
            if (entry.cleanupId) {
                try {
                    actor.disconnect(entry.cleanupId);
                } catch (_e) {
                    // Already destroyed
                }
            }
        }
        this._bmsConnections.clear();
        this._bmsWatchedContainers = new WeakSet();

        for (const actor of this._bmsHandoffActors) {
            try {
                actor.opacity = 255;
            } catch (_e) {
                // Already destroyed
            }
        }
        this._bmsHandoffActors.clear();

        for (const actor of this._bmsSharpActors) {
            try {
                actor.opacity = 255;
            } catch (_e) {
                // Already destroyed
            }
        }
        this._bmsSharpActors.clear();
    }

    _attachWatchers() {
        if (this._watchersAttached)
            return;
        this._watchersAttached = true;

        const snapPanelIfStale = () => {
            const mon = Main.layoutManager?.primaryMonitor;
            const pb = Main.layoutManager?.panelBox;
            if (!mon || !pb)
                return;
            pb.remove_all_transitions();
            if (pb.x !== mon.x || pb.y > mon.y + 1 || Math.abs(pb.width - mon.width) > 2) {
                pb.set_position(mon.x, mon.y);
                pb.set_size(mon.width, -1);
            }
        };

        if (Main.layoutManager) {
            this._monitorsId = Main.layoutManager.connect('monitors-changed', () => {
                snapPanelIfStale();
                if (this._applied)
                    Main.layoutManager.panelBox.queue_relayout();
                this._scheduleRealign(350, true);
            });
        }

        try {
            const themeCtx = St.ThemeContext.get_for_stage(global.stage);
            this._scaleId = themeCtx.connect('notify::scale-factor', () => {
                snapPanelIfStale();
                if (this._applied)
                    Main.layoutManager.panelBox.queue_relayout();
                this._scheduleRealign(350, true);
            });
        } catch (_e) {
            this._scaleId = 0;
        }

        const panelBox = Main.layoutManager?.panelBox;
        if (panelBox) {
            this._panelYId = panelBox.connect('notify::y', () => {
                this._syncBmsOverviewClip();
                if (this._realigning)
                    return;
                const mon = Main.layoutManager?.primaryMonitor;
                if (mon && panelBox.y > mon.y + 1)
                    this._scheduleRealign(150, false);
            });
            this._panelXId = panelBox.connect('notify::x', () => {
                if (this._realigning)
                    return;
                const mon = Main.layoutManager?.primaryMonitor;
                if (mon && panelBox.x !== mon.x)
                    this._scheduleRealign(150, false);
            });
            this._connectBms(panelBox, 'notify::position', () => this._syncBmsOverviewClip());
        }

        if (Main.overview) {
            for (const sig of ['showing', 'shown', 'hiding', 'hidden'])
                this._connectBms(Main.overview, sig, () => this._syncBmsOverviewClip());
        }
        this._syncBmsOverviewClip();
    }

    _detachWatchers() {
        this._cleanupBmsOverviewClip();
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

        if (this._panelXId && Main.layoutManager?.panelBox) {
            try {
                Main.layoutManager.panelBox.disconnect(this._panelXId);
            } catch (_e) {
                // Already disconnected
            }
        }
        this._panelXId = 0;
        this._pendingForceReset = false;
        this._watchersAttached = false;
    }

    _scheduleRealign(delayMs = 200, forceHtbReset = false) {
        this._pendingForceReset = this._pendingForceReset || forceHtbReset;
        if (this._realignTimerId) {
            GLib.source_remove(this._realignTimerId);
            this._realignTimerId = 0;
        }
        this._realignTimerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delayMs, () => {
            this._realignTimerId = 0;
            const force = this._pendingForceReset;
            this._pendingForceReset = false;
            this._realignPanelBox(force);
            return GLib.SOURCE_REMOVE;
        });
    }

    /**
     * Guards against Hide Top Bar caching a stale PanelBox.y and Meta.Barrier
     * after monitor unplug or display scale changes (e.g. eDP-1 shifting back to y=0).
     * Cycles Hide Top Bar synchronously via stateObj so GNOME Shell's async
     * ExtensionManager rebase never races with PanelBox repositioning.
     */
    _realignPanelBox(forceHtbReset = false) {
        if (this._realigning)
            return;

        const mon = Main.layoutManager?.primaryMonitor;
        const panelBox = Main.layoutManager?.panelBox;
        if (!mon || !panelBox)
            return;

        const needsPosFix = panelBox.x !== mon.x
            || panelBox.y > mon.y + 1
            || Math.abs(panelBox.width - mon.width) > 2;
        if (!forceHtbReset && !needsPosFix)
            return;

        const nowMs = GLib.get_monotonic_time() / 1000;
        if (!forceHtbReset && nowMs - this._lastHealMs < 1500)
            return;

        this._realigning = true;
        this._lastHealMs = nowMs;
        const htb = Main.extensionManager?.lookup?.(HIDETOPBAR_UUID);
        const htbObj = (htb && htb.state === 1 /* ACTIVE */
            && typeof htb.stateObj?.disable === 'function'
            && typeof htb.stateObj?.enable === 'function')
            ? htb.stateObj
            : null;
        try {
            if (htbObj) {
                try {
                    htbObj.disable();
                } catch (_e) {
                    // Non-fatal
                }
            }

            panelBox.remove_all_transitions();
            panelBox.set_position(mon.x, mon.y);
            panelBox.set_size(mon.width, -1);
            panelBox.queue_relayout();

            if (htbObj) {
                try {
                    htbObj.enable();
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
            this._syncBmsOverviewClip();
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
