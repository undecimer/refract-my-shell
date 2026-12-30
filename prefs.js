import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';
import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {
    getCompanionStatus,
    isBlurMyShellInstalled,
    isDhruvaInstalled,
    isHideTopBarInstalled,
    syncAllCompanions,
    syncBlurMyShell,
    syncDhruva,
    syncHideTopBar,
} from './src/companionSync.js';
import {
    DECIM_STACK_EXTENSIONS,
    getDecimStackStatus,
    installAndApplyDecimPreset,
} from './src/decimPreset.js';
import { resolveEffectiveTier } from './src/powerProfile.js';

function getActivePowerProfile() {
    for (const [bus, path, iface] of [
        ['org.freedesktop.UPower.PowerProfiles', '/org/freedesktop/UPower/PowerProfiles', 'org.freedesktop.UPower.PowerProfiles'],
        ['net.hadess.PowerProfiles', '/net/hadess/PowerProfiles', 'net.hadess.PowerProfiles'],
    ]) {
        try {
            const res = Gio.DBus.system.call_sync(
                bus,
                path,
                'org.freedesktop.DBus.Properties',
                'Get',
                new GLib.Variant('(ss)', [iface, 'ActiveProfile']),
                new GLib.VariantType('(v)'),
                Gio.DBusCallFlags.NONE,
                1000,
                null
            );
            const val = res.get_child_value(0).unpack().unpack();
            if (typeof val === 'string' && val.length > 0)
                return val;
        } catch (_e) {
            // Try fallback bus name
        }
    }
    return 'balanced';
}

function makeGroup(title = null, description = null) {
    const props = {};
    if (title)
        props.title = GLib.markup_escape_text(title, -1);
    if (description)
        props.description = GLib.markup_escape_text(description, -1);
    return new Adw.PreferencesGroup(props);
}

function showToast(window, message) {
    window.add_toast(new Adw.Toast({ title: String(message), use_markup: false }));
}

function addSwitchRow(group, settings, key, title, subtitle = null) {
    const row = new Adw.SwitchRow({ title, use_markup: false });
    if (subtitle)
        row.set_subtitle(subtitle);
    settings.bind(key, row, 'active', Gio.SettingsBindFlags.DEFAULT);
    group.add(row);
    return row;
}

function addSpinRow(group, settings, key, title, min, max, step, digits = 0, subtitle = null) {
    const adjustment = new Gtk.Adjustment({
        lower: min,
        upper: max,
        step_increment: step,
        page_increment: step * 5,
    });
    const row = new Adw.SpinRow({
        title,
        adjustment,
        digits,
        use_markup: false,
    });
    if (subtitle)
        row.set_subtitle(subtitle);
    settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
    group.add(row);
    return row;
}

function getIconPath() {
    try {
        const uri = GLib.uri_resolve_relative(import.meta.url, './assets/icon.svg', GLib.UriFlags.NONE);
        const [path] = GLib.filename_from_uri(uri);
        if (path && GLib.file_test(path, GLib.FileTest.EXISTS))
            return path;
    } catch (_e) {
        // Ignore missing icon gracefully
    }
    return null;
}

export default class RefractMyShellPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.set_default_size(660, 660);

        // === Page 1: Top Bar ===
        const topBarPage = new Adw.PreferencesPage({
            title: 'Top Bar',
            icon_name: 'preferences-desktop-display-symbolic',
        });

        const layoutGroup = makeGroup(
            'Floating Pill Geometry',
            'Detach the GNOME top bar from the screen edges to match your dock.'
        );
        addSwitchRow(layoutGroup, settings, 'floating-panel', 'Floating top bar');
        addSpinRow(layoutGroup, settings, 'panel-margin-top', 'Top margin (px)', 0, 24, 1);
        addSpinRow(layoutGroup, settings, 'panel-margin-sides', 'Side margins (px)', 0, 32, 1);
        addSpinRow(layoutGroup, settings, 'panel-margin-bottom', 'Bottom margin (px)', 0, 16, 1);
        addSpinRow(layoutGroup, settings, 'panel-corner-radius', 'Corner radius (px)', 0, 24, 1);
        topBarPage.add(layoutGroup);

        const barStyleGroup = makeGroup('Bar & Compatibility');
        addSpinRow(barStyleGroup, settings, 'panel-border-opacity', 'Hairline border opacity', 0.0, 0.25, 0.01, 2);
        addSpinRow(barStyleGroup, settings, 'panel-highlight-opacity', 'Active pill highlight opacity', 0.02, 0.35, 0.01, 2);
        addSwitchRow(
            barStyleGroup,
            settings,
            'panel-fallback-background',
            'Standalone dark smoked-glass bar',
            'Keeps the floating top bar readable as a Libadwaita dark pill when Blur my Shell is disabled.'
        );
        addSpinRow(barStyleGroup, settings, 'panel-background-opacity', 'Standalone bar opacity', 0.0, 1.0, 0.02, 2);
        addSwitchRow(
            barStyleGroup,
            settings,
            'style-dock-fallback',
            'Match dock to standalone bar',
            'Styles Dash to Dock / GNOME Dash with the same dark smoked glass and hairline border when Blur my Shell is off.'
        );
        addSwitchRow(
            barStyleGroup,
            settings,
            'dock-separator-resize',
            'Drag dock separator to resize',
            'Drag any separator up/down (or left/right on vertical docks) to resize icon size live on Dhruva and Dash to Dock.'
        );
        addSwitchRow(
            barStyleGroup,
            settings,
            'dock-proportional-radius',
            'Scale dock corner radius with icon size',
            'Keeps Dhruva dock corners concentric automatically while resizing icons.'
        );
        addSwitchRow(
            barStyleGroup,
            settings,
            'disable-panel-corners',
            'Disable Panel Corners while floating',
            'Avoids corner cutouts hanging off the screen edges.'
        );
        topBarPage.add(barStyleGroup);

        // === Page 2: Glass & Controls ===
        const controlsPage = new Adw.PreferencesPage({
            title: 'Glass & Controls',
            icon_name: 'applications-graphics-symbolic',
        });

        const neuGroup = makeGroup(
            'Physical Glass-Neumorphism',
            'Recessed wells for OFF toggles and raised backlit accent keys for ON toggles.'
        );
        addSwitchRow(neuGroup, settings, 'glass-controls', 'Style Quick Settings & popups');
        addSpinRow(neuGroup, settings, 'neumorphic-depth', 'Recessed well depth', 0.0, 0.6, 0.02, 2);
        addSpinRow(neuGroup, settings, 'accent-opacity', 'Active accent translucency', 0.25, 0.95, 0.02, 2);
        addSpinRow(neuGroup, settings, 'shadow-strength', 'Raised button shadow strength', 0.0, 0.5, 0.02, 2);
        addSwitchRow(
            neuGroup,
            settings,
            'subpanel-recessed',
            'Recessed Quick Settings subpanels',
            'Adds bms-popup-blur-skip so Blur my Shell never draws a second rim inside subpanels.'
        );
        controlsPage.add(neuGroup);

        const notifGroup = makeGroup('Notifications & Extensions');
        addSwitchRow(
            notifGroup,
            settings,
            'style-notifications',
            'Distinct frosted notification cards',
            'Separates individual and stacked notifications with progressive glass depth.'
        );
        addSpinRow(
            notifGroup,
            settings,
            'notification-corner-radius',
            'Notification corner radius (px)',
            8, 28, 1
        );
        addSpinRow(
            notifGroup,
            settings,
            'notification-glass-strength',
            'Notification glass brightness',
            0.04, 0.30, 0.01, 2
        );
        addSwitchRow(
            notifGroup,
            settings,
            'style-dhruva',
            'Match Dhruva dock menus & Music Pill',
            'Applies unified hairline borders, hover highlights, accent checkboxes, and recessed controls to Dhruva.'
        );
        addSwitchRow(
            notifGroup,
            settings,
            'style-astra-monitor',
            'Match Astra Monitor footer buttons',
            'Applies circular raised glass styling to Astra Monitor bottom action buttons.'
        );
        controlsPage.add(notifGroup);

        // === Page 3: Refraction ===
        const refrPage = new Adw.PreferencesPage({
            title: 'Refraction',
            icon_name: 'weather-clear-night-symbolic',
        });

        const perfGroup = makeGroup(
            'Performance & Power',
            'Auto-follow GNOME Power Mode (Performance / Balanced / Power Saver) or lock a specific tier.'
        );
        const profileValues = ['auto', 'quality', 'balanced', 'eco'];
        const profileModel = Gtk.StringList.new([
            'Auto (Follow GNOME Power Mode)',
            'Quality (Real-Time Glass)',
            'Balanced (Static Blur / iGPU)',
            'Eco (Opaque / Zero-Shader)',
        ]);
        const profileRow = new Adw.ComboRow({
            title: 'Performance mode',
            subtitle: 'Auto: Performance = Real-Time Glass, Balanced = Static Blur, Power Saver = Opaque Eco. Or force any mode manually.',
            model: profileModel,
            use_markup: false,
        });
        const curProfile = settings.get_string('performance-profile');
        profileRow.set_selected(Math.max(0, profileValues.indexOf(curProfile)));
        profileRow.connect('notify::selected', () => {
            const idx = profileRow.get_selected();
            if (idx >= 0 && idx < profileValues.length)
                settings.set_string('performance-profile', profileValues[idx]);
        });
        const profileChangedId = settings.connect('changed::performance-profile', () => {
            const next = settings.get_string('performance-profile');
            const nextIdx = profileValues.indexOf(next);
            if (nextIdx >= 0 && profileRow.get_selected() !== nextIdx)
                profileRow.set_selected(nextIdx);
        });
        window.connect('destroy', () => {
            try {
                settings.disconnect(profileChangedId);
            } catch (_e) {
                // Already disconnected
            }
        });
        perfGroup.add(profileRow);
        addSwitchRow(
            perfGroup,
            settings,
            'auto-sync-bms-mode',
            'Live-sync Blur my Shell with mode',
            'Automatically switches Blur my Shell between real-time blur, static blur, and off/opaque.'
        );
        refrPage.add(perfGroup);

        const refrGroup = makeGroup(
            'Per-Element GLSL Optical Refraction',
            'Applies a subtle rounded-SDF edge bend and hairline specular rim without warping inner text.'
        );
        addSwitchRow(refrGroup, settings, 'refraction-enabled', 'Enable GLSL refraction');
        addSwitchRow(refrGroup, settings, 'refract-notifications', 'Refract notification cards');
        addSwitchRow(refrGroup, settings, 'refract-panel-active', 'Refract active top bar pill');
        addSwitchRow(
            refrGroup,
            settings,
            'refract-active-toggles',
            'Refract active Quick Settings toggles',
            'Optional: attaches a shader instance to each checked toggle.'
        );
        addSpinRow(refrGroup, settings, 'refract-bezel-px', 'Refraction edge width (px)', 4, 36, 1);
        addSpinRow(refrGroup, settings, 'refract-strength', 'Optical bend strength', 0.0, 1.0, 0.02, 2);
        addSpinRow(refrGroup, settings, 'refract-rim-width', 'Specular rim thickness (px)', 0.2, 2.0, 0.05, 2);
        addSpinRow(refrGroup, settings, 'refract-specular', 'Specular rim brightness', 0.0, 0.6, 0.02, 2);
        addSpinRow(refrGroup, settings, 'refract-chromatic', 'Chromatic dispersion', 0.0, 0.4, 0.01, 2);
        refrPage.add(refrGroup);

        // === Page 4: Companion Stack ===
        const stackPage = new Adw.PreferencesPage({
            title: 'Companion Stack',
            icon_name: 'application-x-addon-symbolic',
        });

        const headerGroup = new Adw.PreferencesGroup();
        const headerBox = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 8,
            halign: Gtk.Align.CENTER,
            margin_top: 8,
            margin_bottom: 12,
        });
        const iconPath = getIconPath();
        if (iconPath) {
            const img = Gtk.Image.new_from_file(iconPath);
            img.set_pixel_size(64);
            headerBox.append(img);
        }
        const titleLabel = new Gtk.Label({
            label: 'Refract my Shell',
            css_classes: ['title-2'],
        });
        const subtitleLabel = new Gtk.Label({
            label: 'Liquid Glass companion styling & 1-click stack pairing for GNOME Shell 48–51',
            css_classes: ['dim-label'],
            justify: Gtk.Justification.CENTER,
            wrap: true,
        });
        headerBox.append(titleLabel);
        headerBox.append(subtitleLabel);
        headerGroup.add(headerBox);
        stackPage.add(headerGroup);

        // Featured 1-Click Full-Stack Preset ("Decim's Version")
        const featuredGroup = makeGroup(
            'Featured Full-Stack Preset',
            'One-click setup for Decim’s complete GNOME Liquid Glass desktop across desktop and laptop.'
        );
        const decimExpander = new Adw.ExpanderRow({
            title: "Decim's Version",
            use_markup: false,
        });
        const decimIcon = new Gtk.Image({
            icon_name: 'starred-symbolic',
            pixel_size: 24,
            valign: Gtk.Align.CENTER,
            css_classes: ['accent'],
        });
        decimExpander.add_prefix(decimIcon);

        const decimSuffixBox = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 8,
            valign: Gtk.Align.CENTER,
        });
        const decimSpinner = new Gtk.Spinner({
            visible: false,
            valign: Gtk.Align.CENTER,
        });
        const decimBtn = new Gtk.Button({
            label: "Apply Decim's Version",
            valign: Gtk.Align.CENTER,
            css_classes: ['suggested-action'],
        });
        decimSuffixBox.append(decimSpinner);
        decimSuffixBox.append(decimBtn);
        decimExpander.add_suffix(decimSuffixBox);

        const decimBadges = new Map();
        for (const ext of DECIM_STACK_EXTENSIONS) {
            const row = new Adw.ActionRow({
                title: ext.name,
                subtitle: ext.role,
                use_markup: false,
            });
            const badge = new Gtk.Label({
                valign: Gtk.Align.CENTER,
                margin_end: 8,
            });
            const openBtn = new Gtk.Button({
                icon_name: 'external-link-symbolic',
                valign: Gtk.Align.CENTER,
                tooltip_text: `Open ${ext.name} on extensions.gnome.org`,
                css_classes: ['flat'],
            });
            openBtn.connect('clicked', () => {
                new Gtk.UriLauncher({ uri: ext.url }).launch(window, null, null);
            });
            row.add_suffix(badge);
            row.add_suffix(openBtn);
            decimExpander.add_row(row);
            decimBadges.set(ext.uuid, badge);
        }

        featuredGroup.add(decimExpander);
        stackPage.add(featuredGroup);

        const syncGroup = makeGroup(
            '1-Click Stack Sync',
            'Apply calibrated Liquid Glass pipelines, Dhruva blur, and intellihide defaults to detected companions.'
        );

        const syncAllRow = new Adw.ActionRow({
            title: 'Sync All Detected Companions',
            use_markup: false,
        });
        const syncAllBtn = new Gtk.Button({
            label: 'Sync All',
            valign: Gtk.Align.CENTER,
            css_classes: ['suggested-action'],
        });
        syncAllBtn.connect('clicked', () => {
            const tier = resolveEffectiveTier(settings.get_string('performance-profile') || 'auto', getActivePowerProfile());
            const scaleFactor = window.get_scale_factor?.() || 1;
            const result = syncAllCompanions(settings, tier, scaleFactor);
            showToast(window, result.message);
        });
        syncAllRow.add_suffix(syncAllBtn);
        syncAllRow.set_activatable_widget(syncAllBtn);
        syncGroup.add(syncAllRow);

        const bmsRow = new Adw.ActionRow({
            title: 'Sync Blur my Shell Pipelines',
            use_markup: false,
        });
        const bmsBtn = new Gtk.Button({
            label: 'Sync',
            valign: Gtk.Align.CENTER,
        });
        bmsBtn.connect('clicked', () => {
            const tier = resolveEffectiveTier(settings.get_string('performance-profile') || 'auto', getActivePowerProfile());
            const result = syncBlurMyShell(settings, tier);
            showToast(window, result.message);
        });
        bmsRow.add_suffix(bmsBtn);
        bmsRow.set_activatable_widget(bmsBtn);
        syncGroup.add(bmsRow);

        const htbRow = new Adw.ActionRow({
            title: 'Sync Hide Top Bar (Intellihide)',
            use_markup: false,
        });
        const htbBtn = new Gtk.Button({
            label: 'Sync',
            valign: Gtk.Align.CENTER,
        });
        htbBtn.connect('clicked', () => {
            const result = syncHideTopBar();
            showToast(window, result.message);
        });
        htbRow.add_suffix(htbBtn);
        htbRow.set_activatable_widget(htbBtn);
        syncGroup.add(htbRow);

        const dhruvaRow = new Adw.ActionRow({
            title: 'Sync Dhruva Dock (Liquid Glass)',
            use_markup: false,
        });
        const dhruvaBtn = new Gtk.Button({
            label: 'Sync',
            valign: Gtk.Align.CENTER,
        });
        dhruvaBtn.connect('clicked', () => {
            const tier = resolveEffectiveTier(settings.get_string('performance-profile') || 'auto', getActivePowerProfile());
            const scaleFactor = window.get_scale_factor?.() || 1;
            const result = syncDhruva(settings, tier, scaleFactor);
            showToast(window, result.message);
        });
        dhruvaRow.add_suffix(dhruvaBtn);
        dhruvaRow.set_activatable_widget(dhruvaBtn);
        syncGroup.add(dhruvaRow);

        stackPage.add(syncGroup);

        const extGroup = makeGroup(
            'Recommended Companion Extensions',
            'Refract my Shell works gracefully alone, or pairs with these extensions for the complete desktop look.'
        );

        const companionBadges = new Map();
        for (const ext of getCompanionStatus()) {
            const row = new Adw.ActionRow({
                title: ext.name,
                subtitle: ext.role,
                use_markup: false,
            });
            const badge = new Gtk.Label({
                valign: Gtk.Align.CENTER,
                margin_end: 8,
            });
            const openBtn = new Gtk.Button({
                icon_name: 'external-link-symbolic',
                valign: Gtk.Align.CENTER,
                tooltip_text: `Open ${ext.name} on extensions.gnome.org`,
                css_classes: ['flat'],
            });
            openBtn.connect('clicked', () => {
                new Gtk.UriLauncher({ uri: ext.url }).launch(window, null, null);
            });
            row.add_suffix(badge);
            row.add_suffix(openBtn);
            extGroup.add(row);
            companionBadges.set(ext.uuid, badge);
        }

        stackPage.add(extGroup);

        const applyBadge = (labelWidget, installed, missingLabel = 'Not installed') => {
            labelWidget.set_label(installed ? 'Installed' : missingLabel);
            labelWidget.set_css_classes(installed ? ['caption-heading', 'success'] : ['caption', 'dim-label']);
        };

        const refreshCompanionUi = () => {
            const decimStatus = getDecimStackStatus();
            const missingCount = decimStatus.filter(e => !e.installed).length;
            const installedCount = decimStatus.length - missingCount;
            decimExpander.set_subtitle(
                missingCount > 0
                    ? `${installedCount}/${decimStatus.length} extensions installed · Installs ${missingCount} missing & applies portable Liquid Glass settings`
                    : `All ${decimStatus.length} extensions installed · Re-apply portable Liquid Glass settings & auto power mode`
            );
            decimBtn.set_label(missingCount > 0 ? 'Install & Apply' : "Apply Decim's Version");
            for (const ext of decimStatus) {
                const badge = decimBadges.get(ext.uuid);
                if (badge)
                    applyBadge(badge, ext.installed, 'Missing');
            }

            const bmsInstalled = isBlurMyShellInstalled();
            const htbInstalled = isHideTopBarInstalled();
            const dhruvaInstalled = isDhruvaInstalled();
            const anySyncable = bmsInstalled || htbInstalled || dhruvaInstalled;

            syncAllRow.set_subtitle(anySyncable
                ? 'Configures Blur my Shell, Hide Top Bar, and Dhruva in a single step.'
                : 'Install Blur my Shell, Hide Top Bar, or Dhruva to enable automatic sync.');
            syncAllBtn.set_sensitive(anySyncable);

            bmsRow.set_subtitle(bmsInstalled
                ? 'Installs Liquid Glass (Dark & Light) pipelines, matches blur mode, and disables popup submenu double-rim.'
                : 'Blur my Shell (blur-my-shell@aunetx) was not detected.');
            bmsBtn.set_sensitive(bmsInstalled);

            htbRow.set_subtitle(htbInstalled
                ? 'Auto-hides the floating top bar when a window is maximized and reveals it on hover or overview.'
                : 'Hide Top Bar (hidetopbar@mathieu.bidon.ca) was not detected.');
            htbBtn.set_sensitive(htbInstalled);

            dhruvaRow.set_subtitle(dhruvaInstalled
                ? 'Calibrates Dhruva blur, unified hairline border, concentric radius, and power-mode tier.'
                : 'Dhruva (dhruva@narkagni) was not detected.');
            dhruvaBtn.set_sensitive(dhruvaInstalled);

            for (const ext of getCompanionStatus()) {
                const badge = companionBadges.get(ext.uuid);
                if (badge)
                    applyBadge(badge, ext.installed, 'Not installed');
            }
        };

        decimBtn.connect('clicked', () => {
            decimBtn.set_sensitive(false);
            decimSpinner.set_visible(true);
            decimSpinner.start();
            let isLight = false;
            try {
                const iface = new Gio.Settings({ schema_id: 'org.gnome.desktop.interface' });
                isLight = iface.get_string('color-scheme') !== 'prefer-dark';
            } catch (_e) {
                isLight = false;
            }
            installAndApplyDecimPreset(settings, {
                activePowerProfile: getActivePowerProfile(),
                isLight,
                onProgress: msg => decimExpander.set_subtitle(msg),
            }).then(result => {
                showToast(window, result.message);
            }).catch(e => {
                showToast(window, `Decim's Version failed: ${e.message}`);
            }).finally(() => {
                decimSpinner.stop();
                decimSpinner.set_visible(false);
                decimBtn.set_sensitive(true);
                refreshCompanionUi();
            });
        });

        refreshCompanionUi();

        window.add(topBarPage);
        window.add(controlsPage);
        window.add(refrPage);
        window.add(stackPage);
    }
}
