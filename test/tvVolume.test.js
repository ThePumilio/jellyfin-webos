// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { run, range } = require('./helper');

const HIGHEST_SOUND_BAR_LEVEL = 32;

// The audio service of a TV with its sound output. `lostKeyPresses` are the
// numbers of the presses that do not reach the sound bar.
function createAudioService(options) {
    const lostKeyPresses = options.lostKeyPresses || [];
    const scenario = options.scenario || 'mastervolume_ext_speaker_arc';
    const audio = {
        soundBarLevel: options.startLevel, reportedCount: options.startLevel, highestLevel: options.startLevel,
        shortestKeyGap: Infinity, keyPresses: 0, directSets: 0, now: 0
    };
    let sendVolume;
    let lastPressAt = -Infinity;
    let hasUnreadPresses = false;
    const report = () => sendVolume({ volume: audio.reportedCount, scenario, muted: false });

    function setLevel(level) {
        audio.directSets++;
        audio.reportedCount = level;
        if (options.isSetDirectly) audio.soundBarLevel = level;
        report();
    }

    function pressKey(step) {
        audio.keyPresses++;
        audio.shortestKeyGap = Math.min(audio.shortestKeyGap, audio.now - lastPressAt);
        lastPressAt = audio.now;
        if (!options.isCountFrozen) audio.reportedCount += step;
        if (!lostKeyPresses.includes(audio.keyPresses)) {
            audio.soundBarLevel = Math.max(0, Math.min(HIGHEST_SOUND_BAR_LEVEL, audio.soundBarLevel + step));
        }
        audio.highestLevel = Math.max(audio.highestLevel, audio.soundBarLevel);
        hasUnreadPresses = true;
        report();
    }

    audio.request = (service, request) => {
        if (request.method === 'getVolume') {
            sendVolume = request.onSuccess;
            report();
        } else if (request.method === 'setVolume') {
            setLevel(request.parameters.volume);
        } else {
            pressKey(request.method === 'volumeUp' ? 1 : -1);
        }
        return { cancel() {} };
    };
    // The TV reads the real level back 2.2 seconds after the last key press.
    audio.readBack = () => {
        if (!hasUnreadPresses || audio.now - lastPressAt <= 2200) return;
        hasUnreadPresses = false;
        if (audio.reportedCount === audio.soundBarLevel) return;
        audio.reportedCount = audio.soundBarLevel;
        report();
    };
    return audio;
}

// Changes the volume and lets 40 seconds pass.
function simulate(options) {
    const settings = Object.assign({ remoteVolume: true, arcMax: 32, arcFull: 24 }, options.settings);
    const laterChanges = [...(options.laterChanges || [])];
    const audio = createAudioService(options);
    const messages = [];
    let timer = null;
    const page = run(['tvVolume.js'], {
        setInterval: (callback, milliseconds) => {
            timer = { callback, milliseconds, dueAt: audio.now + milliseconds };
            return 1;
        },
        clearInterval: () => { timer = null; },
        webOS: { service: { request: audio.request } }
    });

    page.tvVolume.start(settings, (message) => messages.push(message));
    options.changes.forEach((steps) => page.tvVolume.change(steps));
    for (; audio.now < 40000; audio.now += 20) {
        if (audio.now && audio.now % 12000 === 0 && laterChanges.length) page.tvVolume.change(laterChanges.shift());
        if (options.isReadBack !== false) audio.readBack();
        if (timer && audio.now >= timer.dueAt) {
            timer.dueAt += timer.milliseconds;
            timer.callback();
        }
    }
    assert.equal(timer, null, 'timer still running');
    return Object.assign(audio, { lastMessage: messages[messages.length - 1] });
}

test('sound bar with known levels reaches the wanted level', () => {
    const allArrive = simulate({ startLevel: 8, changes: [6] });
    assert.equal(allArrive.soundBarLevel, 14);
    assert.equal(allArrive.lastMessage.level, 14);
    assert.ok(allArrive.shortestKeyGap >= 300, 'key presses too fast');

    const someLost = simulate({ startLevel: 8, changes: [6], lostKeyPresses: [2, 4, 5] });
    assert.equal(someLost.soundBarLevel, 14);
    assert.ok(someLost.highestLevel <= 14);

    assert.equal(simulate({ startLevel: 14, changes: [-10], lostKeyPresses: [1, 2, 3, 7] }).soundBarLevel, 4);
    assert.equal(simulate({ startLevel: 10, changes: [1, 2, 3, -2], lostKeyPresses: [2] }).soundBarLevel, 14);
});

test('never louder than 100 percent', () => {
    assert.equal(simulate({ startLevel: 20, changes: [15] }).soundBarLevel, 24);
    assert.equal(simulate({ startLevel: 28, changes: [-3] }).soundBarLevel, 25);
});

test('does not go louder blindly when nothing is reported', () => {
    const fourLost = simulate({ startLevel: 8, changes: [4], lostKeyPresses: [1, 2, 3, 4], isReadBack: false });
    assert.ok(fourLost.highestLevel <= 12);

    const allLost = simulate({ startLevel: 8, changes: [4], lostKeyPresses: range(1, 100) });
    assert.equal(allLost.soundBarLevel, 8);
    assert.equal(allLost.reportedCount, 8);
});

test('a count that never moves does not add up to full volume', () => {
    const audio = simulate({
        startLevel: 0, changes: [12], isCountFrozen: true, isReadBack: false, laterChanges: [12, 12]
    });
    assert.equal(audio.lastMessage.full, null);
    assert.ok(audio.keyPresses <= 12 + 5 + 5, String(audio.keyPresses));
});

test('unknown sound bar: single steps, at most five', () => {
    const settings = { arcMax: 0, arcFull: 0 };
    const fewSteps = simulate({ startLevel: 8, changes: [3], settings });
    assert.equal(fewSteps.soundBarLevel, 11);
    assert.equal(fewSteps.directSets, 0);
    assert.equal(fewSteps.lastMessage.full, null);

    assert.equal(simulate({ startLevel: 8, changes: [20], settings }).soundBarLevel, 13);
    assert.equal(simulate({ startLevel: 8, changes: [4, 4, 4], settings }).soundBarLevel, 13);
});

test('TV speaker is set directly', () => {
    const tvSpeaker = { scenario: 'mastervolume_tv_speaker', isSetDirectly: true, changes: [25] };
    const audio = simulate({ startLevel: 10, ...tvSpeaker });
    assert.equal(audio.soundBarLevel, 35);
    assert.equal(audio.keyPresses, 0);
    assert.equal(audio.lastMessage.full, 100);
    assert.equal(simulate({ startLevel: 90, ...tvSpeaker }).soundBarLevel, 100);
});

test('option off: nothing is changed', () => {
    const page = run(['tvVolume.js'], {
        clearInterval() {},
        webOS: { service: { request() { assert.fail('TV was asked'); } } }
    });
    page.tvVolume.start({ remoteVolume: false }, () => assert.fail('sent'));
    page.tvVolume.change(3);
    page.tvVolume.mute(true);
});
