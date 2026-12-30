import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {
    applyDhruvaTier,
    isExtensionInstalled,
    syncBlurMyShell,
    syncDhruva,
    syncHideTopBar,
} from './companionSync.js';
import { resolveEffectiveTier } from './powerProfile.js';

const RMS_UUID = 'refract-my-shell@undecimer.github.io';
const EGO_BASE_URL = 'https://extensions.gnome.org';

export const DECIM_STACK_EXTENSIONS = [
    {
        uuid: 'blur-my-shell@aunetx',
        name: 'Blur my Shell',
        egoId: 3193,
        url: `${EGO_BASE_URL}/extension/3193/blur-my-shell/`,
        role: 'Real-time & static Liquid Glass blur pipelines (Dark & Light)',
    },
    {
        uuid: 'dhruva@narkagni',
        name: 'Dhruva',
        egoId: 9495,
        url: `${EGO_BASE_URL}/extension/9495/dhruva/`,
        role: 'macOS-style dock with folders, hover zoom & fluid separator resize',
    },
    {
        uuid: 'hidetopbar@mathieu.bidon.ca',
        name: 'Hide Top Bar',
        egoId: 545,
        url: `${EGO_BASE_URL}/extension/545/hide-top-bar/`,
        role: 'Active-window intellihide for the floating top bar pill',
    },
    {
        uuid: 'rounded-window-corners@ztrahmet.github.io',
        name: 'Rounded Window Corners Native',
        egoId: 10809,
        url: `${EGO_BASE_URL}/extension/10809/rounded-window-corners-native/`,
        role: 'Unified Libadwaita rounded corners across all app windows',
    },
    {
        uuid: 'monitor@astraext.github.io',
        name: 'Astra Monitor',
        egoId: 6682,
        url: `${EGO_BASE_URL}/extension/6682/astra-monitor/`,
        role: 'Compact CPU, GPU, memory, storage & network bar indicators',
    },
    {
        uuid: 'appindicatorsupport@rgcjonas.gmail.com',
        name: 'AppIndicator and KStatusNotifierItem Support',
        egoId: 615,
        url: `${EGO_BASE_URL}/extension/615/appindicator-and-kstatusnotifieritem-support/`,
        role: 'Legacy & Electron system tray icons in the floating top bar',
    },
    {
        uuid: 'CoverflowAltTab@palatis.blogspot.com',
        name: 'Coverflow Alt-Tab',
        egoId: 97,
        url: `${EGO_BASE_URL}/extension/97/coverflow-alt-tab/`,
        role: '3D Coverflow window switcher paired with Liquid Glass blur',
    },
    {
        uuid: 'AlphabeticalAppGrid@stuarthayhurst',
        name: 'Alphabetical App Grid',
        egoId: 4269,
        url: `${EGO_BASE_URL}/extension/4269/alphabetical-app-grid/`,
        role: 'Keeps the GNOME application grid sorted alphabetically',
    },
    {
        uuid: 'weatherornot@somepaulo.github.io',
        name: 'Weather or Not',
        egoId: 5660,
        url: `${EGO_BASE_URL}/extension/5660/weather-or-not/`,
        role: 'Minimal weather pill next to the top bar clock',
    },
    {
        uuid: 'dailybingwallpaper@trowell.net',
        name: 'Daily Bing Wallpaper',
        egoId: 6779,
        url: `${EGO_BASE_URL}/extension/6779/daily-bing-wallpaper/`,
        role: 'Fresh daily high-resolution wallpaper behind Liquid Glass',
    },
    {
        uuid: 'gamemodeindicator@ratewio.github.io',
        name: 'GameMode Indicator',
        egoId: 6700,
        url: `${EGO_BASE_URL}/extension/6700/gamemode-indicator/`,
        role: 'Shows Feral GameMode status cleanly in the top bar',
    },
];

export const DECIM_CONFLICTING_EXTENSIONS = [
    'dash-to-dock@micxgx.gmail.com',
    'panel-corners@aunetx',
    'liquid-glass@thinkingcoding1231.gmail.com',
];

export function getDecimStackStatus() {
    return DECIM_STACK_EXTENSIONS.map(ext => ({
        ...ext,
        installed: isExtensionInstalled(ext.uuid),
    }));
}

/**
 * Detects whether this machine has a built-in system battery (laptop)
 * while ignoring peripheral device batteries such as wireless mice/keyboards.
 */
export function hasSystemBattery() {
    try {
        const res = Gio.DBus.system.call_sync(
            'org.freedesktop.UPower',
            '/org/freedesktop/UPower/devices/DisplayDevice',
            'org.freedesktop.DBus.Properties',
            'GetAll',
            new GLib.Variant('(s)', ['org.freedesktop.UPower.Device']),
            new GLib.VariantType('(a{sv})'),
            Gio.DBusCallFlags.NONE,
            1000,
            null
        );
        const props = res.get_child_value(0).deepUnpack();
        const isPresent = Boolean(props.IsPresent?.unpack?.() ?? props.IsPresent);
        const isPowerSupply = Boolean(props.PowerSupply?.unpack?.() ?? props.PowerSupply);
        return isPresent && isPowerSupply;
    } catch (_e) {
        // Fall through to sysfs check
    }

    try {
        const dir = Gio.File.new_for_path('/sys/class/power_supply');
        if (!dir.query_exists(null))
            return false;
        const en = dir.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
        let info;
        while ((info = en.next_file(null)) !== null) {
            const base = GLib.build_filenamev(['/sys/class/power_supply', info.get_name()]);
            const [okType, typeBytes] = GLib.file_get_contents(GLib.build_filenamev([base, 'type']));
            if (!okType)
                continue;
            const type = new TextDecoder().decode(typeBytes).trim();
            if (type !== 'Battery')
                continue;
            const scopePath = GLib.build_filenamev([base, 'scope']);
            if (GLib.file_test(scopePath, GLib.FileTest.EXISTS)) {
                const [okScope, scopeBytes] = GLib.file_get_contents(scopePath);
                if (okScope && new TextDecoder().decode(scopeBytes).trim() === 'Device')
                    continue;
            }
            en.close(null);
            return true;
        }
        en.close(null);
    } catch (_e) {
        // Default to desktop quality if indeterminate
    }
    return false;
}

function getExtensionDirs(uuid) {
    return [
        GLib.build_filenamev([GLib.get_home_dir(), '.local', 'share', 'gnome-shell', 'extensions', uuid]),
        GLib.build_filenamev(['/usr', 'share', 'gnome-shell', 'extensions', uuid]),
    ];
}

function loadExtensionSchemaSettings(uuid, schemaId) {
    for (const extDir of getExtensionDirs(uuid)) {
        const schemaDir = GLib.build_filenamev([extDir, 'schemas']);
        if (!GLib.file_test(GLib.build_filenamev([schemaDir, 'gschemas.compiled']), GLib.FileTest.EXISTS))
            continue;
        try {
            const source = Gio.SettingsSchemaSource.new_from_directory(
                schemaDir,
                Gio.SettingsSchemaSource.get_default(),
                false
            );
            const schema = source.lookup(schemaId, true);
            if (schema)
                return { schema, settings: Gio.Settings.new_full(schema, null, null) };
        } catch (_e) {
            // Try next directory
        }
    }
    return null;
}

function setIfHasKey(entry, key, setter, value) {
    if (!entry?.schema?.has_key(key))
        return;
    try {
        setter(entry.settings, key, value);
    } catch (_e) {
        // Ignore incompatible schema version keys
    }
}

export function runCommandAsync(argv) {
    return new Promise((resolve, reject) => {
        let proc;
        try {
            proc = Gio.Subprocess.new(
                argv,
                Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE
            );
        } catch (e) {
            reject(e);
            return;
        }

        proc.communicate_utf8_async(null, null, (source, res) => {
            try {
                const [, stdout, stderr] = source.communicate_utf8_finish(res);
                const status = source.get_exit_status();
                resolve({
                    ok: source.get_successful(),
                    status,
                    stdout: stdout ?? '',
                    stderr: stderr ?? '',
                });
            } catch (e) {
                reject(e);
            }
        });
    });
}

export function detectShellMajorVersion() {
    try {
        const res = Gio.DBus.session.call_sync(
            'org.gnome.Shell',
            '/org/gnome/Shell',
            'org.freedesktop.DBus.Properties',
            'Get',
            new GLib.Variant('(ss)', ['org.gnome.Shell', 'ShellVersion']),
            new GLib.VariantType('(v)'),
            Gio.DBusCallFlags.NONE,
            1000,
            null
        );
        const versionStr = res.get_child_value(0).unpack().unpack();
        const match = String(versionStr).match(/^(\d+)/);
        if (match)
            return match[1];
    } catch (_e) {
        // Fallback to CLI
    }

    try {
        const [ok, stdout] = GLib.spawn_command_line_sync('gnome-shell --version');
        if (ok && stdout) {
            const text = new TextDecoder().decode(stdout);
            const match = text.match(/(\d+)(?:\.\d+)?/);
            if (match)
                return match[1];
        }
    } catch (_e) {
        // Fallback default
    }

    return '51';
}

function removeDirRecursive(dirPath) {
    try {
        const dir = Gio.File.new_for_path(dirPath);
        if (!dir.query_exists(null))
            return;
        const enumerator = dir.enumerate_children(
            'standard::name,standard::type',
            Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
            null
        );
        let info;
        while ((info = enumerator.next_file(null)) !== null) {
            const childPath = GLib.build_filenamev([dirPath, info.get_name()]);
            if (info.get_file_type() === Gio.FileType.DIRECTORY)
                removeDirRecursive(childPath);
            else
                GLib.unlink(childPath);
        }
        enumerator.close(null);
        GLib.rmdir(dirPath);
    } catch (_e) {
        // Best-effort cleanup
    }
}

export async function installMissingExtension(ext, shellMajor) {
    const encodedUuid = encodeURIComponent(ext.uuid);
    const encodedVer = encodeURIComponent(shellMajor);
    const urls = [
        `${EGO_BASE_URL}/extension-info/?uuid=${encodedUuid}&shell_version=${encodedVer}`,
        `${EGO_BASE_URL}/extension-info/?uuid=${encodedUuid}`,
    ];

    let info = null;
    let lastError = 'Could not query extensions.gnome.org';

    for (const infoUrl of urls) {
        const res = await runCommandAsync(['curl', '-fsSL', infoUrl]);
        if (!res.ok) {
            lastError = res.stderr.trim() || `curl failed (${res.status})`;
            continue;
        }
        try {
            const parsed = JSON.parse(res.stdout);
            if (parsed?.download_url) {
                info = parsed;
                break;
            }
            lastError = `No download URL returned for ${ext.uuid}`;
        } catch (e) {
            lastError = `Invalid JSON metadata for ${ext.uuid}: ${e.message}`;
        }
    }

    if (!info?.download_url)
        return { ok: false, error: lastError };

    const tmpDir = GLib.dir_make_tmp('rms-decim-XXXXXX');
    const zipPath = GLib.build_filenamev([tmpDir, `${ext.uuid}.zip`]);
    const downloadUrl = info.download_url.startsWith('http')
        ? info.download_url
        : `${EGO_BASE_URL}${info.download_url}`;

    try {
        const dl = await runCommandAsync(['curl', '-fsSL', '-o', zipPath, downloadUrl]);
        if (!dl.ok)
            return { ok: false, error: dl.stderr.trim() || `Download failed (${dl.status})` };

        const inst = await runCommandAsync(['gnome-extensions', 'install', '--force', zipPath]);
        if (!inst.ok)
            return { ok: false, error: inst.stderr.trim() || `Install failed (${inst.status})` };

        return { ok: true };
    } finally {
        removeDirRecursive(tmpDir);
    }
}

export function applyDecimSettings(
    rmsSettings,
    { resolvedTier = null, performanceProfile = null, isLight = false } = {}
) {
    const applied = [];
    const targetProfile = performanceProfile || (hasSystemBattery() ? 'auto' : 'quality');
    const effectiveTier = resolvedTier || resolveEffectiveTier(targetProfile, 'balanced');

    // 1. Refract my Shell portable defaults
    rmsSettings.set_string('performance-profile', targetProfile);
    rmsSettings.set_boolean('auto-sync-bms-mode', true);
    rmsSettings.set_boolean('floating-panel', true);
    rmsSettings.set_int('panel-margin-top', 5);
    rmsSettings.set_int('panel-margin-sides', 10);
    rmsSettings.set_int('panel-margin-bottom', 0);
    rmsSettings.set_int('panel-corner-radius', 14);
    rmsSettings.set_double('panel-border-opacity', 0.14);
    rmsSettings.set_double('panel-highlight-opacity', 0.16);
    rmsSettings.set_boolean('dock-separator-resize', true);
    rmsSettings.set_boolean('dock-proportional-radius', true);
    rmsSettings.set_boolean('glass-controls', true);
    rmsSettings.set_double('neumorphic-depth', 0.28);
    rmsSettings.set_double('accent-opacity', 0.62);
    rmsSettings.set_double('shadow-strength', 0.20);
    rmsSettings.set_boolean('subpanel-recessed', true);
    rmsSettings.set_boolean('style-notifications', true);
    rmsSettings.set_int('notification-corner-radius', 18);
    rmsSettings.set_double('notification-glass-strength', 0.13);
    rmsSettings.set_boolean('style-dhruva', true);
    rmsSettings.set_boolean('style-astra-monitor', true);
    rmsSettings.set_boolean('refraction-enabled', true);
    rmsSettings.set_boolean('refract-notifications', true);
    rmsSettings.set_boolean('refract-panel-active', true);
    rmsSettings.set_boolean('refract-active-toggles', true);
    rmsSettings.set_int('refract-bezel-px', 14);
    rmsSettings.set_double('refract-strength', 0.38);
    rmsSettings.set_double('refract-rim-width', 0.55);
    rmsSettings.set_double('refract-specular', 0.22);
    rmsSettings.set_double('refract-chromatic', 0.08);
    applied.push('Refract my Shell');

    // 2. Blur my Shell
    const bmsRes = syncBlurMyShell(rmsSettings, effectiveTier);
    const bmsPopup = loadExtensionSchemaSettings(
        'blur-my-shell@aunetx',
        'org.gnome.shell.extensions.blur-my-shell.popup'
    );
    if (bmsPopup)
        setIfHasKey(bmsPopup, 'screenshot-corner-radius', (s, k, v) => s.set_int(k, v), 36);
    if (bmsRes.ok)
        applied.push('Blur my Shell');

    // 3. Hide Top Bar
    const htbRes = syncHideTopBar();
    if (htbRes.ok)
        applied.push('Hide Top Bar');

    // 4. Dhruva (portable keys only, then RMS Liquid Glass sync)
    const dhruvaEntry = loadExtensionSchemaSettings(
        'dhruva@narkagni',
        'org.gnome.shell.extensions.dhruva'
    );
    if (dhruvaEntry) {
        for (const [k, v] of [
            ['icon-size', 40],
            ['dock-margin', 6],
            ['context-menu-size', 260],
            ['context-menu-opacity', 88],
            ['tooltip-opacity', 0],
            ['separator-width', 1],
            ['separator-opacity', 24],
            ['running-separator-width', 1],
            ['running-separator-opacity', 24],
        ]) setIfHasKey(dhruvaEntry, k, (s, key, val) => s.set_int(key, val), v);

        for (const [k, v] of [
            ['dock-position', 'BOTTOM'],
            ['hide-mode', 'intelligent'],
            ['grid-button-position', 'END'],
            ['hover-zoom-style', 'fluid'],
            ['click-effect', 'jump'],
            ['minimize-effect', 'none'],
        ]) setIfHasKey(dhruvaEntry, k, (s, key, val) => s.set_string(key, val), v);

        for (const [k, v] of [
            ['use-old-grid-icon', true],
            ['hover-zoom', true],
            ['hover-animation', true],
            ['click-window-picker', true],
            ['show-apps-preview', true],
            ['minimized-thumbnails', true],
            ['peek-effect', true],
            ['show-app-separator', true],
            ['show-module-separator', true],
            ['show-downloads', true],
            ['show-trash', true],
            ['use-gradient', false],
        ]) setIfHasKey(dhruvaEntry, k, (s, key, val) => s.set_boolean(key, val), v);

        setIfHasKey(dhruvaEntry, 'hover-zoom-factor', (s, key, val) => s.set_double(key, val), 1.2);
        syncDhruva(rmsSettings, effectiveTier);
        applyDhruvaTier(effectiveTier, rmsSettings, isLight);
        applied.push('Dhruva');
    }

    // 5. Astra Monitor (portable layout keys ONLY — never gpu-main / gpu-data / storage-main)
    const astraEntry = loadExtensionSchemaSettings(
        'monitor@astraext.github.io',
        'org.gnome.shell.extensions.astra-monitor'
    );
    if (astraEntry) {
        setIfHasKey(astraEntry, 'headers-height', (s, k, v) => s.set_int(k, v), 0);
        setIfHasKey(astraEntry, 'headers-height-override', (s, k, v) => s.set_int(k, v), 0);
        setIfHasKey(astraEntry, 'gpu-header-show', (s, k, v) => s.set_boolean(k, v), true);
        setIfHasKey(astraEntry, 'gpu-header-activity-bar', (s, k, v) => s.set_boolean(k, v), true);
        setIfHasKey(astraEntry, 'gpu-header-memory-bar', (s, k, v) => s.set_boolean(k, v), true);
        for (const [k, v] of [
            ['monitors-order', '["processor","gpu","memory","storage","network","sensors"]'],
            ['processor-indicators-order', '["icon","bar","graph","percentage","frequency"]'],
            ['gpu-indicators-order', '["icon","activity bar","activity graph","activity percentage","memory bar","memory graph","memory percentage","memory value"]'],
            ['memory-indicators-order', '["icon","bar","graph","percentage","value","free"]'],
            ['storage-indicators-order', '["icon","bar","percentage","value","free","IO bar","IO graph","IO speed"]'],
            ['network-indicators-order', '["icon","IO bar","IO graph","IO speed"]'],
        ]) setIfHasKey(astraEntry, k, (s, key, val) => s.set_string(key, val), v);
        applied.push('Astra Monitor');
    }

    // 6. AppIndicator (never overwrite user custom-icons)
    const appIndEntry = loadExtensionSchemaSettings(
        'appindicatorsupport@rgcjonas.gmail.com',
        'org.gnome.shell.extensions.appindicator'
    );
    if (appIndEntry) {
        setIfHasKey(appIndEntry, 'icon-opacity', (s, k, v) => s.set_int(k, v), 240);
        setIfHasKey(appIndEntry, 'icon-size', (s, k, v) => s.set_int(k, v), 0);
        setIfHasKey(appIndEntry, 'icon-brightness', (s, k, v) => s.set_double(k, v), 0.0);
        setIfHasKey(appIndEntry, 'icon-contrast', (s, k, v) => s.set_double(k, v), 0.0);
        setIfHasKey(appIndEntry, 'icon-saturation', (s, k, v) => s.set_double(k, v), 0.0);
        applied.push('AppIndicator');
    }

    // 7. Coverflow Alt-Tab
    const coverflowEntry = loadExtensionSchemaSettings(
        'CoverflowAltTab@palatis.blogspot.com',
        'org.gnome.shell.extensions.coverflowalttab'
    );
    if (coverflowEntry) {
        setIfHasKey(
            coverflowEntry,
            'switcher-background-color',
            (s, k, v) => s.set_value(k, v),
            new GLib.Variant('(ddd)', [1.0, 1.0, 1.0])
        );
        applied.push('Coverflow Alt-Tab');
    }

    // 8. Daily Bing Wallpaper
    const bingEntry = loadExtensionSchemaSettings(
        'dailybingwallpaper@trowell.net',
        'org.gnome.shell.extensions.dailybingwallpaper'
    );
    if (bingEntry) {
        setIfHasKey(bingEntry, 'region', (s, k, v) => s.set_string(k, v), 'es-ES');
        applied.push('Daily Bing Wallpaper');
    }

    // 9. Update enabled/disabled extensions cleanly (preserve unrelated extensions)
    try {
        const shellSettings = new Gio.Settings({ schema_id: 'org.gnome.shell' });
        const conflicts = new Set(DECIM_CONFLICTING_EXTENSIONS);
        const enabledSet = new Set(shellSettings.get_strv('enabled-extensions'));
        const disabledSet = new Set(shellSettings.get_strv('disabled-extensions'));

        for (const conflictUuid of conflicts) {
            if (enabledSet.delete(conflictUuid))
                disabledSet.add(conflictUuid);
            else if (isExtensionInstalled(conflictUuid))
                disabledSet.add(conflictUuid);
        }

        const wantEnabled = [RMS_UUID, ...DECIM_STACK_EXTENSIONS.map(e => e.uuid)];
        for (const uuid of wantEnabled) {
            if (isExtensionInstalled(uuid)) {
                disabledSet.delete(uuid);
                enabledSet.add(uuid);
            }
        }

        shellSettings.set_strv('enabled-extensions', [...enabledSet]);
        shellSettings.set_strv('disabled-extensions', [...disabledSet]);
    } catch (_e) {
        // Non-fatal
    }

    Gio.Settings.sync();
    return { ok: true, applied };
}

export async function installAndApplyDecimPreset(
    rmsSettings,
    { activePowerProfile = 'balanced', isLight = false, onProgress = null } = {}
) {
    const report = msg => {
        if (typeof onProgress === 'function')
            onProgress(msg);
    };

    const status = getDecimStackStatus();
    const missing = status.filter(ext => !ext.installed);
    const skippedCount = status.length - missing.length;
    const failed = [];
    let installedCount = 0;

    if (missing.length > 0) {
        const shellMajor = detectShellMajorVersion();
        for (let i = 0; i < missing.length; i++) {
            const ext = missing[i];
            report(`Installing ${ext.name} (${i + 1}/${missing.length})…`);
            const res = await installMissingExtension(ext, shellMajor);
            if (res.ok)
                installedCount++;
            else
                failed.push(`${ext.name}: ${res.error}`);
        }
    }

    report('Applying Decim’s Version settings…');
    const targetProfile = hasSystemBattery() ? 'auto' : 'quality';
    const resolvedTier = resolveEffectiveTier(targetProfile, activePowerProfile);
    applyDecimSettings(rmsSettings, { performanceProfile: targetProfile, resolvedTier, isLight });

    const needsRelogin = installedCount > 0;
    const ok = failed.length === 0;
    let message;
    if (ok && needsRelogin) {
        message = `Installed ${installedCount} extension${installedCount === 1 ? '' : 's'} & applied Decim's Version (mode: ${targetProfile} → ${resolvedTier}). Log out and back in once on Wayland to load new extensions.`;
    } else if (ok) {
        message = `Applied Decim's Version preset (${skippedCount}/${status.length} extensions already installed, mode: ${targetProfile} → ${resolvedTier}).`;
    } else {
        message = `Applied settings (installed ${installedCount}, failed ${failed.length}): ${failed[0]}`;
    }

    return {
        ok,
        installedCount,
        skippedCount,
        failed,
        needsRelogin,
        message,
    };
}
