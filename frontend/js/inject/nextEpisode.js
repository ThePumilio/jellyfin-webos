/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/*
 * Option: start the next episode after a fixed number of seconds instead of
 * waiting for the end of the credits. "Hide" still cancels it, and nothing
 * happens if automatic play is off in the Jellyfin settings.
 *
 * Only during credits that last until the end. An episode without credits, or
 * with a scene after them, plays to its end.
 */
(function () {
    'use strict';

    var SECONDS = (window.AppSettings && window.AppSettings.nextEpisodeSeconds) || 0;
    var CHECK_INTERVAL_MS = 500;
    var JUMP_SECONDS = 5; // a larger step between two checks is a jump
    var AFTER_CREDITS_SECONDS = 20; // a preview or a logo, not a scene
    var TICKS_PER_SECOND = 10000000;

    var dialog = null;
    var dialogObserver = null;
    var playedSeconds = 0; // since the dialog opened or since a jump
    var lastPosition = 0;
    var credits = []; // of the episode that plays

    if (!SECONDS) return;

    function remainingSeconds() {
        return Math.max(0, Math.ceil(SECONDS - playedSeconds));
    }

    function countdownText() {
        return dialog.querySelector('.upNextDialog-countdownText');
    }

    function showRemaining() {
        var countdown = countdownText();
        var text;

        if (!countdown) return;
        text = countdown.textContent.replace(/\d+/, function (shownSeconds) {
            return Math.min(parseInt(shownSeconds, 10), remainingSeconds());
        });
        // Setting the same text would call the observer without end.
        if (text !== countdown.textContent) countdown.textContent = text;
    }

    // The server also has marks that belong to another cut of the episode.
    function isInLastCredits(video) {
        return credits.some(function (segment) {
            var start = segment.StartTicks / TICKS_PER_SECOND;
            var end = segment.EndTicks / TICKS_PER_SECOND;

            return start <= video.currentTime && video.currentTime <= end && end >= video.duration - AFTER_CREDITS_SECONDS;
        });
    }

    function loadCredits(video) {
        var itemId = /\/videos\/([0-9a-f-]{32,36})\//i.exec(video.currentSrc);
        var openDialog = dialog;

        credits = [];
        if (!itemId || !window.ApiClient) return;
        window.ApiClient.getJSON(window.ApiClient.getUrl('MediaSegments/' + itemId[1])).then(function (result) {
            if (dialog !== openDialog) return;
            credits = result.Items.filter(function (segment) { return segment.Type === 'Outro'; });
        }, function (error) {
            console.log('Credits not found: ' + error);
        });
    }

    function unwatchDialog() {
        if (dialogObserver) dialogObserver.disconnect();
        dialogObserver = null;
        dialog = null;
    }

    function watchDialog(visibleDialog, video) {
        unwatchDialog();
        dialog = visibleDialog;
        playedSeconds = 0;
        lastPosition = video.currentTime;
        loadCredits(video);
        dialogObserver = new MutationObserver(function () { if (isInLastCredits(video)) showRemaining(); });
        dialogObserver.observe(dialog, { childList: true, subtree: true });
    }

    function countPlayedTime(video) {
        var step = video.currentTime - lastPosition;
        var isJump = step < 0 || step > JUMP_SECONDS;

        lastPosition = video.currentTime;
        // Someone who jumps wants to watch this part, so count from zero.
        playedSeconds = isJump ? 0 : playedSeconds + step;
    }

    function startNextEpisode() {
        var button = dialog.querySelector('.btnStartNow');

        unwatchDialog();
        if (button) button.click();
    }

    setInterval(function () {
        var video = document.querySelector('video');
        var visibleDialog = document.querySelector('.upNextDialog:not(.hide):not(.upNextDialog-hidden)');

        if (!video || !visibleDialog) {
            unwatchDialog();
            return;
        }
        if (visibleDialog !== dialog) watchDialog(visibleDialog, video);
        if (!isInLastCredits(video)) {
            playedSeconds = 0;
            lastPosition = video.currentTime;
            return;
        }
        countPlayedTime(video);
        if (!countdownText() || video.paused) return;
        showRemaining();
        if (remainingSeconds() === 0) startNextEpisode();
    }, CHECK_INTERVAL_MS);
})();
