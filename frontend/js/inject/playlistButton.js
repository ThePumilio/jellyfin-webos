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

    // The page shows a playlist if its list has rows of one.
    function findShownPlaylist() {
        var idInAddress = /[?&]id=([\w-]+)/.exec(window.location.hash);
        var playlistId = idInAddress && idInAddress[1];

        return playlistId && document.querySelector('[data-playlistid="' + playlistId + '"]') ? playlistId : null;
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
        var playlistId = button && !isLeftToWeb && findShownPlaylist();

        if (!playlistId) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (isStarting) return;
        isStarting = true;
        window.AppPlayQueue.startPlaylist(playlistId).then(function () {
            isStarting = false;
        }, function (error) {
            isStarting = false;
            console.log('Playlist left to jellyfin-web: ' + error);
            leaveToWeb(button);
        });
    }, true);
})();
