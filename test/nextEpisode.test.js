// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helper');

const COUNTDOWN_OF_JELLYFIN = '40';

// The "up next" dialog of jellyfin-web over a playing video
function loadUpNext(nextEpisodeSeconds) {
    const intervalCallbacks = [];
    const video = { currentTime: 100, paused: false };
    const countdown = { textContent: COUNTDOWN_OF_JELLYFIN };
    const upNext = { clicks: 0, isOpen: true, video, countdown, intervalCallbacks };
    const startButton = { click() { upNext.clicks++; upNext.isOpen = false; } };
    const dialog = { querySelector: (selector) => /countdown/.test(selector) ? countdown : startButton };

    run(['inject/nextEpisode.js'], {
        AppSettings: { nextEpisodeSeconds },
        setInterval: (callback) => intervalCallbacks.push(callback),
        document: { querySelector: (selector) => selector === 'video' ? video : upNext.isOpen ? dialog : null },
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
    upNext.reopen = () => {
        upNext.isOpen = false;
        upNext.check();
        upNext.isOpen = true;
        upNext.clicks = 0;
        countdown.textContent = COUNTDOWN_OF_JELLYFIN;
        upNext.check();
    };
    return upNext;
}

test('next episode starts after the chosen time', () => {
    const upNext = loadUpNext(10);

    upNext.reopen();
    upNext.play(9);
    assert.equal(upNext.clicks, 0);
    assert.equal(upNext.countdown.textContent, '1');
    upNext.play(1);
    assert.equal(upNext.clicks, 1);

    [10, -30].forEach((jumpSeconds) => {
        upNext.reopen();
        upNext.play(5);
        upNext.video.currentTime += jumpSeconds;
        upNext.check();
        upNext.play(9);
        assert.equal(upNext.clicks, 0, 'counts again after a jump');
        upNext.play(1);
        assert.equal(upNext.clicks, 1);
    });

    upNext.reopen();
    upNext.play(5);
    upNext.video.paused = true;
    for (let i = 0; i < 60; i++) upNext.check();
    assert.equal(upNext.clicks, 0, 'pause does not count');
    upNext.video.paused = false;
    upNext.play(5);
    assert.equal(upNext.clicks, 1);

    assert.equal(loadUpNext(0).intervalCallbacks.length, 0, 'option off');
});
