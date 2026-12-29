// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { run, createServerAnswers } = require('./helper');

// Loads the script into a page and returns what its server answers.
function loadWithServer(isOptionOn) {
    const server = createServerAnswers();

    server.page = run(['inject/serverAnswers.js', 'inject/plainSubtitles.js'], {
        XMLHttpRequest: server.XMLHttpRequest, AppSettings: { plainSubtitles: isOptionOn },
        fetch: server.fetch, Response: server.Response
    });
    return server;
}

test('styled subtitles are requested as text', () => {
    const subtitle = (Codec, DeliveryMethod, DeliveryUrl) => ({ Type: 'Subtitle', Codec, DeliveryMethod, DeliveryUrl });
    const [video, styled, plainText, burnedIn] = [
        { Type: 'Video', Codec: 'hevc' },
        subtitle('ass', 'External', '/Videos/1/1/Subtitles/3/0/Stream.ass?ApiKey=a'),
        subtitle('subrip', 'External', '/V/Stream.vtt'),
        subtitle('ass', 'Encode', null)
    ];
    const playbackInfo = JSON.stringify({
        PlaySessionId: 'x', MediaSources: [{ MediaStreams: [video, styled, plainText, burnedIn] }]
    });
    const server = loadWithServer(true);

    server.answer = playbackInfo;
    const received = JSON.parse(server.request('https://s/Items/1/PlaybackInfo?UserId=1')).MediaSources[0].MediaStreams;
    assert.deepEqual(received[1], subtitle('vtt', 'External', '/Videos/1/1/Subtitles/3/0/Stream.vtt?ApiKey=a'));
    assert.deepEqual([received[0], received[2], received[3]], [video, plainText, burnedIn]);
    assert.equal(server.request('https://s/Items/1'), playbackInfo);

    server.status = 500;
    assert.equal(server.request('/Items/1/PlaybackInfo'), playbackInfo);
    server.status = 200;
    server.answer = 'broken';
    assert.equal(server.request('/Items/1/PlaybackInfo'), 'broken');

    // Chrome 38: the property is not on the prototype
    class RequestWithOwnText {
        constructor() { this.responseText = playbackInfo; }
        open(method, url) { this.url = url; }
    }
    const nativeOpen = RequestWithOwnText.prototype.open;
    run(['inject/serverAnswers.js', 'inject/plainSubtitles.js'], { XMLHttpRequest: RequestWithOwnText, AppSettings: { plainSubtitles: true } });
    assert.equal(RequestWithOwnText.prototype.open, nativeOpen, 'old browsers are left alone');

    const serverWithOptionOff = loadWithServer(false);
    serverWithOptionOff.answer = playbackInfo;
    assert.equal(serverWithOptionOff.request('/Items/1/PlaybackInfo'), playbackInfo, 'option off');
});

// What a page gets for these ASS lines: [text, start in seconds, end in seconds]
async function loadLines(lines, subtitleIndex = 3) {
    const TICKS_PER_SECOND = 10000000;
    const server = loadWithServer(true);

    server.answer = JSON.stringify({ MediaSources: [{ MediaStreams: [{
        Type: 'Subtitle', Codec: 'ass', DeliveryMethod: 'External', DeliveryUrl: '/Videos/1/1/Subtitles/3/0/Stream.ass?ApiKey=a'
    }] }] });
    server.request('https://s/Items/1/PlaybackInfo');
    server.answer = JSON.stringify({ TrackEvents: lines.map(([Text, start, end]) => ({
        Text, StartPositionTicks: start * TICKS_PER_SECOND, EndPositionTicks: end * TICKS_PER_SECOND
    })) });
    const response = await server.page.fetch(`https://s/Videos/1/1/Subtitles/${subtitleIndex}/0/Stream.js?ApiKey=a`);

    return JSON.parse(await response.text()).TrackEvents
        .map((line) => [line.Text, line.StartPositionTicks / TICKS_PER_SECOND, line.EndPositionTicks / TICKS_PER_SECOND]);
}

// Signs are smaller than spoken text.
const small = (text) => `<span style="display:inline-block;font-size:70%;line-height:1.2">${text}</span>`;

test('drawings and comments do not appear as text', async () => {
    const box = 'm 0 0 l 0 14 l 26 14 l 26 0 l 0 0';
    const lines = [
        [`{\\p1\\c&H000000&\\pos(461.24,210.53)}${box}`, 1, 2],
        [`{\\p1}${box}{\\p0}Sign`, 3, 4],
        ['{\\pos(375.6,200.3)}Chelsea joined\nthe\\hgroup!', 5, 6],
        ['It spins. {ring launcher}', 7, 8]
    ];

    assert.deepEqual(await loadLines(lines), [['Sign', 3, 4], [small('Chelsea joined\nthe group!'), 5, 6], ['It spins.', 7, 8]]);
    assert.deepEqual(await loadLines(lines, 4), lines, 'another subtitle');
});

test('texts at the same time are shown together', async () => {
    const sign = (text) => `{\\pos(1,2)}${text}`;

    assert.deepEqual(await loadLines([[sign('Next time'), 1, 4], ['{\\move(1,2,3,4)}Title', 1, 4]]), [[`${small('Next time')}\n${small('Title')}`, 1, 4]]);
    assert.deepEqual(await loadLines([['later', 8, 9], ['spoken', 2, 4], [sign('sign'), 1, 5]]),
        [[small('sign'), 1, 2], [`${small('sign')}\nspoken`, 2, 4], [small('sign'), 4, 5], ['later', 8, 9]], 'spoken text is below');
    assert.deepEqual(await loadLines([['same', 1, 3], [sign('same'), 1, 3]]), [['same', 1, 3]]);
    assert.deepEqual(await loadLines([['spoken', 1, 3]].concat(['a', 'b', 'c', 'd'].map((text) => [sign(text), 1, 3]))),
        [[`${small('a · b · c · d')}\nspoken`, 1, 3]], 'all labels of a drawing');
    assert.deepEqual(await loadLines([['spoken', 1, 3]].concat(['a', 'b', 'c'].map((text) => [sign(`${text}: longer than one label`), 1, 3]))),
        [[`${small('b: longer than one label')}\n${small('c: longer than one label')}\nspoken`, 1, 3]], 'not too many');
    assert.deepEqual(await loadLines([['one', 1, 3.05], ['two', 3, 5]]), [['one', 1, 3], ['two', 3, 5]], 'no flicker');
});
