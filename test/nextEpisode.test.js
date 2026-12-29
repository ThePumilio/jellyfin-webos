// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { run, settle } = require('./helper');

const COUNTDOWN_OF_JELLYFIN = '40';

const ITEM_ID = 'a'.repeat(32);
const TICKS_PER_SECOND = 10000000;
const CREDITS_TO_THE_END = [{ Type: 'Outro', start: 50, end: 1425 }];

// The "up next" dialog of jellyfin-web over a playing video
function loadUpNext(nextEpisodeSeconds, segments = CREDITS_TO_THE_END) {
    const intervalCallbacks = [];
    const video = { currentTime: 100, duration: 1440, paused: false, currentSrc: `https://s/Videos/${ITEM_ID}/stream.mkv` };
    const countdown = { textContent: COUNTDOWN_OF_JELLYFIN };
    const upNext = { clicks: 0, isOpen: true, video, countdown, intervalCallbacks };
    const startButton = { click() { upNext.clicks++; upNext.isOpen = false; } };
    const dialog = { querySelector: (selector) => /countdown/.test(selector) ? countdown : startButton };

    run(['inject/nextEpisode.js'], {
        AppSettings: { nextEpisodeSeconds },
        setInterval: (callback) => intervalCallbacks.push(callback),
        document: { querySelector: (selector) => selector === 'video' ? video : upNext.isOpen ? dialog : null },
        ApiClient: {
            getUrl: (path) => path,
            getJSON: async (url) => ({
                Items: url !== 'MediaSegments/' + ITEM_ID ? [] : segments.map(({ Type, start, end }) => ({
                    Type, StartTicks: start * TICKS_PER_SECOND, EndTicks: end * TICKS_PER_SECOND
                }))
            })
        },
        MutationObserver: class { observe() {} disconnect() {} }
    });
    upNext.check = () => intervalCallbacks.forEach((callback) => callback());
    // The script looks every half second.
    upNext.play = (seconds) => {
        for (let i = 0; i < seconds * 2; i++) {
            video.currentTime += 0.5;
            upNext.check();
        }
    };
    upNext.reopen = async () => {
        upNext.isOpen = false;
        upNext.check();
        upNext.isOpen = true;
        upNext.clicks = 0;
        countdown.textContent = COUNTDOWN_OF_JELLYFIN;
        upNext.check();
        await settle();
    };
    return upNext;
}

test('next episode starts after the chosen time', async () => {
    const upNext = loadUpNext(10);

    await upNext.reopen();
    upNext.play(9);
    assert.equal(upNext.clicks, 0);
    assert.equal(upNext.countdown.textContent, '1');
    upNext.play(1);
    assert.equal(upNext.clicks, 1);

    for (const jumpSeconds of [10, -30]) {
        await upNext.reopen();
        upNext.play(5);
        upNext.video.currentTime += jumpSeconds;
        upNext.check();
        upNext.play(9);
        assert.equal(upNext.clicks, 0, 'counts again after a jump');
        upNext.play(1);
        assert.equal(upNext.clicks, 1);
    }

    await upNext.reopen();
    upNext.play(5);
    upNext.video.paused = true;
    for (let i = 0; i < 60; i++) upNext.check();
    assert.equal(upNext.clicks, 0, 'pause does not count');
    upNext.video.paused = false;
    upNext.play(5);
    assert.equal(upNext.clicks, 1);

    assert.equal(loadUpNext(0).intervalCallbacks.length, 0, 'option off');
});

test('an episode without credits at its end plays completely', async () => {
    const segmentsByCase = {
        'no marks': [],
        'only an intro': [{ Type: 'Intro', start: 50, end: 1425 }],
        'marks of a longer cut': [{ Type: 'Outro', start: 1500, end: 1570 }],
        'a scene after the credits': [{ Type: 'Outro', start: 50, end: 1300 }]
    };

    for (const [name, segments] of Object.entries(segmentsByCase)) {
        const upNext = loadUpNext(10, segments);

        await upNext.reopen();
        upNext.play(30);
        assert.equal(upNext.clicks, 0, name);
        assert.equal(upNext.countdown.textContent, COUNTDOWN_OF_JELLYFIN, name);
    }
});
