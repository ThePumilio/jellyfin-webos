/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/*
 * Options of this app, with automatic detection for TVs that are short of
 * memory. Used by the start page; jellyfin-web gets the resolved values as
 * window.AppSettings.
 */
var appSettings = (function () {
    'use strict';

    var STORAGE_KEY = 'app_settings';
    var LOW_MEMORY_GB = 2;

    var DEFAULTS = {
        lightImages: 'auto',
        plainSubtitles: 'auto',
        nextEpisodeSeconds: 0, // 0: as jellyfin-web does it
        countdownAction: 'nextEpisode', // or 'skipCredits'
        resumePlaylists: 'off',
        remoteVolume: 'on',
        arcMax: 0,             // 0: unknown
        arcFull: 0
    };

    // "1.5G" -> 1.5, "512M" -> 0.5, null if the TV does not say
    function memoryGb(tv) {
        var match = /^\s*(\d+(?:\.\d+)?)\s*([MG])/i.exec((tv && tv.ddrSize) || '');
        var amount;

        if (!match) return null;
        amount = parseFloat(match[1]);
        return match[2].toUpperCase() === 'M' ? amount / 1024 : amount;
    }

    function isLowMemory(tv) {
        var memory = memoryGb(tv);

        // Browsers without WebAssembly (before Chrome 57) are on old, small TVs.
        return memory === null ? typeof WebAssembly === 'undefined' : memory < LOW_MEMORY_GB;
    }

    function load() {
        var stored = storage.get(STORAGE_KEY) || {};
        var choices = {};

        Object.keys(DEFAULTS).forEach(function (name) {
            choices[name] = typeof stored[name] === typeof DEFAULTS[name] ? stored[name] : DEFAULTS[name];
        });
        return choices;
    }

    function save(choices) {
        storage.set(STORAGE_KEY, choices);
    }

    // Final values, "auto" replaced by what fits this TV
    function resolve(tv) {
        var choices = load();
        var isSmallTv = isLowMemory(tv);

        function isOn(choice) {
            return choice === 'auto' ? isSmallTv : choice === 'on';
        }

        return {
            lightImages: isOn(choices.lightImages),
            plainSubtitles: isOn(choices.plainSubtitles),
            nextEpisodeSeconds: choices.nextEpisodeSeconds,
            countdownAction: choices.countdownAction,
            resumePlaylists: isOn(choices.resumePlaylists),
            remoteVolume: isOn(choices.remoteVolume),
            arcMax: choices.arcMax,
            arcFull: choices.arcMax ? Math.min(choices.arcFull || choices.arcMax, choices.arcMax) : 0
        };
    }

    return { load: load, save: save, resolve: resolve, isLowMemory: isLowMemory };
})();
