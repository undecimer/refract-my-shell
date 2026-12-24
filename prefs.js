import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import { ExtensionPreferences } from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import { isBlurMyShellInstalled, syncBlurMyShell } from './src/bmsSync.js';

function addSwitchRow(group, settings, key, title, subtitle = null) {
    const row = new Adw.SwitchRow({ title });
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
    });
    if (subtitle)
        row.set_subtitle(subtitle);
    settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
    group.add(row);
    return row;
}

export default class LiquidGlassShellPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.set_default_size(640, 620);

        // === Page 1: Top Bar ===
        const topBarPage = new Adw.PreferencesPage({
            title: 'Top Bar',
            icon_name: 'preferences-desktop-display-symbolic',
        });

        const layoutGroup = new Adw.PreferencesGroup({
            title: 'Floating Pill Geometry',
            description: 'Detach the GNOME top bar from the screen edges to match your dock.',
        });
        addSwitchRow(layoutGroup, settings, 'floating-panel', 'Floating top bar');
        addSpinRow(layoutGroup, settings, 'panel-margin-top', 'Top margin (px)', 0, 24, 1);
        addSpinRow(layoutGroup, settings, 'panel-margin-sides', 'Side margins (px)', 0, 32, 1);
        addSpinRow(layoutGroup, settings, 'panel-margin-bottom', 'Bottom margin (px)', 0, 16, 1);
        addSpinRow(layoutGroup, settings, 'panel-corner-radius', 'Corner radius (px)', 0, 24, 1);
        topBarPage.add(layoutGroup);

        const barStyleGroup = new Adw.PreferencesGroup({
            title: 'Bar & Compatibility',
        });
        addSpinRow(barStyleGroup, settings, 'panel-border-opacity', 'Hairline border opacity', 0.0, 0.25, 0.01, 2);
        addSpinRow(barStyleGroup, settings, 'panel-highlight-opacity', 'Active pill highlight opacity', 0.02, 0.35, 0.01, 2);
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

        const neuGroup = new Adw.PreferencesGroup({
            title: 'Physical Glass-Neumorphism',
            description: 'Recessed wells for OFF toggles and raised backlit accent keys for ON toggles.',
        });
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

        const notifGroup = new Adw.PreferencesGroup({
            title: 'Notifications & Extensions',
        });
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
            'notification-glass-strength',
            'Notification glass brightness',
            0.04, 0.30, 0.01, 2
        );
        addSwitchRow(
            notifGroup,
            settings,
            'style-astra-monitor',
            'Match Astra Monitor footer buttons',
            'Applies circular raised glass styling to Astra Monitor bottom action buttons.'
        );
        controlsPage.add(notifGroup);

        // === Page 3: Refraction & Sync ===
        const refrPage = new Adw.PreferencesPage({
            title: 'Refraction & Sync',
            icon_name: 'weather-clear-night-symbolic',
        });

        const refrGroup = new Adw.PreferencesGroup({
            title: 'Per-Element GLSL Optical Refraction',
            description: 'Applies a subtle rounded-SDF edge bend and hairline specular rim without warping inner text.',
        });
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

        const syncGroup = new Adw.PreferencesGroup({
            title: 'Blur my Shell Pairing',
            description: 'Installs calibrated Liquid Glass (Dark) and Liquid Glass (Dark Panel) pipelines and disables nested submenu blur.',
        });
        const syncRow = new Adw.ActionRow({
            title: 'Sync Blur my Shell Pipelines',
            subtitle: isBlurMyShellInstalled()
                ? 'Updates pipelines, sets dynamic blur on dock & panel, and disables popup submenu double-rim.'
                : 'Blur my Shell (blur-my-shell@aunetx) was not detected.',
        });
        const syncButton = new Gtk.Button({
            label: 'Sync Now',
            valign: Gtk.Align.CENTER,
            sensitive: isBlurMyShellInstalled(),
            css_classes: ['suggested-action'],
        });
        syncButton.connect('clicked', () => {
            const result = syncBlurMyShell(settings);
            window.add_toast(new Adw.Toast({ title: result.message }));
        });
        syncRow.add_suffix(syncButton);
        syncRow.set_activatable_widget(syncButton);
        syncGroup.add(syncRow);
        refrPage.add(syncGroup);

        window.add(topBarPage);
        window.add(controlsPage);
        window.add(refrPage);
    }
}
