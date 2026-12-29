import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const STYLE_CLASS_FLOATING = 'rms-floating-topbar';
const STYLE_CLASS_CONTROLS = 'rms-glass-controls';

function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
}

function fmt(n, digits = 3) {
    return Number(n).toFixed(digits);
}

export function computePanelButtonRadius(panelCornerRadius) {
    const r = Math.round(panelCornerRadius);
    if (r <= 0)
        return 0;
    return Math.max(3, r - 4);
}

/**
 * Pure CSS builder so it can be unit-tested cleanly outside GNOME Shell.
 * Note: GNOME Shell St CSS only supports a single box-shadow per rule.
 */
export function buildCss(cfg) {
    const sections = [];

    const shadow = clamp(cfg.shadowStrength, 0, 0.5);
    const depth = clamp(cfg.neumorphicDepth, 0, 0.6);
    const accentAlpha = clamp(cfg.accentOpacity, 0.25, 0.95);
    const accentTransparentizeStart = clamp(1 - accentAlpha, 0.05, 0.75);
    const accentTransparentizeEnd = clamp(1 - accentAlpha + 0.08, 0.08, 0.82);
    const accentHoverStart = clamp(accentTransparentizeStart - 0.08, 0.03, 0.70);
    const accentHoverEnd = clamp(accentTransparentizeEnd - 0.08, 0.05, 0.76);
    const accentActiveStart = clamp(accentTransparentizeStart + 0.10, 0.10, 0.82);
    const accentActiveEnd = clamp(accentTransparentizeStart, 0.05, 0.75);
    const accentGlowAlpha = clamp(1 - (accentAlpha * 0.38), 0.55, 0.90);

    const notifGlass = clamp(cfg.notificationGlassStrength, 0.04, 0.30);
    const panelBorder = clamp(cfg.panelBorderOpacity, 0, 0.25);
    const panelHi = clamp(cfg.panelHighlightOpacity, 0.02, 0.35);
    const panelBgAlpha = clamp(cfg.panelBackgroundOpacity ?? 0.92, 0.0, 1.0);
    const panelBgRule = cfg.panelFallbackBackground !== false
        ? `\n    background-color: rgba(24, 24, 28, ${fmt(panelBgAlpha)}) !important;`
        : '';

    if (cfg.floatingPanel) {
        const panelR = Math.max(0, Math.round(cfg.panelCornerRadius));
        const btnR = computePanelButtonRadius(panelR);
        sections.push(`/* === Floating Top Bar Pill (Parent Frame) === */
#panel.${STYLE_CLASS_FLOATING} {
    margin: ${cfg.panelMarginTop}px ${cfg.panelMarginSides}px ${cfg.panelMarginBottom}px ${cfg.panelMarginSides}px !important;
    padding: 0 !important;
    border-radius: ${panelR}px !important;${panelBgRule}
    border: 1px solid rgba(255, 255, 255, ${fmt(panelBorder)}) !important;
    box-shadow: 0 1px 5px rgba(0, 0, 0, ${fmt(clamp(shadow + 0.02, 0, 0.45))}) !important;
}

#panel.${STYLE_CLASS_FLOATING}.transparent-panel {
    margin: ${cfg.panelMarginTop}px ${cfg.panelMarginSides}px ${cfg.panelMarginBottom}px ${cfg.panelMarginSides}px !important;
    padding: 0 !important;
    border-radius: ${panelR}px !important;
    background-color: transparent !important;
    border: 1px solid rgba(255, 255, 255, ${fmt(panelBorder)}) !important;
    box-shadow: 0 1px 5px rgba(0, 0, 0, ${fmt(clamp(shadow + 0.02, 0, 0.45))}) !important;
}

#panel.${STYLE_CLASS_FLOATING}:overview,
#panel.${STYLE_CLASS_FLOATING}.transparent-panel:overview,
#panel.${STYLE_CLASS_FLOATING}.unlock-screen,
#panel.${STYLE_CLASS_FLOATING}.login-screen {
    background-color: transparent !important;
    border-color: transparent !important;
    box-shadow: none !important;
}

/* Symmetric outer horizontal inset (#panel ignores padding in Panel.vfunc_allocate) */
#panel.${STYLE_CLASS_FLOATING} #panelLeft {
    padding-left: 2px !important;
}

#panel.${STYLE_CLASS_FLOATING} #panelRight {
    padding-right: 2px !important;
}

/* === Borderless Concentric Glassy Top Bar Button Highlights (Subitems) === */
#panel.${STYLE_CLASS_FLOATING} .panel-button {
    margin: 3px 1px !important;
    border-radius: ${btnR}px !important;
    border: none !important;
    transition-duration: 150ms;
}

#panel.${STYLE_CLASS_FLOATING} .panel-button:hover {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(255, 255, 255, ${fmt(panelHi * 0.70)}) !important;
    background-gradient-end: rgba(255, 255, 255, ${fmt(panelHi * 0.22)}) !important;
    box-shadow: inset 0 1px 1px rgba(255, 255, 255, ${fmt(panelHi * 0.62)}) !important;
}

#panel.${STYLE_CLASS_FLOATING} .panel-button:active,
#panel.${STYLE_CLASS_FLOATING} .panel-button:checked,
#panel.${STYLE_CLASS_FLOATING} .panel-button:overview,
#panel.${STYLE_CLASS_FLOATING} .panel-button:focus {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(255, 255, 255, ${fmt(panelHi)}) !important;
    background-gradient-end: rgba(255, 255, 255, ${fmt(panelHi * 0.30)}) !important;
    box-shadow: inset 0 1px 1px rgba(255, 255, 255, ${fmt(clamp(panelHi * 1.08, 0, 0.35))}) !important;
}

#panel.${STYLE_CLASS_FLOATING} .panel-button.clock-display .clock,
#panel.${STYLE_CLASS_FLOATING} .panel-button.clock-display:hover .clock,
#panel.${STYLE_CLASS_FLOATING} .panel-button.clock-display:focus .clock,
#panel.${STYLE_CLASS_FLOATING} .panel-button.clock-display:active .clock,
#panel.${STYLE_CLASS_FLOATING} .panel-button.clock-display:checked .clock,
#panel.${STYLE_CLASS_FLOATING} .panel-button.clock-display:active .clock:hover,
#panel.${STYLE_CLASS_FLOATING} .panel-button.clock-display:checked .clock:hover {
    border-radius: ${btnR}px !important;
    border: none !important;
    background-color: transparent !important;
    box-shadow: none !important;
}

#panel.${STYLE_CLASS_FLOATING} .panel-button.screen-recording-indicator {
    border-radius: ${btnR}px !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(224, 27, 36, 0.56) !important;
    background-gradient-end: rgba(192, 28, 40, 0.42) !important;
    box-shadow: inset 0 1px 1px rgba(255, 190, 190, 0.22) !important;
}

#panel.${STYLE_CLASS_FLOATING} .panel-button.screen-sharing-indicator {
    border-radius: ${btnR}px !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(255, 120, 0, 0.56) !important;
    background-gradient-end: rgba(230, 97, 0, 0.42) !important;
    box-shadow: inset 0 1px 1px rgba(255, 220, 180, 0.22) !important;
}`);

        if (cfg.styleDockFallback !== false && cfg.panelFallbackBackground !== false) {
            const dockRadius = Math.max(cfg.panelCornerRadius + 2, 18);
            const hoverRadius = Math.max(8, cfg.panelCornerRadius - 4);
            sections.push(`/* === Standalone Smoked-Glass Dock (Matches Floating Top Bar) === */
#dashtodockContainer #dash .dash-background,
#dashtodockContainer.dashtodock #dash .dash-background,
#dash .dash-background {
    background-color: rgba(24, 24, 28, ${fmt(panelBgAlpha)}) !important;
    border: 1px solid rgba(255, 255, 255, ${fmt(panelBorder)}) !important;
    border-radius: ${dockRadius}px !important;
    box-shadow: 0 2px 8px rgba(0, 0, 0, ${fmt(clamp(shadow + 0.06, 0, 0.45))}) !important;
}

#dashtodockContainer.extended #dash .dash-background,
#dashtodockContainer.straight-corner #dash .dash-background {
    border-radius: 0px !important;
}

/* Yield cleanly when Blur my Shell dock blur classes are active */
#dashtodockContainer #dash.dark-dash .dash-background,
#dashtodockContainer #dash.light-dash .dash-background,
#dashtodockContainer #dash .dash-background.dark-dash,
#dashtodockContainer #dash .dash-background.light-dash,
#dashtodockContainer #dash .dash-background.borderless-dash,
#dash.dark-dash .dash-background,
#dash.light-dash .dash-background,
#dash .dash-background.dark-dash,
#dash .dash-background.light-dash,
#dash .dash-background.borderless-dash {
    background-color: transparent !important;
    box-shadow: none !important;
}

#dashtodockContainer #dash .dash-separator,
#dash .dash-separator {
    background-color: rgba(255, 255, 255, ${fmt(clamp(panelBorder + 0.04, 0.06, 0.25))}) !important;
}

#dashtodockContainer .dash-item-container .app-well-app:hover .overview-icon,
#dashtodockContainer .dash-item-container .show-apps:hover .overview-icon,
#dash .dash-item-container .app-well-app:hover .overview-icon,
#dash .dash-item-container .show-apps:hover .overview-icon {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(255, 255, 255, ${fmt(panelHi * 0.70)}) !important;
    background-gradient-end: rgba(255, 255, 255, ${fmt(panelHi * 0.22)}) !important;
    border-radius: ${hoverRadius}px;
    box-shadow: inset 0 1px 1px rgba(255, 255, 255, ${fmt(panelHi * 0.62)}) !important;
}`);
        }
    }

    if (cfg.glassControls) {
        const astraSel = cfg.styleAstraMonitor
            ? `,\n.bms-popup-background-dark .astra-monitor-menu-button-box > StButton,\n.astra-monitor-menu-button-box > StButton`
            : '';
        const astraHoverSel = cfg.styleAstraMonitor
            ? `,\n.bms-popup-background-dark .astra-monitor-menu-button-box > StButton:hover,\n.astra-monitor-menu-button-box > StButton:hover`
            : '';
        const astraActiveSel = cfg.styleAstraMonitor
            ? `,\n.bms-popup-background-dark .astra-monitor-menu-button-box > StButton:active,\n.astra-monitor-menu-button-box > StButton:active`
            : '';

        sections.push(`/* === Physical Liquid Neumorphism: Momentary Round Buttons === */
.bms-popup-background-dark .quick-settings .icon-button,
.bms-popup-background-dark .quick-settings .quick-settings-system-item .button,
.bms-popup-background-dark .quick-settings .quick-settings-system-item .icon-button,
.bms-popup-background-dark .quick-settings .quick-settings-system-item .power-item,
.quick-settings .icon-button,
.quick-settings .quick-settings-system-item .button,
.quick-settings .quick-settings-system-item .icon-button,
.quick-settings .quick-settings-system-item .power-item${astraSel} {
    color: rgba(255, 255, 255, 0.92) !important;
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(255, 255, 255, 0.10) !important;
    background-gradient-end: rgba(255, 255, 255, 0.035) !important;
    border: 1px solid rgba(255, 255, 255, 0.045) !important;
    box-shadow: 0 1px 3px rgba(0, 0, 0, ${fmt(shadow)}) !important;
    transition-duration: 140ms;
}

.bms-popup-background-dark .quick-settings .icon-button:hover,
.bms-popup-background-dark .quick-settings .quick-settings-system-item .button:hover,
.bms-popup-background-dark .quick-settings .quick-settings-system-item .icon-button:hover,
.bms-popup-background-dark .quick-settings .quick-settings-system-item .power-item:hover,
.quick-settings .icon-button:hover,
.quick-settings .quick-settings-system-item .button:hover,
.quick-settings .quick-settings-system-item .icon-button:hover,
.quick-settings .quick-settings-system-item .power-item:hover${astraHoverSel} {
    background-gradient-start: rgba(255, 255, 255, 0.15) !important;
    background-gradient-end: rgba(255, 255, 255, 0.06) !important;
    border-color: rgba(255, 255, 255, 0.07) !important;
    box-shadow: 0 1px 4px rgba(0, 0, 0, ${fmt(clamp(shadow + 0.04, 0, 0.5))}) !important;
}

.bms-popup-background-dark .quick-settings .icon-button:active,
.bms-popup-background-dark .quick-settings .quick-settings-system-item .button:active,
.bms-popup-background-dark .quick-settings .quick-settings-system-item .icon-button:active,
.bms-popup-background-dark .quick-settings .quick-settings-system-item .power-item:active,
.quick-settings .icon-button:active,
.quick-settings .quick-settings-system-item .button:active,
.quick-settings .quick-settings-system-item .icon-button:active,
.quick-settings .quick-settings-system-item .power-item:active${astraActiveSel} {
    background-gradient-start: rgba(0, 0, 0, 0.12) !important;
    background-gradient-end: rgba(255, 255, 255, 0.06) !important;
    border-color: rgba(255, 255, 255, 0.035) !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, ${fmt(clamp(depth + 0.04, 0, 0.65))}) !important;
}

/* === OFF Toggles: Recessed Glass Wells === */
.bms-popup-background-dark .quick-settings .quick-toggle,
.quick-settings .quick-toggle {
    color: rgba(255, 255, 255, 0.86) !important;
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(0, 0, 0, ${fmt(clamp(depth * 0.55, 0, 0.4))}) !important;
    background-gradient-end: rgba(255, 255, 255, 0.04) !important;
    border: 1px solid rgba(255, 255, 255, 0.035) !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, ${fmt(depth)}) !important;
    transition-duration: 140ms;
}

.bms-popup-background-dark .quick-settings .quick-toggle:hover,
.quick-settings .quick-toggle:hover {
    color: rgba(255, 255, 255, 0.95) !important;
    background-gradient-start: rgba(0, 0, 0, ${fmt(clamp(depth * 0.28, 0, 0.25))}) !important;
    background-gradient-end: rgba(255, 255, 255, 0.08) !important;
    border-color: rgba(255, 255, 255, 0.06) !important;
    box-shadow: inset 0 1px 2px rgba(0, 0, 0, ${fmt(clamp(depth * 0.75, 0, 0.5))}) !important;
}

.bms-popup-background-dark .quick-settings .quick-toggle:active,
.quick-settings .quick-toggle:active {
    background-gradient-start: rgba(0, 0, 0, ${fmt(clamp(depth * 0.75, 0, 0.5))}) !important;
    background-gradient-end: rgba(255, 255, 255, 0.03) !important;
    box-shadow: inset 0 2px 4px rgba(0, 0, 0, ${fmt(clamp(depth + 0.08, 0, 0.65))}) !important;
}

.bms-popup-background-dark .quick-settings .quick-toggle-has-menu .quick-toggle,
.quick-settings .quick-toggle-has-menu .quick-toggle {
    border-right: none !important;
}

.bms-popup-background-dark .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button,
.quick-settings .quick-toggle-has-menu .quick-toggle-menu-button {
    color: rgba(255, 255, 255, 0.86) !important;
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(0, 0, 0, ${fmt(clamp(depth * 0.42, 0, 0.35))}) !important;
    background-gradient-end: rgba(255, 255, 255, 0.05) !important;
    border: 1px solid rgba(255, 255, 255, 0.035) !important;
    border-left: 1px solid rgba(255, 255, 255, 0.055) !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, ${fmt(clamp(depth * 0.92, 0, 0.6))}) !important;
    transition-duration: 140ms;
}

.bms-popup-background-dark .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:hover,
.quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:hover {
    background-gradient-start: rgba(0, 0, 0, 0.05) !important;
    background-gradient-end: rgba(255, 255, 255, 0.09) !important;
    border-color: rgba(255, 255, 255, 0.06) !important;
    border-left-color: rgba(255, 255, 255, 0.085) !important;
    box-shadow: inset 0 1px 2px rgba(0, 0, 0, ${fmt(clamp(depth * 0.7, 0, 0.45))}) !important;
}

.bms-popup-background-dark .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:active,
.quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:active {
    background-gradient-start: rgba(0, 0, 0, ${fmt(clamp(depth * 0.7, 0, 0.5))}) !important;
    background-gradient-end: rgba(255, 255, 255, 0.03) !important;
    box-shadow: inset 0 2px 4px rgba(0, 0, 0, ${fmt(clamp(depth + 0.08, 0, 0.65))}) !important;
}

/* === ON Toggles: Raised Backlit Translucent Accent Glass Keys === */
.bms-popup-background-dark .quick-settings .quick-toggle:checked,
.quick-settings .quick-toggle:checked {
    color: -st-accent-fg-color !important;
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: st-transparentize(st-lighten(-st-accent-color, 5%), ${fmt(accentTransparentizeStart, 2)}) !important;
    background-gradient-end: st-transparentize(-st-accent-color, ${fmt(accentTransparentizeEnd, 2)}) !important;
    border: 1px solid st-transparentize(st-lighten(-st-accent-color, 18%), 0.74) !important;
    box-shadow: 0 1px 4px st-transparentize(-st-accent-color, ${fmt(accentGlowAlpha, 2)}) !important;
}

.bms-popup-background-dark .quick-settings .quick-toggle:checked:hover,
.bms-popup-background-dark .quick-settings .quick-toggle:hover:checked,
.quick-settings .quick-toggle:checked:hover,
.quick-settings .quick-toggle:hover:checked {
    color: -st-accent-fg-color !important;
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: st-transparentize(st-lighten(-st-accent-color, 10%), ${fmt(accentHoverStart, 2)}) !important;
    background-gradient-end: st-transparentize(st-lighten(-st-accent-color, 3%), ${fmt(accentHoverEnd, 2)}) !important;
    border-color: st-transparentize(st-lighten(-st-accent-color, 24%), 0.66) !important;
    box-shadow: 0 2px 6px st-transparentize(-st-accent-color, ${fmt(clamp(accentGlowAlpha - 0.06, 0.45, 0.88), 2)}) !important;
}

.bms-popup-background-dark .quick-settings .quick-toggle:checked:active,
.bms-popup-background-dark .quick-settings .quick-toggle:active:checked,
.quick-settings .quick-toggle:checked:active,
.quick-settings .quick-toggle:active:checked {
    color: -st-accent-fg-color !important;
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: st-transparentize(st-darken(-st-accent-color, 4%), ${fmt(accentActiveStart, 2)}) !important;
    background-gradient-end: st-transparentize(st-lighten(-st-accent-color, 5%), ${fmt(accentActiveEnd, 2)}) !important;
    box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.28) !important;
}

.bms-popup-background-dark .quick-settings .quick-toggle-has-menu .quick-toggle:checked,
.quick-settings .quick-toggle-has-menu .quick-toggle:checked {
    border-right: none !important;
}

.bms-popup-background-dark .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked,
.quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked {
    color: -st-accent-fg-color !important;
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: st-transparentize(st-lighten(-st-accent-color, 9%), ${fmt(clamp(accentTransparentizeStart - 0.03, 0.04, 0.72), 2)}) !important;
    background-gradient-end: st-transparentize(st-lighten(-st-accent-color, 2%), ${fmt(clamp(accentTransparentizeEnd - 0.03, 0.06, 0.80), 2)}) !important;
    border: 1px solid st-transparentize(st-lighten(-st-accent-color, 18%), 0.74) !important;
    border-left: 1px solid rgba(255, 255, 255, 0.14) !important;
    box-shadow: 0 1px 4px st-transparentize(-st-accent-color, ${fmt(accentGlowAlpha, 2)}) !important;
}

.bms-popup-background-dark .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked:hover,
.quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked:hover {
    color: -st-accent-fg-color !important;
    background-gradient-start: st-transparentize(st-lighten(-st-accent-color, 14%), ${fmt(clamp(accentHoverStart - 0.03, 0.03, 0.68), 2)}) !important;
    background-gradient-end: st-transparentize(st-lighten(-st-accent-color, 5%), ${fmt(clamp(accentHoverEnd - 0.03, 0.05, 0.74), 2)}) !important;
    border-color: st-transparentize(st-lighten(-st-accent-color, 24%), 0.66) !important;
    border-left-color: rgba(255, 255, 255, 0.18) !important;
    box-shadow: 0 2px 6px st-transparentize(-st-accent-color, ${fmt(clamp(accentGlowAlpha - 0.06, 0.45, 0.88), 2)}) !important;
}

.bms-popup-background-dark .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked:active,
.quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked:active {
    background-gradient-start: st-transparentize(st-darken(-st-accent-color, 4%), ${fmt(accentActiveStart, 2)}) !important;
    background-gradient-end: st-transparentize(st-lighten(-st-accent-color, 6%), ${fmt(accentActiveEnd, 2)}) !important;
    box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.28) !important;
}

/* === Slider, Calendar Today & Popup Menu Rows === */
.bms-popup-background-dark .quick-settings .slider,
.quick-settings .slider {
    -barlevel-background-color: rgba(0, 0, 0, 0.22) !important;
    -barlevel-active-background-color: st-transparentize(-st-accent-color, 0.14) !important;
    -barlevel-border-color: transparent !important;
    -barlevel-active-border-color: transparent !important;
}

.bms-popup-background-dark .calendar .calendar-day.calendar-today,
.bms-popup-background-dark .calendar .calendar-day.calendar-today:selected,
.bms-popup-background-dark .calendar .calendar-day.calendar-today:checked,
.calendar .calendar-day.calendar-today,
.calendar .calendar-day.calendar-today:selected,
.calendar .calendar-day.calendar-today:checked {
    color: -st-accent-fg-color !important;
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: st-transparentize(st-lighten(-st-accent-color, 5%), ${fmt(accentTransparentizeStart, 2)}) !important;
    background-gradient-end: st-transparentize(-st-accent-color, ${fmt(accentTransparentizeEnd, 2)}) !important;
    border: 1px solid st-transparentize(st-lighten(-st-accent-color, 18%), 0.74) !important;
    box-shadow: 0 1px 4px st-transparentize(-st-accent-color, ${fmt(accentGlowAlpha, 2)}) !important;
}

.bms-popup-background-dark .popup-menu-item,
.bms-popup-background-dark .quick-toggle-menu .popup-menu-item,
.popup-menu-item,
.quick-toggle-menu .popup-menu-item {
    border-radius: 10px;
}

.bms-popup-background-dark .popup-menu-item:hover,
.bms-popup-background-dark .quick-toggle-menu .popup-menu-item:hover,
.popup-menu-item:hover,
.quick-toggle-menu .popup-menu-item:hover {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(255, 255, 255, 0.10) !important;
    background-gradient-end: rgba(255, 255, 255, 0.035) !important;
    box-shadow: none !important;
}

.bms-popup-background-dark .popup-menu-item:active,
.bms-popup-background-dark .quick-toggle-menu .popup-menu-item:active,
.popup-menu-item:active,
.quick-toggle-menu .popup-menu-item:active {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(0, 0, 0, 0.14) !important;
    background-gradient-end: rgba(255, 255, 255, 0.05) !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.28) !important;
}

.bms-popup-background-dark .popup-separator-menu-item .popup-separator-menu-item-separator,
.popup-separator-menu-item .popup-separator-menu-item-separator {
    background-color: rgba(255, 255, 255, 0.07) !important;
}`);
    }

    if (cfg.subpanelRecessed) {
        sections.push(`/* === Recessed Smoked-Glass Quick Settings Subpanels === */
.bms-popup-background-dark .quick-settings .quick-toggle-menu,
.bms-popup-surface-dark .quick-settings .quick-toggle-menu,
.bms-popup-background-dark .quick-toggle-menu,
.bms-popup-surface-dark .quick-toggle-menu,
.quick-settings .quick-toggle-menu,
.quick-toggle-menu {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(0, 0, 0, 0.20) !important;
    background-gradient-end: rgba(255, 255, 255, 0.025) !important;
    border: 1px solid rgba(255, 255, 255, 0.04) !important;
    border-radius: 18px !important;
    box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.32) !important;
}

.bms-popup-background-dark .quick-toggle-menu .header .icon,
.bms-popup-surface-dark .quick-toggle-menu .header .icon,
.quick-toggle-menu .header .icon {
    color: rgba(255, 255, 255, 0.88) !important;
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(0, 0, 0, 0.16) !important;
    background-gradient-end: rgba(255, 255, 255, 0.04) !important;
    border: 1px solid rgba(255, 255, 255, 0.035) !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.28) !important;
}

.bms-popup-background-dark .quick-toggle-menu .header .icon.active,
.bms-popup-surface-dark .quick-toggle-menu .header .icon.active,
.quick-toggle-menu .header .icon.active {
    color: -st-accent-fg-color !important;
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: st-transparentize(st-lighten(-st-accent-color, 5%), ${fmt(accentTransparentizeStart, 2)}) !important;
    background-gradient-end: st-transparentize(-st-accent-color, ${fmt(accentTransparentizeEnd, 2)}) !important;
    border: 1px solid st-transparentize(st-lighten(-st-accent-color, 18%), 0.74) !important;
    box-shadow: 0 1px 4px st-transparentize(-st-accent-color, ${fmt(accentGlowAlpha, 2)}) !important;
}`);
    }

    if (cfg.styleNotifications) {
        const notifR = Math.max(8, Math.min(28, Math.round(cfg.notificationCornerRadius ?? 18)));
        const isEco = cfg.effectiveTier === 'eco';
        const lift = Math.round(clamp(notifGlass, 0.04, 0.30) * 60);

        // Drawer cards (.message-list .message) stack in Z-order: give them high-opacity
        // smoked glass backing so underlying stacked text/avatars never bleed through.
        const frontStart = isEco
            ? `rgba(${44 + lift}, ${44 + lift}, ${52 + lift}, 0.99)`
            : `rgba(${34 + lift}, ${34 + lift}, ${42 + lift}, 0.94)`;
        const frontEnd = isEco
            ? 'rgba(36, 36, 43, 0.99)'
            : 'rgba(24, 24, 30, 0.93)';
        const frontHoverStart = isEco
            ? `rgba(${52 + lift}, ${52 + lift}, ${61 + lift}, 0.99)`
            : `rgba(${44 + lift}, ${44 + lift}, ${53 + lift}, 0.96)`;
        const frontHoverEnd = isEco
            ? 'rgba(42, 42, 50, 0.99)'
            : 'rgba(31, 31, 38, 0.95)';

        const secondStart = isEco ? 'rgba(36, 36, 43, 0.98)' : 'rgba(28, 28, 35, 0.92)';
        const secondEnd = isEco ? 'rgba(30, 30, 36, 0.98)' : 'rgba(21, 21, 27, 0.91)';
        const lowerStart = isEco ? 'rgba(29, 29, 35, 0.97)' : 'rgba(22, 22, 28, 0.88)';
        const lowerEnd = isEco ? 'rgba(25, 25, 30, 0.97)' : 'rgba(17, 17, 22, 0.87)';

        // Floating toast banners never stack over another card's text: keep airy glass when blurred.
        const bannerStart = isEco
            ? `rgba(${42 + lift}, ${42 + lift}, ${50 + lift}, 0.96)`
            : `rgba(${34 + lift}, ${34 + lift}, ${42 + lift}, 0.78)`;
        const bannerEnd = isEco
            ? 'rgba(32, 32, 39, 0.96)'
            : 'rgba(22, 22, 28, 0.72)';
        const bannerHoverStart = isEco
            ? `rgba(${50 + lift}, ${50 + lift}, ${59 + lift}, 0.98)`
            : `rgba(${44 + lift}, ${44 + lift}, ${54 + lift}, 0.84)`;
        const bannerHoverEnd = isEco
            ? 'rgba(38, 38, 46, 0.98)'
            : 'rgba(29, 29, 36, 0.78)';

        const borderFront = fmt(panelBorder);
        const borderHover = fmt(clamp(panelBorder + 0.05, 0, 0.30));
        const borderSecond = fmt(panelBorder * 0.65);
        const borderLower = fmt(panelBorder * 0.45);

        sections.push(`/* === Distinct Raised Smoked-Glass Notification Drawer Cards (Occludes Stack) === */
.bms-popup-background-dark .message-list .message,
.bms-popup-surface-dark .message-list .message,
.message-list .message {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${frontStart} !important;
    background-gradient-end: ${frontEnd} !important;
    border: 1px solid rgba(255, 255, 255, ${borderFront}) !important;
    border-radius: ${notifR}px !important;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.26) !important;
    margin-bottom: 6px !important;
}

.bms-popup-background-dark .message-list .message:hover,
.bms-popup-surface-dark .message-list .message:hover,
.message-list .message:hover {
    background-gradient-start: ${frontHoverStart} !important;
    background-gradient-end: ${frontHoverEnd} !important;
    border-color: rgba(255, 255, 255, ${borderHover}) !important;
}

/* Stacked notification depth cards */
.bms-popup-background-dark .message-list .message:second-in-stack,
.bms-popup-surface-dark .message-list .message:second-in-stack,
.message-list .message:second-in-stack {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${secondStart} !important;
    background-gradient-end: ${secondEnd} !important;
    border: 1px solid rgba(255, 255, 255, ${borderSecond}) !important;
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.22) !important;
}

.bms-popup-background-dark .message-list .message:lower-in-stack,
.bms-popup-surface-dark .message-list .message:lower-in-stack,
.message-list .message:lower-in-stack {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${lowerStart} !important;
    background-gradient-end: ${lowerEnd} !important;
    border: 1px solid rgba(255, 255, 255, ${borderLower}) !important;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18) !important;
}

/* Standalone floating notification toast banners */
.bms-popup-background-dark .notification-banner,
.bms-popup-surface-dark .notification-banner,
.notification-banner {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${bannerStart} !important;
    background-gradient-end: ${bannerEnd} !important;
    border: 1px solid rgba(255, 255, 255, ${borderFront}) !important;
    border-radius: ${notifR}px !important;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.26) !important;
    margin-bottom: 6px !important;
}

.bms-popup-background-dark .notification-banner:hover,
.bms-popup-surface-dark .notification-banner:hover,
.notification-banner:hover {
    background-gradient-start: ${bannerHoverStart} !important;
    background-gradient-end: ${bannerHoverEnd} !important;
    border-color: rgba(255, 255, 255, ${borderHover}) !important;
}

/* Notification close & expand circular glass pills */
.bms-popup-background-dark .message .message-header .message-close-button,
.bms-popup-background-dark .message .message-header .message-expand-button,
.bms-popup-background-dark .message-notification-group .message-collapse-button,
.message .message-header .message-close-button,
.message .message-header .message-expand-button,
.message-notification-group .message-collapse-button {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(255, 255, 255, 0.12) !important;
    background-gradient-end: rgba(255, 255, 255, 0.04) !important;
    border: 1px solid rgba(255, 255, 255, 0.06) !important;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.22) !important;
}

/* Calendar / Events / Weather recessed smoked glass cards */
.bms-popup-background-dark .events-button,
.bms-popup-background-dark .world-clocks-button,
.bms-popup-background-dark .weather-button,
.events-button,
.world-clocks-button,
.weather-button {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(0, 0, 0, 0.16) !important;
    background-gradient-end: rgba(255, 255, 255, 0.04) !important;
    border: 1px solid rgba(255, 255, 255, 0.04) !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.28) !important;
}

.bms-popup-background-dark .events-button:hover,
.bms-popup-background-dark .world-clocks-button:hover,
.bms-popup-background-dark .weather-button:hover,
.events-button:hover,
.world-clocks-button:hover,
.weather-button:hover {
    background-gradient-start: rgba(0, 0, 0, 0.08) !important;
    background-gradient-end: rgba(255, 255, 255, 0.08) !important;
    border-color: rgba(255, 255, 255, 0.065) !important;
}`);
    }

    if (cfg.dockSeparatorResize !== false) {
        sections.push(`/* === Dock Separator Live Resize Handle Feedback === */
.dock-separator.rms-separator-hover,
.dash-separator.rms-separator-hover {
    background-color: rgba(255, 255, 255, 0.55) !important;
    transition-duration: 120ms;
}

.dock-separator.rms-separator-dragging,
.dash-separator.rms-separator-dragging {
    background-color: -st-accent-color !important;
    transition-duration: 80ms;
}`);
    }

    if (cfg.styleDhruva !== false && cfg.glassControls) {
        sections.push(`/* === Dhruva Dock Liquid-Neumorphic Glass Menus & Music Pill === */
/* Remove permanent running-app background squares when hover-zoom is disabled */
#Dhruva .dock-hover-bg {
    background-color: transparent !important;
}

#Dhruva StButton:hover .dock-hover-bg {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(255, 255, 255, ${fmt(panelHi * 0.70)}) !important;
    background-gradient-end: rgba(255, 255, 255, ${fmt(panelHi * 0.22)}) !important;
    box-shadow: inset 0 1px 1px rgba(255, 255, 255, ${fmt(panelHi * 0.62)}) !important;
}

.context-menu-action-btn:hover,
.context-menu-action-btn:focus {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(255, 255, 255, 0.10) !important;
    background-gradient-end: rgba(255, 255, 255, 0.035) !important;
    border-radius: 10px;
    box-shadow: none !important;
}

.context-menu-action-btn:active {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(0, 0, 0, 0.14) !important;
    background-gradient-end: rgba(255, 255, 255, 0.05) !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.28) !important;
}

.context-menu-thumb-btn {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(255, 255, 255, 0.08) !important;
    background-gradient-end: rgba(255, 255, 255, 0.025) !important;
    border: 1px solid rgba(255, 255, 255, 0.08) !important;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.24) !important;
}

.context-menu-thumb-btn:hover,
.context-menu-thumb-btn:focus {
    background-gradient-start: rgba(255, 255, 255, 0.14) !important;
    background-gradient-end: rgba(255, 255, 255, 0.05) !important;
    border-color: rgba(255, 255, 255, 0.16) !important;
    box-shadow: 0 3px 10px rgba(0, 0, 0, 0.34) !important;
}

.context-menu-win-control-btn {
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(255, 255, 255, 0.12) !important;
    background-gradient-end: rgba(255, 255, 255, 0.04) !important;
    border: 1px solid rgba(255, 255, 255, 0.06) !important;
    box-shadow: 0 1px 3px rgba(0, 0, 0, ${fmt(shadow)}) !important;
}

.context-menu-win-control-btn:hover,
.context-menu-win-control-btn:focus {
    border-color: rgba(255, 255, 255, 0.14) !important;
    box-shadow: 0 2px 5px rgba(0, 0, 0, ${fmt(clamp(shadow + 0.06, 0, 0.5))}) !important;
}

.context-menu-win-control-btn:active {
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, ${fmt(clamp(depth + 0.04, 0, 0.65))}) !important;
}

.context-menu-checkbox-box.checked {
    border-color: st-lighten(-st-accent-color, 12%) !important;
    background-color: -st-accent-color !important;
}

.dhruva-music-pill {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(0, 0, 0, ${fmt(clamp(depth * 0.52, 0, 0.35))}) !important;
    background-gradient-end: rgba(255, 255, 255, 0.045) !important;
    border: 1px solid rgba(255, 255, 255, ${fmt(clamp(panelBorder * 0.65, 0.04, 0.18))}) !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, ${fmt(clamp(depth * 0.9, 0, 0.55))}) !important;
}

.dhruva-music-btn {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: rgba(255, 255, 255, 0.10) !important;
    background-gradient-end: rgba(255, 255, 255, 0.03) !important;
    border: 1px solid rgba(255, 255, 255, 0.05) !important;
    box-shadow: 0 1px 2px rgba(0, 0, 0, ${fmt(shadow)}) !important;
}

.dhruva-music-btn:hover {
    background-gradient-start: rgba(255, 255, 255, 0.16) !important;
    background-gradient-end: rgba(255, 255, 255, 0.06) !important;
    border-color: rgba(255, 255, 255, 0.10) !important;
}

.dhruva-music-btn:active {
    background-gradient-start: rgba(0, 0, 0, 0.14) !important;
    background-gradient-end: rgba(255, 255, 255, 0.05) !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, ${fmt(clamp(depth + 0.04, 0, 0.65))}) !important;
}`);
    }

    return sections.join('\n\n') + '\n';
}

export function readConfigFromSettings(settings, effectiveTier = 'quality') {
    return {
        effectiveTier,
        floatingPanel: settings.get_boolean('floating-panel'),
        panelMarginTop: settings.get_int('panel-margin-top'),
        panelMarginSides: settings.get_int('panel-margin-sides'),
        panelMarginBottom: settings.get_int('panel-margin-bottom'),
        panelCornerRadius: settings.get_int('panel-corner-radius'),
        panelBorderOpacity: settings.get_double('panel-border-opacity'),
        panelHighlightOpacity: settings.get_double('panel-highlight-opacity'),
        panelFallbackBackground: settings.get_boolean('panel-fallback-background'),
        panelBackgroundOpacity: settings.get_double('panel-background-opacity'),
        styleDockFallback: settings.get_boolean('style-dock-fallback'),
        dockSeparatorResize: settings.get_boolean('dock-separator-resize'),
        dockProportionalRadius: settings.get_boolean('dock-proportional-radius'),
        disablePanelCorners: settings.get_boolean('disable-panel-corners'),

        glassControls: settings.get_boolean('glass-controls'),
        neumorphicDepth: settings.get_double('neumorphic-depth'),
        accentOpacity: settings.get_double('accent-opacity'),
        shadowStrength: settings.get_double('shadow-strength'),
        subpanelRecessed: settings.get_boolean('subpanel-recessed'),
        styleNotifications: settings.get_boolean('style-notifications'),
        notificationCornerRadius: settings.get_int('notification-corner-radius'),
        notificationGlassStrength: settings.get_double('notification-glass-strength'),
        styleDhruva: settings.get_boolean('style-dhruva'),
        styleAstraMonitor: settings.get_boolean('style-astra-monitor'),
    };
}

export const STYLE_CLASSES = {
    FLOATING: STYLE_CLASS_FLOATING,
    CONTROLS: STYLE_CLASS_CONTROLS,
};

export class StyleGenerator {
    constructor(settings) {
        this._settings = settings;
        this._loadedFile = null;
        this._cacheDir = GLib.build_filenamev([GLib.get_user_cache_dir(), 'refract-my-shell']);
        this._cssPath = GLib.build_filenamev([this._cacheDir, 'generated.css']);
    }

    async apply(St, effectiveTier = 'quality') {
        const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
        const cfg = readConfigFromSettings(this._settings, effectiveTier);
        const css = buildCss(cfg);

        GLib.mkdir_with_parents(this._cacheDir, 0o755);
        GLib.file_set_contents(this._cssPath, css);

        const nextFile = Gio.File.new_for_path(this._cssPath);
        if (this._loadedFile) {
            try {
                theme.unload_stylesheet(this._loadedFile);
            } catch (_e) {
                // Ignore if already unloaded by theme reload
            }
            this._loadedFile = null;
        }

        theme.load_stylesheet(nextFile);
        this._loadedFile = nextFile;
    }

    remove(St) {
        if (!this._loadedFile)
            return;
        try {
            const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
            theme.unload_stylesheet(this._loadedFile);
        } catch (_e) {
            // Theme may already be torn down on disable
        }
        this._loadedFile = null;
    }
}
