import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const BMS_SCHEMA_ID = 'org.gnome.shell.extensions.blur-my-shell';
const BMS_USER_SCHEMA_DIR = GLib.build_filenamev([
    GLib.get_home_dir(),
    '.local', 'share', 'gnome-shell', 'extensions',
    'blur-my-shell@aunetx', 'schemas',
]);
const BMS_SYS_SCHEMA_DIR = '/usr/share/gnome-shell/extensions/blur-my-shell@aunetx/schemas';

function getBmsSchemaSource() {
    for (const dir of [BMS_USER_SCHEMA_DIR, BMS_SYS_SCHEMA_DIR]) {
        if (GLib.file_test(GLib.build_filenamev([dir, 'gschemas.compiled']), GLib.FileTest.EXISTS)) {
            return Gio.SettingsSchemaSource.new_from_directory(
                dir,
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
    const source = getBmsSchemaSource();
    return Boolean(source?.lookup(BMS_SCHEMA_ID, true));
}

/**
 * Installs/updates calibrated Liquid Glass (Dark) and Liquid Glass (Dark Panel)
 * pipelines inside Blur my Shell and applies clean companion settings.
 * Returns { ok: boolean, message: string }.
 */
export function syncBlurMyShell(lgsSettings) {
    const source = getBmsSchemaSource();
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

    const dock = sub('dash-to-dock');
    if (dock) {
        dock.set_boolean('static-blur', false);
        dock.set_string('pipeline', 'pipeline_liquid_glass_dark');
        dock.set_string('pipeline-dark', 'pipeline_liquid_glass_dark');
        dock.set_string('pipeline-light', 'pipeline_liquid_glass');
        dock.set_boolean('pipeline-auto-mode', true);
    }

    const panel = sub('panel');
    if (panel) {
        panel.set_boolean('static-blur', false);
        panel.set_int('rounded-corners', 0);
        panel.set_int('corner-radius', lgsSettings.get_int('panel-corner-radius'));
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

    Gio.Settings.sync();
    return {
        ok: true,
        message: 'Synced Liquid Glass pipelines & recommended settings to Blur my Shell.',
    };
}
