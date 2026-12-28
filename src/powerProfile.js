import Gio from 'gi://Gio';

const POWER_PROFILE_TARGETS = [
    {
        busName: 'org.freedesktop.UPower.PowerProfiles',
        objectPath: '/org/freedesktop/UPower/PowerProfiles',
        interfaceName: 'org.freedesktop.UPower.PowerProfiles',
    },
    {
        busName: 'net.hadess.PowerProfiles',
        objectPath: '/net/hadess/PowerProfiles',
        interfaceName: 'net.hadess.PowerProfiles',
    },
];

const MANUAL_TIERS = new Set(['quality', 'balanced', 'eco']);

/**
 * Maps a GNOME / UPower PowerProfiles string to a Refract my Shell tier.
 */
export function mapPowerProfileToTier(powerProfile) {
    switch (powerProfile) {
    case 'performance':
        return 'quality';
    case 'power-saver':
        return 'eco';
    case 'balanced':
    default:
        return 'balanced';
    }
}

/**
 * Resolves the effective rendering tier from the user's configured mode
 * ('auto' | 'quality' | 'balanced' | 'eco') and active GNOME power profile.
 */
export function resolveEffectiveTier(configuredProfile, activePowerProfile) {
    if (configuredProfile === 'auto')
        return mapPowerProfileToTier(activePowerProfile);
    if (MANUAL_TIERS.has(configuredProfile))
        return configuredProfile;
    return 'balanced';
}

/**
 * Watches GNOME's 3-state Power Profile ('performance' | 'balanced' | 'power-saver')
 * via UPower PowerProfiles D-Bus (with legacy net.hadess and PowerProfileMonitor fallbacks).
 */
export class PowerProfileWatcher {
    constructor(onChange) {
        this._onChange = typeof onChange === 'function' ? onChange : () => {};
        this._activeProfile = 'balanced';
        this._destroyed = false;
        this._proxy = null;
        this._proxySignalId = 0;
        this._monitor = null;
        this._monitorSignalId = 0;
        this._connectProxy(0);
    }

    get activeProfile() {
        return this._activeProfile;
    }

    _notifyIfChanged(nextProfile) {
        if (!nextProfile || this._destroyed || nextProfile === this._activeProfile)
            return;
        this._activeProfile = nextProfile;
        this._onChange(this._activeProfile);
    }

    _connectProxy(index) {
        if (this._destroyed)
            return;
        if (index >= POWER_PROFILE_TARGETS.length) {
            this._connectMonitorFallback();
            return;
        }

        const target = POWER_PROFILE_TARGETS[index];
        Gio.DBusProxy.new_for_bus(
            Gio.BusType.SYSTEM,
            Gio.DBusProxyFlags.GET_INVALIDATED_PROPERTIES,
            null,
            target.busName,
            target.objectPath,
            target.interfaceName,
            null,
            (_source, res) => {
                if (this._destroyed)
                    return;
                try {
                    const proxy = Gio.DBusProxy.new_for_bus_finish(res);
                    if (!proxy || !proxy.get_name_owner()) {
                        this._connectProxy(index + 1);
                        return;
                    }
                    this._proxy = proxy;
                    this._proxySignalId = proxy.connect('g-properties-changed', (_p, changed) => {
                        const val = changed?.lookup_value?.('ActiveProfile', null);
                        if (val)
                            this._notifyIfChanged(val.unpack());
                    });
                    const initial = proxy.get_cached_property('ActiveProfile');
                    if (initial)
                        this._notifyIfChanged(initial.unpack());
                } catch (_e) {
                    this._connectProxy(index + 1);
                }
            }
        );
    }

    _connectMonitorFallback() {
        if (this._destroyed)
            return;
        try {
            this._monitor = Gio.PowerProfileMonitor.dup_default();
            const readMonitor = () =>
                this._monitor?.power_saver_enabled ? 'power-saver' : 'balanced';
            this._monitorSignalId = this._monitor.connect('notify::power-saver-enabled', () => {
                this._notifyIfChanged(readMonitor());
            });
            this._notifyIfChanged(readMonitor());
        } catch (_e) {
            this._monitor = null;
        }
    }

    destroy() {
        this._destroyed = true;
        if (this._proxy && this._proxySignalId) {
            try {
                this._proxy.disconnect(this._proxySignalId);
            } catch (_e) {
                // Already disconnected
            }
        }
        this._proxySignalId = 0;
        this._proxy = null;

        if (this._monitor && this._monitorSignalId) {
            try {
                this._monitor.disconnect(this._monitorSignalId);
            } catch (_e) {
                // Already disconnected
            }
        }
        this._monitorSignalId = 0;
        this._monitor = null;
    }
}
