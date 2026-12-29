// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { run, settle, createServerAnswers } = require('./helper');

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
    const hideButton = {
        click() { upNext.isOpen = false; },
        insertAdjacentHTML(position, html) {
            upNext.skipButton = { html, addEventListener(type, listener) { this.click = listener; } };
        }
    };
    const dialog = {
        querySelector: (selector) => ({
            '.upNextDialog-countdownText': countdown,
            '.btnStartNow': startButton,
            '.btnHide': hideButton,
            '.btnSkipCredits': upNext.skipButton
        })[selector]
    };

    upNext.server = createServerAnswers();
    run(['inject/serverAnswers.js', 'inject/nextEpisode.js'], {
        XMLHttpRequest: upNext.server.XMLHttpRequest,
        AppSettings: { nextEpisodeSeconds },
        navigator: { language: 'de-DE' },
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

test('the next episode is offered at the start of credits that last until the end', () => {
    const readCreditsEnd = (creditsEnd, nextEpisodeSeconds = 10, Type = 'Outro') => {
        const { server } = loadUpNext(nextEpisodeSeconds);

        server.answer = JSON.stringify({ MediaSources: [{ Id: ITEM_ID, RunTimeTicks: 1440 * TICKS_PER_SECOND }] });
        server.request('https://s/Items/1/PlaybackInfo?UserId=1');
        server.answer = JSON.stringify({ Items: [{ Type, StartTicks: 0, EndTicks: creditsEnd * TICKS_PER_SECOND }] });
        return JSON.parse(server.request(`https://s/MediaSegments/${ITEM_ID}?includeSegmentTypes=Outro`)).Items[0].EndTicks
            / TICKS_PER_SECOND;
    };

    assert.equal(readCreditsEnd(1427), 1440);
    assert.equal(readCreditsEnd(1300), 1300, 'a scene after the credits');
    assert.equal(readCreditsEnd(1500), 1500, 'marks of a longer cut');
    assert.equal(readCreditsEnd(1427, 10, 'Preview'), 1427);
    assert.equal(readCreditsEnd(1427, 0), 1427, 'option off');
});

test('the countdown is right at once if jellyfin-web has asked for the credits', () => {
    const upNext = loadUpNext(10, []);

    upNext.server.answer = JSON.stringify({ Items: [{ Type: 'Outro', StartTicks: 0, EndTicks: 1440 * TICKS_PER_SECOND }] });
    upNext.server.request(`https://s/MediaSegments/${ITEM_ID}?includeSegmentTypes=Outro`);
    upNext.check();
    assert.equal(upNext.countdown.textContent, '10');
});

test('credits with something after them can be skipped', async () => {
    const upNext = loadUpNext(10);

    await upNext.reopen();
    upNext.play(1);
    assert.match(upNext.skipButton.html, /Abspann überspringen/);
    upNext.skipButton.click();
    assert.equal(upNext.video.currentTime, 1425);
    assert.equal(upNext.isOpen, false);
    upNext.play(14);
    assert.equal(upNext.clicks, 0, 'the rest plays to its end');

    const upNextWithoutScene = loadUpNext(10, [{ Type: 'Outro', start: 50, end: 1439 }]);
    await upNextWithoutScene.reopen();
    upNextWithoutScene.play(1);
    assert.equal(upNextWithoutScene.skipButton, undefined);
});
