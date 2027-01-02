import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { resolveEffectiveTier } from './powerProfile.js';
import { computeDhruvaBorderRadius } from './dockGeometry.js';

const BMS_UUID = 'blur-my-shell@aunetx';
const BMS_SCHEMA_ID = 'org.gnome.shell.extensions.blur-my-shell';

const HTB_UUID = 'hidetopbar@mathieu.bidon.ca';
const HTB_SCHEMA_ID = 'org.gnome.shell.extensions.hidetopbar';

const DHRUVA_UUID = 'dhruva@narkagni';
const DHRUVA_SCHEMA_ID = 'org.gnome.shell.extensions.dhruva';

const ASTRA_UUID = 'monitor@astraext.github.io';
const ASTRA_SCHEMA_ID = 'org.gnome.shell.extensions.astra-monitor';

export const COMPANION_EXTENSIONS = [
    {
        uuid: BMS_UUID,
        name: 'Blur my Shell',
        url: 'https://extensions.gnome.org/extension/3193/blur-my-shell/',
        role: 'Dynamic Liquid Glass blur for dock, top bar, and popups',
        required: true,
        syncable: true,
    },
    {
        uuid: HTB_UUID,
        name: 'Hide Top Bar',
        url: 'https://extensions.gnome.org/extension/545/hide-top-bar/',
        role: 'Auto-hides the floating top bar when a window is maximized',
        required: false,
        syncable: true,
    },
    {
        uuid: DHRUVA_UUID,
        name: 'Dhruva',
        url: 'https://extensions.gnome.org/extension/9495/dhruva/',
        role: 'macOS-style dock with folders, hover zoom & Liquid Glass sync',
        required: false,
        syncable: true,
    },
    {
        uuid: 'dash-to-dock@micxgx.gmail.com',
        name: 'Dash to Dock',
        url: 'https://extensions.gnome.org/extension/307/dash-to-dock/',
        role: 'Floating rounded dock paired with Liquid Glass blur',
        required: false,
        syncable: false,
    },
    {
        uuid: 'rounded-window-corners@ztrahmet.github.io',
        name: 'Rounded Window Corners Native',
        url: 'https://extensions.gnome.org/extension/10809/rounded-window-corners-native/',
        role: 'Matches all app windows to Libadwaita rounded corners',
        required: false,
        syncable: false,
    },
    {
        uuid: 'monitor@astraext.github.io',
        name: 'Astra Monitor',
        url: 'https://extensions.gnome.org/extension/6682/astra-monitor/',
        role: 'Optional hardware monitor whose footer buttons are styled to match',
        required: false,
        syncable: false,
    },
];

function getExtensionDirs(uuid) {
    return [
        GLib.build_filenamev([GLib.get_home_dir(), '.local', 'share', 'gnome-shell', 'extensions', uuid]),
        GLib.build_filenamev(['/usr', 'share', 'gnome-shell', 'extensions', uuid]),
    ];
}

export function isExtensionInstalled(uuid) {
    return getExtensionDirs(uuid).some(dir =>
        GLib.file_test(GLib.build_filenamev([dir, 'metadata.json']), GLib.FileTest.EXISTS)
    );
}

export function getCompanionStatus() {
    return COMPANION_EXTENSIONS.map(ext => ({
        ...ext,
        installed: isExtensionInstalled(ext.uuid),
    }));
}

const _schemaSourceCache = new Map(); // uuid -> { dir, source }

function getExtensionSchemaSource(uuid) {
    const cached = _schemaSourceCache.get(uuid);
    if (cached) {
        if (GLib.file_test(GLib.build_filenamev([cached.dir, 'gschemas.compiled']), GLib.FileTest.EXISTS))
            return cached.source;
        _schemaSourceCache.delete(uuid);
    }
    for (const extDir of getExtensionDirs(uuid)) {
        const schemaDir = GLib.build_filenamev([extDir, 'schemas']);
        if (GLib.file_test(GLib.build_filenamev([schemaDir, 'gschemas.compiled']), GLib.FileTest.EXISTS)) {
            const source = Gio.SettingsSchemaSource.new_from_directory(
                schemaDir,
                Gio.SettingsSchemaSource.get_default(),
                false
            );
            _schemaSourceCache.set(uuid, { dir: schemaDir, source });
            return source;
        }
    }
    return null;
}

function vStr(s) {
    return GLib.Variant.new_string(s);
}

function vDbl(d) {
    return GLib.Variant.new_double(Number(d));
}

function vRgba(r, g, b, a) {
    return GLib.Variant.new_tuple([
        GLib.Variant.new_double(r),
        GLib.Variant.new_double(g),
        GLib.Variant.new_double(b),
        GLib.Variant.new_double(a),
    ]);
}

function vEffect(type, id, params) {
    return GLib.Variant.new_variant(new GLib.Variant('a{sv}', {
        type: vStr(type),
        id: vStr(id),
        params: new GLib.Variant('a{sv}', params),
    }));
}

function makePipeline(name, effects) {
    const effectsBuilder = new GLib.VariantBuilder(new GLib.VariantType('av'));
    for (const eff of effects)
        effectsBuilder.add_value(eff);
    return new GLib.Variant('a{sv}', {
        name: vStr(name),
        effects: effectsBuilder.end(),
    });
}

export function isBlurMyShellInstalled() {
    const source = getExtensionSchemaSource(BMS_UUID);
    return Boolean(source?.lookup(BMS_SCHEMA_ID, true));
}

export function isHideTopBarInstalled() {
    const source = getExtensionSchemaSource(HTB_UUID);
    return Boolean(source?.lookup(HTB_SCHEMA_ID, true));
}

export function isDhruvaInstalled() {
    const source = getExtensionSchemaSource(DHRUVA_UUID);
    return Boolean(source?.lookup(DHRUVA_SCHEMA_ID, true));
}

function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
}

function setStringIfChanged(settings, key, val) {
    if (settings.get_string(key) !== val) {
        settings.set_string(key, val);
        return true;
    }
    return false;
}

function setIntIfChanged(settings, key, val) {
    if (settings.get_int(key) !== val) {
        settings.set_int(key, val);
        return true;
    }
    return false;
}

/**
 * Lightweight live switcher for Dhruva's blur/background settings matching the resolved tier.
 * When Blur my Shell is installed, Blur my Shell's native DhruvaContainer pipeline handles
 * Liquid Glass / static blur cleanly in both Normal View and Overview (avoiding Dhruva's
 * competing BlurPanel, which disconnects its wallpaper clone in Overview).
 */
export function applyDhruvaTier(tier, rmsSettings = null, isLight = false) {
    const source = getExtensionSchemaSource(DHRUVA_UUID);
    if (!source) {
        return {
            ok: false,
            changed: false,
            tier,
            message: 'Dhruva schema not found. Install dhruva@narkagni first.',
        };
    }
    const schema = source.lookup(DHRUVA_SCHEMA_ID, true);
    if (!schema) {
        return {
            ok: false,
            changed: false,
            tier,
            message: 'Could not load Dhruva schema.',
        };
    }

    const dhruva = Gio.Settings.new_full(schema, null, null);
    const bmsInstalled = isBlurMyShellInstalled();
    const bgPct = rmsSettings
        ? Math.round(clamp(rmsSettings.get_double('panel-background-opacity'), 0, 1) * 100)
        : 92;
    const strokePct = rmsSettings
        ? Math.round(clamp(rmsSettings.get_double('panel-border-opacity'), 0, 0.25) * 100)
        : 14;
    let changed = false;

    const palette = isLight
        ? {
            bg: '#f4f4f8',
            stroke: '#1c1c22',
            sep: '#1c1c22',
            fg: '#222226',
            tint: '#f4f5f9',
        }
        : {
            bg: '#18181c',
            stroke: '#ffffff',
            sep: '#ffffff',
            fg: '#ffffff',
            tint: '#101116',
        };
    for (const [key, val] of [
        ['background-color', palette.bg],
        ['stroke-color', palette.stroke],
        ['separator-color', palette.sep],
        ['running-separator-color', palette.sep],
        ['panel-separator-color', palette.sep],
        ['grid-icon-color', palette.fg],
        ['indicator-color', palette.fg],
        ['blur-tint-color', palette.tint],
    ]) {
        if (setStringIfChanged(dhruva, key, val))
            changed = true;
    }

    if (bmsInstalled) {
        if (setBoolIfChanged(dhruva, 'blur-enabled', false))
            changed = true;
        if (tier !== 'eco') {
            if (setIntIfChanged(dhruva, 'background-opacity', 0))
                changed = true;
            if (setIntIfChanged(dhruva, 'stroke-width', 0))
                changed = true;
        } else {
            if (setIntIfChanged(dhruva, 'background-opacity', bgPct))
                changed = true;
            if (setIntIfChanged(dhruva, 'stroke-width', 1))
                changed = true;
            if (setIntIfChanged(dhruva, 'stroke-opacity', strokePct))
                changed = true;
        }
    } else {
        const blurOn = tier !== 'eco';
        const targetMode = tier === 'quality' ? 'dynamic' : 'static';
        if (setBoolIfChanged(dhruva, 'blur-enabled', blurOn))
            changed = true;
        if (blurOn && dhruva.get_string('blur-mode') !== targetMode) {
            dhruva.set_string('blur-mode', targetMode);
            changed = true;
        }
        if (!blurOn) {
            if (setIntIfChanged(dhruva, 'background-opacity', bgPct))
                changed = true;
            if (setIntIfChanged(dhruva, 'stroke-width', 1))
                changed = true;
            if (setIntIfChanged(dhruva, 'stroke-opacity', strokePct))
                changed = true;
        }
    }

    if (changed)
        Gio.Settings.sync();

    return {
        ok: true,
        changed,
        tier,
        message: `Applied Dhruva tier '${tier}' (bms=${bmsInstalled}).`,
    };
}

/**
 * Calibrates Dhruva's fallback dark smoked-glass shader, hairline border, popup opacity,
 * and proportional corner radius, and delegates blur to Blur my Shell when installed.
 */
export function syncDhruva(rmsSettings, resolvedTier = null, _scaleFactor = 1) {
    const source = getExtensionSchemaSource(DHRUVA_UUID);
    if (!source) {
        return {
            ok: false,
            message: 'Dhruva schema not found. Install dhruva@narkagni first.',
        };
    }
    const schema = source.lookup(DHRUVA_SCHEMA_ID, true);
    if (!schema) {
        return { ok: false, message: 'Could not load Dhruva schema.' };
    }

    const dhruva = Gio.Settings.new_full(schema, null, null);
    const tier = resolvedTier
        || resolveEffectiveTier(rmsSettings.get_string('performance-profile') || 'auto', 'balanced');

    const borderOpacity = rmsSettings.get_double('panel-border-opacity');
    const panelRadius = rmsSettings.get_int('panel-corner-radius');
    const proportionalRadius = rmsSettings.get_boolean('dock-proportional-radius');
    const iconSize = dhruva.get_int('icon-size');

    dhruva.set_double('blur-intensity', 10.0);
    dhruva.set_double('blur-vibrancy', 1.25);
    dhruva.set_double('blur-brightness', 0.05);
    dhruva.set_string('blur-tint-color', '#101116');
    dhruva.set_double('blur-tint-opacity', 0.34);
    dhruva.set_double('blur-border-glow', 0.0);
    dhruva.set_double('blur-highlight-angle', 308.0);
    dhruva.set_string('blur-static-preset', 'abstract-dark');
    dhruva.set_string('blur-static-source', 'preset');

    dhruva.set_string('stroke-color', '#ffffff');
    dhruva.set_int('stroke-opacity', Math.round(clamp(borderOpacity, 0, 0.25) * 100));

    dhruva.set_string('background-color', '#18181c');
    dhruva.set_boolean('use-gradient', false);
    dhruva.set_int('context-menu-opacity', 88);
    dhruva.set_int('tooltip-opacity', 0);

    const targetRadius = proportionalRadius
        ? computeDhruvaBorderRadius(iconSize)
        : Math.max(panelRadius + 2, 18);
    dhruva.set_int('border-radius', targetRadius);

    applyDhruvaTier(tier, rmsSettings);
    if (isBlurMyShellInstalled())
        applyBlurMyShellTier(tier);
    Gio.Settings.sync();

    const modeNote = isBlurMyShellInstalled()
        ? (tier === 'quality' ? 'BMS Liquid Glass (Dark)' : (tier === 'balanced' ? 'BMS static blur' : 'eco smoked glass'))
        : (tier === 'quality' ? 'dynamic Liquid Glass' : (tier === 'balanced' ? 'static blur' : 'eco smoked glass'));
    return {
        ok: true,
        message: `Synced Dhruva dock (${modeNote}, radius ${targetRadius}px).`,
    };
}

function setBoolIfChanged(settings, key, val) {
    if (settings.get_boolean(key) !== val) {
        settings.set_boolean(key, val);
        return true;
    }
    return false;
}

/**
 * Lightweight live switcher for Blur my Shell blur / static-blur flags matching the resolved tier:
 *   quality  -> blur=true,  static-blur=false (real-time dynamic Liquid Glass)
 *   balanced -> blur=true,  static-blur=true  (wallpaper-cached static blur)
 *   eco      -> blur=false, static-blur=true  (off / opaque standalone smoked glass)
 */
export function applyBlurMyShellTier(tier) {
    const source = getExtensionSchemaSource(BMS_UUID);
    if (!source) {
        return {
            ok: false,
            changed: false,
            tier,
            message: 'Blur my Shell schema not found. Install blur-my-shell@aunetx first.',
        };
    }

    const blurOn = tier !== 'eco';
    const staticBlur = tier !== 'quality';
    let changed = false;

    for (const comp of ['panel', 'dash-to-dock', 'popup']) {
        const schema = source.lookup(`${BMS_SCHEMA_ID}.${comp}`, true);
        if (!schema)
            continue;
        const s = Gio.Settings.new_full(schema, null, null);
        // Set static-blur before blur so eco->quality starts directly in dynamic mode.
        if (setBoolIfChanged(s, 'static-blur', staticBlur))
            changed = true;
        if (setBoolIfChanged(s, 'blur', blurOn))
            changed = true;
        if (comp === 'panel' && blurOn && setBoolIfChanged(s, 'unblur-in-overview', false))
            changed = true;
    }

    if (changed)
        Gio.Settings.sync();

    return {
        ok: true,
        changed,
        tier,
        message: `Applied Blur my Shell tier '${tier}' (blur=${blurOn}, static-blur=${staticBlur}).`,
    };
}

/**
 * Syncs Astra Monitor's built-in theme-style ('light' / 'dark') with GNOME's color-scheme.
 */
export function applyAstraMonitorTheme(isLight = false) {
    const source = getExtensionSchemaSource(ASTRA_UUID);
    if (!source) {
        return {
            ok: false,
            changed: false,
            themeStyle: isLight ? 'light' : 'dark',
            message: 'Astra Monitor schema not found.',
        };
    }
    const schema = source.lookup(ASTRA_SCHEMA_ID, true);
    if (!schema) {
        return {
            ok: false,
            changed: false,
            themeStyle: isLight ? 'light' : 'dark',
            message: 'Could not load Astra Monitor schema.',
        };
    }
    const astra = Gio.Settings.new_full(schema, null, null);
    const themeStyle = isLight ? 'light' : 'dark';
    const changed = setStringIfChanged(astra, 'theme-style', themeStyle);
    if (changed)
        Gio.Settings.sync();
    return { ok: true, changed, themeStyle };
}

function buildLightPipelines() {
    const lightPipeline = makePipeline('Liquid Glass (Light)', [
        vEffect('luminosity', 'effect_liquid_glass_light_luminosity', {
            brightness_multiplicator: vDbl(1.06),
            saturation_multiplicator: vDbl(1.08),
        }),
        vEffect('refraction', 'effect_liquid_glass_light_refraction_v3', {
            strength: vDbl(0.82),
            blur_radius: vDbl(7.5),
            edge_size: vDbl(38.0),
            rim_width: vDbl(5.0),
            reach: vDbl(24.0),
            falloff: vDbl(1.55),
            refraction_style: vDbl(0.10),
            rgb_fringing: vDbl(0.04),
            gloss: vDbl(0.75),
            specular_strength: vDbl(0.24),
            edge_shadow: vDbl(0.0),
            edge_glow: vDbl(0.10),
            shadow: vDbl(0.04),
            tint: vDbl(0.56),
            tint_color: vRgba(0.97, 0.98, 1.0, 1.0),
        }),
        vEffect('noise', 'effect_liquid_glass_light_noise', {
            noise: vDbl(0.05),
        }),
    ]);

    const lightPanelPipeline = makePipeline('Liquid Glass (Light Panel)', [
        vEffect('luminosity', 'effect_lg_panel_light_luminosity', {
            brightness_multiplicator: vDbl(1.06),
            saturation_multiplicator: vDbl(1.08),
        }),
        vEffect('refraction', 'effect_lg_panel_light_refraction_v3', {
            strength: vDbl(0.82),
            blur_radius: vDbl(7.5),
            edge_size: vDbl(38.0),
            rim_width: vDbl(5.0),
            reach: vDbl(24.0),
            falloff: vDbl(1.55),
            refraction_style: vDbl(0.10),
            rgb_fringing: vDbl(0.04),
            gloss: vDbl(0.68),
            fresnel_width: vDbl(0.75),
            specular_strength: vDbl(0.22),
            edge_shadow: vDbl(0.0),
            edge_glow: vDbl(0.10),
            shadow: vDbl(0.02),
            tint: vDbl(0.52),
            tint_color: vRgba(0.97, 0.98, 1.0, 1.0),
        }),
        vEffect('noise', 'effect_lg_panel_light_noise', {
            noise: vDbl(0.05),
        }),
    ]);

    return { lightPipeline, lightPanelPipeline };
}

/**
 * Ensures calibrated Light Liquid Glass pipelines exist in Blur my Shell and are bound to
 * auto-mode light keys without overwriting unrelated user customizations.
 */
export function ensureBlurMyShellLightPipelines() {
    const source = getExtensionSchemaSource(BMS_UUID);
    if (!source)
        return false;
    const rootSchema = source.lookup(BMS_SCHEMA_ID, true);
    if (!rootSchema)
        return false;

    const root = Gio.Settings.new_full(rootSchema, null, null);
    const existing = root.get_value('pipelines');
    let hasLightV3 = false;
    let hasLightPanelV3 = false;
    for (let i = 0; i < existing.n_children(); i++) {
        const entry = existing.get_child_value(i);
        const key = entry.get_child_value(0).get_string()[0];
        if (key === 'pipeline_liquid_glass_light')
            hasLightV3 = entry.print(false).includes('effect_liquid_glass_light_refraction_v3');
        else if (key === 'pipeline_liquid_glass_panel_light')
            hasLightPanelV3 = entry.print(false).includes('effect_lg_panel_light_refraction_v3');
    }

    const sub = name => {
        const schema = source.lookup(`${BMS_SCHEMA_ID}.${name}`, true);
        return schema ? Gio.Settings.new_full(schema, null, null) : null;
    };
    const panel = sub('panel');
    const needsBindings = Boolean(panel && panel.get_string('pipeline-light') === 'pipeline_liquid_glass');
    if (hasLightV3 && hasLightPanelV3 && !needsBindings)
        return false;

    const { lightPipeline, lightPanelPipeline } = buildLightPipelines();
    const builder = new GLib.VariantBuilder(new GLib.VariantType('a{sa{sv}}'));
    const skip = new Set(['pipeline_liquid_glass_light', 'pipeline_liquid_glass_panel_light']);
    for (let i = 0; i < existing.n_children(); i++) {
        const entry = existing.get_child_value(i);
        const key = entry.get_child_value(0).get_string()[0];
        if (!skip.has(key))
            builder.add_value(entry);
    }
    builder.add_value(GLib.Variant.new_dict_entry(vStr('pipeline_liquid_glass_light'), lightPipeline));
    builder.add_value(GLib.Variant.new_dict_entry(vStr('pipeline_liquid_glass_panel_light'), lightPanelPipeline));
    root.set_value('pipelines', builder.end());

    if (panel) {
        panel.set_string('pipeline-light', 'pipeline_liquid_glass_panel_light');
        panel.set_boolean('pipeline-auto-mode', true);
        panel.set_boolean('force-light-text', false);
        panel.set_boolean('match-theme-in-overview', false);
    }
    for (const comp of ['dash-to-dock', 'popup', 'appfolder', 'screenshot', 'coverflow-alt-tab', 'window-list']) {
        const s = sub(comp);
        if (!s)
            continue;
        if (s.get_string('pipeline-light') === 'pipeline_liquid_glass')
            s.set_string('pipeline-light', 'pipeline_liquid_glass_light');
        s.set_boolean('pipeline-auto-mode', true);
        if (comp === 'appfolder')
            s.set_int('style-dialogs', 2);
    }
    const overview = sub('overview');
    if (overview) {
        overview.set_string('pipeline-dark', 'pipeline_default');
        overview.set_string('pipeline-light', 'pipeline_default_light');
        overview.set_boolean('pipeline-auto-mode', true);
        overview.set_int('style-components', 3);
    }

    Gio.Settings.sync();
    return true;
}

/**
 * Installs/updates calibrated Liquid Glass (Dark & Light) pipelines inside Blur my Shell
 * and applies clean companion settings.
 * Returns { ok: boolean, message: string }.
 */
export function syncBlurMyShell(rmsSettings, resolvedTier = null) {
    const source = getExtensionSchemaSource(BMS_UUID);
    if (!source) {
        return {
            ok: false,
            message: 'Blur my Shell schema not found. Install blur-my-shell@aunetx first.',
        };
    }

    const rootSchema = source.lookup(BMS_SCHEMA_ID, true);
    if (!rootSchema) {
        return { ok: false, message: 'Could not load Blur my Shell schema.' };
    }

    const root = Gio.Settings.new_full(rootSchema, null, null);
    const existing = root.get_value('pipelines');

    const builder = new GLib.VariantBuilder(new GLib.VariantType('a{sa{sv}}'));
    const skip = new Set([
        'pipeline_liquid_glass_dark',
        'pipeline_liquid_glass_panel_dark',
        'pipeline_liquid_glass_light',
        'pipeline_liquid_glass_panel_light',
    ]);
    for (let i = 0; i < existing.n_children(); i++) {
        const entry = existing.get_child_value(i);
        const key = entry.get_child_value(0).get_string()[0];
        if (!skip.has(key))
            builder.add_value(entry);
    }

    const darkPipeline = makePipeline('Liquid Glass (Dark)', [
        vEffect('luminosity', 'effect_liquid_glass_dark_luminosity', {
            brightness_multiplicator: vDbl(0.74),
            saturation_multiplicator: vDbl(1.15),
        }),
        vEffect('refraction', 'effect_liquid_glass_dark_refraction', {
            strength: vDbl(0.85),
            blur_radius: vDbl(7.5),
            edge_size: vDbl(38.0),
            rim_width: vDbl(5.0),
            reach: vDbl(24.0),
            falloff: vDbl(1.55),
            refraction_style: vDbl(0.10),
            rgb_fringing: vDbl(0.10),
            gloss: vDbl(0.78),
            specular_strength: vDbl(0.12),
            edge_glow: vDbl(0.50),
            shadow: vDbl(0.35),
            tint: vDbl(0.38),
            tint_color: vRgba(0.06, 0.06, 0.08, 1.0),
        }),
        vEffect('noise', 'effect_liquid_glass_dark_noise', {
            noise: vDbl(0.06),
        }),
    ]);

    const panelPipeline = makePipeline('Liquid Glass (Dark Panel)', [
        vEffect('luminosity', 'effect_lg_panel_dark_luminosity', {
            brightness_multiplicator: vDbl(0.74),
            saturation_multiplicator: vDbl(1.15),
        }),
        vEffect('refraction', 'effect_lg_panel_dark_refraction', {
            strength: vDbl(0.85),
            blur_radius: vDbl(7.5),
            edge_size: vDbl(38.0),
            rim_width: vDbl(5.0),
            reach: vDbl(24.0),
            falloff: vDbl(1.55),
            refraction_style: vDbl(0.10),
            rgb_fringing: vDbl(0.10),
            gloss: vDbl(0.66),
            fresnel_width: vDbl(0.75),
            specular_strength: vDbl(0.11),
            edge_shadow: vDbl(0.10),
            edge_glow: vDbl(0.50),
            shadow: vDbl(0.20),
            tint: vDbl(0.38),
            tint_color: vRgba(0.06, 0.06, 0.08, 1.0),
        }),
        vEffect('noise', 'effect_lg_panel_dark_noise', {
            noise: vDbl(0.06),
        }),
    ]);

    const { lightPipeline, lightPanelPipeline } = buildLightPipelines();

    builder.add_value(GLib.Variant.new_dict_entry(vStr('pipeline_liquid_glass_dark'), darkPipeline));
    builder.add_value(GLib.Variant.new_dict_entry(vStr('pipeline_liquid_glass_panel_dark'), panelPipeline));
    builder.add_value(GLib.Variant.new_dict_entry(vStr('pipeline_liquid_glass_light'), lightPipeline));
    builder.add_value(GLib.Variant.new_dict_entry(vStr('pipeline_liquid_glass_panel_light'), lightPanelPipeline));
    root.set_value('pipelines', builder.end());

    const sub = name => {
        const schema = source.lookup(`${BMS_SCHEMA_ID}.${name}`, true);
        return schema ? Gio.Settings.new_full(schema, null, null) : null;
    };

    const tier = resolvedTier
        || resolveEffectiveTier(rmsSettings.get_string('performance-profile') || 'auto', 'balanced');

    const dock = sub('dash-to-dock');
    if (dock) {
        dock.set_string('pipeline', 'pipeline_liquid_glass_dark');
        dock.set_string('pipeline-dark', 'pipeline_liquid_glass_dark');
        dock.set_string('pipeline-light', 'pipeline_liquid_glass_light');
        dock.set_boolean('pipeline-auto-mode', true);
        dock.set_int('style-dash-to-dock', 2);
    }

    const panel = sub('panel');
    if (panel) {
        panel.set_int('rounded-corners', 0);
        panel.set_int('corner-radius', rmsSettings.get_int('panel-corner-radius'));
        panel.set_boolean('override-background-dynamically', false);
        panel.set_boolean('unblur-in-overview', false);
        panel.set_boolean('force-light-text', false);
        panel.set_boolean('match-theme-in-overview', false);
        panel.set_string('pipeline', 'pipeline_liquid_glass_panel_dark');
        panel.set_string('pipeline-dark', 'pipeline_liquid_glass_panel_dark');
        panel.set_string('pipeline-light', 'pipeline_liquid_glass_panel_light');
        panel.set_boolean('pipeline-auto-mode', true);
    }

    const popup = sub('popup');
    if (popup) {
        popup.set_boolean('blur-submenus', false);
        popup.set_string('pipeline', 'pipeline_liquid_glass_dark');
        popup.set_string('pipeline-dark', 'pipeline_liquid_glass_dark');
        popup.set_string('pipeline-light', 'pipeline_liquid_glass_light');
        popup.set_boolean('pipeline-auto-mode', true);
        popup.set_int('style-popup', 2);
    }

    const overview = sub('overview');
    if (overview) {
        overview.set_string('pipeline-dark', 'pipeline_default');
        overview.set_string('pipeline-light', 'pipeline_default_light');
        overview.set_boolean('pipeline-auto-mode', true);
        overview.set_int('style-components', 3);
    }

    for (const comp of ['appfolder', 'screenshot', 'coverflow-alt-tab', 'window-list']) {
        const s = sub(comp);
        if (!s)
            continue;
        s.set_string('pipeline', 'pipeline_liquid_glass_dark');
        s.set_string('pipeline-dark', 'pipeline_liquid_glass_dark');
        s.set_string('pipeline-light', 'pipeline_liquid_glass_light');
        s.set_boolean('pipeline-auto-mode', true);
        if (comp === 'appfolder')
            s.set_int('style-dialogs', 2);
    }

    applyBlurMyShellTier(tier);
    Gio.Settings.sync();
    const modeNote = tier === 'quality'
        ? 'real-time dynamic Liquid Glass blur'
        : (tier === 'balanced' ? 'static blur (iGPU/battery-friendly)' : 'eco opaque (blur off)');
    return {
        ok: true,
        message: `Synced Liquid Glass pipelines (${modeNote}) to Blur my Shell.`,
    };
}

/**
 * Configures Hide Top Bar for smooth intellihide when windows are maximized.
 * Returns { ok: boolean, message: string }.
 */
export function syncHideTopBar() {
    const source = getExtensionSchemaSource(HTB_UUID);
    if (!source) {
        return {
            ok: false,
            message: 'Hide Top Bar schema not found. Install hidetopbar@mathieu.bidon.ca first.',
        };
    }

    const schema = source.lookup(HTB_SCHEMA_ID, true);
    if (!schema) {
        return { ok: false, message: 'Could not load Hide Top Bar schema.' };
    }

    const settings = Gio.Settings.new_full(schema, null, null);
    settings.set_boolean('enable-intellihide', true);
    settings.set_boolean('enable-active-window', true);
    settings.set_boolean('mouse-sensitive', true);
    settings.set_boolean('mouse-sensitive-fullscreen-window', false);
    settings.set_boolean('show-in-overview', true);
    settings.set_boolean('hot-corner', true);

    Gio.Settings.sync();
    return {
        ok: true,
        message: 'Configured Hide Top Bar intellihide for the floating top bar.',
    };
}

/**
 * Keeps Blur my Shell's panel corner radius aligned with Refract my Shell's
 * floating top bar corner radius when Blur my Shell is installed.
 */
export function syncBlurMyShellPanelRadius(radius) {
    const source = getExtensionSchemaSource(BMS_UUID);
    if (!source)
        return false;
    const schema = source.lookup(`${BMS_SCHEMA_ID}.panel`, true);
    if (!schema)
        return false;
    const panel = Gio.Settings.new_full(schema, null, null);
    const target = Math.max(0, Math.round(radius));
    if (panel.get_int('corner-radius') !== target) {
        panel.set_int('corner-radius', target);
        Gio.Settings.sync();
        return true;
    }
    return false;
}

/**
 * Syncs all installed, syncable companion extensions in one shot.
 * Returns { ok: boolean, message: string }.
 */
export function syncAllCompanions(rmsSettings, resolvedTier = null, scaleFactor = 1) {
    const synced = [];
    const failed = [];

    if (isBlurMyShellInstalled()) {
        const res = syncBlurMyShell(rmsSettings, resolvedTier);
        if (res.ok)
            synced.push('Blur my Shell');
        else
            failed.push(res.message);
    }

    if (isHideTopBarInstalled()) {
        const res = syncHideTopBar();
        if (res.ok)
            synced.push('Hide Top Bar');
        else
            failed.push(res.message);
    }

    if (isDhruvaInstalled()) {
        const res = syncDhruva(rmsSettings, resolvedTier, scaleFactor);
        if (res.ok)
            synced.push('Dhruva');
        else
            failed.push(res.message);
    }

    if (synced.length === 0 && failed.length === 0) {
        return {
            ok: false,
            message: 'No syncable companion extensions installed (Blur my Shell / Hide Top Bar / Dhruva).',
        };
    }

    if (failed.length > 0) {
        return {
            ok: false,
            message: `Synced ${synced.join(' & ') || 'none'}; issues: ${failed.join(' | ')}`,
        };
    }

    return {
        ok: true,
        message: `Synced companion settings for ${synced.join(' & ')}.`,
    };
}
