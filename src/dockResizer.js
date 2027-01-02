import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
    computeDhruvaBorderRadius,
    computeProportionalDockRadius,
    quantizeIconSize,
} from './dockGeometry.js';

const GRAB_PADDING_PX = 8;
const WATCHDOG_INTERVAL_MS = 100;
const GSETTINGS_THROTTLE_MS = 16;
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
        step: 1,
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
        step: 1,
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

function replaceInlineStyleProp(style, prop, value) {
    const base = style || '';
    const re = new RegExp(`${prop}:\\s*[^;!]+(\\s*!important)?;`);
    if (re.test(base))
        return base.replace(re, (_m, imp) => `${prop}: ${value}${imp ?? ''};`);
    const sep = base.length > 0 && !base.endsWith(' ') ? ' ' : '';
    return `${base}${sep}${prop}: ${value};`;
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
        this._settleContainer = null;
        this._syncingHairline = false;
        this._clampingHoverBg = false;

        this._connectUiGroup();
        this.refresh();
    }

    _isDockContainerActor(actor) {
        if (!actor)
            return false;
        const name = actor.get_name?.() || '';
        for (const backend of DOCK_BACKENDS) {
            if (name === backend.containerName || hasClass(actor, backend.containerName))
                return true;
        }
        for (const entry of this._attachedBoxes.values()) {
            if (entry.container === actor)
                return true;
        }
        return false;
    }

    _connectUiGroup() {
        const uiGroup = Main.layoutManager?.uiGroup;
        if (!uiGroup)
            return;

        const onChange = (_parent, child) => {
            if (this._isDockContainerActor(child))
                this.refresh();
        };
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

    _freezeDhruvaMagnification(container, boxActor, lockLiveDrag = false) {
        if (!container)
            return;

        // Clear any pending magnifier press/zoom/reset state so Dhruva cannot
        // fire resetMagnification() or invoke click-on-release mid-resize.
        container._pressStartedOnDock = false;
        container._suppressZoom = true;
        container._isZoomActive = false;
        container._isResetting = false;
        container._magNeedsFrames = false;
        container._magMotionPending = false;
        container._fixedSlots = null;
        if (lockLiveDrag)
            container._isDragging = true;

        try {
            container._magTicker?.stop?.();
        } catch (_e) {
            // Ticker may already be stopped
        }

        if (container._magTimers) {
            for (const key of ['_leaveCheckId', '_tooltipWatchId', '_suppressTimerId', '_postClickTimerId']) {
                const id = container[key];
                if (!id)
                    continue;
                try {
                    container._magTimers.remove(id);
                } catch (_e) {
                    // Timer may already have fired
                }
                container[key] = 0;
            }
        }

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
                    child._gapOffset = 0;
                    child._gapTarget = 0;
                    child._wasDragged = false;
                    child._crispHiRes = false;

                    const appBox = child._appBox || (typeof child.get_child === 'function' ? child.get_child() : null);
                    if (appBox && typeof appBox.get_children === 'function') {
                        for (const c of appBox.get_children()) {
                            try {
                                c.remove_all_transitions?.();
                                c.rotation_angle_x = 0;
                                c.rotation_angle_y = 0;
                                c.rotation_angle_z = 0;
                                c.scale_x = c._baseScaleX !== undefined ? c._baseScaleX : 1.0;
                                c.scale_y = c._baseScaleY !== undefined ? c._baseScaleY : 1.0;
                                c.translation_x = c._isHoverBg ? 0 : (c._baseTx || 0);
                                c.translation_y = c._isHoverBg ? 0 : (c._baseTy || 0);
                            } catch (_e) {
                                // Ignore destroyed inner child
                            }
                        }
                    }
                } catch (_e) {
                    // Ignore destroyed child
                }
            }
        }

        const bg = container.bgActor;
        if (bg) {
            try {
                bg.remove_all_transitions?.();
                bg._isMagResetting = false;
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
        if (this._settleContainer) {
            try {
                this._settleContainer._suppressZoom = false;
            } catch (_e) {
                // Container may already be destroyed
            }
            this._settleContainer = null;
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

    _captureDhruvaLiveTargets(boxActor, separatorClass, isVerticalDock, startSize, effectiveMaxSize) {
        const targets = [];
        const base = Math.max(1, startSize);
        const scaleFactor = St.ThemeContext.get_for_stage(global.stage)?.scale_factor || 1;
        const children = typeof boxActor?.get_children === 'function' ? boxActor.get_children() : [];

        for (const child of children) {
            if (!child)
                continue;

            if (hasClass(child, 'clock-module') || hasClass(child, 'dhruva-music-pill') || child._isMusicPill)
                continue;

            if (hasClass(child, separatorClass)) {
                const fill = isVerticalDock ? Boolean(child.x_expand) : Boolean(child.y_expand);
                const curSpan = isVerticalDock ? child.width : child.height;
                targets.push({
                    kind: 'sep',
                    actor: child,
                    fill,
                    ratio: Math.max(0.1, (curSpan > 0 ? curSpan : base) / base),
                });
                continue;
            }

            // AppGridModule does not populate _appBox, _iconWrapper, or _hoverBg; resolve from child tree.
            const appBox = child._appBox || (typeof child.get_child === 'function' ? child.get_child() : null);
            if (!appBox)
                continue;

            const appBoxChildren = typeof appBox.get_children === 'function' ? appBox.get_children() : [];
            const hoverBg = child._hoverBg || appBoxChildren.find(c => c?._isHoverBg) || null;
            const indicatorActor = child._indicatorActor || appBoxChildren.find(c => c?._isIndicator) || null;

            let itemBase = base;
            if (child._iconWrapper?.width > 0) {
                itemBase = child._iconWrapper.width;
            } else {
                const firstContent = appBoxChildren.find(c => c && c !== hoverBg && c !== indicatorActor && !c._isHoverBg && !c._isIndicator && c.width > 0);
                if (firstContent)
                    itemBase = firstContent.width;
            }
            itemBase = Math.max(1, itemBase);

            const scaledActors = [];
            const labels = [];
            const boxSpacings = [];
            const seenActors = new Set();

            const visit = actor => {
                if (!actor || seenActors.has(actor) || actor === hoverBg || actor === indicatorActor)
                    return;
                if (actor._isHoverBg || actor._isIndicator)
                    return;
                seenActors.add(actor);

                if (actor !== appBox) {
                    if (actor instanceof St.Label) {
                        labels.push({
                            actor,
                            baseScaleX: actor.scale_x || 1.0,
                            baseScaleY: actor.scale_y || 1.0,
                        });
                        return;
                    }
                    if (actor instanceof St.BoxLayout) {
                        const style = actor.get_style?.() || '';
                        const m = style.match(/spacing:\s*(\d+(?:\.\d+)?)px/);
                        if (m) {
                            boxSpacings.push({
                                actor,
                                spacingRatio: parseFloat(m[1]) / itemBase,
                            });
                        }
                    } else {
                        const w = actor.width || 0;
                        const h = actor.height || 0;
                        if (w > 0 && h > 0) {
                            const ratioW = w / itemBase;
                            const ratioH = h / itemBase;
                            const hasPos = (actor instanceof Clutter.Clone) && (actor.x !== 0 || actor.y !== 0);
                            scaledActors.push({
                                actor,
                                ratioW,
                                ratioH,
                                hasPos,
                                ratioX: hasPos ? actor.x / itemBase : 0,
                                ratioY: hasPos ? actor.y / itemBase : 0,
                            });
                            if (actor instanceof St.Icon) {
                                const hiResPx = Math.min(
                                    160,
                                    Math.max(64, Math.ceil(effectiveMaxSize * Math.max(ratioW, ratioH, 1) * scaleFactor))
                                );
                                try {
                                    if (typeof actor.set_icon_size === 'function')
                                        actor.set_icon_size(hiResPx);
                                    else
                                        actor.icon_size = hiResPx;
                                } catch (_e) {
                                    // Ignore destroyed icon
                                }
                                if (child._crispIcon === actor) {
                                    child._crispHiRes = false;
                                    child._crispRestSize = hiResPx;
                                }
                            }
                        }
                    }
                }

                const sub = typeof actor.get_children === 'function' ? actor.get_children() : [];
                for (const sc of sub)
                    visit(sc);
            };

            const rootNode = child._iconWrapper || appBox;
            visit(rootNode);

            if (scaledActors.length > 0 || labels.length > 0 || boxSpacings.length > 0 || hoverBg) {
                targets.push({
                    kind: 'btn',
                    actor: child,
                    itemBase,
                    scaledActors,
                    labels,
                    boxSpacings,
                    hoverBg,
                });
            }
        }

        return targets;
    }

    _makeLightweightPositionUpdater(dockUI, dockSettings) {
        return function lightweightUpdatePosition() {
            if (!dockUI || !dockUI.actor || !dockUI.boxActor || !dockUI.actor.visible)
                return;
            if (!dockUI.actor.is_mapped() || dockUI.isOverviewActive)
                return;

            const monitorResult = dockUI.monitorManager?.getCurrentMonitor?.();
            if (!monitorResult || !monitorResult.monitor)
                return;

            const actualMonitor = monitorResult.monitor;
            const isHybrid = dockSettings.get_boolean('hybrid-panel-mode');
            let topOffset = 0;
            if (!isHybrid && monitorResult.index === Main.layoutManager.primaryIndex && Main.panel?.visible)
                topOffset = Main.panel.height || 27;

            const workArea = {
                x: actualMonitor.x,
                y: actualMonitor.y + topOffset,
                width: actualMonitor.width,
                height: actualMonitor.height - topOffset,
            };

            const rawMargin = Math.max(0, dockSettings.get_int('dock-margin') || 0);
            const pos = (dockSettings.get_string('dock-position') || 'BOTTOM').toUpperCase();
            const isFullWidth = dockSettings.get_boolean('full-width');
            const isDynamicPanel = !isFullWidth && dockSettings.get_boolean('dynamic-panel');
            const isNeverHide = dockSettings.get_string('hide-mode') === 'none';
            const dynAlign = isDynamicPanel ? (dockSettings.get_string('dynamic-panel-position') || 'CENTER') : 'CENTER';
            const edgeGap = Math.max(8, rawMargin);

            const aw = dockUI.actor.width;
            const ah = dockUI.actor.height;

            const resolveAxisX = () => {
                if (isFullWidth)
                    return workArea.x;
                if (isDynamicPanel && dynAlign === 'START')
                    return workArea.x + edgeGap;
                if (isDynamicPanel && dynAlign === 'END')
                    return workArea.x + workArea.width - aw - edgeGap;
                return workArea.x + (workArea.width - aw) / 2;
            };

            const resolveAxisY = () => {
                if (isFullWidth)
                    return workArea.y;
                if (isDynamicPanel && dynAlign === 'START')
                    return workArea.y + edgeGap;
                if (isDynamicPanel && dynAlign === 'END')
                    return workArea.y + workArea.height - ah - edgeGap;
                return workArea.y + (workArea.height - ah) / 2;
            };

            let xPos = 0;
            let yPos = 0;
            if (isNeverHide) {
                if (pos === 'TOP') {
                    xPos = resolveAxisX();
                    yPos = workArea.y;
                } else if (pos === 'BOTTOM') {
                    xPos = resolveAxisX();
                    yPos = actualMonitor.y + actualMonitor.height - ah;
                } else if (pos === 'LEFT') {
                    xPos = workArea.x;
                    yPos = resolveAxisY();
                } else if (pos === 'RIGHT') {
                    xPos = actualMonitor.x + actualMonitor.width - aw;
                    yPos = resolveAxisY();
                }
            } else if (pos === 'TOP') {
                xPos = resolveAxisX();
                yPos = workArea.y + rawMargin;
            } else if (pos === 'BOTTOM') {
                xPos = resolveAxisX();
                yPos = workArea.y + workArea.height - ah - rawMargin;
            } else if (pos === 'LEFT') {
                xPos = workArea.x + rawMargin;
                yPos = resolveAxisY();
            } else if (pos === 'RIGHT') {
                xPos = workArea.x + workArea.width - aw - rawMargin;
                yPos = resolveAxisY();
            }

            dockUI.actor.set_position(Math.round(xPos), Math.round(yPos));
        };
    }

    _scheduleFrameUpdate() {
        const drag = this._drag;
        if (!drag || drag.laterId)
            return;

        const run = () => {
            if (!this._drag || this._drag !== drag)
                return GLib.SOURCE_REMOVE;
            drag.laterId = 0;
            this._onDragFrame();
            return GLib.SOURCE_REMOVE;
        };

        const laters = global.compositor?.get_laters?.();
        if (laters && Meta.LaterType?.BEFORE_REDRAW !== undefined)
            drag.laterId = { kind: 'later', id: laters.add(Meta.LaterType.BEFORE_REDRAW, run) };
        else
            drag.laterId = { kind: 'idle', id: GLib.idle_add(GLib.PRIORITY_DEFAULT, run) };
    }

    _cancelFrameUpdate(drag) {
        if (!drag?.laterId)
            return;
        const { kind, id } = drag.laterId;
        drag.laterId = 0;
        try {
            if (kind === 'later')
                global.compositor?.get_laters?.()?.remove(id);
            else
                GLib.Source.remove(id);
        } catch (_e) {
            // Already removed
        }
    }

    _applyDhruvaLiveFrame(drag, liveSize) {
        const roundedSize = Math.round(liveSize);
        const dockUI = drag.dockUI;

        if (drag.container) {
            drag.container._isDragging = true;
            drag.container._suppressZoom = true;
            drag.container._isZoomActive = false;
            drag.container._isResetting = false;
            drag.container._pressStartedOnDock = false;
        }
        if (drag.container?.bgActor)
            drag.container.bgActor._isMagResetting = false;

        this._clampingHoverBg = true;
        try {
            for (const target of drag.dhruvaTargets) {
                try {
                    if (target.kind === 'sep') {
                        if (!target.fill) {
                            const span = Math.max(1, Math.round(liveSize * target.ratio));
                            if (drag.isVerticalDock)
                                target.actor.set_width(span);
                            else
                                target.actor.set_height(span);
                        }
                        continue;
                    }

                    for (const item of target.scaledActors) {
                        item.actor.set_size(
                            Math.max(1, Math.round(liveSize * item.ratioW)),
                            Math.max(1, Math.round(liveSize * item.ratioH))
                        );
                        if (item.hasPos)
                            item.actor.set_position(liveSize * item.ratioX, liveSize * item.ratioY);
                    }
                    const scale = liveSize / target.itemBase;
                    for (const lbl of target.labels)
                        lbl.actor.set_scale(lbl.baseScaleX * scale, lbl.baseScaleY * scale);
                    for (const bs of target.boxSpacings) {
                        const cur = bs.actor.get_style?.() || '';
                        const next = replaceInlineStyleProp(
                            cur,
                            'spacing',
                            `${Math.max(1, Math.round(liveSize * bs.spacingRatio))}px`
                        );
                        if (next !== cur)
                            bs.actor.set_style(next);
                    }

                    if (target.hoverBg) {
                        target.hoverBg.remove_all_transitions?.();
                        target.hoverBg.set_size(roundedSize, roundedSize);
                        target.actor._compactExpanded = roundedSize;
                        target.actor._compactCollapsed = roundedSize;
                        target.actor._tightCross = roundedSize;
                    }
                } catch (_e) {
                    // Actor may be destroyed mid-drag
                }
            }
        } finally {
            this._clampingHoverBg = false;
        }

        const liveRadius = drag.proportionalRadius
            ? computeDhruvaBorderRadius(roundedSize)
            : (drag.startRadius ?? 16);
        if (liveRadius !== drag.lastRenderedRadius) {
            drag.lastRenderedRadius = liveRadius;
            try {
                const safeSidePad = drag.isFullWidth
                    ? drag.sidePad
                    : Math.max(drag.sidePad, Math.ceil(liveRadius * 0.45));
                const boxPad = drag.isFullWidth
                    ? (drag.isVerticalDock ? `4px ${drag.heightPad}px` : `${drag.heightPad}px 4px`)
                    : (drag.isVerticalDock ? `${safeSidePad}px ${drag.heightPad}px` : `${drag.heightPad}px ${safeSidePad}px`);
                const boxStyle = drag.boxActor.get_style?.() || '';
                const nextBoxStyle = replaceInlineStyleProp(
                    replaceInlineStyleProp(boxStyle, 'padding', boxPad),
                    'spacing',
                    `${drag.spacing}px`
                );
                if (nextBoxStyle !== boxStyle)
                    drag.boxActor.set_style(nextBoxStyle);

                const bg = drag.container?.bgActor;
                if (bg) {
                    const bgStyle = bg.get_style?.() || '';
                    const nextBgStyle = replaceInlineStyleProp(bgStyle, 'border-radius', `${liveRadius}px`);
                    if (nextBgStyle !== bgStyle)
                        bg.set_style(nextBgStyle);
                }
            } catch (_e) {
                // Ignore style errors during teardown
            }
        }

        try {
            dockUI.updateLayout();
        } catch (_e) {
            // Layout update may fail during teardown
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

        let dockUI = null;
        let dhruvaTargets = null;
        let origUpdatePosition = null;
        let sidePad = 0;
        let heightPad = 6;
        let spacing = 6;
        let isFullWidth = false;
        const proportionalRadius = this._settings.get_boolean('dock-proportional-radius');

        if (backend.id === 'dhruva') {
            this._freezeDhruvaMagnification(container, boxActor, false);
            dockUI = container?._dockUI || null;
            if (dockUI && typeof dockUI.updateLayout === 'function') {
                dhruvaTargets = this._captureDhruvaLiveTargets(
                    boxActor, backend.separatorClass, isVerticalDock, startSize, effectiveMaxSize
                );
                if (dhruvaTargets.length > 0)
                    container._isDragging = true;
                try {
                    sidePad = dockSettings.get_int('dock-padding');
                    heightPad = Math.max(dockSettings.get_int('dock-height') || 6, 4);
                    spacing = dockSettings.get_int('icon-spacing');
                    isFullWidth = dockSettings.get_boolean('full-width');
                } catch (_e) {
                    // Use defaults
                }
                if (dockUI.dockManager && typeof dockUI.dockManager.updatePosition === 'function') {
                    origUpdatePosition = dockUI.dockManager.updatePosition;
                    dockUI.dockManager.updatePosition = this._makeLightweightPositionUpdater(dockUI, dockSettings);
                }
            }
        }

        try {
            sep.add_style_class_name(DRAG_CLASS);
        } catch (_e) {
            // Ignore destroyed actor
        }

        this._setCursor(boxActor, isVerticalDock, true, origCursorType);

        // Non-grabbing stage listener: drive frame-synced live resize directly from pointer motion
        // and swallow pointer events so releasing over an icon never activates it.
        const stageSignalId = global.stage.connect('captured-event', (_stage, ev) => {
            const drag = this._drag;
            if (!drag)
                return Clutter.EVENT_PROPAGATE;

            const type = ev.type();
            if (type === Clutter.EventType.KEY_PRESS && ev.get_key_symbol() === Clutter.KEY_Escape) {
                this._endDrag(true);
                return Clutter.EVENT_STOP;
            }
            if (type === Clutter.EventType.BUTTON_RELEASE || type === Clutter.EventType.TOUCH_END) {
                if (drag.container)
                    drag.container._pressStartedOnDock = false;
                const isPrimaryRelease = type === Clutter.EventType.TOUCH_END
                    || ev.get_button() === Clutter.BUTTON_PRIMARY;
                if (isPrimaryRelease)
                    this._endDrag(false);
                return Clutter.EVENT_STOP;
            }
            if (type === Clutter.EventType.MOTION || type === Clutter.EventType.TOUCH_UPDATE) {
                if (drag.container)
                    drag.container._pressStartedOnDock = false;
                if (type === Clutter.EventType.MOTION &&
                    (ev.get_state() & Clutter.ModifierType.BUTTON1_MASK) === 0) {
                    this._endDrag(false);
                    return Clutter.EVENT_STOP;
                }
                const [mx, my] = ev.get_coords();
                drag.pointerX = mx;
                drag.pointerY = my;
                this._scheduleFrameUpdate();
                return Clutter.EVENT_STOP;
            }
            if (type === Clutter.EventType.BUTTON_PRESS ||
                type === Clutter.EventType.ENTER ||
                type === Clutter.EventType.LEAVE) {
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        // Low-frequency watchdog catches missed off-stage button releases.
        const watchdogId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, WATCHDOG_INTERVAL_MS, () => {
            if (!this._drag)
                return GLib.SOURCE_REMOVE;
            const [, , mods] = global.get_pointer();
            if ((mods & Clutter.ModifierType.BUTTON1_MASK) === 0) {
                this._endDrag(false);
                return GLib.SOURCE_REMOVE;
            }
            return GLib.SOURCE_CONTINUE;
        });

        this._drag = {
            boxActor,
            container,
            dockUI,
            dhruvaTargets,
            origUpdatePosition,
            sidePad,
            heightPad,
            spacing,
            isFullWidth,
            proportionalRadius,
            backend,
            dockSettings,
            sep,
            origCursorType,
            position,
            isVerticalDock,
            effectiveMaxSize,
            startX,
            startY,
            pointerX: startX,
            pointerY: startY,
            startSize,
            startRadius,
            pendingSize: startSize,
            lastRenderedSize: startSize,
            lastRenderedRadius: startRadius,
            lastAppliedSize: startSize,
            lastUpdateUs: 0,
            laterId: 0,
            stageSignalId,
            watchdogId,
        };

        return Clutter.EVENT_STOP;
    }

    _onDragFrame() {
        const drag = this._drag;
        if (!drag)
            return;

        let delta = 0;
        if (drag.position === 'BOTTOM')
            delta = drag.startY - drag.pointerY;
        else if (drag.position === 'TOP')
            delta = drag.pointerY - drag.startY;
        else if (drag.position === 'LEFT')
            delta = drag.pointerX - drag.startX;
        else if (drag.position === 'RIGHT')
            delta = drag.startX - drag.pointerX;

        if (drag.dhruvaTargets && drag.dockUI) {
            const liveSize = Math.max(
                drag.backend.minSize,
                Math.min(drag.effectiveMaxSize, drag.startSize + delta)
            );
            if (Math.abs(liveSize - drag.lastRenderedSize) < 0.1)
                return;
            drag.lastRenderedSize = liveSize;
            drag.pendingSize = Math.round(liveSize);
            this._applyDhruvaLiveFrame(drag, liveSize);
            return;
        }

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
            (nowUs - drag.lastUpdateUs) >= GSETTINGS_THROTTLE_MS * 1000) {
            this._applyDockSize(drag.dockSettings, drag.backend, nextSize, null);
            drag.lastAppliedSize = nextSize;
            drag.lastUpdateUs = nowUs;
        }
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

        this._cancelFrameUpdate(drag);

        if (drag.watchdogId) {
            GLib.Source.remove(drag.watchdogId);
            drag.watchdogId = 0;
        }

        try {
            global.stage.disconnect(drag.stageSignalId);
        } catch (_e) {
            // Already disconnected
        }

        if (drag.dockUI?.dockManager && drag.origUpdatePosition) {
            drag.dockUI.dockManager.updatePosition = drag.origUpdatePosition;
            drag.origUpdatePosition = null;
        }

        const finalSize = restore ? drag.startSize : drag.pendingSize;
        const sizeChanged = restore
            || finalSize !== drag.startSize
            || Math.abs(drag.lastRenderedSize - drag.startSize) >= 0.1;

        if (restore) {
            this._applyDockSize(drag.dockSettings, drag.backend, drag.startSize, drag.startRadius);
        } else {
            if (finalSize !== drag.lastAppliedSize || sizeChanged)
                this._applyDockSize(drag.dockSettings, drag.backend, finalSize, null);
            try {
                Gio.Settings.sync();
            } catch (_e) {
                // Ignore sync errors
            }
        }

        if (drag.backend.id === 'dhruva' && drag.container) {
            const container = drag.container;
            container._pressStartedOnDock = false;
            container._isDragging = false;
            container._wasRealDrag = false;
            container._suppressZoom = true;
            const dockUI = drag.dockUI || container._dockUI;
            if (dockUI)
                dockUI._wasDragging = false;
            if (sizeChanged || drag.dhruvaTargets) {
                try {
                    dockUI?.queueRender?.('full', true);
                    dockUI?.dockManager?.updatePosition?.();
                } catch (_e) {
                    // Container may have been destroyed
                }
            }
            this._clearSettleTimer();
            this._settleContainer = container;
            this._settleTimerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SETTLE_SYNC_DELAY_MS, () => {
                this._settleTimerId = 0;
                const settled = this._settleContainer;
                this._settleContainer = null;
                if (settled) {
                    try {
                        settled._suppressZoom = false;
                    } catch (_e) {
                        // Container may have been destroyed
                    }
                }
                try {
                    dockUI?.dockBlur?.syncGeometry?.();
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
        const rawBorderOpacity = Math.max(0, Math.min(0.25, this._settings.get_double('panel-border-opacity')));
        const borderOpacity = isLight
            ? Math.max(0.35, Math.min(0.65, rawBorderOpacity * 3.8)).toFixed(3)
            : rawBorderOpacity.toFixed(3);
        const desiredBorder = `border: 1px solid rgba(255, 255, 255, ${borderOpacity}) !important;`;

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

        signalIds.push(boxActor.connect('captured-event', (_actor, event) => {
            const type = event.type();
            if (type !== Clutter.EventType.BUTTON_PRESS && type !== Clutter.EventType.TOUCH_BEGIN)
                return Clutter.EVENT_PROPAGATE;
            if (!this._settings.get_boolean('dock-separator-resize'))
                return Clutter.EVENT_PROPAGATE;
            if (type === Clutter.EventType.BUTTON_PRESS && event.get_button() !== Clutter.BUTTON_PRIMARY)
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
