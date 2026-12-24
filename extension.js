import St from 'gi://St';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

import { FloatingPanel } from './src/floatingPanel.js';
import { StyleGenerator } from './src/styleGenerator.js';
import { ElementRefraction } from './src/elementRefraction.js';

export default class LiquidGlassShellExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._floatingPanel = new FloatingPanel(this._settings);
        this._styleGenerator = new StyleGenerator(this._settings);
        this._refraction = new ElementRefraction(this._settings);

        this._settingsId = this._settings.connect('changed', () => {
            this._applyAll();
        });

        this._applyAll();
    }

    _applyAll() {
        this._floatingPanel.apply();
        this._styleGenerator.apply(St).catch(e => {
            console.warn(`[Liquid Glass Shell] Failed to apply stylesheet: ${e.message}`);
        });
        this._refraction.refresh();
    }

    disable() {
        if (this._settingsId && this._settings) {
            this._settings.disconnect(this._settingsId);
            this._settingsId = 0;
        }
        this._refraction?.destroy();
        this._refraction = null;

        this._styleGenerator?.remove(St);
        this._styleGenerator = null;

        this._floatingPanel?.destroy();
        this._floatingPanel = null;

        this._settings = null;
    }
}
