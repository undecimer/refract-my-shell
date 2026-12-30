import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
    computeDhruvaBorderRadius,
    computeProportionalDockRadius,
    quantizeIconSize,
} from './dockGeometry.js';

const GRAB_PADDING_PX = 8;
const POLL_INTERVAL_MS = 30;
const UPDATE_THROTTLE_MS = 65;
const SETTLE_SYNC_DELAY_MS = 120;

const HOVER_CLASS = 'rms-separator-hover';
const DRAG_CLASS = 'rms-separator-dragging';

const DOCK_BACKENDS = [
    {
        id: 'dhruva',
        containerName: 'DhruvaContainer',
        boxName: 'Dhruva',
        boxClass: 'plank-like-dock',
        separatorClass: 'dock-separator',
        uuid: 'dhruva@narkagni',
        schemaId: 'org.gnome.shell.extensions.dhruva',
        sizeKey: 'icon-size',
        positionKey: 'dock-position',
        radiusKey: 'border-radius',
        minSize: 20,
        maxSize: 96,
        step: 2,
    },
    {
        id: 'dash-to-dock',
        containerName: 'dashtodockContainer',
        boxName: 'dash',
        boxClass: 'dash',
        separatorClass: 'dash-separator',
        uuid: 'dash-to-dock@micxgx.gmail.com',
        schemaId: 'org.gnome.shell.extensions.dash-to-dock',
        sizeKey: 'dash-max-icon-size',
        positionKey: 'dock-position',
        radiusKey: null,
        minSize: 16,
        maxSize: 64,
        step: 2,
    },
];

export { computeProportionalDockRadius, quantizeIconSize };

function hasClass(actor, name) {
    return typeof actor?.has_style_class_name === 'function' && actor.has_style_class_name(name);
}

function getExtensionSchema(uuid, schemaId) {
    const dirs = [
        GLib.build_filenamev([GLib.get_home_dir(), '.local', 'share', 'gnome-shell', 'extensions', uuid, 'schemas']),
        GLib.build_filenamev(['/usr', 'share', 'gnome-shell', 'extensions', uuid, 'schemas']),
    ];
    for (const schemaDir of dirs) {
        if (GLib.file_test(GLib.build_filenamev([schemaDir, 'gschemas.compiled']), GLib.FileTest.EXISTS)) {
            const source = Gio.SettingsSchemaSource.new_from_directory(
                schemaDir,
                Gio.SettingsSchemaSource.get_default(),
                false
            );
            const schema = source.lookup(schemaId, true);
            if (schema)
                return Gio.Settings.new_full(schema, null, null);
        }
    }
    return null;
}

function findDockBox(container, backend) {
    if (!container || typeof container.get_children !== 'function')
        return null;

    if (container.get_name?.() === backend.boxName || hasClass(container, backend.boxClass))
        return container;

    for (const child of container.get_children()) {
        const found = findDockBox(child, backend);
        if (found)
            return found;
    }
    return null;
}

function collectSeparators(root, separatorClass, out = []) {
    if (!root)
        return out;
    if (hasClass(root, separatorClass))
        out.push(root);
    const children = typeof root.get_children === 'function' ? root.get_children() : [];
    for (const child of children)
        collectSeparators(child, separatorClass, out);
    return out;
}

function getDockPosition(dockSettings, backend) {
    try {
        const raw = dockSettings.get_string(backend.positionKey);
        return (raw || 'BOTTOM').toUpperCase();
    } catch (_e) {
        return 'BOTTOM';
    }
}

export class DockResizer {
    constructor(settings) {
        this._settings = settings;
        this._ifaceSettings = new Gio.Settings({ schema_id: 'org.gnome.desktop.interface' });
        this._uiGroupSignals = [];
        this._attachedBoxes = new Map(); // boxActor -> { container, backend, dockSettings, signalIds, bgActor, bgStyleSignalId, origCursorType }
        this._hoveredSep = null;
        this._hoveredBox = null;
        this._drag = null;
        this._settleTimerId = 0;
        this._syncingHairline = false;
        this._clampingHoverBg = false;

        this._connectUiGroup();
        this.refresh();
    }

    _connectUiGroup() {
        const uiGroup = Main.layoutManager?.uiGroup;
        if (!uiGroup)
            return;

        const onChange = () => this.refresh();
        this._uiGroupSignals.push(
            { actor: uiGroup, id: uiGroup.connect('child-added', onChange) },
            { actor: uiGroup, id: uiGroup.connect('child-removed', onChange) }
        );
    }

    _setCursor(actor, isVerticalDock, active, origCursorType = Clutter.CursorType.DEFAULT) {
        if (!actor || actor === global.stage)
            return;

        try {
            if (typeof actor.set_cursor_type === 'function') {
                if (!active) {
                    actor.set_cursor_type(origCursorType ?? Clutter.CursorType.DEFAULT);
                } else {
                    actor.set_cursor_type(
                        isVerticalDock ? Clutter.CursorType.EW_RESIZE : Clutter.CursorType.NS_RESIZE
                    );
                }
                return;
            }
        } catch (_e) {
            // Fall through to legacy Meta.Display cursor API
        }

        try {
            if (global.display && typeof global.display.set_cursor === 'function' && Meta.Cursor) {
                if (!active) {
                    global.display.set_cursor(Meta.Cursor.DEFAULT);
                } else {
                    global.display.set_cursor(
                        isVerticalDock ? Meta.Cursor.EAST_RESIZE : Meta.Cursor.NORTH_RESIZE
                    );
                }
            }
        } catch (_e) {
            // Ignore cursor API unavailability
        }
    }

    _findSeparatorAt(boxActor, backend, stageX, stageY, isVerticalDock) {
        const separators = collectSeparators(boxActor, backend.separatorClass);
        for (const sep of separators) {
            if (!sep.visible || !sep.mapped)
                continue;
            const [sx, sy] = sep.get_transformed_position();
            const [sw, sh] = sep.get_transformed_size();
            if (sw <= 0 || sh <= 0)
                continue;

            const padX = isVerticalDock ? 2 : GRAB_PADDING_PX;
            const padY = isVerticalDock ? GRAB_PADDING_PX : 2;
            if (stageX >= sx - padX && stageX <= sx + sw + padX &&
                stageY >= sy - padY && stageY <= sy + sh + padY) {
                return sep;
            }
        }
        return null;
    }

    _clearHover(restoreCursor = true) {
        if (this._hoveredSep) {
            try {
                this._hoveredSep.remove_style_class_name(HOVER_CLASS);
            } catch (_e) {
                // Actor may be destroyed
            }
            this._hoveredSep = null;
        }
        if (this._hoveredBox && restoreCursor && !this._drag) {
            const entry = this._attachedBoxes.get(this._hoveredBox);
            this._setCursor(this._hoveredBox, false, false, entry?.origCursorType);
        }
        this._hoveredBox = null;
    }

    _setHover(boxActor, sep, isVerticalDock) {
        if (this._hoveredSep === sep && this._hoveredBox === boxActor)
            return;
        this._clearHover(false);
        this._hoveredSep = sep;
        this._hoveredBox = boxActor;
        try {
            sep.add_style_class_name(HOVER_CLASS);
        } catch (_e) {
            // Ignore destroyed separator
        }
        this._setCursor(boxActor, isVerticalDock, true);
    }

    _freezeDhruvaMagnification(container, boxActor) {
        if (!container)
            return;

        // Only suppress hover-zoom; never set _isDragging because Dhruva's renderDock()
        // skips all live icon-size updates while _isDragging is true.
        container._suppressZoom = true;
        container._isZoomActive = false;
        container._magNeedsFrames = false;
        container._magMotionPending = false;

        try {
            if (container._magTooltip && container._magTooltip.visible)
                container._magTooltip.hide();
        } catch (_e) {
            // Tooltip may already be gone
        }

        if (boxActor && typeof boxActor.get_children === 'function') {
            for (const child of boxActor.get_children()) {
                try {
                    child.remove_all_transitions?.();
                    child.scale_x = 1.0;
                    child.scale_y = 1.0;
                    child.translation_x = 0;
                    child.translation_y = 0;
                    child.rotation_angle_x = 0;
                    child.rotation_angle_y = 0;
                    child.rotation_angle_z = 0;
                } catch (_e) {
                    // Ignore destroyed child
                }
            }
        }

        const bg = container.bgActor;
        if (bg) {
            try {
                bg.remove_all_transitions?.();
                bg.scale_x = 1.0;
                bg.scale_y = 1.0;
                bg.translation_x = 0;
                bg.translation_y = 0;
                if (Number.isFinite(bg._baseX) && Number.isFinite(bg._baseY))
                    bg.set_position(bg._baseX, bg._baseY);
                if (Number.isFinite(bg._baseW) && Number.isFinite(bg._baseH) && bg._baseW > 0 && bg._baseH > 0)
                    bg.set_size(bg._baseW, bg._baseH);
            } catch (_e) {
                // Ignore destroyed bgActor
            }
        }
    }

    _clearSettleTimer() {
        if (this._settleTimerId) {
            GLib.Source.remove(this._settleTimerId);
            this._settleTimerId = 0;
        }
    }

    _computeEffectiveMaxSize(container, boxActor, dockSettings, backend, isVerticalDock) {
        if (backend.id !== 'dhruva')
            return backend.maxSize;

        try {
            const monitor = Main.layoutManager?.findMonitorForActor?.(container)
                ?? Main.layoutManager?.primaryMonitor;
            if (!monitor)
                return backend.maxSize;

            const availableSpace = isVerticalDock ? monitor.height : monitor.width;
            const children = typeof boxActor?.get_children === 'function' ? boxActor.get_children() : [];
            let itemCount = 0;
            for (const child of children) {
                if (child?.visible && !hasClass(child, backend.separatorClass))
                    itemCount++;
            }
            itemCount = Math.max(1, itemCount);

            let spacing = 6;
            try {
                spacing = dockSettings.get_int('icon-spacing');
            } catch (_e) {
                spacing = 6;
            }

            const rawMax = Math.floor((availableSpace - 64) / itemCount - spacing);
            const snapped = Math.round(rawMax / backend.step) * backend.step;
            return Math.max(36, Math.min(backend.maxSize, snapped));
        } catch (_e) {
            return backend.maxSize;
        }
    }

    _startDrag(boxActor, container, backend, dockSettings, sep, origCursorType) {
        if (this._drag)
            this._endDrag(false);
        this._clearSettleTimer();

        const [startX, startY] = global.get_pointer();
        const position = getDockPosition(dockSettings, backend);
        const isVerticalDock = position === 'LEFT' || position === 'RIGHT';
        const effectiveMaxSize = this._computeEffectiveMaxSize(
            container, boxActor, dockSettings, backend, isVerticalDock
        );

        let startSize = 48;
        let startRadius = null;
        try {
            startSize = Math.min(dockSettings.get_int(backend.sizeKey), effectiveMaxSize);
            if (backend.radiusKey)
                startRadius = dockSettings.get_int(backend.radiusKey);
        } catch (_e) {
            return Clutter.EVENT_PROPAGATE;
        }

        if (backend.id === 'dhruva')
            this._freezeDhruvaMagnification(container, boxActor);

        try {
            sep.add_style_class_name(DRAG_CLASS);
        } catch (_e) {
            // Ignore destroyed actor
        }

        this._setCursor(boxActor, isVerticalDock, true, origCursorType);

        // Lightweight non-grabbing listener: only intercepts Escape; lets all other events flow normally.
        const stageSignalId = global.stage.connect('captured-event', (_stage, ev) => {
            const type = ev.type();
            if (type === Clutter.EventType.KEY_PRESS && ev.get_key_symbol() === Clutter.KEY_Escape) {
                this._endDrag(true);
                return Clutter.EVENT_STOP;
            }
            if (type === Clutter.EventType.BUTTON_RELEASE || type === Clutter.EventType.TOUCH_END) {
                this._endDrag(false);
                return Clutter.EVENT_PROPAGATE;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        const pollId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, POLL_INTERVAL_MS, () => {
            return this._onDragTick();
        });

        this._drag = {
            boxActor,
            container,
            backend,
            dockSettings,
            sep,
            origCursorType,
            position,
            isVerticalDock,
            effectiveMaxSize,
            startX,
            startY,
            startSize,
            startRadius,
            pendingSize: startSize,
            lastAppliedSize: startSize,
            lastUpdateUs: 0,
            stageSignalId,
            pollId,
        };

        return Clutter.EVENT_STOP;
    }

    _onDragTick() {
        const drag = this._drag;
        if (!drag)
            return GLib.SOURCE_REMOVE;

        const [px, py, mods] = global.get_pointer();
        if ((mods & Clutter.ModifierType.BUTTON1_MASK) === 0) {
            this._endDrag(false);
            return GLib.SOURCE_REMOVE;
        }

        let delta = 0;
        if (drag.position === 'BOTTOM')
            delta = drag.startY - py;
        else if (drag.position === 'TOP')
            delta = py - drag.startY;
        else if (drag.position === 'LEFT')
            delta = px - drag.startX;
        else if (drag.position === 'RIGHT')
            delta = drag.startX - px;

        const nextSize = quantizeIconSize(
            drag.startSize,
            delta,
            drag.backend.minSize,
            drag.effectiveMaxSize,
            drag.backend.step
        );
        drag.pendingSize = nextSize;

        const nowUs = GLib.get_monotonic_time();
        if (nextSize !== drag.lastAppliedSize &&
            (nowUs - drag.lastUpdateUs) >= UPDATE_THROTTLE_MS * 1000) {
            this._applyDockSize(drag.dockSettings, drag.backend, nextSize, null);
            drag.lastAppliedSize = nextSize;
            drag.lastUpdateUs = nowUs;
        }

        return GLib.SOURCE_CONTINUE;
    }

    _applyDockSize(dockSettings, backend, size, explicitRadius) {
        try {
            dockSettings.set_int(backend.sizeKey, size);
            if (backend.radiusKey) {
                if (explicitRadius !== null && explicitRadius !== undefined) {
                    dockSettings.set_int(backend.radiusKey, explicitRadius);
                } else if (this._settings.get_boolean('dock-proportional-radius')) {
                    if (backend.id === 'dhruva')
                        dockSettings.set_int(backend.radiusKey, computeDhruvaBorderRadius(size));
                    else
                        dockSettings.set_int(backend.radiusKey, computeProportionalDockRadius(size));
                }
            }
        } catch (_e) {
            // Extension schema may be unavailable during disable/uninstall
        }
    }

    _endDrag(restore) {
        const drag = this._drag;
        if (!drag)
            return;
        this._drag = null;

        if (drag.pollId) {
            GLib.Source.remove(drag.pollId);
            drag.pollId = 0;
        }

        try {
            global.stage.disconnect(drag.stageSignalId);
        } catch (_e) {
            // Already disconnected
        }

        const sizeChanged = restore || drag.pendingSize !== drag.lastAppliedSize || drag.pendingSize !== drag.startSize;
        if (restore) {
            this._applyDockSize(drag.dockSettings, drag.backend, drag.startSize, drag.startRadius);
        } else {
            if (drag.pendingSize !== drag.lastAppliedSize)
                this._applyDockSize(drag.dockSettings, drag.backend, drag.pendingSize, null);
            try {
                Gio.Settings.sync();
            } catch (_e) {
                // Ignore sync errors
            }
        }

        if (drag.backend.id === 'dhruva' && drag.container) {
            drag.container._suppressZoom = false;
            const container = drag.container;
            if (sizeChanged) {
                try {
                    container._dockUI?.queueRender?.('full', true);
                } catch (_e) {
                    // Container may have been destroyed
                }
            }
            this._clearSettleTimer();
            this._settleTimerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SETTLE_SYNC_DELAY_MS, () => {
                this._settleTimerId = 0;
                try {
                    container._dockUI?.dockBlur?.syncGeometry?.();
                } catch (_e) {
                    // Container may have been destroyed
                }
                return GLib.SOURCE_REMOVE;
            });
        }

        try {
            drag.sep.remove_style_class_name(DRAG_CLASS);
            drag.sep.remove_style_class_name(HOVER_CLASS);
        } catch (_e) {
            // Actor may be destroyed
        }

        this._setCursor(drag.boxActor, drag.isVerticalDock, false, drag.origCursorType);
        this._clearHover(true);
    }

    _syncDhruvaHairline(container) {
        if (this._syncingHairline || !container)
            return;
        const bg = container.bgActor;
        if (!bg || !this._settings.get_boolean('style-dhruva'))
            return;
        if (!hasClass(bg, 'dhruva-blur-active') || hasClass(bg, 'dark-dash') || hasClass(bg, 'light-dash'))
            return;

        const style = typeof bg.get_style === 'function' ? (bg.get_style() || '') : (bg.style || '');
        const isLight = (this._ifaceSettings?.get_string('color-scheme') ?? 'prefer-dark') !== 'prefer-dark';
        const rgb = isLight ? '0, 0, 0' : '255, 255, 255';
        const borderOpacity = Math.max(0, Math.min(0.25, this._settings.get_double('panel-border-opacity'))).toFixed(3);
        const desiredBorder = `border: 1px solid rgba(${rgb}, ${borderOpacity}) !important;`;

        let nextStyle = style;
        const borderRe = /border:\s*1px solid rgba\((?:255,\s*255,\s*255|0,\s*0,\s*0),\s*[\d.]+\)\s*!important;/;
        if (style.includes('border: none !important;'))
            nextStyle = style.replace('border: none !important;', desiredBorder);
        else if (style.includes('border: none;'))
            nextStyle = style.replace('border: none;', desiredBorder);
        else if (borderRe.test(style))
            nextStyle = style.replace(borderRe, desiredBorder);
        else
            return;

        if (nextStyle === style)
            return;

        this._syncingHairline = true;
        try {
            bg.set_style(nextStyle);
        } catch (_e) {
            // Actor may be mid-destroy
        } finally {
            this._syncingHairline = false;
        }
    }

    _clampDhruvaHoverBg(btn) {
        if (this._clampingHoverBg || !this._settings.get_boolean('style-dhruva'))
            return;
        const hoverBg = btn?._hoverBg;
        const wrapper = btn?._iconWrapper;
        if (!hoverBg || !wrapper)
            return;

        const w = wrapper.width || 0;
        const h = wrapper.height || 0;
        if (w <= 0 || h <= 0)
            return;

        btn._compactExpanded = w;
        btn._compactCollapsed = w;
        btn._tightCross = h;

        if (hoverBg.width === w && hoverBg.height === h)
            return;

        this._clampingHoverBg = true;
        try {
            if (hoverBg.width !== w)
                hoverBg.width = w;
            if (hoverBg.height !== h)
                hoverBg.height = h;
        } catch (_e) {
            // Actor may be mid-destroy
        } finally {
            this._clampingHoverBg = false;
        }
    }

    _stabilizeDhruvaButton(btn, trackedHoverBgs) {
        const hoverBg = btn?._hoverBg;
        if (!hoverBg || !trackedHoverBgs)
            return;
        if (trackedHoverBgs.has(hoverBg)) {
            this._clampDhruvaHoverBg(btn);
            return;
        }

        const ids = [];
        ids.push(hoverBg.connect('notify::width', () => this._clampDhruvaHoverBg(btn)));
        ids.push(hoverBg.connect('notify::height', () => this._clampDhruvaHoverBg(btn)));
        ids.push(hoverBg.connect('destroy', () => trackedHoverBgs.delete(hoverBg)));
        trackedHoverBgs.set(hoverBg, ids);
        this._clampDhruvaHoverBg(btn);
    }

    _stabilizeDhruvaButtons(boxActor, trackedHoverBgs) {
        if (!boxActor || !trackedHoverBgs || typeof boxActor.get_children !== 'function')
            return;
        for (const child of boxActor.get_children())
            this._stabilizeDhruvaButton(child, trackedHoverBgs);
    }

    _attachBox(boxActor, container, backend) {
        if (this._attachedBoxes.has(boxActor))
            return;

        const dockSettings = getExtensionSchema(backend.uuid, backend.schemaId);
        if (!dockSettings)
            return;

        const origCursorType = typeof boxActor.get_cursor_type === 'function'
            ? boxActor.get_cursor_type()
            : Clutter.CursorType.DEFAULT;

        const signalIds = [];
        let bgActor = null;
        let bgStyleSignalId = 0;
        let trackedHoverBgs = null;

        if (backend.id === 'dhruva') {
            trackedHoverBgs = new Map();
            signalIds.push(boxActor.connect('child-added', (_actor, child) => {
                this._stabilizeDhruvaButton(child, trackedHoverBgs);
            }));
            this._stabilizeDhruvaButtons(boxActor, trackedHoverBgs);

            if (container?.bgActor) {
                bgActor = container.bgActor;
                bgStyleSignalId = bgActor.connect('notify::style', () => {
                    this._syncDhruvaHairline(container);
                });
                this._syncDhruvaHairline(container);
            }
        }

        signalIds.push(boxActor.connect('motion-event', (_actor, event) => {
            if (this._drag)
                return Clutter.EVENT_PROPAGATE;
            if (!this._settings.get_boolean('dock-separator-resize')) {
                this._clearHover(true);
                return Clutter.EVENT_PROPAGATE;
            }
            const [stageX, stageY] = event.get_coords();
            const position = getDockPosition(dockSettings, backend);
            const isVerticalDock = position === 'LEFT' || position === 'RIGHT';
            const sep = this._findSeparatorAt(boxActor, backend, stageX, stageY, isVerticalDock);
            if (sep)
                this._setHover(boxActor, sep, isVerticalDock);
            else if (this._hoveredBox === boxActor)
                this._clearHover(true);
            return Clutter.EVENT_PROPAGATE;
        }));

        signalIds.push(boxActor.connect('leave-event', () => {
            if (!this._drag && this._hoveredBox === boxActor)
                this._clearHover(true);
            return Clutter.EVENT_PROPAGATE;
        }));

        signalIds.push(boxActor.connect('button-press-event', (_actor, event) => {
            if (!this._settings.get_boolean('dock-separator-resize'))
                return Clutter.EVENT_PROPAGATE;
            if (event.get_button() !== Clutter.BUTTON_PRIMARY)
                return Clutter.EVENT_PROPAGATE;
            const [stageX, stageY] = event.get_coords();
            const position = getDockPosition(dockSettings, backend);
            const isVerticalDock = position === 'LEFT' || position === 'RIGHT';
            const sep = this._findSeparatorAt(boxActor, backend, stageX, stageY, isVerticalDock);
            if (!sep)
                return Clutter.EVENT_PROPAGATE;
            return this._startDrag(boxActor, container, backend, dockSettings, sep, origCursorType);
        }));

        signalIds.push(boxActor.connect('destroy', () => {
            if (this._drag && this._drag.boxActor === boxActor)
                this._endDrag(false);
            if (this._hoveredBox === boxActor)
                this._clearHover(false);
            this._attachedBoxes.delete(boxActor);
        }));

        this._attachedBoxes.set(boxActor, {
            container,
            backend,
            dockSettings,
            signalIds,
            bgActor,
            bgStyleSignalId,
            origCursorType,
            trackedHoverBgs,
        });
    }

    _detachBox(boxActor) {
        const entry = this._attachedBoxes.get(boxActor);
        if (!entry)
            return;
        if (this._drag && this._drag.boxActor === boxActor)
            this._endDrag(false);
        if (this._hoveredBox === boxActor)
            this._clearHover(true);

        if (entry.trackedHoverBgs) {
            for (const [hoverBg, ids] of entry.trackedHoverBgs.entries()) {
                for (const id of ids) {
                    try {
                        hoverBg.disconnect(id);
                    } catch (_e) {
                        // Already destroyed
                    }
                }
            }
            entry.trackedHoverBgs.clear();
        }

        if (entry.bgActor && entry.bgStyleSignalId) {
            try {
                entry.bgActor.disconnect(entry.bgStyleSignalId);
            } catch (_e) {
                // Already destroyed
            }
        }

        for (const id of entry.signalIds) {
            try {
                boxActor.disconnect(id);
            } catch (_e) {
                // Already destroyed
            }
        }
        this._setCursor(boxActor, false, false, entry.origCursorType);
        this._attachedBoxes.delete(boxActor);
    }

    refresh() {
        const enabled = this._settings.get_boolean('dock-separator-resize');
        if (!enabled) {
            if (this._drag)
                this._endDrag(false);
            this._clearHover(true);
            for (const boxActor of [...this._attachedBoxes.keys()])
                this._detachBox(boxActor);
            return;
        }

        const uiGroup = Main.layoutManager?.uiGroup;
        if (!uiGroup)
            return;

        const seen = new Set();
        for (const child of uiGroup.get_children()) {
            const name = child.get_name?.() || '';
            for (const backend of DOCK_BACKENDS) {
                if (name !== backend.containerName && !hasClass(child, backend.containerName))
                    continue;
                const boxActor = findDockBox(child, backend);
                if (boxActor) {
                    seen.add(boxActor);
                    this._attachBox(boxActor, child, backend);
                }
            }
        }

        for (const [boxActor, entry] of [...this._attachedBoxes.entries()]) {
            if (!seen.has(boxActor))
                this._detachBox(boxActor);
            else if (entry.backend.id === 'dhruva') {
                this._syncDhruvaHairline(entry.container);
                this._stabilizeDhruvaButtons(boxActor, entry.trackedHoverBgs);
            }
        }
    }

    destroy() {
        this._clearSettleTimer();
        if (this._drag)
            this._endDrag(false);
        this._clearHover(true);

        for (const boxActor of [...this._attachedBoxes.keys()])
            this._detachBox(boxActor);
        this._attachedBoxes.clear();

        for (const { actor, id } of this._uiGroupSignals) {
            try {
                actor.disconnect(id);
            } catch (_e) {
                // Already destroyed
            }
        }
        this._uiGroupSignals = [];
        this._ifaceSettings = null;
    }
}
