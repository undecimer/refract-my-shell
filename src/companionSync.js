import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { resolveEffectiveTier } from './powerProfile.js';

const BMS_UUID = 'blur-my-shell@aunetx';
const BMS_SCHEMA_ID = 'org.gnome.shell.extensions.blur-my-shell';

const HTB_UUID = 'hidetopbar@mathieu.bidon.ca';
const HTB_SCHEMA_ID = 'org.gnome.shell.extensions.hidetopbar';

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

function getExtensionSchemaSource(uuid) {
    for (const extDir of getExtensionDirs(uuid)) {
        const schemaDir = GLib.build_filenamev([extDir, 'schemas']);
        if (GLib.file_test(GLib.build_filenamev([schemaDir, 'gschemas.compiled']), GLib.FileTest.EXISTS)) {
            return Gio.SettingsSchemaSource.new_from_directory(
                schemaDir,
                Gio.SettingsSchemaSource.get_default(),
                false
            );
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
        if (setBoolIfChanged(s, 'blur', blurOn))
            changed = true;
        if (setBoolIfChanged(s, 'static-blur', staticBlur))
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
 * Installs/updates calibrated Liquid Glass (Dark) and Liquid Glass (Dark Panel)
 * pipelines inside Blur my Shell and applies clean companion settings.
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
    const skip = new Set(['pipeline_liquid_glass_dark', 'pipeline_liquid_glass_panel_dark']);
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
            gloss: vDbl(0.42),
            fresnel_width: vDbl(0.75),
            specular_strength: vDbl(0.08),
            edge_shadow: vDbl(0.25),
            edge_glow: vDbl(0.40),
            shadow: vDbl(0.20),
            tint: vDbl(0.38),
            tint_color: vRgba(0.06, 0.06, 0.08, 1.0),
        }),
        vEffect('noise', 'effect_lg_panel_dark_noise', {
            noise: vDbl(0.06),
        }),
    ]);

    builder.add_value(GLib.Variant.new_dict_entry(vStr('pipeline_liquid_glass_dark'), darkPipeline));
    builder.add_value(GLib.Variant.new_dict_entry(vStr('pipeline_liquid_glass_panel_dark'), panelPipeline));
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
        dock.set_string('pipeline-light', 'pipeline_liquid_glass');
        dock.set_boolean('pipeline-auto-mode', true);
    }

    const panel = sub('panel');
    if (panel) {
        panel.set_int('rounded-corners', 0);
        panel.set_int('corner-radius', rmsSettings.get_int('panel-corner-radius'));
        panel.set_boolean('override-background-dynamically', false);
        panel.set_string('pipeline', 'pipeline_liquid_glass_panel_dark');
        panel.set_string('pipeline-dark', 'pipeline_liquid_glass_panel_dark');
        panel.set_string('pipeline-light', 'pipeline_liquid_glass');
        panel.set_boolean('pipeline-auto-mode', true);
    }

    const popup = sub('popup');
    if (popup) {
        popup.set_boolean('blur-submenus', false);
        popup.set_string('pipeline', 'pipeline_liquid_glass_dark');
        popup.set_string('pipeline-dark', 'pipeline_liquid_glass_dark');
        popup.set_string('pipeline-light', 'pipeline_liquid_glass');
        popup.set_boolean('pipeline-auto-mode', true);
    }

    for (const comp of ['appfolder', 'screenshot', 'coverflow-alt-tab', 'window-list']) {
        const s = sub(comp);
        if (!s)
            continue;
        s.set_string('pipeline', 'pipeline_liquid_glass_dark');
        s.set_string('pipeline-dark', 'pipeline_liquid_glass_dark');
        s.set_string('pipeline-light', 'pipeline_liquid_glass');
        s.set_boolean('pipeline-auto-mode', true);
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
export function syncAllCompanions(rmsSettings, resolvedTier = null) {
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

    if (synced.length === 0 && failed.length === 0) {
        return {
            ok: false,
            message: 'No syncable companion extensions installed (Blur my Shell / Hide Top Bar).',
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
