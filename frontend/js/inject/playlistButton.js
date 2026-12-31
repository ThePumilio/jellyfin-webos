/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/*
 * The play button of a playlist on the TV.
 *
 * jellyfin-web loads at most 300 items for it and always starts with the first
 * one. Start the playlist like one sent from a phone instead, see playQueue.js.
 */
(function () {
    'use strict';

    var isStarting = false;
    var isLeftToWeb = false;

    function findShownItemId() {
        var idInAddress = /[?&]id=([\w-]+)/.exec(window.location.hash);

        return idInAddress && idInAddress[1];
    }

    // Asks the server, because the button is there long before the list of a long playlist.
    function startIfPlaylist(itemId) {
        var client = window.ApiClient;

        return client.getItem(client.getCurrentUserId(), itemId).then(function (item) {
            if (item.Type !== 'Playlist') throw new Error('no playlist');
            return window.AppPlayQueue.startPlaylist(itemId);
        });
    }

    function leaveToWeb(button) {
        isLeftToWeb = true;
        try {
            button.click();
        } finally {
            isLeftToWeb = false;
        }
    }

    document.addEventListener('click', function (event) {
        var button = event.target.closest('.btnPlay');
        var itemId = button && !isLeftToWeb && window.ApiClient && findShownItemId();

        if (!itemId) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (isStarting) return;
        isStarting = true;
        startIfPlaylist(itemId).then(function () {
            isStarting = false;
        }, function (error) {
            isStarting = false;
            console.log('Play button left to jellyfin-web: ' + error);
            leaveToWeb(button);
        });
    }, true);
})();
