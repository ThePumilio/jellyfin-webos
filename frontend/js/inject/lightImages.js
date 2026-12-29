/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/*
 * Option: save memory and CPU on small TVs. Must run before jellyfin-web.
 */
(function () {
    'use strict';

    if (!window.AppSettings || !window.AppSettings.lightImages) return;

    function useSmallImages() {
        // jellyfin-web multiplies every image size with this value. 2 means
        // four times the pixels to load, decode and keep.
        Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: function () { return 1; } });
    }

    // Defaults only: a value chosen in the Jellyfin settings stays.
    function turnOffImageEffects() {
        var credentials = JSON.parse(localStorage.getItem('jellyfin_credentials') || '{}');

        (credentials.Servers || []).forEach(function (server) {
            if (!server.UserId) return;

            ['blurhash', 'fastFadein'].forEach(function (setting) {
                var key = server.UserId + '-' + setting;

                if (localStorage.getItem(key) === null) localStorage.setItem(key, 'false');
            });
        });
    }

    // Without these the app still works, only slower.
    function tryTo(improve) {
        try {
            improve();
        } catch (error) {
            console.log('Lighter images: ' + error);
        }
    }

    // Turns off shadows and transitions on cards, see css/webOS.css
    document.documentElement.setAttribute('data-light-images', '');

    tryTo(useSmallImages);
    tryTo(turnOffImageEffects);
})();
