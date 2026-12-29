/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/*
 * Option: volume commands of the phone change the volume of the TV, see
 * js/tvVolume.js. jellyfin-web would only change the media element, which has
 * no effect on the sound.
 */
(function () {
    'use strict';

    // jellyfin-web moves its own slider after a command and needs a moment.
    var SHOW_LEVEL_DELAY_MS = 3500;
    var PERCENT_PER_BLIND_STEP = 5;

    var tvLevel = null;      // null as long as the TV does not report it
    var tvMuted = null;
    var fullLevel = 100;     // shown as 100 percent, highest the phone may set

    if (!window.AppSettings || !window.AppSettings.remoteVolume) return;

    function mediaElement() {
        return document.querySelector('video, audio');
    }

    // jellyfin-web stores the cube of the level that it shows.
    function shownPercent() {
        var media = mediaElement();

        return media ? Math.round(100 * Math.pow(media.volume, 1 / 3)) : 100;
    }

    // jellyfin-web reads the level from the media element and reports it to
    // the server, so the phone shows the level of the TV.
    function showLevel() {
        var media = mediaElement();
        var volume;

        if (tvLevel === null || !media) return;
        volume = Math.pow(Math.min(tvLevel / fullLevel, 1), 3);
        if (Math.abs(media.volume - volume) > 1e-7) media.volume = volume;
        if (media.muted !== tvMuted) media.muted = tvMuted;
    }

    function isMuted() {
        var media = mediaElement();

        if (tvMuted !== null) return tvMuted;
        return media ? media.muted : false;
    }

    function stepsToPercent(percent) {
        if (tvLevel === null) return Math.round((percent - shownPercent()) / PERCENT_PER_BLIND_STEP);
        return Math.round(percent * fullLevel / 100) - tvLevel;
    }

    function changeLevel(steps) {
        var allowed = tvLevel === null ? steps : Math.min(steps, Math.max(0, fullLevel - tvLevel));

        if (allowed) window.top.postMessage({ type: 'Volume.change', data: { steps: allowed } }, '*');
    }

    function setMuted(muted) {
        window.top.postMessage({ type: 'Volume.mute', data: { muted: muted } }, '*');
    }

    function forwardCommand(message) {
        var command = message.Data;

        switch (command.Name) {
            case 'VolumeUp':
                changeLevel(1);
                break;
            case 'VolumeDown':
                changeLevel(-1);
                break;
            case 'SetVolume':
                changeLevel(stepsToPercent(parseInt(command.Arguments && command.Arguments.Volume, 10)));
                break;
            case 'Mute':
                setMuted(true);
                break;
            case 'Unmute':
                setMuted(false);
                break;
            case 'ToggleMute':
                setMuted(!isMuted());
                break;
            default:
                return;
        }
        setTimeout(showLevel, SHOW_LEVEL_DELAY_MS);
    }

    window.addEventListener('message', function (event) {
        var message = event.data;

        if (event.source !== window.top || !message || message.type !== 'Volume.level') return;
        fullLevel = message.data.full || 100;
        tvLevel = message.data.full ? Math.max(0, message.data.level) : null;
        tvMuted = !!message.data.muted;
        showLevel();
    });
    document.addEventListener('playing', showLevel, true);
    window.AppControlSocket.onMessage('GeneralCommand', forwardCommand);
})();
