/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/*
 * Volume commands of a remote control session (phone). The TV ignores the
 * volume of a media element, so js/inject/remoteVolume.js forwards them here.
 *
 * TV speaker and headphones have a real level that can be set directly. Behind
 * ARC or optical the TV only counts key presses. If the highest level of the
 * sound bar is set in the options, that count is used as the level. Otherwise
 * there are only single steps, never more than MAX_BLIND_STEPS at once.
 */
var tvVolume = (function () {
    'use strict';

    var AUDIO_SERVICE = 'luna://com.webos.audio';
    var KEY_INTERVAL_MS = 320;    // the TV drops key presses that come faster than about 300 ms
    var INTERVALS_TO_SETTLE = 10; // until the reported count is reliable
    var MAX_BLIND_STEPS = 5;
    var MAX_CORRECTION = 5;
    var MAX_CORRECTION_ROUNDS = 2;

    var settings = null;
    var subscription = null;
    var sendToPage = null;
    var output = null;           // { level, muted, full, isDirect }, full is null if the level is unknown
    var wantedLevel = null;
    var blindSteps = 0;          // still to do without a known level
    var keyTimer = null;
    var isCountReported = true;  // false if key presses do not change the reported count

    function callAudio(method, parameters, onFailure) {
        webOS.service.request(AUDIO_SERVICE, {
            method: method,
            parameters: parameters,
            onFailure: function (error) {
                console.log('Volume: ' + method + ' failed: ' + JSON.stringify(error));
                if (onFailure) onFailure();
            }
        });
    }

    function publish() {
        if (!output || !sendToPage) return;
        sendToPage({
            level: wantedLevel === null ? output.level : wantedLevel,
            muted: output.muted,
            full: isCountReported ? output.full : null
        });
    }

    function stopKeys() {
        clearInterval(keyTimer);
        keyTimer = null;
        wantedLevel = null;
        blindSteps = 0;
    }

    function readOutput(answer) {
        var status = answer.volumeStatus || answer; // newer versions wrap the values
        var name = String(status.scenario || status.soundOutput || answer.scenario || '');
        var isDirect = /tv_speaker|headphone/.test(name) && !/ext|arc|optical/.test(name);
        var isArc = !isDirect && /arc/.test(name);

        return {
            level: status.volume,
            muted: !!(status.muted === undefined ? status.muteStatus : status.muted),
            full: isDirect ? 100 : (isArc && settings.arcFull) || null,
            isDirect: isDirect,
            isAboveMaximum: isArc && settings.arcMax > 0 && status.volume > settings.arcMax
        };
    }

    function onVolume(answer) {
        var reported = readOutput(answer);

        if (typeof reported.level !== 'number') return;
        if (reported.isAboveMaximum) {
            // The TV counts on when the sound bar is already at its maximum.
            // Over ARC setVolume only corrects this count.
            callAudio('setVolume', { volume: settings.arcMax });
            return;
        }
        if (output && output.level !== reported.level) isCountReported = true;
        output = reported;
        publish();
    }

    function pressKey(isLouder) {
        callAudio(isLouder ? 'volumeUp' : 'volumeDown', {}, stopKeys);
    }

    function changeBlindly(steps) {
        blindSteps = Math.max(-MAX_BLIND_STEPS, Math.min(blindSteps + steps, MAX_BLIND_STEPS));
        if (keyTimer) return;

        keyTimer = setInterval(function () {
            if (!blindSteps) {
                stopKeys();
                return;
            }
            pressKey(blindSteps > 0);
            blindSteps += blindSteps > 0 ? -1 : 1;
        }, KEY_INTERVAL_MS);
    }

    // Press keys until the wanted level is reached, then compare with the
    // reported count, because the TV may have dropped some of them.
    function pressUntilWanted() {
        var startLevel = output.level;
        var expectedLevel = startLevel;
        var settledIntervals = 0;
        var rounds = 0;

        function pressNext() {
            var isLouder = wantedLevel > expectedLevel;

            expectedLevel += isLouder ? 1 : -1;
            settledIntervals = 0;
            pressKey(isLouder);
        }

        function correctOrFinish() {
            var missing = wantedLevel - output.level;
            var isUnmoved = missing !== 0 && output.level === startLevel;

            if (isUnmoved) isCountReported = false; // do not go louder blindly
            if (!missing || isUnmoved || Math.abs(missing) > MAX_CORRECTION || rounds === MAX_CORRECTION_ROUNDS) {
                stopKeys();
                publish();
                return;
            }
            rounds++;
            settledIntervals = 0;
            expectedLevel = output.level;
        }

        keyTimer = setInterval(function () {
            if (expectedLevel !== wantedLevel) {
                pressNext();
                return;
            }
            settledIntervals++;
            if (settledIntervals >= INTERVALS_TO_SETTLE) correctOrFinish();
        }, KEY_INTERVAL_MS);
    }

    function setDirectly(level) {
        output.level = level;
        callAudio('setVolume', { volume: level });
        publish();
    }

    function changeKnownLevel(steps) {
        var isMoving = wantedLevel !== null;
        var highest = Math.max(output.full, output.level);
        var target = Math.max(0, Math.min((isMoving ? wantedLevel : output.level) + steps, highest));

        if (output.isDirect) {
            setDirectly(target);
            return;
        }
        wantedLevel = target;
        publish();
        if (!isMoving) pressUntilWanted();
    }

    function change(steps) {
        var wholeSteps = parseInt(steps, 10) || 0;

        if (!wholeSteps || !settings || !settings.remoteVolume) return;
        if (output && output.full && isCountReported) {
            // Blind steps may still run when the level becomes known.
            if (keyTimer && wantedLevel === null) stopKeys();
            changeKnownLevel(wholeSteps);
        } else {
            changeBlindly(wholeSteps);
        }
    }

    function mute(muted) {
        if (!settings || !settings.remoteVolume) return;
        stopKeys();
        callAudio('setMuted', { muted: !!muted });
    }

    function start(resolvedSettings, sender) {
        stopKeys();
        if (subscription) subscription.cancel();
        settings = resolvedSettings;
        sendToPage = sender;
        subscription = null;
        output = null;
        isCountReported = true;
        if (!settings.remoteVolume) return;

        subscription = webOS.service.request(AUDIO_SERVICE, {
            method: 'getVolume',
            parameters: { subscribe: true },
            subscribe: true,
            onSuccess: onVolume,
            onFailure: function (error) {
                console.log('Volume not readable: ' + JSON.stringify(error));
            }
        });
    }

    return { start: start, change: change, mute: mute, publish: publish };
})();
