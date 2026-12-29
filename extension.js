import St from 'gi://St';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import { FloatingPanel } from './src/floatingPanel.js';
import { StyleGenerator } from './src/styleGenerator.js';
import { ElementRefraction } from './src/elementRefraction.js';
import { DockResizer } from './src/dockResizer.js';
import { PowerProfileWatcher, resolveEffectiveTier } from './src/powerProfile.js';
import { applyBlurMyShellTier, applyDhruvaTier, syncBlurMyShellPanelRadius } from './src/companionSync.js';

const BMS_UUID = 'blur-my-shell@aunetx';
const DHRUVA_UUID = 'dhruva@narkagni';

export default class RefractMyShellExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._floatingPanel = new FloatingPanel(this._settings);
        this._styleGenerator = new StyleGenerator(this._settings);
        this._refraction = new ElementRefraction(this._settings);
        this._dockResizer = new DockResizer(this._settings);
        this._powerWatcher = new PowerProfileWatcher(() => {
            this._applyAll();
        });

        this._settingsId = this._settings.connect('changed', () => {
            this._applyAll();
        });
        this._radiusSyncId = this._settings.connect('changed::panel-corner-radius', () => {
            if (this._settings.get_boolean('floating-panel'))
                syncBlurMyShellPanelRadius(this._settings.get_int('panel-corner-radius'));
        });

        this._applyAll();
    }

    _applyAll() {
        if (!this._settings)
            return;

        const configured = this._settings.get_string('performance-profile') || 'auto';
        const tier = resolveEffectiveTier(configured, this._powerWatcher?.activeProfile ?? 'balanced');

        this._floatingPanel?.apply();
        if (this._settings.get_boolean('floating-panel'))
            syncBlurMyShellPanelRadius(this._settings.get_int('panel-corner-radius'));
        this._styleGenerator?.apply(St, tier).catch(e => {
            console.warn(`[Refract my Shell] Failed to apply stylesheet: ${e.message}`);
        });
        this._refraction?.refresh(tier);
        this._dockResizer?.refresh();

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
                    applyDhruvaTier(tier, this._settings);
            } catch (e) {
                console.warn(`[Refract my Shell] Failed to sync Dhruva tier: ${e.message}`);
            }
        }
    }

    disable() {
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
