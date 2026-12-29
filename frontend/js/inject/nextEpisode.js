/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/*
 * Option: start the next episode, or skip only the credits, after a fixed
 * number of seconds instead of waiting for the end of the credits. "Hide" still cancels it, and nothing
 * happens if automatic play is off in the Jellyfin settings.
 *
 * Only during credits that last until the end. An episode without credits, or
 * with a scene after them, plays to its end.
 *
 * jellyfin-web offers the next episode at the start of the credits if they are
 * marked up to the very end, otherwise only 30 seconds before it. The marks
 * often stop some seconds early, so extend them. What follows the credits then
 * has its own button, because jellyfin-web only skips to the next episode.
 */
(function () {
    'use strict';

    var SECONDS = (window.AppSettings && window.AppSettings.nextEpisodeSeconds) || 0;
    var CHECK_INTERVAL_MS = 500;
    var JUMP_SECONDS = 5; // a larger step between two checks is a jump
    var AFTER_CREDITS_SECONDS = 20; // a preview or a logo, not a scene
    var MIN_SCENE_SECONDS = 3;
    var TICKS_PER_SECOND = 10000000;
    var PLAYBACK_INFO_URL = /\/Items\/[^/?]+\/PlaybackInfo(\?|$)/i;
    var SEGMENTS_URL = /\/MediaSegments\/([^/?]+)(\?|$)/i;

    var isGerman = /^de/i.test(navigator.language || '');
    var SKIP_CREDITS = isGerman ? 'Abspann überspringen' : 'Skip credits';
    var SKIPPING_CREDITS = isGerman ? 'Abspann wird übersprungen in ' : 'Skipping credits in ';
    var dialog = null;
    var dialogObserver = null;
    var isFocusMoved = false;
    var playedSeconds = 0; // since the dialog opened or since a jump
    var lastPosition = 0;
    var credits = []; // of the episode that plays
    var runTimeTicks = {}; // by media source
    var receivedCredits = {}; // by media source, of the current playback

    if (!SECONDS) return;

    window.AppServerAnswers.onAnswer(PLAYBACK_INFO_URL, function (playback) {
        runTimeTicks = {};
        receivedCredits = {};
        (playback.MediaSources || []).forEach(function (source) { runTimeTicks[source.Id] = source.RunTimeTicks; });
    });

    window.AppServerAnswers.onAnswer(SEGMENTS_URL, function (result, url) {
        var sourceId = SEGMENTS_URL.exec(url)[1];
        var end = runTimeTicks[sourceId];

        receivedCredits[sourceId] = findCredits(result);
        (result.Items || []).forEach(function (segment) {
            var isAtTheEnd = segment.EndTicks < end && segment.EndTicks >= end - AFTER_CREDITS_SECONDS * TICKS_PER_SECOND;

            if (segment.Type === 'Outro' && isAtTheEnd) segment.EndTicks = end;
        });
    });

    function findCredits(result) {
        return (result.Items || []).filter(function (segment) {
            return segment.Type === 'Outro';
        }).map(function (segment) {
            return { start: segment.StartTicks / TICKS_PER_SECOND, end: segment.EndTicks / TICKS_PER_SECOND };
        });
    }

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
    function findLastCredits(video) {
        return credits.filter(function (segment) {
            return segment.start <= video.currentTime && video.currentTime <= segment.end
                && segment.end >= video.duration - AFTER_CREDITS_SECONDS;
        })[0];
    }

    function hasSceneAfter(segment, video) {
        return segment.end <= video.duration - MIN_SCENE_SECONDS;
    }

    function isInLastScene(video) {
        return credits.some(function (segment) {
            return segment.end >= video.duration - AFTER_CREDITS_SECONDS
                && hasSceneAfter(segment, video) && video.currentTime > segment.end;
        });
    }

    function addSkipCreditsButton(video, creditsEnd) {
        var hideButton = dialog.querySelector('.btnHide');

        if (!hideButton || dialog.querySelector('.btnSkipCredits')) return;
        hideButton.insertAdjacentHTML('beforebegin', '<button type="button" is="emby-button"'
            + ' class="raised raised-mini btnSkipCredits upNextDialog-button">' + SKIP_CREDITS + '</button>');
        dialog.querySelector('.btnSkipCredits').addEventListener('click', function () {
            hideButton.click();
            video.currentTime = creditsEnd;
        });
    }

    // The button that is pressed when the countdown ends
    function automaticButton() {
        var skipButton = window.AppSettings.countdownAction === 'skipCredits' && dialog.querySelector('.btnSkipCredits');

        return skipButton || dialog.querySelector('.btnStartNow');
    }

    // jellyfin-web writes this heading again and again.
    function showSkipHeading() {
        var heading = dialog.querySelector('.upNextDialog-nextVideoText');
        var countdown = countdownText();

        if (!heading || !countdown || heading.textContent.indexOf(SKIPPING_CREDITS) === 0) return;
        heading.innerHTML = SKIPPING_CREDITS + countdown.outerHTML;
    }

    // jellyfin-web puts the focus on its own button shortly after opening.
    function moveFocusOnce(button) {
        if (isFocusMoved || document.activeElement !== dialog.querySelector('.btnStartNow')) return;
        isFocusMoved = true;
        button.focus();
    }

    function showCountdown() {
        if (automaticButton() === dialog.querySelector('.btnSkipCredits')) showSkipHeading();
        showRemaining();
    }

    function loadCredits(video) {
        var itemId = /\/videos\/([0-9a-f-]{32,36})\//i.exec(video.currentSrc);
        var openDialog = dialog;

        credits = (itemId && receivedCredits[itemId[1]]) || [];
        // Ask only if jellyfin-web did not, so that the countdown is right at once.
        if (credits.length || !itemId || !window.ApiClient) return;
        window.ApiClient.getJSON(window.ApiClient.getUrl('MediaSegments/' + itemId[1])).then(function (result) {
            if (dialog !== openDialog) return;
            credits = findCredits(result);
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
        isFocusMoved = false;
        playedSeconds = 0;
        lastPosition = video.currentTime;
        loadCredits(video);
        dialogObserver = new MutationObserver(function () { if (findLastCredits(video)) showCountdown(); });
        dialogObserver.observe(dialog, { childList: true, subtree: true });
    }

    function countPlayedTime(video) {
        var step = video.currentTime - lastPosition;
        var isJump = step < 0 || step > JUMP_SECONDS;

        lastPosition = video.currentTime;
        // Someone who jumps wants to watch this part, so count from zero.
        playedSeconds = isJump ? 0 : playedSeconds + step;
    }

    function pressAutomaticButton() {
        var button = automaticButton();

        unwatchDialog();
        if (button) button.click();
    }

    setInterval(function () {
        var video = document.querySelector('video');
        var visibleDialog = document.querySelector('.upNextDialog:not(.hide):not(.upNextDialog-hidden)');
        var lastCredits;

        if (!video || !visibleDialog) {
            unwatchDialog();
            return;
        }
        if (visibleDialog !== dialog) watchDialog(visibleDialog, video);
        if (isInLastScene(video)) {
            // Do not cover the scene. The next episode starts after it anyway.
            dialog.querySelector('.btnHide').click();
            return;
        }
        lastCredits = findLastCredits(video);
        if (!lastCredits) {
            playedSeconds = 0;
            lastPosition = video.currentTime;
            return;
        }
        if (hasSceneAfter(lastCredits, video)) addSkipCreditsButton(video, lastCredits.end);
        countPlayedTime(video);
        if (!countdownText() || video.paused) return;
        moveFocusOnce(automaticButton());
        showCountdown();
        if (remainingSeconds() === 0) pressAutomaticButton();
    }, CHECK_INTERVAL_MS);
})();
