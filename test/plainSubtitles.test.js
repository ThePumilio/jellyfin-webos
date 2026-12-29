// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { run, range, createServerAnswers } = require('./helper');

const SCRIPTS = ['inject/serverAnswers.js', 'inject/signLooks.js', 'inject/signPlaces.js', 'inject/plainSubtitles.js'];

// Loads the scripts into a page and returns what its server answers.
function loadWithServer(isOptionOn, globals) {
    const server = createServerAnswers();

    server.page = run(SCRIPTS, Object.assign({
        XMLHttpRequest: server.XMLHttpRequest, AppSettings: { plainSubtitles: isOptionOn },
        fetch: server.fetch, Response: server.Response,
        // At once, but after every answer that is there already: no test waits.
        setTimeout: (callback, milliseconds, reason) => setImmediate(callback, reason)
    }, globals));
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
    run(SCRIPTS, { XMLHttpRequest: RequestWithOwnText, AppSettings: { plainSubtitles: true } });
    assert.equal(RequestWithOwnText.prototype.open, nativeOpen, 'old browsers are left alone');

    const serverWithOptionOff = loadWithServer(false);
    serverWithOptionOff.answer = playbackInfo;
    assert.equal(serverWithOptionOff.request('/Items/1/PlaybackInfo'), playbackInfo, 'option off');
});

const playbackWithStyledSubtitle = (aspectRatio) => JSON.stringify({ MediaSources: [{ MediaStreams: [
    { Type: 'Video', AspectRatio: aspectRatio },
    { Type: 'Subtitle', Codec: 'ass', DeliveryMethod: 'External', DeliveryUrl: '/Videos/1/1/Subtitles/3/0/Stream.ass?ApiKey=a' }
] }] });
const PLAYBACK_WITH_STYLED_SUBTITLE = playbackWithStyledSubtitle('16:9');

// What a page gets for these ASS lines: [text, start in seconds, end in seconds]
async function loadLines(lines, options) {
    const { subtitleIndex, aspectRatio, styledFile, styledStatus, styledAnswer, requests } = Object.assign(
        { subtitleIndex: 3, aspectRatio: '16:9', styledFile: '', styledStatus: 200, requests: [] }, options);
    const TICKS_PER_SECOND = 10000000;
    const answerStyledFile = styledAnswer || (async () => ({ status: styledStatus, text: async () => styledFile }));
    let server = null;
    const fetch = (url) => {
        if (!/Stream\.ass/.test(url)) return server.fetch(url);
        requests.push(url);
        return answerStyledFile();
    };

    server = loadWithServer(true, { fetch });
    server.answer = playbackWithStyledSubtitle(aspectRatio);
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
    assert.deepEqual(await loadLines(lines, { subtitleIndex: 4 }), lines, 'another subtitle');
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

// A screen is 100 wide and 100 high. The style of a sign without \an is in the original file.
const HEADER = 'PlayResX: 640\nPlayResY: 360\n';
const STYLED_HEAD = `[Script Info]
${HEADER}
[V4+ Styles]
Format: Name, Fontsize, Alignment
Style: Default,20,2
Style: Top,20,8

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
const dialogue = (style, text) => `Dialogue: 0,0:00:01.00,0:00:02.00,${style},,0,0,0,,${text}\n`;

// The signs of the first moment: where each of them is, and what follows them
async function loadSigns(texts, options) {
    const [[markup]] = await loadLines(texts.map((text) => [text, 1, 3]), Object.assign({ styledFile: STYLED_HEAD }, options));
    const pattern = /<span style="position:fixed;left:([\d.]+)vw;top:([\d.]+)vh;[^"]*">([^<]*)<\/span>/g;

    return {
        signs: [...markup.matchAll(pattern)].map(([, left, top, text]) => ({ text, left: Number(left), top: Number(top) })),
        rest: markup.replace(pattern, '')
    };
}

test('a sign is at its place in the picture', async () => {
    const center = '{\\pos(320,180)\\an5}Sign';

    assert.deepEqual(await loadSigns([center]), { signs: [{ text: 'Sign', left: 50, top: 47.6 }], rest: '' });
    assert.deepEqual((await loadSigns(['{\\pos(0,180)\\an4}Sign'], { aspectRatio: '4:3' })).signs,
        [{ text: 'Sign', left: 15.2, top: 47.6 }], 'beside the black bars');
    assert.deepEqual((await loadSigns(['{\\pos(320,0)\\an8}Sign'], { aspectRatio: '2.40:1' })).signs,
        [{ text: 'Sign', left: 50, top: 13 }], 'below the black bar');
    assert.deepEqual((await loadSigns(['{\\an5\\move(0,0,320,180)}Sign'])).signs,
        [{ text: 'Sign', left: 50, top: 47.6 }], 'where the movement ends');
    assert.deepEqual((await loadSigns(['{\\pos(640,360)\\an5}Sign'])).signs,
        [{ text: 'Sign', left: 94.3, top: 92.2 }], 'the whole sign is on the screen');
});

test('a sign without an alignment tag uses the alignment of its style', async () => {
    const styledText = '{\\pos(320,180)}Next, time\\Nmore';
    const styledFile = STYLED_HEAD + dialogue('Top', styledText);

    assert.deepEqual((await loadSigns([styledText.replace('\\N', '\n')], { styledFile })).signs,
        [{ text: 'Next, time\nmore', left: 50, top: 50 }]);
    assert.deepEqual((await loadSigns([styledText])).signs.map((sign) => sign.top), [40.4], 'bottom center without a style');
});

// The CSS of a single sign. Colors in the original file are &HBBGGRR.
async function loadLook(tags, { style, text } = {}) {
    const styledText = `{\\an5\\pos(320,180)${tags}}${text || 'Sign'}`;
    const styledFile = STYLED_HEAD.replace('Fontsize, Alignment', 'Fontsize, PrimaryColour, OutlineColour, Outline, Alignment')
        .replace('Default,20,2', `Default,${style || '20,&H00FFFFFF,&H00000000,0'},2`) + dialogue('Default', styledText);
    const [[markup]] = await loadLines([[styledText, 1, 3]], { styledFile });

    return {
        size: Number(/font-size:([\d.]+)vh/.exec(markup)[1]),
        color: /[^-]color:([^;"]+)/.exec(markup)[1],
        outline: (/text-shadow:[^"]*(rgb\([^)]+\))"/.exec(markup) || [])[1],
        ground: (/background:([^;"]+)/.exec(markup) || [])[1]
    };
}

test('a sign has about its original size', async () => {
    const sizeOf = async (tags, options) => (await loadLook(tags, options)).size;

    assert.equal(await sizeOf(''), 4.8, 'from the style');
    assert.equal(await sizeOf('\\fs30'), 7.3);
    assert.equal(await sizeOf('\\fs15\\fscy200'), 7.3);
    assert.equal(await sizeOf('\\fs30\\t(0,500,\\fscy300\\clip(0,0,9,9)\\fs90)'), 7.3, 'without the animation');
    assert.equal(await sizeOf('\\fs5'), 3.2, 'large enough to read');
    assert.equal(await sizeOf('\\fs200'), 9);
    assert.equal(await sizeOf('\\fs30', { text: 'A long sentence '.repeat(5) }), 4.3, 'as wide as the screen');
});

test('a sign keeps its colors if they are easy to read', async () => {
    const dark = 'rgba(0,0,0,.6)';
    const light = 'rgba(255,255,255,.75)';
    const colorsOf = async (tags, style) => {
        const { color, outline, ground } = await loadLook(tags, { style });
        return [color, outline, ground];
    };

    assert.deepEqual(await colorsOf('\\c&H2764F0&\\3c&HF2F4F1&\\bord3'), ['rgb(255,255,255)', undefined, dark],
        'orange on white is hard to read');
    assert.deepEqual(await colorsOf('\\c&H625143&\\3c&HFDF8E6&\\bord1.5'), ['rgb(67,81,98)', 'rgb(230,248,253)', undefined]);
    assert.deepEqual(await colorsOf('', '20,&H00FFFFFF,&H00414040,1.8'), ['rgb(255,255,255)', 'rgb(64,64,65)', undefined], 'from the style');
    assert.deepEqual(await colorsOf('\\bord0', '20,&H00FFFFFF,&H00414040,1.8'), ['rgb(255,255,255)', undefined, dark]);
    assert.deepEqual(await colorsOf('\\1c&H01102E&'), ['rgb(46,16,1)', undefined, light], 'dark text');
    assert.deepEqual(await colorsOf('\\t(\\c&H000000&)\\c&H00FFFF&'), ['rgb(255,255,0)', undefined, dark], 'without the animation');
});

test('signs do not cover each other or the spoken text', async () => {
    const spoken = 'A spoken sentence that is long\nand has two rows';
    // Three columns of labels, closer together than they are high
    const labels = range(0, 11).map((number) => `{\\pos(${160 + 160 * (number % 3)},${230 + 5 * number})\\an5}Label ${number}`);
    const { signs, rest } = await loadSigns(labels.concat(spoken));
    const overlapping = signs.filter((sign, i) => signs.slice(0, i).some(
        (before) => before.left === sign.left && Math.abs(before.top - sign.top) < 4.79));

    assert.equal(signs.length, 11);
    assert.deepEqual(overlapping, []);
    assert.ok(signs.every((sign) => sign.top + 4.8 <= 84.6 - 2 * 7.8 || sign.top >= 84.6), 'beside the spoken text');
    assert.equal(rest, spoken);
});

test('a sign repeated in the same place is shown once', async () => {
    const layers = ['{\\pos(100,100)}Gas', '{\\pos(101,101)}Gas', '{\\pos(500,100)}Gas'];

    assert.equal((await loadSigns(layers)).signs.length, 2);
});

test('signs that do not fit are shown as without positions', async () => {
    const asBefore = async (texts, options) => assert.deepEqual((await loadSigns(texts, options)).signs, []);
    const sign = '{\\pos(320,180)}Sign';
    const fifteen = range(0, 15).map((number) => `{\\pos(${40 * number},${20 * number})}${number}`);

    assert.equal((await loadSigns(fifteen)).signs.length, 15);
    await asBefore(fifteen.concat('{\\pos(600,40)}more'));
    await asBefore([sign, `{\\pos(320,100)}${'wide '.repeat(22)}`]);
    await asBefore(range(0, 12).map((number) => `{\\pos(320,180)}Label ${number}`));
    await asBefore([sign], { styledFile: 'PlayResX: 640\n' });
    await asBefore([sign], { aspectRatio: undefined });
    await asBefore([sign], { styledStatus: 500 });
    await asBefore([sign], { styledAnswer: () => Promise.reject(new TypeError('Failed to fetch')) });
    await asBefore([sign], { styledAnswer: () => new Promise(() => {}) });
});

test('the original file is loaded only if signs can be placed', async () => {
    const requests = [];
    const lines = (count, text) => range(0, count).map((number) => [text, number, number + 1]);

    await loadLines(lines(1, 'spoken'), { requests });
    await loadLines(lines(3001, '{\\pos(1,2)}sign'), { requests });
    assert.deepEqual(requests, []);
    await loadLines(lines(3000, '{\\pos(1,2)}sign'), { requests });
    assert.deepEqual(requests, ['https://s/Videos/1/1/Subtitles/3/0/Stream.ass?ApiKey=a']);
});

test('answers that cannot wait keep the signs without position', () => {
    const server = loadWithServer(true, { fetch: () => assert.fail('nothing else is loaded') });

    server.answer = PLAYBACK_WITH_STYLED_SUBTITLE;
    server.request('https://s/Items/1/PlaybackInfo');
    server.answer = JSON.stringify({ TrackEvents: [{ Text: '{\\pos(1,2)}Sign', StartPositionTicks: 0, EndPositionTicks: 10000000 }] });
    assert.equal(JSON.parse(server.request('/Videos/1/1/Subtitles/3/Stream.js')).TrackEvents[0].Text, small('Sign'));
});
