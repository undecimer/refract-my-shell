import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import { GlassRefractionEffect } from './glassEffect.js';
import { computePanelButtonRadius } from './styleGenerator.js';

const EFFECT_NAME = 'rms-glass-refraction';
const BMS_SKIP_CLASS = 'bms-popup-blur-skip';
const BMS_OPT_IN_CLASS = 'bms-popup-blur-target';
const BMS_UUID = 'blur-my-shell@aunetx';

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
        this._actorSignals = new Map(); // actor -> { ids: Set<number>, cleanupId: number }
        this._pendingSyncs = new Map(); // key -> GLib source id
        this._effects = new Map(); // actor -> effect
        this._watchedActors = new Set();
        this._skippedSubmenus = new Set();
        this._dhruvaPopups = new Map(); // panel -> { bgDrawingArea, styleId, destroyId }
        this._astraIcons = new Map(); // icon -> { styleId, destroyId }
        this._adaptingAstraStyle = false;
        this._normalizingPopupStyle = false;
        this._effectiveTier = 'quality';
        this._isLight = false;

        const onScaleOrMonitorChange = () => {
            for (const effect of this._effects.values())
                effect.releaseTargets();
            this.refresh();
        };
        this._connect(Main.layoutManager, 'monitors-changed', onScaleOrMonitorChange);
        this._connect(
            St.ThemeContext.get_for_stage(global.stage),
            'notify::scale-factor',
            onScaleOrMonitorChange
        );
    }

    _getRefractionFlags() {
        const profile = this._effectiveTier || 'quality';
        const enabled = this._settings.get_boolean('refraction-enabled') && profile !== 'eco';
        return {
            profile,
            refrEnabled: enabled,
            refrNotifs: enabled && this._settings.get_boolean('refract-notifications'),
            refrPanel: enabled && profile === 'quality' && this._settings.get_boolean('refract-panel-active'),
            refrToggles: enabled && profile === 'quality' && this._settings.get_boolean('refract-active-toggles'),
        };
    }

    _hasDestroySignal(actor) {
        return Boolean(actor instanceof GObject.Object
            && actor.constructor?.$gtype
            && GObject.signal_lookup('destroy', actor.constructor.$gtype) !== 0);
    }

    _ensureActorEntry(actor) {
        let entry = this._actorSignals.get(actor);
        if (entry)
            return entry;
        entry = { ids: new Set(), cleanupId: 0 };
        if (this._hasDestroySignal(actor)) {
            entry.cleanupId = actor.connect('destroy', () => {
                this._onActorDestroyed(actor);
            });
        }
        this._actorSignals.set(actor, entry);
        return entry;
    }

    _onActorDestroyed(actor) {
        this._actorSignals.delete(actor);
        this._effects.delete(actor);
        this._watchedActors.delete(actor);
        this._skippedSubmenus.delete(actor);
        this._dhruvaPopups.delete(actor);
        this._astraIcons.delete(actor);
    }

    _scheduleSync(key, fn) {
        if (this._pendingSyncs.has(key))
            return;
        const id = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._pendingSyncs.delete(key);
            fn();
            return GLib.SOURCE_REMOVE;
        });
        this._pendingSyncs.set(key, id);
    }

    _cancelPendingSyncs() {
        for (const id of this._pendingSyncs.values()) {
            try {
                GLib.Source.remove(id);
            } catch (_e) {
                // Already removed
            }
        }
        this._pendingSyncs.clear();
    }

    _connect(actor, signal, callback) {
        if (!actor || typeof actor.connect !== 'function')
            return 0;
        const entry = this._ensureActorEntry(actor);
        const id = actor.connect(signal, callback);
        entry.ids.add(id);
        return id;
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
        this._ensureActorEntry(actor);
        const effect = new GlassRefractionEffect(params);
        actor.add_effect_with_name(EFFECT_NAME, effect);
        this._effects.set(actor, effect);
    }

    _detachEffect(actor) {
        const effect = this._effects.get(actor);
        if (!effect)
            return;
        try {
            effect.releaseTargets?.();
        } catch (_e) {
            // Non-fatal
        }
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

    refresh(effectiveTier = this._effectiveTier, isLight = this._isLight) {
        if (effectiveTier)
            this._effectiveTier = effectiveTier;
        this._isLight = Boolean(isLight);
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

        // 4. Dhruva preview, context & folder popups (opt into Blur my Shell Liquid Glass)
        const uiGroup = Main.layoutManager?.uiGroup;
        if (uiGroup) {
            if (!this._watchedActors.has(uiGroup)) {
                this._watchedActors.add(uiGroup);
                this._connect(uiGroup, 'child-added', (_parent, child) => {
                    if (hasClass(child, 'context-menu-overlay'))
                        this._syncDhruvaPopups();
                });
            }
            this._syncDhruvaPopups();
        }

        // 5. Astra Monitor idle white activity arrows (adapt cleanly in Light Mode)
        this._syncAstraPopups();

        // Update params on any currently attached effects
        if (refrEnabled) {
            const params = this._getEffectParams();
            for (const effect of this._effects.values())
                effect.updateParams(params);
        }
    }

    _isBmsPopupActive() {
        if (this._effectiveTier === 'eco')
            return false;
        if (!this._settings.get_boolean('style-dhruva'))
            return false;
        try {
            const bms = Main.extensionManager?.lookup?.(BMS_UUID);
            return Boolean(bms && bms.state === 1 /* ENABLED */);
        } catch (_e) {
            return false;
        }
    }

    _normalizeDhruvaPopupStyle(panel) {
        if (this._normalizingPopupStyle || !panel)
            return;
        const style = typeof panel.get_style === 'function' ? (panel.get_style() || '') : (panel.style || '');
        const desired = 'background-color: transparent; border: none; box-shadow: none; padding: 12px; border-radius: 18px;';
        if (style === desired)
            return;
        this._normalizingPopupStyle = true;
        try {
            panel.set_style(desired);
        } catch (_e) {
            // Panel may be mid-destroy
        } finally {
            this._normalizingPopupStyle = false;
        }
    }

    _adaptDhruvaPopupColors(panel, isLight) {
        if (!panel)
            return;
        const whiteRe = /color:\s*(#fff(?:fff)?|white|rgba\(\s*255\s*,\s*255\s*,\s*255(?:\s*,\s*([0-9.]+))?\s*\))/i;
        walkActors(panel, actor => {
            if (typeof actor?._color === 'string' && typeof actor.queue_repaint === 'function') {
                if (actor._rmsOrigColor === undefined)
                    actor._rmsOrigColor = actor._color;
                if (/^(#fff(?:fff)?|white|rgba\(\s*255\s*,\s*255\s*,\s*255)/i.test(actor._rmsOrigColor.trim())) {
                    const next = isLight ? 'rgba(24,24,28,0.90)' : actor._rmsOrigColor;
                    if (actor._color !== next) {
                        actor._color = next;
                        actor.queue_repaint();
                    }
                }
            }
            if (actor !== panel && typeof actor?.get_style === 'function' && typeof actor?.set_style === 'function') {
                const s = actor.get_style() || '';
                if (actor._rmsOrigInlineStyle === undefined) {
                    if (whiteRe.test(s) && !/background-color:\s*rgba\(\s*46/i.test(s))
                        actor._rmsOrigInlineStyle = s;
                }
                if (actor._rmsOrigInlineStyle !== undefined) {
                    const next = isLight
                        ? actor._rmsOrigInlineStyle.replace(
                            /color:\s*(#fff(?:fff)?|white|rgba\(\s*255\s*,\s*255\s*,\s*255(?:\s*,\s*([0-9.]+))?\s*\))/gi,
                            (_m, _c, a) => `color: rgba(24, 24, 28, ${a ?? '0.92'})`
                        )
                        : actor._rmsOrigInlineStyle;
                    if (s !== next)
                        actor.set_style(next);
                }
            }
        });
    }

    _restoreDhruvaPopupColors(panel) {
        if (!panel)
            return;
        walkActors(panel, actor => {
            if (actor?._rmsOrigColor !== undefined) {
                try {
                    actor._color = actor._rmsOrigColor;
                    delete actor._rmsOrigColor;
                    actor.queue_repaint?.();
                } catch (_e) {
                    // Already destroyed
                }
            }
            if (actor?._rmsOrigInlineStyle !== undefined) {
                try {
                    actor.set_style(actor._rmsOrigInlineStyle);
                    delete actor._rmsOrigInlineStyle;
                } catch (_e) {
                    // Already destroyed
                }
            }
        });
    }

    _releaseDhruvaPopup(panel) {
        const entry = this._dhruvaPopups.get(panel);
        if (!entry)
            return;
        this._dhruvaPopups.delete(panel);
        this._restoreDhruvaPopupColors(panel);
        if (entry.styleId) {
            try {
                panel.disconnect(entry.styleId);
            } catch (_e) {
                // Already destroyed
            }
        }
        if (entry.destroyId) {
            try {
                panel.disconnect(entry.destroyId);
            } catch (_e) {
                // Already destroyed
            }
        }
        if (entry.childAddedId) {
            try {
                panel.disconnect(entry.childAddedId);
            } catch (_e) {
                // Already destroyed
            }
        }
        try {
            panel.remove_style_class_name(BMS_OPT_IN_CLASS);
        } catch (_e) {
            // Already destroyed
        }
        if (entry.bgDrawingArea) {
            try {
                entry.bgDrawingArea.opacity = 255;
            } catch (_e) {
                // Already destroyed
            }
        }
    }

    _syncDhruvaPopups() {
        const uiGroup = Main.layoutManager?.uiGroup;
        if (!uiGroup)
            return;

        if (!this._isBmsPopupActive()) {
            for (const panel of [...this._dhruvaPopups.keys()])
                this._releaseDhruvaPopup(panel);
            return;
        }

        for (const child of uiGroup.get_children()) {
            if (!hasClass(child, 'context-menu-overlay'))
                continue;

            const containers = typeof child.get_children === 'function' ? child.get_children() : [];
            for (const menuContainer of containers) {
                const parts = typeof menuContainer.get_children === 'function' ? menuContainer.get_children() : [];
                let panel = null;
                let bgDrawingArea = null;
                for (const part of parts) {
                    if (hasClass(part, 'context-menu-panel'))
                        panel = part;
                    else if (part instanceof St.DrawingArea)
                        bgDrawingArea = part;
                }
                if (!panel)
                    continue;

                if (!hasClass(panel, BMS_OPT_IN_CLASS))
                    panel.add_style_class_name(BMS_OPT_IN_CLASS);
                if (bgDrawingArea)
                    bgDrawingArea.opacity = 0;
                this._normalizeDhruvaPopupStyle(panel);
                this._adaptDhruvaPopupColors(panel, this._isLight);

                if (!this._dhruvaPopups.has(panel)) {
                    const styleId = panel.connect('notify::style', () => {
                        if (this._isBmsPopupActive())
                            this._normalizeDhruvaPopupStyle(panel);
                    });
                    const childAddedId = panel.connect('child-added', () => {
                        this._adaptDhruvaPopupColors(panel, this._isLight);
                    });
                    const destroyId = panel.connect('destroy', () => {
                        this._dhruvaPopups.delete(panel);
                    });
                    this._dhruvaPopups.set(panel, { bgDrawingArea, styleId, childAddedId, destroyId });
                }
            }
        }
    }

    _adaptAstraIconStyle(icon, isLight) {
        if (this._adaptingAstraStyle || !icon || typeof icon.get_style !== 'function' || typeof icon.set_style !== 'function')
            return;
        const style = icon.get_style() || '';
        const idleWhiteRe = /color:\s*rgba\(\s*255\s*,\s*255\s*,\s*255\s*,\s*([0-9.]+)\s*\)/i;
        const adaptedStyle = 'color:rgba(24,24,32,0.52);';
        this._adaptingAstraStyle = true;
        try {
            if (isLight) {
                if (idleWhiteRe.test(style)) {
                    icon._rmsAstraIdleWhite = style;
                    icon.set_style(adaptedStyle);
                }
            } else if (style === adaptedStyle && icon._rmsAstraIdleWhite !== undefined) {
                icon.set_style(icon._rmsAstraIdleWhite);
                delete icon._rmsAstraIdleWhite;
            }
        } catch (_e) {
            // Icon may be mid-destroy
        } finally {
            this._adaptingAstraStyle = false;
        }
    }

    _releaseAstraPopups() {
        for (const [icon, entry] of this._astraIcons.entries()) {
            this._adaptAstraIconStyle(icon, false);
            if (entry.styleId) {
                try {
                    icon.disconnect(entry.styleId);
                } catch (_e) {
                    // Already destroyed
                }
            }
            if (entry.destroyId) {
                try {
                    icon.disconnect(entry.destroyId);
                } catch (_e) {
                    // Already destroyed
                }
            }
        }
        this._astraIcons.clear();
    }

    _syncAstraBox(box) {
        if (!box)
            return;
        walkActors(box, actor => {
            if (!(actor instanceof St.Icon))
                return;
            if (!this._astraIcons.has(actor)) {
                const styleId = actor.connect('notify::style', () => {
                    this._adaptAstraIconStyle(actor, this._isLight);
                });
                const destroyId = actor.connect('destroy', () => {
                    this._astraIcons.delete(actor);
                });
                this._astraIcons.set(actor, { styleId, destroyId });
            }
            this._adaptAstraIconStyle(actor, this._isLight);
        });
    }

    _syncAstraPopups() {
        if (!this._settings.get_boolean('style-astra-monitor')) {
            this._releaseAstraPopups();
            return;
        }
        const statusArea = Main.panel?.statusArea;
        if (!statusArea)
            return;

        for (const [key, indicator] of Object.entries(statusArea)) {
            const box = indicator?.menu?.box;
            if (!box)
                continue;
            let isAstra = /astra/i.test(key);
            if (!isAstra) {
                walkActors(box, actor => {
                    if (!isAstra && hasClass(actor, 'astra-monitor-menu-grid'))
                        isAstra = true;
                });
            }
            if (!isAstra)
                continue;

            this._watchContainer(box, () => this._syncAstraBox(box), box);
            this._syncAstraBox(box);
        }
    }

    _watchContainer(container, onChange, syncKey = container) {
        if (this._watchedActors.has(container))
            return;
        this._watchedActors.add(container);
        this._connect(container, 'child-added', (_parent, child) => {
            if (child && !this._watchedActors.has(child))
                this._watchContainer(child, onChange, syncKey);
            this._scheduleSync(syncKey, onChange);
        });
    }

    _syncNotifications(root, enabled) {
        const radius = this._settings.get_int('notification-corner-radius');
        const applyNotificationEffect = (actor, liveEnabled) => {
            const isBanner = hasClass(actor, 'notification-banner');
            const isBuriedInStack = !isBanner
                && (hasPseudo(actor, 'second-in-stack') || hasPseudo(actor, 'lower-in-stack'));
            if (liveEnabled && !isBuriedInStack)
                this._attachEffect(actor, radius);
            else
                this._detachEffect(actor);
        };

        walkActors(root, actor => {
            const isMessage = hasClass(actor, 'message');
            const isBanner = hasClass(actor, 'notification-banner');
            if (!isMessage && !isBanner)
                return;

            if (isMessage && !this._watchedActors.has(actor)) {
                this._watchedActors.add(actor);
                const onStackChange = () => {
                    const { refrNotifs: live } = this._getRefractionFlags();
                    applyNotificationEffect(actor, live);
                };
                this._connect(actor, 'style-changed', onStackChange);
                this._connect(actor, 'notify::pseudo-class', onStackChange);
            }

            applyNotificationEffect(actor, enabled);
        });
    }

    _syncPanelButtons(enabled) {
        const panel = Main.panel;
        if (!panel)
            return;

        const updateBtn = btn => {
            const active = hasPseudo(btn, 'checked') || hasPseudo(btn, 'active');
            const panelBtnRadius = computePanelButtonRadius(this._settings.get_int('panel-corner-radius'));
            if (enabled && active)
                this._attachEffect(btn, panelBtnRadius);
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
                    const panelBtnRadius = computePanelButtonRadius(this._settings.get_int('panel-corner-radius'));
                    if (live && active)
                        this._attachEffect(actor, panelBtnRadius);
                    else
                        this._detachEffect(actor);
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
                // In GNOME Shell 51, QuickMenuToggle wraps an intermediate St.BoxLayout
                // around .quick-toggle, .quick-toggle-separator, and .quick-toggle-menu-button.
                let splitHost = null;
                let anc = actor.get_parent?.();
                for (let depth = 0; depth < 3 && anc; depth++) {
                    if (hasClass(anc, 'quick-toggle-has-menu')) {
                        splitHost = anc;
                        break;
                    }
                    anc = anc.get_parent?.();
                }
                const applyToggleEffect = enabled => {
                    if (splitHost) {
                        this._detachEffect(actor);
                        if (enabled && hasPseudo(actor, 'checked'))
                            this._attachEffect(splitHost, 999);
                        else
                            this._detachEffect(splitHost);
                    } else {
                        if (enabled && hasPseudo(actor, 'checked'))
                            this._attachEffect(actor, 999);
                        else
                            this._detachEffect(actor);
                    }
                };
                if (!this._watchedActors.has(actor)) {
                    this._watchedActors.add(actor);
                    this._connect(actor, 'style-changed', () => {
                        const { refrToggles: live } = this._getRefractionFlags();
                        applyToggleEffect(live);
                    });
                    if (splitHost) {
                        this._connect(actor, 'destroy', () => {
                            this._detachEffect(splitHost);
                        });
                    }
                }
                applyToggleEffect(refrToggles);
            }
        });
    }

    destroy() {
        this._cancelPendingSyncs();

        for (const [actor, entry] of this._actorSignals.entries()) {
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
        this._actorSignals.clear();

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

        for (const panel of [...this._dhruvaPopups.keys()])
            this._releaseDhruvaPopup(panel);
        this._dhruvaPopups.clear();

        this._releaseAstraPopups();

        this._watchedActors.clear();
    }
}
