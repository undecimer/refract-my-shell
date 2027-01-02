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

    const isLight = Boolean(cfg.isLight);
    const notifGlass = clamp(cfg.notificationGlassStrength, 0.04, 0.30);
    const panelBorder = clamp(cfg.panelBorderOpacity, 0, 0.25);
    const panelHi = clamp(cfg.panelHighlightOpacity, 0.02, 0.35);
    const panelBgAlpha = clamp(cfg.panelBackgroundOpacity ?? 0.92, 0.0, 1.0);
    const panelBgRgb = isLight ? '246, 246, 250' : '24, 24, 28';
    const panelBorderRgba = isLight
        ? `rgba(255, 255, 255, ${fmt(clamp(panelBorder * 3.8, 0.35, 0.65))})`
        : `rgba(255, 255, 255, ${fmt(panelBorder)})`;
    const panelShadowAlpha = isLight ? clamp(shadow * 0.70, 0.10, 0.24) : clamp(shadow + 0.02, 0, 0.45);
    const panelBgRule = cfg.panelFallbackBackground !== false
        ? `\n    background-color: rgba(${panelBgRgb}, ${fmt(panelBgAlpha)}) !important;`
        : '';

    const hiStart = isLight
        ? 'rgba(255, 255, 255, 0.68)'
        : `rgba(255, 255, 255, ${fmt(panelHi)})`;
    const hiEnd = isLight
        ? 'rgba(255, 255, 255, 0.38)'
        : `rgba(255, 255, 255, ${fmt(panelHi * 0.30)})`;
    const hiHoverStart = isLight
        ? 'rgba(255, 255, 255, 0.52)'
        : `rgba(255, 255, 255, ${fmt(panelHi * 0.70)})`;
    const hiHoverEnd = isLight
        ? 'rgba(255, 255, 255, 0.26)'
        : `rgba(255, 255, 255, ${fmt(panelHi * 0.22)})`;
    const hiInset = isLight
        ? 'rgba(0, 0, 0, 0.11)'
        : `rgba(255, 255, 255, ${fmt(clamp(panelHi * 1.08, 0, 0.35))})`;
    const hiHoverInset = isLight
        ? 'rgba(0, 0, 0, 0.07)'
        : `rgba(255, 255, 255, ${fmt(panelHi * 0.62)})`;
    const panelHoverShadow = isLight
        ? `inset 0 0 0 1px ${hiHoverInset}`
        : `inset 0 1px 1px ${hiHoverInset}`;
    const panelActiveShadow = isLight
        ? `inset 0 0 0 1px ${hiInset}`
        : `inset 0 1px 1px ${hiInset}`;

    if (cfg.floatingPanel) {
        const panelR = Math.max(0, Math.round(cfg.panelCornerRadius));
        const btnR = computePanelButtonRadius(panelR);
        const lightPanelTextCss = isLight ? `

#panel.${STYLE_CLASS_FLOATING} .panel-button,
#panel.${STYLE_CLASS_FLOATING}:overview .panel-button,
#panel.${STYLE_CLASS_FLOATING} .panel-button.clock-display,
#panel.${STYLE_CLASS_FLOATING}:overview .panel-button.clock-display,
#panel.${STYLE_CLASS_FLOATING} .panel-button .clock,
#panel.${STYLE_CLASS_FLOATING}:overview .panel-button .clock,
#panel.${STYLE_CLASS_FLOATING} .panel-button .system-status-icon,
#panel.${STYLE_CLASS_FLOATING}:overview .panel-button .system-status-icon {
    color: #18181e !important;
    text-shadow: 0 1px 2px rgba(255, 255, 255, 0.45) !important;
    icon-shadow: none !important;
}

#panel.${STYLE_CLASS_FLOATING} .panel-button#panelActivities .workspace-dot,
#panel.${STYLE_CLASS_FLOATING}:overview .panel-button#panelActivities .workspace-dot {
    background-color: #18181e !important;
}

#panel.${STYLE_CLASS_FLOATING} .panel-button.screen-recording-indicator,
#panel.${STYLE_CLASS_FLOATING}:overview .panel-button.screen-recording-indicator,
#panel.${STYLE_CLASS_FLOATING} .panel-button.screen-sharing-indicator,
#panel.${STYLE_CLASS_FLOATING}:overview .panel-button.screen-sharing-indicator {
    color: #ffffff !important;
}

StWidget#DhruvaBackground.light-dash.plank-like-dock-bg,
#DhruvaBackground.light-dash.plank-like-dock-bg,
StWidget.light-dash.plank-like-dock-bg,
StWidget.light-dash .dash-background,
#dashtodockContainer #dash.light-dash .dash-background {
    border: 1px solid ${panelBorderRgba} !important;
    box-shadow: 0 2px 10px rgba(0, 0, 0, ${fmt(clamp(shadow * 0.75, 0.10, 0.24))}) !important;
}` : '';
        sections.push(`/* === Floating Top Bar Pill (Parent Frame) === */
#panel.${STYLE_CLASS_FLOATING} {
    margin: ${cfg.panelMarginTop}px ${cfg.panelMarginSides}px ${cfg.panelMarginBottom}px ${cfg.panelMarginSides}px !important;
    padding: 0 !important;
    border-radius: ${panelR}px !important;${panelBgRule}
    border: 1px solid ${panelBorderRgba} !important;
    box-shadow: 0 1px 5px rgba(0, 0, 0, ${fmt(panelShadowAlpha)}) !important;
    transition-duration: 0ms !important;
}

#panel.${STYLE_CLASS_FLOATING}.transparent-panel {
    margin: ${cfg.panelMarginTop}px ${cfg.panelMarginSides}px ${cfg.panelMarginBottom}px ${cfg.panelMarginSides}px !important;
    padding: 0 !important;
    border-radius: ${panelR}px !important;
    background-color: transparent !important;
    border: 1px solid ${panelBorderRgba} !important;
    box-shadow: 0 1px 5px rgba(0, 0, 0, ${fmt(panelShadowAlpha)}) !important;
    transition-duration: 0ms !important;
}

#panel.${STYLE_CLASS_FLOATING}.unlock-screen,
#panel.${STYLE_CLASS_FLOATING}.login-screen {
    background-color: transparent !important;
    border-color: transparent !important;
    box-shadow: none !important;
}${lightPanelTextCss}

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
    background-gradient-start: ${hiHoverStart} !important;
    background-gradient-end: ${hiHoverEnd} !important;
    box-shadow: ${panelHoverShadow} !important;
}

#panel.${STYLE_CLASS_FLOATING} .panel-button:active,
#panel.${STYLE_CLASS_FLOATING} .panel-button:checked,
#panel.${STYLE_CLASS_FLOATING} .panel-button:overview,
#panel.${STYLE_CLASS_FLOATING} .panel-button:focus {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${hiStart} !important;
    background-gradient-end: ${hiEnd} !important;
    box-shadow: ${panelActiveShadow} !important;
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
            const dockSepColor = isLight
                ? `rgba(0, 0, 0, ${fmt(clamp(panelBorder + 0.02, 0.06, 0.22))})`
                : `rgba(255, 255, 255, ${fmt(clamp(panelBorder + 0.04, 0.06, 0.25))})`;
            const dockShadowAlpha = isLight ? clamp(shadow * 0.72, 0, 0.30) : clamp(shadow + 0.06, 0, 0.45);
            sections.push(`/* === Standalone Smoked/Frosted-Glass Dock (Matches Floating Top Bar) === */
#dashtodockContainer #dash .dash-background,
#dashtodockContainer.dashtodock #dash .dash-background,
#dash .dash-background {
    background-color: rgba(${panelBgRgb}, ${fmt(panelBgAlpha)}) !important;
    border: 1px solid ${panelBorderRgba} !important;
    border-radius: ${dockRadius}px !important;
    box-shadow: 0 2px 8px rgba(0, 0, 0, ${fmt(dockShadowAlpha)}) !important;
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
    background-color: ${dockSepColor} !important;
}

#dashtodockContainer .dash-item-container .app-well-app:hover .overview-icon,
#dashtodockContainer .dash-item-container .show-apps:hover .overview-icon,
#dash .dash-item-container .app-well-app:hover .overview-icon,
#dash .dash-item-container .show-apps:hover .overview-icon {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${hiHoverStart} !important;
    background-gradient-end: ${hiHoverEnd} !important;
    border-radius: ${hoverRadius}px;
    box-shadow: inset 0 1px 1px ${hiHoverInset} !important;
}`);
        }
    }

    if (cfg.glassControls) {
        const bgCls = isLight ? '.bms-popup-background-light' : '.bms-popup-background-dark';
        const surfCls = isLight ? '.bms-popup-surface-light' : '.bms-popup-surface-dark';
        const astraSel = cfg.styleAstraMonitor
            ? `\n.astra-monitor-menu-button-box > StButton,\n${bgCls} .astra-monitor-menu-button-box > StButton,\n${surfCls} .astra-monitor-menu-button-box > StButton,\nStWidget${bgCls} .astra-monitor-menu-button-box > StButton,\nStWidget${surfCls} .astra-monitor-menu-button-box > StButton,`
            : '';
        const astraHoverSel = cfg.styleAstraMonitor
            ? `\n.astra-monitor-menu-button-box > StButton:hover,\n${bgCls} .astra-monitor-menu-button-box > StButton:hover,\n${surfCls} .astra-monitor-menu-button-box > StButton:hover,\nStWidget${bgCls} .astra-monitor-menu-button-box > StButton:hover,\nStWidget${surfCls} .astra-monitor-menu-button-box > StButton:hover,`
            : '';
        const astraActiveSel = cfg.styleAstraMonitor
            ? `\n.astra-monitor-menu-button-box > StButton:active,\n${bgCls} .astra-monitor-menu-button-box > StButton:active,\n${surfCls} .astra-monitor-menu-button-box > StButton:active,\nStWidget${bgCls} .astra-monitor-menu-button-box > StButton:active,\nStWidget${surfCls} .astra-monitor-menu-button-box > StButton:active,`
            : '';
        const astraFocusSel = cfg.styleAstraMonitor
            ? `\n.astra-monitor-menu-button-box > StButton:focus,\n${bgCls} .astra-monitor-menu-button-box > StButton:focus,\n${surfCls} .astra-monitor-menu-button-box > StButton:focus,\nStWidget${bgCls} .astra-monitor-menu-button-box > StButton:focus,\nStWidget${surfCls} .astra-monitor-menu-button-box > StButton:focus,`
            : '';

        const btnFg = isLight ? 'rgba(20, 20, 26, 0.92)' : 'rgba(255, 255, 255, 0.92)';
        const btnFgHover = isLight ? 'rgba(14, 14, 18, 0.98)' : 'rgba(255, 255, 255, 0.95)';
        const toggleOffFg = isLight ? 'rgba(20, 20, 26, 0.90)' : 'rgba(255, 255, 255, 0.86)';
        const toggleOffInsFg = isLight ? 'rgba(24, 24, 30, 0.58)' : 'rgba(255, 255, 255, 0.55)';
        const btnBg = isLight ? 'rgba(255, 255, 255, 0.72)' : 'rgba(255, 255, 255, 0.095)';
        const btnBorder = isLight ? 'rgba(0, 0, 0, 0.09)' : 'rgba(255, 255, 255, 0.06)';
        const btnShadow = isLight ? fmt(clamp(shadow * 0.55, 0, 0.22)) : fmt(shadow);
        const btnHoverBg = isLight ? 'rgba(255, 255, 255, 0.90)' : 'rgba(255, 255, 255, 0.155)';
        const btnHoverBorder = isLight ? 'rgba(0, 0, 0, 0.12)' : 'rgba(255, 255, 255, 0.09)';
        const btnActiveBg = isLight ? 'rgba(0, 0, 0, 0.10)' : 'rgba(0, 0, 0, 0.18)';
        const btnActiveInset = isLight ? fmt(clamp(depth * 0.50, 0, 0.28)) : fmt(clamp(depth + 0.04, 0, 0.65));

        const offStart = isLight ? 'rgba(255, 255, 255, 0.34)' : `rgba(0, 0, 0, ${fmt(clamp(depth * 0.55, 0, 0.4))})`;
        const offEnd = isLight ? 'rgba(255, 255, 255, 0.58)' : 'rgba(255, 255, 255, 0.04)';
        const offBorder = isLight ? 'rgba(0, 0, 0, 0.08)' : 'rgba(255, 255, 255, 0.035)';
        const offInset = isLight ? fmt(clamp(depth * 0.34, 0, 0.14)) : fmt(depth);
        const offHoverStart = isLight ? 'rgba(255, 255, 255, 0.52)' : `rgba(0, 0, 0, ${fmt(clamp(depth * 0.28, 0, 0.25))})`;
        const offHoverEnd = isLight ? 'rgba(255, 255, 255, 0.74)' : 'rgba(255, 255, 255, 0.08)';
        const offHoverBorder = isLight ? 'rgba(0, 0, 0, 0.11)' : 'rgba(255, 255, 255, 0.06)';
        const offActiveStart = isLight ? `rgba(0, 0, 0, ${fmt(clamp(depth * 0.30, 0, 0.20))})` : `rgba(0, 0, 0, ${fmt(clamp(depth * 0.75, 0, 0.5))})`;
        const offActiveEnd = isLight ? 'rgba(255, 255, 255, 0.38)' : 'rgba(255, 255, 255, 0.03)';

        const menuOffStart = isLight ? 'rgba(255, 255, 255, 0.38)' : `rgba(0, 0, 0, ${fmt(clamp(depth * 0.42, 0, 0.35))})`;
        const menuOffEnd = isLight ? 'rgba(255, 255, 255, 0.62)' : 'rgba(255, 255, 255, 0.05)';
        const menuOffLeft = isLight ? 'rgba(0, 0, 0, 0.10)' : 'rgba(255, 255, 255, 0.055)';
        const menuOffHoverStart = isLight ? 'rgba(255, 255, 255, 0.56)' : 'rgba(0, 0, 0, 0.05)';
        const menuOffHoverEnd = isLight ? 'rgba(255, 255, 255, 0.78)' : 'rgba(255, 255, 255, 0.09)';

        const accentInsAlpha = fmt(clamp(accentTransparentizeEnd + 0.08, 0.16, 0.82), 2);
        const sliderBg = isLight ? 'rgba(0, 0, 0, 0.16)' : 'rgba(0, 0, 0, 0.22)';
        const sliderActiveBg = isLight ? 'st-transparentize(-st-accent-color, 0.10)' : 'st-transparentize(-st-accent-color, 0.14)';
        const sliderExtra = isLight
            ? '\n    -slider-handle-border-width: 1px;\n    -slider-handle-border-color: rgba(0, 0, 0, 0.18);'
            : '';
        const itemHoverStart = isLight ? 'rgba(0, 0, 0, 0.065)' : 'rgba(255, 255, 255, 0.10)';
        const itemHoverEnd = isLight ? 'rgba(0, 0, 0, 0.025)' : 'rgba(255, 255, 255, 0.035)';
        const itemActiveStart = isLight ? 'rgba(0, 0, 0, 0.10)' : 'rgba(0, 0, 0, 0.14)';
        const itemActiveEnd = isLight ? 'rgba(255, 255, 255, 0.30)' : 'rgba(255, 255, 255, 0.05)';
        const itemActiveInset = isLight ? '0.14' : '0.28';
        const sepColor = isLight ? 'rgba(0, 0, 0, 0.09)' : 'rgba(255, 255, 255, 0.07)';

        const actionBtnBg = isLight ? 'rgba(255, 255, 255, 0.74)' : 'rgba(255, 255, 255, 0.11)';
        const actionBtnHoverBg = isLight ? 'rgba(255, 255, 255, 0.90)' : 'rgba(255, 255, 255, 0.18)';
        const actionBtnActiveBg = isLight ? 'rgba(0, 0, 0, 0.10)' : 'rgba(0, 0, 0, 0.22)';
        const actionBtnInsFg = isLight ? 'rgba(24, 24, 30, 0.42)' : 'rgba(255, 255, 255, 0.40)';
        const actionBtnInsBg = isLight ? 'rgba(255, 255, 255, 0.38)' : 'rgba(255, 255, 255, 0.05)';

        const lightSurfaceVeils = (isLight && cfg.effectiveTier !== 'eco') ? `

/* === Light Mode Frosted Glass Surface Veils (Readable over Dark Backdrops) === */
${bgCls} .modal-dialog,
${surfCls} .modal-dialog,
${bgCls} .run-dialog,
${surfCls} .run-dialog,
${bgCls} .clipboard-dialog,
${surfCls} .clipboard-dialog,
StWidget${bgCls} .modal-dialog,
StWidget${surfCls} .modal-dialog,
StWidget${bgCls} .run-dialog,
StWidget${surfCls} .run-dialog,
StWidget${bgCls} .clipboard-dialog,
StWidget${surfCls} .clipboard-dialog {
    background-color: rgba(246, 248, 253, 0.56) !important;
    background-gradient-direction: none !important;
    color: rgba(20, 20, 26, 0.94) !important;
    border: 1px solid rgba(255, 255, 255, 0.72) !important;
}

${bgCls} .modal-dialog .message-dialog-title,
StWidget${bgCls} .modal-dialog .modal-dialog-content-box,
StWidget${bgCls} .modal-dialog .message-dialog-title,
StWidget${surfCls} .modal-dialog .message-dialog-title {
    color: rgba(20, 20, 26, 0.94) !important;
}

${bgCls} .modal-dialog .message-dialog-description,
StWidget${bgCls} .modal-dialog .message-dialog-description,
StWidget${surfCls} .modal-dialog .message-dialog-description {
    color: rgba(28, 28, 36, 0.80) !important;
}

${bgCls} .osd-window,
${surfCls} .osd-window,
${bgCls} .switcher-list,
${surfCls} .switcher-list,
${bgCls} .workspace-switcher,
${surfCls} .workspace-switcher,
StWidget${bgCls} .osd-window,
StWidget${surfCls} .osd-window,
StWidget${bgCls} .switcher-list,
StWidget${surfCls} .switcher-list,
StWidget${bgCls} .workspace-switcher,
StWidget${surfCls} .workspace-switcher {
    background-color: rgba(246, 248, 253, 0.44) !important;
    background-gradient-direction: none !important;
    color: rgba(20, 20, 26, 0.94) !important;
    border: 1px solid rgba(255, 255, 255, 0.65) !important;
}

StWidget${bgCls} .popup-menu-content,
StWidget${surfCls} .popup-menu-content,
StWidget${bgCls} .quick-settings,
StWidget${surfCls} .quick-settings {
    background-color: rgba(246, 248, 253, 0.24) !important;
    color: rgba(20, 20, 26, 0.92) !important;
    border-color: rgba(255, 255, 255, 0.65) !important;
}

StWidget${bgCls} .popup-menu-content.bms-popup-blur-parent,
StWidget${surfCls} .popup-menu-content.bms-popup-blur-parent,
StWidget${bgCls} .quick-settings.bms-popup-blur-parent,
StWidget${surfCls} .quick-settings.bms-popup-blur-parent {
    background-color: transparent !important;
    border-color: transparent !important;
}` : '';

        const lightAstraCss = (isLight && cfg.styleAstraMonitor) ? `

/* === Light Mode Astra Monitor High-Contrast Labels & Graphs === */
.astra-monitor-menu-header-centered,
.astra-monitor-menu-header-small,
.astra-monitor-menu-header-small-centered,
.astra-monitor-menu-label,
.astra-monitor-menu-value,
.astra-monitor-menu-value-left,
.astra-monitor-menu-cmd-name,
.astra-monitor-menu-cmd-name-full,
.astra-monitor-menu-cmd-usage,
.astra-monitor-menu-cmd-usage-centered,
.astra-monitor-menu-mem-usage,
.astra-monitor-menu-disk-activity,
.astra-monitor-menu-sensors-name,
.astra-monitor-menu-sensors-key,
.astra-monitor-menu-sub-header,
.astra-monitor-menu-sub-frequency-value,
.astra-monitor-menu-sub-percentage,
StWidget${bgCls} .astra-monitor-menu-header-centered,
StWidget${bgCls} .astra-monitor-menu-header-small,
StWidget${bgCls} .astra-monitor-menu-header-small-centered,
StWidget${bgCls} .astra-monitor-menu-label,
StWidget${bgCls} .astra-monitor-menu-value,
StWidget${bgCls} .astra-monitor-menu-value-left,
StWidget${bgCls} .astra-monitor-menu-cmd-name,
StWidget${bgCls} .astra-monitor-menu-cmd-name-full,
StWidget${bgCls} .astra-monitor-menu-cmd-usage,
StWidget${bgCls} .astra-monitor-menu-cmd-usage-centered,
StWidget${bgCls} .astra-monitor-menu-mem-usage,
StWidget${bgCls} .astra-monitor-menu-disk-activity,
StWidget${bgCls} .astra-monitor-menu-sensors-name,
StWidget${bgCls} .astra-monitor-menu-sensors-key,
StWidget${bgCls} .astra-monitor-menu-sub-header,
StWidget${bgCls} .astra-monitor-menu-sub-frequency-value,
StWidget${bgCls} .astra-monitor-menu-sub-percentage {
    color: rgba(20, 20, 26, 0.94) !important;
}

.astra-monitor-menu-key,
.astra-monitor-menu-key-light,
.astra-monitor-menu-key-mid,
.astra-monitor-menu-key-mid-center,
.astra-monitor-menu-unmonitored,
.astra-monitor-menu-unmonitored-light,
.astra-monitor-menu-cmd-description,
.astra-monitor-menu-sub-key,
.astra-monitor-menu-sub-core,
.astra-monitor-menu-sub-offline,
.astra-monitor-menu-sensors-adapter,
.astra-monitor-menu-sensors-label,
.astra-monitor-menu-sensors-icon,
.astra-monitor-menu-label-warning,
.astra-monitor-menu-special,
.astra-monitor-graph-label,
.astra-monitor-graph-label-light,
.astra-monitor-graph-label-then,
.astra-monitor-graph-label-then-light,
.astra-monitor-graph-label-now,
.astra-monitor-graph-label-now-light,
StWidget${bgCls} .astra-monitor-menu-key,
StWidget${bgCls} .astra-monitor-menu-key-light,
StWidget${bgCls} .astra-monitor-menu-key-mid,
StWidget${bgCls} .astra-monitor-menu-key-mid-center,
StWidget${bgCls} .astra-monitor-menu-unmonitored,
StWidget${bgCls} .astra-monitor-menu-unmonitored-light,
StWidget${bgCls} .astra-monitor-menu-cmd-description,
StWidget${bgCls} .astra-monitor-menu-sub-key,
StWidget${bgCls} .astra-monitor-menu-sub-core,
StWidget${bgCls} .astra-monitor-menu-sub-offline,
StWidget${bgCls} .astra-monitor-menu-sensors-adapter,
StWidget${bgCls} .astra-monitor-menu-sensors-label,
StWidget${bgCls} .astra-monitor-menu-sensors-icon,
StWidget${bgCls} .astra-monitor-menu-label-warning,
StWidget${bgCls} .astra-monitor-menu-special,
StWidget${bgCls} .astra-monitor-graph-label,
StWidget${bgCls} .astra-monitor-graph-label-light,
StWidget${bgCls} .astra-monitor-graph-label-then,
StWidget${bgCls} .astra-monitor-graph-label-then-light,
StWidget${bgCls} .astra-monitor-graph-label-now,
StWidget${bgCls} .astra-monitor-graph-label-now-light {
    color: rgba(34, 36, 46, 0.74) !important;
}

.astra-monitor-graph,
.astra-monitor-graph-mini,
.astra-monitor-bars-horizontal,
.astra-monitor-bars-horizontal-mini,
.astra-monitor-bars-vertical-mini,
StWidget${bgCls} .astra-monitor-graph,
StWidget${bgCls} .astra-monitor-graph-mini,
StWidget${bgCls} .astra-monitor-bars-horizontal,
StWidget${bgCls} .astra-monitor-bars-horizontal-mini,
StWidget${bgCls} .astra-monitor-bars-vertical-mini {
    border-color: rgba(0, 0, 0, 0.22) !important;
}

.astra-monitor-bg-light,
.astra-monitor-bg-dark,
StWidget${bgCls} .astra-monitor-bg-light,
StWidget${bgCls} .astra-monitor-bg-dark {
    background-color: rgba(255, 255, 255, 0.34) !important;
}` : '';

        // NOTE: libst/libcroco downgrades specificity on comma-separated rules if a lower-specificity
        // selector follows a higher-specificity one, so always order selectors strictly ascending!
        sections.push(`/* === Physical Liquid Neumorphism: Momentary Round Buttons === */
${astraSel}
.quick-slider .button,
.quick-slider .icon-button,
.quick-settings .icon-button,
.quick-settings .quick-settings-system-item .button,
.quick-settings .quick-settings-system-item .icon-button,
.quick-settings .quick-settings-system-item .power-item,
${bgCls} .quick-slider .button,
${bgCls} .quick-slider .icon-button,
${bgCls} .quick-settings .icon-button,
${bgCls} .quick-settings .quick-settings-system-item .button,
${bgCls} .quick-settings .quick-settings-system-item .icon-button,
${bgCls} .quick-settings .quick-settings-system-item .power-item,
StWidget${bgCls} .quick-slider .button,
StWidget${surfCls} .quick-slider .button,
StWidget${bgCls} .quick-slider .icon-button,
StWidget${surfCls} .quick-slider .icon-button,
StWidget${bgCls} .quick-settings .icon-button,
StWidget${surfCls} .quick-settings .icon-button,
StWidget${bgCls} .quick-settings .quick-settings-system-item .button,
StWidget${surfCls} .quick-settings .quick-settings-system-item .button,
StWidget${bgCls} .quick-settings .quick-settings-system-item .icon-button,
StWidget${surfCls} .quick-settings .quick-settings-system-item .icon-button,
StWidget${bgCls} .quick-settings .quick-settings-system-item .power-item,
StWidget${surfCls} .quick-settings .quick-settings-system-item .power-item {
    color: ${btnFg} !important;
    background-color: ${btnBg} !important;
    background-gradient-direction: none !important;
    border: 1px solid ${btnBorder} !important;
    box-shadow: 0 1px 3px rgba(0, 0, 0, ${btnShadow}) !important;
    transition-duration: 140ms;
}

${astraHoverSel}
.quick-slider .button:hover,
.quick-slider .icon-button:hover,
.quick-settings .icon-button:hover,
.quick-settings .quick-settings-system-item .button:hover,
.quick-settings .quick-settings-system-item .icon-button:hover,
.quick-settings .quick-settings-system-item .power-item:hover,
${bgCls} .quick-slider .button:hover,
${bgCls} .quick-slider .icon-button:hover,
${bgCls} .quick-settings .icon-button:hover,
${bgCls} .quick-settings .quick-settings-system-item .button:hover,
${bgCls} .quick-settings .quick-settings-system-item .icon-button:hover,
${bgCls} .quick-settings .quick-settings-system-item .power-item:hover,
StWidget${bgCls} .quick-slider .button:hover,
StWidget${surfCls} .quick-slider .button:hover,
StWidget${bgCls} .quick-slider .icon-button:hover,
StWidget${surfCls} .quick-slider .icon-button:hover,
StWidget${bgCls} .quick-settings .icon-button:hover,
StWidget${surfCls} .quick-settings .icon-button:hover,
StWidget${bgCls} .quick-settings .quick-settings-system-item .button:hover,
StWidget${surfCls} .quick-settings .quick-settings-system-item .button:hover,
StWidget${bgCls} .quick-settings .quick-settings-system-item .icon-button:hover,
StWidget${surfCls} .quick-settings .quick-settings-system-item .icon-button:hover,
StWidget${bgCls} .quick-settings .quick-settings-system-item .power-item:hover,
StWidget${surfCls} .quick-settings .quick-settings-system-item .power-item:hover {
    color: ${btnFgHover} !important;
    background-color: ${btnHoverBg} !important;
    background-gradient-direction: none !important;
    border-color: ${btnHoverBorder} !important;
    box-shadow: 0 1px 4px rgba(0, 0, 0, ${fmt(clamp(Number(btnShadow) + 0.04, 0, 0.5))}) !important;
}

${astraFocusSel}
.quick-slider .button:focus,
.quick-slider .icon-button:focus,
.quick-settings .icon-button:focus,
.quick-settings .quick-settings-system-item .button:focus,
.quick-settings .quick-settings-system-item .icon-button:focus,
.quick-settings .quick-settings-system-item .power-item:focus,
${bgCls} .quick-slider .button:focus,
${bgCls} .quick-slider .icon-button:focus,
${bgCls} .quick-settings .icon-button:focus,
${bgCls} .quick-settings .quick-settings-system-item .button:focus,
${bgCls} .quick-settings .quick-settings-system-item .icon-button:focus,
${bgCls} .quick-settings .quick-settings-system-item .power-item:focus,
StWidget${bgCls} .quick-slider .button:focus,
StWidget${surfCls} .quick-slider .button:focus,
StWidget${bgCls} .quick-slider .icon-button:focus,
StWidget${surfCls} .quick-slider .icon-button:focus,
StWidget${bgCls} .quick-settings .icon-button:focus,
StWidget${surfCls} .quick-settings .icon-button:focus,
StWidget${bgCls} .quick-settings .quick-settings-system-item .button:focus,
StWidget${surfCls} .quick-settings .quick-settings-system-item .button:focus,
StWidget${bgCls} .quick-settings .quick-settings-system-item .icon-button:focus,
StWidget${surfCls} .quick-settings .quick-settings-system-item .icon-button:focus,
StWidget${bgCls} .quick-settings .quick-settings-system-item .power-item:focus,
StWidget${surfCls} .quick-settings .quick-settings-system-item .power-item:focus {
    color: ${btnFgHover} !important;
    background-color: ${btnHoverBg} !important;
    background-gradient-direction: none !important;
    box-shadow: inset 0 0 0 2px st-transparentize(-st-accent-color, 0.18) !important;
}

${astraActiveSel}
.quick-slider .button:active,
.quick-slider .icon-button:active,
.quick-settings .icon-button:active,
.quick-settings .quick-settings-system-item .button:active,
.quick-settings .quick-settings-system-item .icon-button:active,
.quick-settings .quick-settings-system-item .power-item:active,
${bgCls} .quick-slider .button:active,
${bgCls} .quick-slider .icon-button:active,
${bgCls} .quick-settings .icon-button:active,
${bgCls} .quick-settings .quick-settings-system-item .button:active,
${bgCls} .quick-settings .quick-settings-system-item .icon-button:active,
${bgCls} .quick-settings .quick-settings-system-item .power-item:active,
StWidget${bgCls} .quick-slider .button:active,
StWidget${surfCls} .quick-slider .button:active,
StWidget${bgCls} .quick-slider .icon-button:active,
StWidget${surfCls} .quick-slider .icon-button:active,
StWidget${bgCls} .quick-settings .icon-button:active,
StWidget${surfCls} .quick-settings .icon-button:active,
StWidget${bgCls} .quick-settings .quick-settings-system-item .button:active,
StWidget${surfCls} .quick-settings .quick-settings-system-item .button:active,
StWidget${bgCls} .quick-settings .quick-settings-system-item .icon-button:active,
StWidget${surfCls} .quick-settings .quick-settings-system-item .icon-button:active,
StWidget${bgCls} .quick-settings .quick-settings-system-item .power-item:active,
StWidget${surfCls} .quick-settings .quick-settings-system-item .power-item:active {
    background-color: ${btnActiveBg} !important;
    background-gradient-direction: none !important;
    border-color: ${btnBorder} !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, ${btnActiveInset}) !important;
}

/* === Modal Dialog & Notification Action Glass Buttons === */
.notification-button,
.modal-dialog .button,
.modal-dialog .modal-dialog-button-box .modal-dialog-button,
.message-list-controls .message-list-clear-button,
StWidget${bgCls} .notification-button,
StWidget${surfCls} .notification-button,
StWidget${bgCls} .modal-dialog .button,
StWidget${surfCls} .modal-dialog .button,
StWidget${bgCls} .modal-dialog .modal-dialog-button-box .modal-dialog-button,
StWidget${surfCls} .modal-dialog .modal-dialog-button-box .modal-dialog-button,
StWidget${bgCls} .message-list-controls .message-list-clear-button,
StWidget${surfCls} .message-list-controls .message-list-clear-button {
    color: ${btnFg} !important;
    background-color: ${actionBtnBg} !important;
    background-gradient-direction: none !important;
    border: 1px solid ${btnBorder} !important;
    box-shadow: 0 1px 3px rgba(0, 0, 0, ${btnShadow}) !important;
    transition-duration: 140ms;
}

.notification-button:hover,
.modal-dialog .button:hover,
.modal-dialog .modal-dialog-button-box .modal-dialog-button:hover,
.message-list-controls .message-list-clear-button:hover,
StWidget${bgCls} .notification-button:hover,
StWidget${surfCls} .notification-button:hover,
StWidget${bgCls} .modal-dialog .button:hover,
StWidget${surfCls} .modal-dialog .button:hover,
StWidget${bgCls} .modal-dialog .modal-dialog-button-box .modal-dialog-button:hover,
StWidget${surfCls} .modal-dialog .modal-dialog-button-box .modal-dialog-button:hover,
StWidget${bgCls} .message-list-controls .message-list-clear-button:hover,
StWidget${surfCls} .message-list-controls .message-list-clear-button:hover {
    color: ${btnFgHover} !important;
    background-color: ${actionBtnHoverBg} !important;
    background-gradient-direction: none !important;
    border-color: ${btnHoverBorder} !important;
}

.modal-dialog .button:focus,
.modal-dialog .modal-dialog-button-box .modal-dialog-button:focus,
.message-list-controls .message-list-clear-button:focus,
StWidget${bgCls} .modal-dialog .button:focus,
StWidget${surfCls} .modal-dialog .button:focus,
StWidget${bgCls} .modal-dialog .modal-dialog-button-box .modal-dialog-button:focus,
StWidget${surfCls} .modal-dialog .modal-dialog-button-box .modal-dialog-button:focus,
StWidget${bgCls} .message-list-controls .message-list-clear-button:focus,
StWidget${surfCls} .message-list-controls .message-list-clear-button:focus {
    color: ${btnFgHover} !important;
    background-color: ${actionBtnHoverBg} !important;
    background-gradient-direction: none !important;
    box-shadow: inset 0 0 0 2px st-transparentize(-st-accent-color, 0.18) !important;
}

.notification-button:active,
.modal-dialog .button:active,
.modal-dialog .modal-dialog-button-box .modal-dialog-button:active,
.message-list-controls .message-list-clear-button:active,
StWidget${bgCls} .notification-button:active,
StWidget${surfCls} .notification-button:active,
StWidget${bgCls} .modal-dialog .button:active,
StWidget${surfCls} .modal-dialog .button:active,
StWidget${bgCls} .modal-dialog .modal-dialog-button-box .modal-dialog-button:active,
StWidget${surfCls} .modal-dialog .modal-dialog-button-box .modal-dialog-button:active,
StWidget${bgCls} .message-list-controls .message-list-clear-button:active,
StWidget${surfCls} .message-list-controls .message-list-clear-button:active {
    background-color: ${actionBtnActiveBg} !important;
    background-gradient-direction: none !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, ${btnActiveInset}) !important;
}

.notification-button:insensitive,
.modal-dialog .button:insensitive,
.modal-dialog .modal-dialog-button-box .modal-dialog-button:insensitive,
.message-list-controls .message-list-clear-button:insensitive,
StWidget${bgCls} .notification-button:insensitive,
StWidget${surfCls} .notification-button:insensitive,
StWidget${bgCls} .modal-dialog .button:insensitive,
StWidget${surfCls} .modal-dialog .button:insensitive,
StWidget${bgCls} .modal-dialog .modal-dialog-button-box .modal-dialog-button:insensitive,
StWidget${surfCls} .modal-dialog .modal-dialog-button-box .modal-dialog-button:insensitive,
StWidget${bgCls} .message-list-controls .message-list-clear-button:insensitive,
StWidget${surfCls} .message-list-controls .message-list-clear-button:insensitive {
    color: ${actionBtnInsFg} !important;
    background-color: ${actionBtnInsBg} !important;
    background-gradient-direction: none !important;
    box-shadow: none !important;
}${lightSurfaceVeils}

/* === OFF Toggles: Recessed Glass Wells === */
.quick-settings .quick-toggle,
${bgCls} .quick-settings .quick-toggle,
StWidget${bgCls} .quick-settings .quick-toggle,
StWidget${surfCls} .quick-settings .quick-toggle {
    color: ${toggleOffFg} !important;
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${offStart} !important;
    background-gradient-end: ${offEnd} !important;
    border: 1px solid ${offBorder} !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, ${offInset}) !important;
    transition-duration: 140ms;
}

.quick-settings .quick-toggle:hover,
${bgCls} .quick-settings .quick-toggle:hover,
StWidget${bgCls} .quick-settings .quick-toggle:hover,
StWidget${surfCls} .quick-settings .quick-toggle:hover {
    color: ${btnFgHover} !important;
    background-gradient-start: ${offHoverStart} !important;
    background-gradient-end: ${offHoverEnd} !important;
    border-color: ${offHoverBorder} !important;
    box-shadow: inset 0 1px 2px rgba(0, 0, 0, ${fmt(clamp(Number(offInset) * 0.75, 0, 0.5))}) !important;
}

.quick-settings .quick-toggle:active,
${bgCls} .quick-settings .quick-toggle:active,
StWidget${bgCls} .quick-settings .quick-toggle:active,
StWidget${surfCls} .quick-settings .quick-toggle:active {
    background-gradient-start: ${offActiveStart} !important;
    background-gradient-end: ${offActiveEnd} !important;
    box-shadow: inset 0 2px 4px rgba(0, 0, 0, ${fmt(clamp(Number(offInset) + 0.06, 0, 0.65))}) !important;
}

.quick-settings .quick-toggle:insensitive,
${bgCls} .quick-settings .quick-toggle:insensitive,
StWidget${bgCls} .quick-settings .quick-toggle:insensitive,
StWidget${surfCls} .quick-settings .quick-toggle:insensitive {
    color: ${toggleOffInsFg} !important;
}

.quick-settings .quick-toggle-has-menu .quick-toggle,
${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle,
StWidget${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle,
StWidget${surfCls} .quick-settings .quick-toggle-has-menu .quick-toggle {
    border-right: none !important;
}

.quick-settings .quick-toggle-has-menu .quick-toggle-menu-button,
${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button,
StWidget${bgCls} .quick-toggle-has-menu .quick-toggle-menu-button,
StWidget${surfCls} .quick-toggle-has-menu .quick-toggle-menu-button,
StWidget${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button,
StWidget${surfCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button {
    color: ${toggleOffFg} !important;
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${menuOffStart} !important;
    background-gradient-end: ${menuOffEnd} !important;
    border: 1px solid ${offBorder} !important;
    border-left: none !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, ${fmt(clamp(Number(offInset) * 0.92, 0, 0.6))}) !important;
    transition-duration: 140ms;
}

.quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:hover,
${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:hover,
StWidget${bgCls} .quick-toggle-has-menu .quick-toggle-menu-button:hover,
StWidget${surfCls} .quick-toggle-has-menu .quick-toggle-menu-button:hover,
StWidget${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:hover,
StWidget${surfCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:hover {
    background-gradient-start: ${menuOffHoverStart} !important;
    background-gradient-end: ${menuOffHoverEnd} !important;
    border-color: ${offHoverBorder} !important;
    box-shadow: inset 0 1px 2px rgba(0, 0, 0, ${fmt(clamp(Number(offInset) * 0.7, 0, 0.45))}) !important;
}

.quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:active,
${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:active,
StWidget${bgCls} .quick-toggle-has-menu .quick-toggle-menu-button:active,
StWidget${surfCls} .quick-toggle-has-menu .quick-toggle-menu-button:active,
StWidget${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:active,
StWidget${surfCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:active {
    background-gradient-start: ${offActiveStart} !important;
    background-gradient-end: ${offActiveEnd} !important;
    box-shadow: inset 0 2px 4px rgba(0, 0, 0, ${fmt(clamp(Number(offInset) + 0.06, 0, 0.65))}) !important;
}

.quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:insensitive,
${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:insensitive,
StWidget${bgCls} .quick-toggle-has-menu .quick-toggle-menu-button:insensitive,
StWidget${surfCls} .quick-toggle-has-menu .quick-toggle-menu-button:insensitive,
StWidget${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:insensitive,
StWidget${surfCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:insensitive {
    color: ${toggleOffInsFg} !important;
}

.quick-settings .quick-toggle-has-menu .quick-toggle-separator,
${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle-separator,
StWidget${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle-separator,
StWidget${surfCls} .quick-settings .quick-toggle-has-menu .quick-toggle-separator {
    width: 1px !important;
    margin: 1px 0 !important;
    background-color: ${menuOffLeft} !important;
}

/* === ON Toggles: Raised Backlit Translucent Accent Glass Keys === */
.quick-settings .quick-toggle:checked,
${bgCls} .quick-settings .quick-toggle:checked,
StWidget${bgCls} .quick-toggle:checked,
StWidget${surfCls} .quick-toggle:checked,
StWidget${bgCls} .quick-settings .quick-toggle:checked,
StWidget${surfCls} .quick-settings .quick-toggle:checked {
    color: -st-accent-fg-color !important;
    background-color: st-transparentize(-st-accent-color, ${fmt(accentTransparentizeStart, 2)}) !important;
    background-gradient-direction: none !important;
    border: 1px solid st-transparentize(st-lighten(-st-accent-color, 18%), 0.74) !important;
    box-shadow: 0 1px 4px st-transparentize(-st-accent-color, ${fmt(accentGlowAlpha, 2)}) !important;
}

.quick-settings .quick-toggle:checked:hover,
.quick-settings .quick-toggle:hover:checked,
${bgCls} .quick-settings .quick-toggle:checked:hover,
${bgCls} .quick-settings .quick-toggle:hover:checked,
StWidget${bgCls} .quick-settings .quick-toggle:checked:hover,
StWidget${bgCls} .quick-settings .quick-toggle:hover:checked,
StWidget${surfCls} .quick-settings .quick-toggle:checked:hover,
StWidget${surfCls} .quick-settings .quick-toggle:hover:checked {
    color: -st-accent-fg-color !important;
    background-color: st-transparentize(st-lighten(-st-accent-color, 6%), ${fmt(accentHoverStart, 2)}) !important;
    background-gradient-direction: none !important;
    border-color: st-transparentize(st-lighten(-st-accent-color, 24%), 0.66) !important;
    box-shadow: 0 2px 6px st-transparentize(-st-accent-color, ${fmt(clamp(accentGlowAlpha - 0.06, 0.45, 0.88), 2)}) !important;
}

.quick-settings .quick-toggle:checked:active,
.quick-settings .quick-toggle:active:checked,
${bgCls} .quick-settings .quick-toggle:checked:active,
${bgCls} .quick-settings .quick-toggle:active:checked,
StWidget${bgCls} .quick-settings .quick-toggle:checked:active,
StWidget${bgCls} .quick-settings .quick-toggle:active:checked,
StWidget${surfCls} .quick-settings .quick-toggle:checked:active,
StWidget${surfCls} .quick-settings .quick-toggle:active:checked {
    color: -st-accent-fg-color !important;
    background-color: st-transparentize(st-darken(-st-accent-color, 4%), ${fmt(accentActiveStart, 2)}) !important;
    background-gradient-direction: none !important;
    box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.28) !important;
}

.quick-settings .quick-toggle:checked:insensitive,
.quick-settings .quick-toggle:insensitive:checked,
StWidget${bgCls} .quick-toggle:checked:insensitive,
StWidget${bgCls} .quick-toggle:insensitive:checked,
StWidget${bgCls} .quick-settings .quick-toggle:checked:insensitive,
StWidget${bgCls} .quick-settings .quick-toggle:insensitive:checked,
StWidget${surfCls} .quick-settings .quick-toggle:checked:insensitive,
StWidget${surfCls} .quick-settings .quick-toggle:insensitive:checked {
    color: rgba(255, 255, 255, 0.84) !important;
    background-color: st-transparentize(-st-accent-color, ${accentInsAlpha}) !important;
    background-gradient-direction: none !important;
    border: 1px solid st-transparentize(st-lighten(-st-accent-color, 18%), 0.80) !important;
    box-shadow: none !important;
}

.quick-settings .quick-toggle-has-menu .quick-toggle:checked,
${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle:checked,
StWidget${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle:checked,
StWidget${surfCls} .quick-settings .quick-toggle-has-menu .quick-toggle:checked {
    border-right: none !important;
}

.quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked,
${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked,
StWidget${bgCls} .quick-toggle-has-menu .quick-toggle-menu-button:checked,
StWidget${surfCls} .quick-toggle-has-menu .quick-toggle-menu-button:checked,
StWidget${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked,
StWidget${surfCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked {
    color: -st-accent-fg-color !important;
    background-color: st-transparentize(-st-accent-color, ${fmt(accentTransparentizeStart, 2)}) !important;
    background-gradient-direction: none !important;
    border: 1px solid st-transparentize(st-lighten(-st-accent-color, 18%), 0.74) !important;
    border-left: none !important;
    box-shadow: 0 1px 4px st-transparentize(-st-accent-color, ${fmt(accentGlowAlpha, 2)}) !important;
}

.quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked:hover,
${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked:hover,
StWidget${bgCls} .quick-toggle-has-menu .quick-toggle-menu-button:checked:hover,
StWidget${surfCls} .quick-toggle-has-menu .quick-toggle-menu-button:checked:hover,
StWidget${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked:hover,
StWidget${surfCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked:hover {
    color: -st-accent-fg-color !important;
    background-color: st-transparentize(st-lighten(-st-accent-color, 6%), ${fmt(accentHoverStart, 2)}) !important;
    background-gradient-direction: none !important;
    border-color: st-transparentize(st-lighten(-st-accent-color, 24%), 0.66) !important;
    box-shadow: 0 2px 6px st-transparentize(-st-accent-color, ${fmt(clamp(accentGlowAlpha - 0.06, 0.45, 0.88), 2)}) !important;
}

.quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked:insensitive,
.quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:insensitive:checked,
StWidget${bgCls} .quick-toggle-has-menu .quick-toggle-menu-button:checked:insensitive,
StWidget${bgCls} .quick-toggle-has-menu .quick-toggle-menu-button:insensitive:checked,
StWidget${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked:insensitive,
StWidget${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:insensitive:checked,
StWidget${surfCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked:insensitive,
StWidget${surfCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:insensitive:checked {
    color: rgba(255, 255, 255, 0.84) !important;
    background-color: st-transparentize(-st-accent-color, ${accentInsAlpha}) !important;
    background-gradient-direction: none !important;
    border: 1px solid st-transparentize(st-lighten(-st-accent-color, 18%), 0.80) !important;
    border-left: none !important;
    box-shadow: none !important;
}

.quick-settings .quick-toggle-has-menu:checked .quick-toggle-separator,
${bgCls} .quick-settings .quick-toggle-has-menu:checked .quick-toggle-separator,
StWidget${bgCls} .quick-settings .quick-toggle-has-menu:checked .quick-toggle-separator,
StWidget${surfCls} .quick-settings .quick-toggle-has-menu:checked .quick-toggle-separator {
    width: 1px !important;
    margin: 1px 0 !important;
    background-color: rgba(255, 255, 255, 0.22) !important;
}

.quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked:active,
${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked:active,
StWidget${bgCls} .quick-toggle-has-menu .quick-toggle-menu-button:checked:active,
StWidget${surfCls} .quick-toggle-has-menu .quick-toggle-menu-button:checked:active,
StWidget${bgCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked:active,
StWidget${surfCls} .quick-settings .quick-toggle-has-menu .quick-toggle-menu-button:checked:active {
    background-color: st-transparentize(st-darken(-st-accent-color, 4%), ${fmt(accentActiveStart, 2)}) !important;
    background-gradient-direction: none !important;
    box-shadow: inset 0 1px 4px rgba(0, 0, 0, 0.28) !important;
}

/* === Slider, Calendar Today & Popup Menu Rows === */
.quick-settings .slider,
${bgCls} .quick-settings .slider,
StWidget${bgCls} .quick-settings .slider,
StWidget${surfCls} .quick-settings .slider,
StWidget${bgCls} .quick-settings .slider:hover,
StWidget${bgCls} .quick-settings .slider:active {
    color: #ffffff !important;
    -barlevel-background-color: ${sliderBg} !important;
    -barlevel-active-background-color: ${sliderActiveBg} !important;
    -barlevel-border-color: transparent !important;
    -barlevel-active-border-color: transparent !important;${sliderExtra}
}

.calendar .calendar-day.calendar-today,
.calendar .calendar-day.calendar-today:selected,
.calendar .calendar-day.calendar-today:checked,
${bgCls} .calendar .calendar-day.calendar-today,
${bgCls} .calendar .calendar-day.calendar-today:selected,
${bgCls} .calendar .calendar-day.calendar-today:checked,
StWidget${bgCls} .calendar .calendar-day.calendar-today,
StWidget${bgCls} .calendar .calendar-day.calendar-today:selected,
StWidget${bgCls} .calendar .calendar-day.calendar-today:checked {
    color: -st-accent-fg-color !important;
    background-color: st-transparentize(-st-accent-color, ${fmt(accentTransparentizeStart, 2)}) !important;
    background-gradient-direction: none !important;
    border: 1px solid st-transparentize(st-lighten(-st-accent-color, 18%), 0.74) !important;
    box-shadow: 0 1px 4px st-transparentize(-st-accent-color, ${fmt(accentGlowAlpha, 2)}) !important;
}

.popup-menu-item,
.quick-toggle-menu .popup-menu-item,
${bgCls} .popup-menu-item,
${bgCls} .quick-toggle-menu .popup-menu-item {
    border-radius: 10px;
}

.popup-menu-item:hover,
.quick-toggle-menu .popup-menu-item:hover,
${bgCls} .popup-menu-item:hover,
${bgCls} .quick-toggle-menu .popup-menu-item:hover {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${itemHoverStart} !important;
    background-gradient-end: ${itemHoverEnd} !important;
    box-shadow: none !important;
}

.popup-menu-item:active,
.quick-toggle-menu .popup-menu-item:active,
${bgCls} .popup-menu-item:active,
${bgCls} .quick-toggle-menu .popup-menu-item:active {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${itemActiveStart} !important;
    background-gradient-end: ${itemActiveEnd} !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, ${itemActiveInset}) !important;
}

.popup-separator-menu-item .popup-separator-menu-item-separator,
${bgCls} .popup-separator-menu-item .popup-separator-menu-item-separator {
    background-color: ${sepColor} !important;
}${lightAstraCss}`);
    }

    if (cfg.subpanelRecessed) {
        const bgCls = isLight ? '.bms-popup-background-light' : '.bms-popup-background-dark';
        const surfCls = isLight ? '.bms-popup-surface-light' : '.bms-popup-surface-dark';
        const subStart = isLight ? 'rgba(255, 255, 255, 0.36)' : 'rgba(0, 0, 0, 0.20)';
        const subEnd = isLight ? 'rgba(255, 255, 255, 0.56)' : 'rgba(255, 255, 255, 0.025)';
        const subBorder = isLight ? 'rgba(0, 0, 0, 0.08)' : 'rgba(255, 255, 255, 0.04)';
        const subShadow = isLight ? '0.09' : '0.32';
        const iconFg = isLight ? 'rgba(20, 20, 26, 0.90)' : 'rgba(255, 255, 255, 0.88)';
        const iconStart = isLight ? 'rgba(255, 255, 255, 0.50)' : 'rgba(0, 0, 0, 0.16)';
        const iconEnd = isLight ? 'rgba(255, 255, 255, 0.72)' : 'rgba(255, 255, 255, 0.04)';
        const iconBorder = isLight ? 'rgba(0, 0, 0, 0.07)' : 'rgba(255, 255, 255, 0.035)';
        const iconShadow = isLight ? '0.09' : '0.28';

        sections.push(`/* === Recessed Glass Quick Settings Subpanels === */
.quick-toggle-menu,
.quick-settings .quick-toggle-menu,
${bgCls} .quick-toggle-menu,
${surfCls} .quick-toggle-menu,
${bgCls} .quick-settings .quick-toggle-menu,
${surfCls} .quick-settings .quick-toggle-menu,
StWidget${bgCls} .quick-settings .quick-toggle-menu,
StWidget${surfCls} .quick-settings .quick-toggle-menu {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${subStart} !important;
    background-gradient-end: ${subEnd} !important;
    border: 1px solid ${subBorder} !important;
    border-radius: 18px !important;
    box-shadow: inset 0 1px 4px rgba(0, 0, 0, ${subShadow}) !important;
}

.quick-toggle-menu .header .icon,
${bgCls} .quick-toggle-menu .header .icon,
${surfCls} .quick-toggle-menu .header .icon,
StWidget${bgCls} .quick-toggle-menu .header .icon,
StWidget${surfCls} .quick-toggle-menu .header .icon {
    color: ${iconFg} !important;
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${iconStart} !important;
    background-gradient-end: ${iconEnd} !important;
    border: 1px solid ${iconBorder} !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, ${iconShadow}) !important;
}

.quick-toggle-menu .header .icon.active,
${bgCls} .quick-toggle-menu .header .icon.active,
${surfCls} .quick-toggle-menu .header .icon.active,
StWidget${bgCls} .quick-toggle-menu .header .icon.active,
StWidget${surfCls} .quick-toggle-menu .header .icon.active {
    color: -st-accent-fg-color !important;
    background-color: st-transparentize(-st-accent-color, ${fmt(accentTransparentizeStart, 2)}) !important;
    background-gradient-direction: none !important;
    border: 1px solid st-transparentize(st-lighten(-st-accent-color, 18%), 0.74) !important;
    box-shadow: 0 1px 4px st-transparentize(-st-accent-color, ${fmt(accentGlowAlpha, 2)}) !important;
}`);
    }

    if (cfg.styleNotifications) {
        const bgCls = isLight ? '.bms-popup-background-light' : '.bms-popup-background-dark';
        const surfCls = isLight ? '.bms-popup-surface-light' : '.bms-popup-surface-dark';
        const notifR = Math.max(8, Math.min(28, Math.round(cfg.notificationCornerRadius ?? 18)));
        const isEco = cfg.effectiveTier === 'eco';
        const lift = Math.round(clamp(notifGlass, 0.04, 0.30) * 60);
        const liftSoft = Math.round(lift * 0.6);

        // Standalone / Eco high-opacity drawer cards so unmasked stacked text never bleeds through.
        const ecoFrontStart = isLight
            ? 'rgba(255, 255, 255, 0.98)'
            : `rgba(${44 + lift}, ${44 + lift}, ${52 + lift}, 0.98)`;
        const ecoFrontEnd = isLight
            ? 'rgba(244, 244, 248, 0.97)'
            : 'rgba(34, 34, 41, 0.97)';
        const ecoFrontHoverStart = isLight
            ? 'rgba(255, 255, 255, 1.00)'
            : `rgba(${52 + lift}, ${52 + lift}, ${61 + lift}, 0.99)`;
        const ecoFrontHoverEnd = isLight
            ? 'rgba(248, 248, 252, 0.99)'
            : 'rgba(42, 42, 50, 0.98)';
        const ecoSecondStart = isLight ? 'rgba(240, 240, 246, 0.97)' : 'rgba(36, 36, 43, 0.97)';
        const ecoSecondEnd = isLight ? 'rgba(232, 232, 239, 0.96)' : 'rgba(29, 29, 36, 0.96)';
        const ecoLowerStart = isLight ? 'rgba(228, 228, 236, 0.95)' : 'rgba(28, 28, 35, 0.95)';
        const ecoLowerEnd = isLight ? 'rgba(220, 220, 229, 0.95)' : 'rgba(23, 23, 29, 0.95)';

        // Blur my Shell active drawer cards: BMS StackMaskEffect masks overlap, so cards stay
        // genuinely frosted/translucent while absorbing the DateMenu top-edge refraction flare.
        const bmsFrontStart = isEco
            ? ecoFrontStart
            : (isLight ? 'rgba(255, 255, 255, 0.74)' : `rgba(${44 + lift}, ${46 + lift}, ${56 + lift}, 0.62)`);
        const bmsFrontEnd = isEco
            ? ecoFrontEnd
            : (isLight ? 'rgba(242, 244, 250, 0.64)' : `rgba(${28 + liftSoft}, ${30 + liftSoft}, ${38 + liftSoft}, 0.54)`);
        const bmsFrontHoverStart = isEco
            ? ecoFrontHoverStart
            : (isLight ? 'rgba(255, 255, 255, 0.84)' : `rgba(${54 + lift}, ${56 + lift}, ${68 + lift}, 0.68)`);
        const bmsFrontHoverEnd = isEco
            ? ecoFrontHoverEnd
            : (isLight ? 'rgba(246, 248, 252, 0.74)' : `rgba(${36 + liftSoft}, ${38 + liftSoft}, ${48 + liftSoft}, 0.60)`);
        const bmsSecondStart = isEco
            ? ecoSecondStart
            : (isLight ? 'rgba(238, 240, 247, 0.58)' : 'rgba(34, 36, 45, 0.46)');
        const bmsSecondEnd = isEco
            ? ecoSecondEnd
            : (isLight ? 'rgba(226, 229, 238, 0.50)' : 'rgba(22, 24, 31, 0.40)');
        const bmsLowerStart = isEco
            ? ecoLowerStart
            : (isLight ? 'rgba(222, 225, 235, 0.44)' : 'rgba(24, 26, 34, 0.34)');
        const bmsLowerEnd = isEco
            ? ecoLowerEnd
            : (isLight ? 'rgba(212, 215, 226, 0.36)' : 'rgba(16, 17, 24, 0.28)');

        const bannerBg = isLight
            ? (isEco ? 'rgba(250, 250, 254, 0.97)' : 'rgba(248, 249, 254, 0.82)')
            : (isEco ? `rgba(${38 + liftSoft}, ${38 + liftSoft}, ${46 + liftSoft}, 0.96)` : `rgba(${28 + liftSoft}, ${28 + liftSoft}, ${36 + liftSoft}, 0.76)`);
        const bannerHoverBg = isLight
            ? (isEco ? 'rgba(255, 255, 255, 0.99)' : 'rgba(255, 255, 255, 0.88)')
            : (isEco ? `rgba(${46 + liftSoft}, ${46 + liftSoft}, ${54 + liftSoft}, 0.98)` : `rgba(${38 + liftSoft}, ${38 + liftSoft}, ${48 + liftSoft}, 0.82)`);

        const borderRgb = isLight ? '0, 0, 0' : '255, 255, 255';
        const borderScale = isLight ? 0.75 : 1.0;
        const borderFront = fmt(clamp(panelBorder * borderScale, 0, 0.25));
        const borderHover = fmt(clamp((panelBorder + 0.05) * borderScale, 0, 0.30));
        const borderSecond = fmt(panelBorder * 0.65 * borderScale);
        const borderLower = fmt(panelBorder * 0.45 * borderScale);
        const cardFg = isLight ? '\n    color: rgba(20, 20, 26, 0.92) !important;' : '';
        const cardInsetShadow = `inset 0 1px 1px rgba(255, 255, 255, ${isLight ? '0.72' : '0.14'})`;
        const bannerInsetShadow = `inset 0 1px 1px rgba(255, 255, 255, ${isLight ? '0.68' : '0.16'})`;
        const cardShadow = isLight ? '0.12' : '0.26';
        const secondShadow = isLight ? '0.09' : '0.22';
        const pillFg = isLight ? 'rgba(20, 20, 26, 0.90)' : 'rgba(255, 255, 255, 0.92)';
        const closeBg = isLight ? 'rgba(255, 255, 255, 0.74)' : 'rgba(255, 255, 255, 0.12)';
        const closeHoverBg = isLight ? 'rgba(255, 255, 255, 0.92)' : 'rgba(255, 255, 255, 0.20)';
        const closeActiveBg = isLight ? 'rgba(0, 0, 0, 0.10)' : 'rgba(0, 0, 0, 0.20)';
        const closeBorder = isLight ? 'rgba(0, 0, 0, 0.09)' : 'rgba(255, 255, 255, 0.06)';
        const closeHoverBorder = isLight ? 'rgba(0, 0, 0, 0.13)' : 'rgba(255, 255, 255, 0.10)';
        const evStart = isLight ? 'rgba(255, 255, 255, 0.38)' : 'rgba(0, 0, 0, 0.16)';
        const evEnd = isLight ? 'rgba(255, 255, 255, 0.58)' : 'rgba(255, 255, 255, 0.04)';
        const evBorder = isLight ? 'rgba(0, 0, 0, 0.08)' : 'rgba(255, 255, 255, 0.04)';
        const evShadow = isLight ? '0.08' : '0.28';
        const evHoverStart = isLight ? 'rgba(255, 255, 255, 0.54)' : 'rgba(0, 0, 0, 0.08)';
        const evHoverEnd = isLight ? 'rgba(255, 255, 255, 0.76)' : 'rgba(255, 255, 255, 0.08)';
        const evHoverBorder = isLight ? 'rgba(0, 0, 0, 0.11)' : 'rgba(255, 255, 255, 0.065)';

        const lightNotifTextCss = isLight ? `

/* Light Mode notification header & title contrast (overrides #b2b2b4) */
.message .message-header,
.message .message-header .message-header-content .event-time,
${bgCls} .message .message-header,
${surfCls} .message .message-header,
${bgCls} .message .message-header .message-header-content .event-time,
${surfCls} .message .message-header .message-header-content .event-time,
StWidget${bgCls} .message .message-header,
StWidget${surfCls} .message .message-header,
StWidget${bgCls} .message .message-header .message-header-content .event-time,
StWidget${surfCls} .message .message-header .message-header-content .event-time {
    color: rgba(34, 34, 42, 0.74) !important;
}

.message .message-header .message-header-content .message-source-title,
.message .message-box .message-content .message-title,
${bgCls} .message .message-header .message-header-content .message-source-title,
${surfCls} .message .message-header .message-header-content .message-source-title,
${bgCls} .message .message-box .message-content .message-title,
${surfCls} .message .message-box .message-content .message-title,
StWidget${bgCls} .message .message-header .message-header-content .message-source-title,
StWidget${surfCls} .message .message-header .message-header-content .message-source-title,
StWidget${bgCls} .message .message-box .message-content .message-title,
StWidget${surfCls} .message .message-box .message-content .message-title {
    color: rgba(20, 20, 26, 0.94) !important;
}` : '';

        sections.push(`/* === Distinct Frosted-Glass Notification Drawer Cards (Standalone / Eco Fallback) === */
/* NOTE: Use inset specular shadow (never outer box-shadow) with background-gradient in St,
 * because St renders a 0-radius rectangular outer shadow when background-gradient is active. */
.message-list .message {${cardFg}
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${ecoFrontStart} !important;
    background-gradient-end: ${ecoFrontEnd} !important;
    border: 1px solid rgba(${borderRgb}, ${borderFront}) !important;
    border-radius: ${notifR}px !important;
    box-shadow: ${cardInsetShadow} !important;
}

.message-list .message:hover,
.message-list .message:focus,
.message-list .message:active {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${ecoFrontHoverStart} !important;
    background-gradient-end: ${ecoFrontHoverEnd} !important;
    border-color: rgba(${borderRgb}, ${borderHover}) !important;
    box-shadow: ${cardInsetShadow} !important;
}

.message-list .message:second-in-stack {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${ecoSecondStart} !important;
    background-gradient-end: ${ecoSecondEnd} !important;
    border: 1px solid rgba(${borderRgb}, ${borderSecond}) !important;
    border-radius: ${notifR}px !important;
    box-shadow: none !important;
}

.message-list .message:lower-in-stack {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${ecoLowerStart} !important;
    background-gradient-end: ${ecoLowerEnd} !important;
    border: 1px solid rgba(${borderRgb}, ${borderLower}) !important;
    border-radius: ${notifR}px !important;
    box-shadow: none !important;
}

/* === Blur my Shell Active Notification Drawer Cards (Beats (0,3,0) BMS Rules) === */
${bgCls} .datemenu-popover .message-list .message,
${surfCls} .datemenu-popover .message-list .message,
${bgCls} .message-list .message-notification-group .message,
${surfCls} .message-list .message-notification-group .message,
StWidget${bgCls} .message-list .message,
StWidget${surfCls} .message-list .message,
StWidget${bgCls} .datemenu-popover .message-list .message,
StWidget${surfCls} .datemenu-popover .message-list .message {${cardFg}
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${bmsFrontStart} !important;
    background-gradient-end: ${bmsFrontEnd} !important;
    border: 1px solid rgba(${borderRgb}, ${borderFront}) !important;
    border-radius: ${notifR}px !important;
    box-shadow: ${cardInsetShadow} !important;
}

${bgCls} .datemenu-popover .message-list .message:hover,
${surfCls} .datemenu-popover .message-list .message:hover,
${bgCls} .message-list .message-notification-group .message:hover,
${surfCls} .message-list .message-notification-group .message:hover,
${bgCls} .datemenu-popover .message-list .message:focus,
${surfCls} .datemenu-popover .message-list .message:focus,
${bgCls} .message-list .message-notification-group .message:focus,
${surfCls} .message-list .message-notification-group .message:focus,
${bgCls} .datemenu-popover .message-list .message:active,
${surfCls} .datemenu-popover .message-list .message:active,
${bgCls} .message-list .message-notification-group .message:active,
${surfCls} .message-list .message-notification-group .message:active,
StWidget${bgCls} .message-list .message:hover,
StWidget${surfCls} .message-list .message:hover,
StWidget${bgCls} .message-list .message:focus,
StWidget${surfCls} .message-list .message:focus,
StWidget${bgCls} .message-list .message:active,
StWidget${surfCls} .message-list .message:active,
StWidget${bgCls} .datemenu-popover .message-list .message:hover,
StWidget${surfCls} .datemenu-popover .message-list .message:hover,
StWidget${bgCls} .datemenu-popover .message-list .message:focus,
StWidget${surfCls} .datemenu-popover .message-list .message:focus,
StWidget${bgCls} .datemenu-popover .message-list .message:active,
StWidget${surfCls} .datemenu-popover .message-list .message:active {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${bmsFrontHoverStart} !important;
    background-gradient-end: ${bmsFrontHoverEnd} !important;
    border-color: rgba(${borderRgb}, ${borderHover}) !important;
    box-shadow: ${cardInsetShadow} !important;
}

/* Stacked notification depth cards (BMS active) */
${bgCls} .datemenu-popover .message-list .message:second-in-stack,
${surfCls} .datemenu-popover .message-list .message:second-in-stack,
${bgCls} .message-list .message-notification-group .message:second-in-stack,
${surfCls} .message-list .message-notification-group .message:second-in-stack,
StWidget${bgCls} .message-list .message:second-in-stack,
StWidget${surfCls} .message-list .message:second-in-stack,
StWidget${bgCls} .datemenu-popover .message-list .message:second-in-stack,
StWidget${surfCls} .datemenu-popover .message-list .message:second-in-stack {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${bmsSecondStart} !important;
    background-gradient-end: ${bmsSecondEnd} !important;
    border: 1px solid rgba(${borderRgb}, ${borderSecond}) !important;
    border-radius: ${notifR}px !important;
    box-shadow: none !important;
}

${bgCls} .datemenu-popover .message-list .message:lower-in-stack,
${surfCls} .datemenu-popover .message-list .message:lower-in-stack,
${bgCls} .message-list .message-notification-group .message:lower-in-stack,
${surfCls} .message-list .message-notification-group .message:lower-in-stack,
StWidget${bgCls} .message-list .message:lower-in-stack,
StWidget${surfCls} .message-list .message:lower-in-stack,
StWidget${bgCls} .datemenu-popover .message-list .message:lower-in-stack,
StWidget${surfCls} .datemenu-popover .message-list .message:lower-in-stack {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${bmsLowerStart} !important;
    background-gradient-end: ${bmsLowerEnd} !important;
    border: 1px solid rgba(${borderRgb}, ${borderLower}) !important;
    border-radius: ${notifR}px !important;
    box-shadow: none !important;
}

/* Standalone floating notification toast banners (fallback without Blur my Shell) */
.notification-banner {${cardFg}
    background-color: ${bannerBg} !important;
    background-gradient-direction: none !important;
    border: 1px solid rgba(${borderRgb}, ${borderFront}) !important;
    border-radius: ${notifR}px !important;
    box-shadow: 0 2px 8px rgba(0, 0, 0, ${cardShadow}) !important;
    margin-bottom: 6px !important;
}

.notification-banner:hover {
    background-color: ${bannerHoverBg} !important;
    background-gradient-direction: none !important;
    border-color: rgba(${borderRgb}, ${borderHover}) !important;
}

/* Blur my Shell active floating toast banners: let Liquid Glass shine through cleanly */
${bgCls} .notification-banner,
${surfCls} .notification-banner,
StWidget${bgCls} .notification-banner,
StWidget${surfCls} .notification-banner {${cardFg}${isEco ? `
    background-color: ${bannerBg} !important;
    background-gradient-direction: none !important;
    box-shadow: 0 2px 8px rgba(0, 0, 0, ${cardShadow}) !important;` : `
    background-color: transparent !important;
    background-gradient-direction: none !important;
    box-shadow: ${bannerInsetShadow} !important;`}
    border: 1px solid rgba(${borderRgb}, ${borderFront}) !important;
    border-radius: ${notifR}px !important;
    margin-bottom: 6px !important;
}

${bgCls} .notification-banner:hover,
${surfCls} .notification-banner:hover,
StWidget${bgCls} .notification-banner:hover,
StWidget${surfCls} .notification-banner:hover {${isEco ? `
    background-color: ${bannerHoverBg} !important;
    background-gradient-direction: none !important;` : `
    background-color: ${isLight ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.08)'} !important;
    background-gradient-direction: none !important;`}
    border-color: rgba(${borderRgb}, ${borderHover}) !important;
}

/* Notification close, expand & collapse circular glass pills (uniform geometry) */
.message .message-header .message-close-button,
.message .message-header .message-expand-button,
.message-notification-group .message-collapse-button,
${bgCls} .message .message-header .message-close-button,
${bgCls} .message .message-header .message-expand-button,
${bgCls} .message-notification-group .message-collapse-button,
StWidget${bgCls} .message .message-header .message-close-button,
StWidget${bgCls} .message .message-header .message-expand-button,
StWidget${bgCls} .message-notification-group .message-collapse-button,
StWidget${surfCls} .message .message-header .message-close-button,
StWidget${surfCls} .message .message-header .message-expand-button,
StWidget${surfCls} .message-notification-group .message-collapse-button {
    color: ${pillFg} !important;
    border-radius: 999px !important;
    padding: 5px !important;
    margin: 2px !important;
    background-color: ${closeBg} !important;
    background-gradient-direction: none !important;
    border: 1px solid ${closeBorder} !important;
    box-shadow: 0 1px 2px rgba(0, 0, 0, ${secondShadow}) !important;
}

.message .message-header .message-close-button:hover,
.message .message-header .message-expand-button:hover,
.message-notification-group .message-collapse-button:hover,
${bgCls} .message .message-header .message-close-button:hover,
${bgCls} .message .message-header .message-expand-button:hover,
${bgCls} .message-notification-group .message-collapse-button:hover,
StWidget${bgCls} .message .message-header .message-close-button:hover,
StWidget${bgCls} .message .message-header .message-expand-button:hover,
StWidget${bgCls} .message-notification-group .message-collapse-button:hover,
StWidget${surfCls} .message .message-header .message-close-button:hover,
StWidget${surfCls} .message .message-header .message-expand-button:hover,
StWidget${surfCls} .message-notification-group .message-collapse-button:hover {
    background-color: ${closeHoverBg} !important;
    background-gradient-direction: none !important;
    border-color: ${closeHoverBorder} !important;
}

.message .message-header .message-close-button:active,
.message .message-header .message-expand-button:active,
.message-notification-group .message-collapse-button:active,
${bgCls} .message .message-header .message-close-button:active,
${bgCls} .message .message-header .message-expand-button:active,
${bgCls} .message-notification-group .message-collapse-button:active,
StWidget${bgCls} .message .message-header .message-close-button:active,
StWidget${bgCls} .message .message-header .message-expand-button:active,
StWidget${bgCls} .message-notification-group .message-collapse-button:active,
StWidget${surfCls} .message .message-header .message-close-button:active,
StWidget${surfCls} .message .message-header .message-expand-button:active,
StWidget${surfCls} .message-notification-group .message-collapse-button:active {
    background-color: ${closeActiveBg} !important;
    background-gradient-direction: none !important;
    box-shadow: inset 0 1px 2px rgba(0, 0, 0, ${secondShadow}) !important;
}${lightNotifTextCss}

/* Calendar / Events / Weather recessed glass cards */
.events-button,
.world-clocks-button,
.weather-button,
${bgCls} .events-button,
${bgCls} .world-clocks-button,
${bgCls} .weather-button,
StWidget${bgCls} .events-button,
StWidget${bgCls} .world-clocks-button,
StWidget${bgCls} .weather-button,
StWidget${surfCls} .events-button,
StWidget${surfCls} .world-clocks-button,
StWidget${surfCls} .weather-button {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${evStart} !important;
    background-gradient-end: ${evEnd} !important;
    border: 1px solid ${evBorder} !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, ${evShadow}) !important;
}

.events-button:hover,
.world-clocks-button:hover,
.weather-button:hover,
${bgCls} .events-button:hover,
${bgCls} .world-clocks-button:hover,
${bgCls} .weather-button:hover,
StWidget${bgCls} .events-button:hover,
StWidget${bgCls} .world-clocks-button:hover,
StWidget${bgCls} .weather-button:hover,
StWidget${surfCls} .events-button:hover,
StWidget${surfCls} .world-clocks-button:hover,
StWidget${surfCls} .weather-button:hover {
    background-gradient-start: ${evHoverStart} !important;
    background-gradient-end: ${evHoverEnd} !important;
    border-color: ${evHoverBorder} !important;
}`);
    }

    if (cfg.dockSeparatorResize !== false) {
        const sepHover = isLight ? 'rgba(0, 0, 0, 0.48)' : 'rgba(255, 255, 255, 0.55)';
        sections.push(`/* === Dock Separator Live Resize Handle Feedback === */
.dock-separator.rms-separator-hover,
.dash-separator.rms-separator-hover {
    background-color: ${sepHover} !important;
    transition-duration: 120ms;
}

.dock-separator.rms-separator-dragging,
.dash-separator.rms-separator-dragging {
    background-color: -st-accent-color !important;
    transition-duration: 80ms;
}`);
    }

    if (cfg.styleDhruva !== false && cfg.glassControls) {
        const dhruvaHoverStart = isLight ? `rgba(0, 0, 0, ${fmt(panelHi * 0.50)})` : `rgba(255, 255, 255, ${fmt(panelHi * 0.70)})`;
        const dhruvaHoverEnd = isLight ? `rgba(0, 0, 0, ${fmt(panelHi * 0.20)})` : `rgba(255, 255, 255, ${fmt(panelHi * 0.22)})`;
        const dhruvaHoverInset = isLight ? 'rgba(255, 255, 255, 0.45)' : `rgba(255, 255, 255, ${fmt(panelHi * 0.62)})`;
        const dMenuHoverStart = isLight ? 'rgba(0, 0, 0, 0.065)' : 'rgba(255, 255, 255, 0.10)';
        const dMenuHoverEnd = isLight ? 'rgba(0, 0, 0, 0.025)' : 'rgba(255, 255, 255, 0.035)';
        const dMenuActiveStart = isLight ? 'rgba(0, 0, 0, 0.10)' : 'rgba(0, 0, 0, 0.14)';
        const dMenuActiveEnd = isLight ? 'rgba(255, 255, 255, 0.30)' : 'rgba(255, 255, 255, 0.05)';
        const dThumbBg = isLight ? 'rgba(255, 255, 255, 0.68)' : 'rgba(255, 255, 255, 0.08)';
        const dThumbBorder = isLight ? 'rgba(0, 0, 0, 0.08)' : 'rgba(255, 255, 255, 0.08)';
        const dThumbHoverBg = isLight ? 'rgba(255, 255, 255, 0.86)' : 'rgba(255, 255, 255, 0.14)';
        const dThumbHoverBorder = isLight ? 'rgba(0, 0, 0, 0.14)' : 'rgba(255, 255, 255, 0.16)';
        const dWinBg = isLight ? 'rgba(255, 255, 255, 0.72)' : 'rgba(255, 255, 255, 0.11)';
        const dWinBorder = isLight ? 'rgba(0, 0, 0, 0.08)' : 'rgba(255, 255, 255, 0.06)';
        const dWinHoverBorder = isLight ? 'rgba(0, 0, 0, 0.14)' : 'rgba(255, 255, 255, 0.14)';
        const dPillStart = isLight ? `rgba(0, 0, 0, ${fmt(clamp(depth * 0.22, 0, 0.16))})` : `rgba(0, 0, 0, ${fmt(clamp(depth * 0.52, 0, 0.35))})`;
        const dPillEnd = isLight ? 'rgba(255, 255, 255, 0.36)' : 'rgba(255, 255, 255, 0.045)';
        const dPillBorder = isLight ? `rgba(0, 0, 0, ${fmt(clamp(panelBorder * 0.55, 0.04, 0.16))})` : `rgba(255, 255, 255, ${fmt(clamp(panelBorder * 0.65, 0.04, 0.18))})`;
        const dBtnBg = isLight ? 'rgba(255, 255, 255, 0.72)' : 'rgba(255, 255, 255, 0.10)';
        const dBtnBorder = isLight ? 'rgba(0, 0, 0, 0.08)' : 'rgba(255, 255, 255, 0.05)';
        const dBtnHoverBg = isLight ? 'rgba(255, 255, 255, 0.88)' : 'rgba(255, 255, 255, 0.16)';
        const dBtnHoverBorder = isLight ? 'rgba(0, 0, 0, 0.12)' : 'rgba(255, 255, 255, 0.10)';
        const lightDhruvaText = isLight ? `
.context-menu-header-title {
    color: rgba(24, 24, 28, 0.92) !important;
    text-shadow: none !important;
}

.context-menu-action-label {
    color: rgba(24, 24, 28, 0.88) !important;
}

.context-menu-thumb-title {
    color: rgba(24, 24, 28, 0.90) !important;
    background-color: rgba(246, 246, 250, 0.92) !important;
}

.context-menu-separator-line {
    background-color: rgba(0, 0, 0, 0.09) !important;
}

.context-menu-checkbox-box {
    border-color: rgba(0, 0, 0, 0.24) !important;
}

.dhruva-tooltip {
    background-color: rgba(248, 248, 252, 0.94) !important;
    color: rgba(24, 24, 28, 0.92) !important;
    border-color: rgba(0, 0, 0, 0.10) !important;
    text-shadow: none !important;
}
` : '';

        sections.push(`/* === Dhruva Dock Liquid-Neumorphic Glass Menus & Music Pill === */
/* Remove permanent running-app background squares when hover-zoom is disabled */
#Dhruva .dock-hover-bg {
    background-color: transparent !important;
}

#Dhruva StButton:hover .dock-hover-bg {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${dhruvaHoverStart} !important;
    background-gradient-end: ${dhruvaHoverEnd} !important;
    box-shadow: inset 0 1px 1px ${dhruvaHoverInset} !important;
}
${lightDhruvaText}
.context-menu-action-btn:hover,
.context-menu-action-btn:focus {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${dMenuHoverStart} !important;
    background-gradient-end: ${dMenuHoverEnd} !important;
    border-radius: 10px;
    box-shadow: none !important;
}

.context-menu-action-btn:active {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${dMenuActiveStart} !important;
    background-gradient-end: ${dMenuActiveEnd} !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, ${isLight ? '0.14' : '0.28'}) !important;
}

.context-menu-thumb-btn {
    background-color: ${dThumbBg} !important;
    background-gradient-direction: none !important;
    border: 1px solid ${dThumbBorder} !important;
    box-shadow: 0 2px 6px rgba(0, 0, 0, ${isLight ? '0.10' : '0.24'}) !important;
}

.context-menu-thumb-btn:hover,
.context-menu-thumb-btn:focus {
    background-color: ${dThumbHoverBg} !important;
    background-gradient-direction: none !important;
    border-color: ${dThumbHoverBorder} !important;
    box-shadow: 0 3px 10px rgba(0, 0, 0, ${isLight ? '0.15' : '0.34'}) !important;
}

.context-menu-win-control-btn {
    background-color: ${dWinBg} !important;
    background-gradient-direction: none !important;
    border: 1px solid ${dWinBorder} !important;
    box-shadow: 0 1px 3px rgba(0, 0, 0, ${fmt(shadow)}) !important;
}

.context-menu-win-control-btn:hover,
.context-menu-win-control-btn:focus {
    background-color: ${dThumbHoverBg} !important;
    background-gradient-direction: none !important;
    border-color: ${dWinHoverBorder} !important;
    box-shadow: 0 2px 5px rgba(0, 0, 0, ${fmt(clamp(shadow + 0.06, 0, 0.5))}) !important;
}

.context-menu-win-control-btn:active {
    background-color: ${isLight ? 'rgba(0, 0, 0, 0.10)' : 'rgba(0, 0, 0, 0.18)'} !important;
    background-gradient-direction: none !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, ${fmt(clamp(depth + 0.04, 0, 0.65))}) !important;
}

.context-menu-checkbox-box.checked {
    border-color: st-lighten(-st-accent-color, 12%) !important;
    background-color: -st-accent-color !important;
}

.dhruva-music-pill {
    background-color: transparent !important;
    background-gradient-direction: vertical !important;
    background-gradient-start: ${dPillStart} !important;
    background-gradient-end: ${dPillEnd} !important;
    border: 1px solid ${dPillBorder} !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, ${fmt(clamp(depth * (isLight ? 0.42 : 0.9), 0, 0.55))}) !important;
}

.dhruva-music-btn {
    background-color: ${dBtnBg} !important;
    background-gradient-direction: none !important;
    border: 1px solid ${dBtnBorder} !important;
    box-shadow: 0 1px 2px rgba(0, 0, 0, ${fmt(shadow)}) !important;
}

.dhruva-music-btn:hover {
    background-color: ${dBtnHoverBg} !important;
    background-gradient-direction: none !important;
    border-color: ${dBtnHoverBorder} !important;
}

.dhruva-music-btn:active {
    background-color: ${isLight ? 'rgba(0, 0, 0, 0.10)' : 'rgba(0, 0, 0, 0.18)'} !important;
    background-gradient-direction: none !important;
    box-shadow: inset 0 1px 3px rgba(0, 0, 0, ${fmt(clamp(depth + 0.04, 0, 0.65))}) !important;
}`);
    }

    return sections.join('\n\n') + '\n';
}

export function readConfigFromSettings(settings, effectiveTier = 'quality', isLight = false) {
    return {
        effectiveTier,
        isLight: Boolean(isLight),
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

    async apply(St, effectiveTier = 'quality', isLight = false) {
        const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
        const cfg = readConfigFromSettings(this._settings, effectiveTier, isLight);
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
