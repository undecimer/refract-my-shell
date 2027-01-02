import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import { FloatingPanel } from './src/floatingPanel.js';
import { StyleGenerator } from './src/styleGenerator.js';
import { ElementRefraction } from './src/elementRefraction.js';
import { DockResizer } from './src/dockResizer.js';
import { PowerProfileWatcher, resolveEffectiveTier } from './src/powerProfile.js';
import {
    applyAstraMonitorTheme,
    applyBlurMyShellTier,
    applyDhruvaTier,
    ensureBlurMyShellLightPipelines,
    syncBlurMyShellPanelRadius,
} from './src/companionSync.js';

const BMS_UUID = 'blur-my-shell@aunetx';
const DHRUVA_UUID = 'dhruva@narkagni';
const ASTRA_UUID = 'monitor@astraext.github.io';

export default class RefractMyShellExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._ifaceSettings = new Gio.Settings({ schema_id: 'org.gnome.desktop.interface' });
        this._syncingSessionMode = false;
        this._applyIdleId = 0;
        this._floatingPanel = new FloatingPanel(this._settings);
        this._styleGenerator = new StyleGenerator(this._settings);
        this._refraction = new ElementRefraction(this._settings);
        this._dockResizer = new DockResizer(this._settings);
        this._powerWatcher = new PowerProfileWatcher(() => {
            this._queueApplyAll();
        });

        this._sessionModeId = Main.sessionMode.connect('updated', () => {
            this._syncSessionColorScheme();
        });
        this._syncSessionColorScheme();

        this._colorSchemeId = this._ifaceSettings.connect('changed::color-scheme', () => {
            this._queueApplyAll();
        });
        this._stColorSchemeId = St.Settings.get().connect('notify::color-scheme', () => {
            this._queueApplyAll();
        });

        if (this._settings.get_boolean('auto-sync-bms-mode')) {
            try {
                const bms = Main.extensionManager?.lookup?.(BMS_UUID);
                if (bms && bms.state === 1 /* ENABLED */)
                    ensureBlurMyShellLightPipelines();
            } catch (_e) {
                // Non-fatal
            }
        }

        this._settingsId = this._settings.connect('changed', () => {
            this._queueApplyAll();
        });
        this._radiusSyncId = this._settings.connect('changed::panel-corner-radius', () => {
            if (this._settings.get_boolean('floating-panel'))
                syncBlurMyShellPanelRadius(this._settings.get_int('panel-corner-radius'));
        });

        this._applyAll();
    }

    _syncSessionColorScheme() {
        if (this._syncingSessionMode || !Main.sessionMode)
            return;
        const isUserMode = Main.sessionMode.currentMode === 'user'
            || Main.sessionMode.parentMode === 'user';
        if (isUserMode && Main.sessionMode.colorScheme === 'prefer-dark') {
            this._syncingSessionMode = true;
            try {
                Main.sessionMode.colorScheme = 'prefer-light';
                Main.sessionMode.emit('updated');
            } finally {
                this._syncingSessionMode = false;
            }
        }
    }

    _queueApplyAll() {
        if (this._applyIdleId || !this._settings)
            return;
        this._applyIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._applyIdleId = 0;
            this._applyAll();
            return GLib.SOURCE_REMOVE;
        });
    }

    _isLightMode() {
        return (this._ifaceSettings?.get_string('color-scheme') ?? 'prefer-dark') !== 'prefer-dark';
    }

    _applyAll() {
        if (!this._settings)
            return;

        const configured = this._settings.get_string('performance-profile') || 'auto';
        const tier = resolveEffectiveTier(configured, this._powerWatcher?.activeProfile ?? 'balanced');
        const isLight = this._isLightMode();

        this._floatingPanel?.apply();
        if (this._settings.get_boolean('floating-panel'))
            syncBlurMyShellPanelRadius(this._settings.get_int('panel-corner-radius'));
        this._styleGenerator?.apply(St, tier, isLight).catch(e => {
            console.warn(`[Refract my Shell] Failed to apply stylesheet: ${e.message}`);
        });
        this._refraction?.refresh(tier, isLight);
        this._dockResizer?.refresh();

        if (this._settings.get_boolean('style-astra-monitor')) {
            try {
                const astra = Main.extensionManager?.lookup?.(ASTRA_UUID);
                if (astra && astra.state === 1 /* ENABLED */)
                    applyAstraMonitorTheme(isLight);
            } catch (e) {
                console.warn(`[Refract my Shell] Failed to sync Astra Monitor theme: ${e.message}`);
            }
        }

        if (this._settings.get_boolean('auto-sync-bms-mode')) {
            try {
                const bms = Main.extensionManager?.lookup?.(BMS_UUID);
                if (bms && bms.state === 1 /* ENABLED */)
                    applyBlurMyShellTier(tier);
            } catch (e) {
                console.warn(`[Refract my Shell] Failed to sync Blur my Shell tier: ${e.message}`);
            }
            try {
                const dhruva = Main.extensionManager?.lookup?.(DHRUVA_UUID);
                if (dhruva && dhruva.state === 1 /* ENABLED */)
                    applyDhruvaTier(tier, this._settings, isLight);
            } catch (e) {
                console.warn(`[Refract my Shell] Failed to sync Dhruva tier: ${e.message}`);
            }
        }
    }

    disable() {
        if (this._applyIdleId) {
            GLib.Source.remove(this._applyIdleId);
            this._applyIdleId = 0;
        }
        if (this._stColorSchemeId) {
            try {
                St.Settings.get().disconnect(this._stColorSchemeId);
            } catch (_e) {
                // Non-fatal
            }
            this._stColorSchemeId = 0;
        }
        if (this._colorSchemeId && this._ifaceSettings) {
            this._ifaceSettings.disconnect(this._colorSchemeId);
            this._colorSchemeId = 0;
        }
        if (this._sessionModeId && Main.sessionMode) {
            Main.sessionMode.disconnect(this._sessionModeId);
            this._sessionModeId = 0;
        }
        if (Main.sessionMode && Main.sessionMode.colorScheme === 'prefer-light') {
            Main.sessionMode.colorScheme = 'prefer-dark';
            Main.sessionMode.emit('updated');
        }
        this._ifaceSettings = null;

        if (this._radiusSyncId && this._settings) {
            this._settings.disconnect(this._radiusSyncId);
            this._radiusSyncId = 0;
        }
        if (this._settingsId && this._settings) {
            this._settings.disconnect(this._settingsId);
            this._settingsId = 0;
        }
        this._powerWatcher?.destroy();
        this._powerWatcher = null;

        this._dockResizer?.destroy();
        this._dockResizer = null;

        this._refraction?.destroy();
        this._refraction = null;

        this._styleGenerator?.remove(St);
        this._styleGenerator = null;

        this._floatingPanel?.destroy();
        this._floatingPanel = null;

        this._settings = null;
    }
}
