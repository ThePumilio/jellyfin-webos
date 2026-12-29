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

test('drawings and comments do not appear as text', async () => {
    const box = 'm 0 0 l 0 14 l 26 14 l 26 0 l 0 0';
    const lines = [
        `{\\p1\\c&H000000&\\pos(461.24,210.53)}${box}`,
        `{\\p1}${box}{\\p0}Sign`,
        '{\\pos(375.6,200.3)}Chelsea joined\nthe group!',
        'It spins. {ring launcher}'
    ];
    const answer = JSON.stringify({ TrackEvents: lines.map((Text) => ({ Text, StartPositionTicks: 1 })) });
    const server = loadWithServer(true);
    const load = async (url) => JSON.parse(await (await server.page.fetch(url)).text()).TrackEvents.map(({ Text }) => Text);

    server.answer = JSON.stringify({ MediaSources: [{ MediaStreams: [{
        Type: 'Subtitle', Codec: 'ass', DeliveryMethod: 'External', DeliveryUrl: '/Videos/1/1/Subtitles/3/0/Stream.ass?ApiKey=a'
    }] }] });
    server.request('https://s/Items/1/PlaybackInfo');
    server.answer = answer;
    assert.deepEqual(await load('https://s/Videos/1/1/Subtitles/3/0/Stream.js?ApiKey=a'),
        ['Sign', 'Chelsea joined\nthe group!', 'It spins. ']);
    assert.deepEqual(await load('https://s/Videos/1/1/Subtitles/4/0/Stream.js?ApiKey=a'), lines, 'another subtitle');
});
