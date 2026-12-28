import Gio from 'gi://Gio';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { GlassRefractionEffect } from './glassEffect.js';

const EFFECT_NAME = 'rms-glass-refraction';
const BMS_SKIP_CLASS = 'bms-popup-blur-skip';

function hasClass(actor, name) {
    return typeof actor?.has_style_class_name === 'function' && actor.has_style_class_name(name);
}

function getPseudoClasses(actor) {
    return typeof actor?.get_style_pseudo_class === 'function'
        ? (actor.get_style_pseudo_class() ?? '')
        : '';
}

function hasPseudo(actor, pseudo) {
    return getPseudoClasses(actor).split(/\s+/).includes(pseudo);
}

function walkActors(root, visitor) {
    if (!root)
        return;
    visitor(root);
    const children = typeof root.get_children === 'function' ? root.get_children() : [];
    for (const child of children)
        walkActors(child, visitor);
}

export class ElementRefraction {
    constructor(settings) {
        this._settings = settings;
        this._connections = [];
        this._effects = new Map(); // actor -> effect
        this._watchedActors = new Set();
        this._skippedSubmenus = new Set();
        this._powerMonitor = null;
        this._powerId = 0;
        try {
            this._powerMonitor = Gio.PowerProfileMonitor.dup_default();
            this._powerId = this._powerMonitor.connect('notify::power-profile', () => {
                this.refresh();
            });
        } catch (_e) {
            this._powerMonitor = null;
        }
    }

    _getEffectiveProfile() {
        const configured = this._settings.get_string('performance-profile') || 'quality';
        const autoEco = this._settings.get_boolean('auto-eco-power-saver');
        if (autoEco && this._powerMonitor?.power_saver_enabled)
            return 'eco';
        return configured;
    }

    _getRefractionFlags() {
        const profile = this._getEffectiveProfile();
        const enabled = this._settings.get_boolean('refraction-enabled') && profile !== 'eco';
        return {
            profile,
            refrEnabled: enabled,
            refrNotifs: enabled && this._settings.get_boolean('refract-notifications'),
            refrPanel: enabled && profile === 'quality' && this._settings.get_boolean('refract-panel-active'),
            refrToggles: enabled && profile === 'quality' && this._settings.get_boolean('refract-active-toggles'),
        };
    }

    _connect(actor, signal, callback) {
        if (!actor || typeof actor.connect !== 'function')
            return;
        const id = actor.connect(signal, callback);
        this._connections.push({ actor, id });
    }

    _getEffectParams() {
        return {
            bezel: this._settings.get_int('refract-bezel-px'),
            strength: this._settings.get_double('refract-strength'),
            rimWidth: this._settings.get_double('refract-rim-width'),
            specular: this._settings.get_double('refract-specular'),
            chromatic: this._settings.get_double('refract-chromatic'),
        };
    }

    _attachEffect(actor, radiusHint = 16) {
        if (!actor || typeof actor.add_effect_with_name !== 'function')
            return;
        const params = { ...this._getEffectParams(), radius: radiusHint };
        const existing = this._effects.get(actor);
        if (existing) {
            existing.updateParams(params);
            return;
        }
        const effect = new GlassRefractionEffect(params);
        actor.add_effect_with_name(EFFECT_NAME, effect);
        this._effects.set(actor, effect);
        this._connect(actor, 'destroy', () => {
            this._effects.delete(actor);
            this._watchedActors.delete(actor);
        });
    }

    _detachEffect(actor) {
        const effect = this._effects.get(actor);
        if (!effect)
            return;
        try {
            actor.remove_effect(effect);
        } catch (_e) {
            // Actor may be mid-destroy
        }
        this._effects.delete(actor);
    }

    _markSubmenuSkip(actor, skip) {
        if (!actor || typeof actor.add_style_class_name !== 'function')
            return;
        if (skip) {
            if (!hasClass(actor, BMS_SKIP_CLASS)) {
                actor.add_style_class_name(BMS_SKIP_CLASS);
                this._skippedSubmenus.add(actor);
            }
        } else if (this._skippedSubmenus.has(actor)) {
            actor.remove_style_class_name(BMS_SKIP_CLASS);
            this._skippedSubmenus.delete(actor);
        }
    }

    enable() {
        this.refresh();
    }

    refresh() {
        const { refrEnabled, refrNotifs, refrPanel, refrToggles } = this._getRefractionFlags();
        const skipSubmenus = this._settings.get_boolean('subpanel-recessed');

        // 1. Notifications (banner tray + calendar message list)
        const notifRoots = [
            Main.messageTray?._bannerBin,
            Main.panel?.statusArea?.dateMenu?._messageList,
        ].filter(Boolean);

        for (const root of notifRoots) {
            this._watchContainer(root, () => this._syncNotifications(root, refrNotifs));
            this._syncNotifications(root, refrNotifs);
        }

        // 2. Top bar active/open pill
        this._syncPanelButtons(refrPanel);

        // 3. Quick Settings subpanels (bms-popup-blur-skip) & optional active toggles
        const qsBox = Main.panel?.statusArea?.quickSettings?.menu?.box;
        if (qsBox) {
            this._watchContainer(qsBox, () => this._syncQuickSettings(qsBox, skipSubmenus, refrToggles));
            this._syncQuickSettings(qsBox, skipSubmenus, refrToggles);
        }

        // Update params on any currently attached effects
        if (refrEnabled) {
            const params = this._getEffectParams();
            for (const effect of this._effects.values())
                effect.updateParams(params);
        }
    }

    _watchContainer(container, onChange) {
        if (this._watchedActors.has(container))
            return;
        this._watchedActors.add(container);
        this._connect(container, 'child-added', (_parent, child) => {
            onChange();
            if (child && !this._watchedActors.has(child)) {
                this._watchContainer(child, onChange);
            }
        });
        this._connect(container, 'destroy', () => this._watchedActors.delete(container));
    }

    _syncNotifications(root, enabled) {
        walkActors(root, actor => {
            if (hasClass(actor, 'message') || hasClass(actor, 'notification-banner')) {
                if (enabled)
                    this._attachEffect(actor, 16);
                else
                    this._detachEffect(actor);
            }
        });
    }

    _syncPanelButtons(enabled) {
        const panel = Main.panel;
        if (!panel)
            return;

        const updateBtn = btn => {
            const active = hasPseudo(btn, 'checked') || hasPseudo(btn, 'active');
            if (enabled && active)
                this._attachEffect(btn, 12);
            else
                this._detachEffect(btn);
        };

        walkActors(panel, actor => {
            if (!hasClass(actor, 'panel-button'))
                return;
            if (!this._watchedActors.has(actor)) {
                this._watchedActors.add(actor);
                this._connect(actor, 'style-changed', () => {
                    const { refrPanel: live } = this._getRefractionFlags();
                    const active = hasPseudo(actor, 'checked') || hasPseudo(actor, 'active');
                    if (live && active)
                        this._attachEffect(actor, 12);
                    else
                        this._detachEffect(actor);
                });
                this._connect(actor, 'destroy', () => {
                    this._effects.delete(actor);
                    this._watchedActors.delete(actor);
                });
            }
            updateBtn(actor);
        });
    }

    _syncQuickSettings(qsBox, skipSubmenus, refrToggles) {
        walkActors(qsBox, actor => {
            if (hasClass(actor, 'quick-toggle-menu'))
                this._markSubmenuSkip(actor, skipSubmenus);

            if (hasClass(actor, 'quick-toggle')) {
                if (!this._watchedActors.has(actor)) {
                    this._watchedActors.add(actor);
                    this._connect(actor, 'style-changed', () => {
                        const { refrToggles: enabled } = this._getRefractionFlags();
                        if (enabled && hasPseudo(actor, 'checked'))
                            this._attachEffect(actor, 20);
                        else
                            this._detachEffect(actor);
                    });
                    this._connect(actor, 'destroy', () => {
                        this._effects.delete(actor);
                        this._watchedActors.delete(actor);
                    });
                }
                if (refrToggles && hasPseudo(actor, 'checked'))
                    this._attachEffect(actor, 20);
                else
                    this._detachEffect(actor);
            }
        });
    }

    destroy() {
        if (this._powerMonitor && this._powerId) {
            try {
                this._powerMonitor.disconnect(this._powerId);
            } catch (_e) {
                // Already disconnected
            }
        }
        this._powerId = 0;
        this._powerMonitor = null;

        for (const { actor, id } of this._connections) {
            try {
                actor.disconnect(id);
            } catch (_e) {
                // Already destroyed
            }
        }
        this._connections = [];

        for (const actor of [...this._effects.keys()])
            this._detachEffect(actor);
        this._effects.clear();

        for (const actor of [...this._skippedSubmenus]) {
            try {
                actor.remove_style_class_name(BMS_SKIP_CLASS);
            } catch (_e) {
                // Already destroyed
            }
        }
        this._skippedSubmenus.clear();
        this._watchedActors.clear();
    }
}
