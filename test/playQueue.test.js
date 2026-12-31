// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { run, settle, range, FakeSocket } = require('./helper');

const PLAYLIST_LOOKUP_LIMIT_MS = 8000;

const itemId = (number) => 'i' + number;
const itemNumber = (id) => Number(id.slice(1));

// The queue of jellyfin-web, which takes the Play commands of the socket
function createWebQueue() {
    const webQueue = { items: [], largestBatch: 0, refillsToDrop: 0, startedWith: null };
    let entryCount = 0;
    const toEntries = (numbers) => numbers.map((number) => ({ Id: itemId(number), PlaylistItemId: 'p' + entryCount++ }));

    webQueue.replace = (numbers) => { webQueue.items = toEntries(numbers); };
    webQueue.append = (numbers) => { webQueue.items.push(...toEntries(numbers)); };
    webQueue.receive = (event) => {
        const command = JSON.parse(event.data).Data;
        const numbers = command.ItemIds.map(itemNumber);

        webQueue.largestBatch = Math.max(webQueue.largestBatch, numbers.length);
        if (command.PlayCommand === 'PlayNow') {
            webQueue.replace(numbers);
            webQueue.startedWith = { item: numbers[command.StartIndex || 0], positionTicks: command.StartPositionTicks || 0 };
        } else if (command.PlayCommand === 'PlayNext') {
            webQueue.items.splice(1, 0, ...toEntries(numbers));
        } else if (webQueue.refillsToDrop) {
            webQueue.refillsToDrop--;
        } else {
            webQueue.append(numbers);
        }
    };
    return webQueue;
}

// Timers that only run when the test says so
function createTimers() {
    const pending = new Map();
    let lastTimerId = 0;

    return {
        set(callback, milliseconds) {
            // The limit for the playlist lookup never expires here.
            if (milliseconds === PLAYLIST_LOOKUP_LIMIT_MS) return 0;
            pending.set(++lastTimerId, callback);
            return lastTimerId;
        },
        clear(timerId) { pending.delete(timerId); },
        runPending() {
            const due = [...pending.values()];

            pending.clear();
            due.forEach((callback) => callback());
        }
    };
}

// The part of the server that knows the playlists
function createServer() {
    const server = { playlists: [], isDown: false };

    server.apiClient = {
        reportPlaybackStart: () => 'reported',
        getCurrentUserId: () => 'u',
        getUrl: (url) => url,
        getItem: async (userId, id) => {
            if (server.isDown) throw new Error('offline');
            return { Type: server.playlists[id] ? 'Playlist' : 'Movie' };
        },
        getItems: async () => {
            if (server.isDown) throw new Error('offline');
            return { Items: server.playlists.map((items, i) => ({ Id: i, ChildCount: items.length })) };
        },
        getJSON: async (url) => {
            if (server.isDown) throw new Error('offline');
            return { Items: server.playlists[Number(url.split('/')[1])] };
        }
    };
    return server;
}

// The play button on the page of the first playlist
function createPlayButton() {
    const button = { clicksLeftToWeb: 0 };

    button.closest = () => button;
    button.click = () => {
        let isStopped = false;

        button.handle({
            target: button,
            preventDefault() {},
            stopImmediatePropagation() { isStopped = true; }
        });
        if (!isStopped) button.clicksLeftToWeb++;
    };
    return button;
}

// A TV page with these scripts, fresh for every test
function createPlayer(AppSettings) {
    const webQueue = createWebQueue();
    const timers = createTimers();
    const server = createServer();
    const playButton = createPlayButton();
    let video = {};
    const page = run(['inject/controlSocket.js', 'inject/playQueue.js', 'inject/playlistButton.js'], {
        AppSettings,
        WebSocket: FakeSocket,
        MessageEvent,
        location: { hash: '#/details?id=0&serverId=s' },
        document: {
            // The list of the playlist is not loaded yet.
            querySelector: (selector) => (selector.startsWith('video') ? video : null),
            addEventListener: (type, handle) => { playButton.handle = handle; }
        },
        setTimeout: timers.set,
        clearTimeout: timers.clear,
        ApiClient: server.apiClient
    });
    const socket = new page.WebSocket('wss://s/socket?ApiKey=a');

    socket.addEventListener('message', webQueue.receive);

    // Looking up the playlist takes more than one turn.
    async function settleLookup() {
        await settle();
        await settle();
    }

    async function sendFromPhone(numbers, PlayCommand, StartIndex, StartPositionTicks) {
        socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({
            MessageType: 'Play', Data: { ItemIds: numbers.map(itemId), PlayCommand, StartIndex, StartPositionTicks }
        }) }));
        await settleLookup();
    }

    async function pressPlay() {
        playButton.click();
        await settleLookup();
    }

    function startItem(index) {
        const playback = { PlaylistItemId: webQueue.items[index].PlaylistItemId, NowPlayingQueue: webQueue.items };

        assert.equal(page.ApiClient.reportPlaybackStart(playback), 'reported');
        timers.runPending();
    }

    function playToEnd() {
        const played = [];

        for (let i = 0; i < webQueue.items.length; i++) {
            startItem(i);
            played.push(itemNumber(webQueue.items[i].Id));
        }
        return played;
    }

    return {
        webQueue,
        server,
        playButton,
        sendFromPhone,
        pressPlay,
        startItem,
        playToEnd,
        queuedNumbers: () => webQueue.items.map((item) => itemNumber(item.Id)),
        stop() {
            video = null;
            webQueue.items = [];
        }
    };
}

test('a long playlist arrives completely and in order', async () => {
    const player = createPlayer();

    await player.sendFromPhone(range(0, 1110), 'PlayNow');
    assert.equal(player.webQueue.items.length, 50);
    assert.deepEqual(player.playToEnd(), range(0, 1110));
    assert.equal(player.webQueue.largestBatch, 50);
});

test('a long playlist can start in the middle', async () => {
    const player = createPlayer();

    await player.sendFromPhone(range(0, 1110), 'PlayNow', 500);
    assert.deepEqual(player.playToEnd(), range(500, 1110));
    assert.equal(player.webQueue.largestBatch, 50);
});

test('a failed refill is sent again', async () => {
    const player = createPlayer();

    player.webQueue.refillsToDrop = 2;
    await player.sendFromPhone(range(0, 300), 'PlayNow');
    assert.deepEqual(player.playToEnd(), range(0, 300));
});

test('a second long playlist is refilled as well', async () => {
    const player = createPlayer();

    await player.sendFromPhone(range(0, 300), 'PlayNow');
    await player.sendFromPhone(range(1000, 1300), 'PlayNow');
    assert.deepEqual(player.playToEnd(), range(1000, 1300));
});

test('something else started on the phone ends the old playlist', async () => {
    const player = createPlayer();

    await player.sendFromPhone(range(0, 300), 'PlayNow');
    for (let i = 0; i < 20; i++) player.startItem(i);
    await player.sendFromPhone(range(900, 910), 'PlayNow');
    assert.deepEqual(player.playToEnd(), range(900, 910));
});

test('something else started on the TV ends the old playlist', async () => {
    const player = createPlayer();

    await player.sendFromPhone(range(0, 300), 'PlayNow');
    player.webQueue.replace([7000, 7001]);
    assert.deepEqual(player.playToEnd(), [7000, 7001]);
});

test('items added at the end follow the waiting ones', async () => {
    const player = createPlayer();

    await player.sendFromPhone(range(0, 120), 'PlayNow');
    await player.sendFromPhone(range(2000, 2005), 'PlayLast');
    assert.deepEqual(player.playToEnd(), [...range(0, 120), ...range(2000, 2005)]);
});

test('items to play next come before the waiting ones', async () => {
    const player = createPlayer();

    await player.sendFromPhone(range(0, 300), 'PlayNow');
    player.startItem(0);
    await player.sendFromPhone(range(3000, 3080), 'PlayNext');
    assert.deepEqual(player.playToEnd().slice(0, 81), [0, ...range(3000, 3080)]);
    assert.equal(player.webQueue.items.length, 380);
    assert.equal(player.webQueue.largestBatch, 80, 'passed on as sent');
});

test('adding after a stop makes a new queue', async () => {
    const player = createPlayer();

    await player.sendFromPhone(range(0, 300), 'PlayNow');
    player.stop();
    await player.sendFromPhone([4000, 4001], 'PlayLast');
    assert.deepEqual(player.queuedNumbers(), [4000, 4001]);
});

// The server sends a playlist sorted by name; this one has a film in between.
const FILM = 9000;
const PLAYLIST_WITH_FILM = [0, 1, 2, FILM, 3, 4];
const SORTED_BY_NAME = [0, 1, 2, 3, 4, FILM];

function createPlayerWithPlaylists(AppSettings) {
    const player = createPlayer(AppSettings);
    const toItems = (numbers) => numbers.map((number) => ({
        Id: itemId(number), SortName: number === FILM ? 'z film' : String(number).padStart(4, '0')
    }));

    // The first one has the same length, but other items.
    player.server.playlists = [toItems([5, 6, 7, 8, 9, 10]), toItems(PLAYLIST_WITH_FILM)];
    return player;
}

test('a list sorted by name gets the order of its playlist', async () => {
    const player = createPlayerWithPlaylists();

    await player.sendFromPhone(SORTED_BY_NAME, 'PlayNow');
    assert.deepEqual(player.queuedNumbers(), PLAYLIST_WITH_FILM);
});

test('a shuffled playlist stays shuffled', async () => {
    const player = createPlayerWithPlaylists();
    const shuffled = [FILM, 3, 0, 4, 2, 1];

    await player.sendFromPhone(shuffled, 'PlayNow');
    assert.deepEqual(player.queuedNumbers(), shuffled);
});

test('the list stays as sent when the server does not answer', async () => {
    const player = createPlayerWithPlaylists();

    player.server.isDown = true;
    await player.sendFromPhone(SORTED_BY_NAME, 'PlayNow');
    assert.deepEqual(player.queuedNumbers(), SORTED_BY_NAME);
});

test('items added while the order is looked up join the list', async () => {
    const expectedByCommand = {
        PlayNext: [0, 4000, 1, 2, FILM, 3, 4],
        PlayLast: [0, 1, 2, FILM, 3, 4, 4000]
    };

    for (const [playCommand, expected] of Object.entries(expectedByCommand)) {
        const player = createPlayerWithPlaylists();
        const start = player.sendFromPhone(SORTED_BY_NAME, 'PlayNow');

        await Promise.all([start, player.sendFromPhone([4000], playCommand)]);
        assert.deepEqual(player.queuedNumbers(), expected, playCommand);
    }
});

test('a playlist continues with the first item not watched', async () => {
    const watched = { Played: true, PlaybackPositionTicks: 0 };
    const lookedIntoAgain = { Played: true, PlaybackPositionTicks: 300 };
    const stopped = { Played: false, PlaybackPositionTicks: 700 };
    const start = async (userData, settings = { resumePlaylists: true }, numbers = SORTED_BY_NAME, startIndex = 0) => {
        const player = createPlayerWithPlaylists(settings);

        player.server.playlists[1].forEach((item) => { item.UserData = userData[itemNumber(item.Id)] || { Played: false }; });
        await player.sendFromPhone(numbers, 'PlayNow', startIndex);
        return player.webQueue.startedWith;
    };
    const allWatched = Object.fromEntries(PLAYLIST_WITH_FILM.map((number) => [number, watched]));

    assert.deepEqual(await start({}), { item: 0, positionTicks: 0 }, 'nothing watched');
    assert.deepEqual(await start({ 0: lookedIntoAgain, 1: watched, 4: watched }), { item: 2, positionTicks: 0 });
    assert.deepEqual(await start({ 0: watched, 1: watched, 2: watched, [FILM]: stopped }), { item: FILM, positionTicks: 700 });
    assert.deepEqual(await start(allWatched), { item: 0, positionTicks: 0 }, 'all watched');
    assert.deepEqual(await start({ 0: watched }, {}), { item: 0, positionTicks: 0 }, 'option off');
    assert.deepEqual(await start({ 0: watched }, undefined, SORTED_BY_NAME, 3), { item: 3, positionTicks: 0 }, 'chosen item');
    assert.deepEqual(await start({ 0: watched }, undefined, [FILM, 3, 0, 4, 2, 1]), { item: FILM, positionTicks: 0 }, 'shuffled');
});

test('a long playlist continues behind the first batch', async () => {
    const player = createPlayer({ resumePlaylists: true });

    player.server.playlists = [range(0, 400).map((number) => ({
        Id: itemId(number), SortName: String(number).padStart(4, '0'),
        UserData: { Played: number <= 320 }
    }))];
    await player.sendFromPhone(range(0, 400), 'PlayNow');
    assert.deepEqual(player.playToEnd(), range(321, 400));
});

test('a list that is no playlist keeps the position it was sent with', async () => {
    const player = createPlayerWithPlaylists({ resumePlaylists: true });

    await player.sendFromPhone([4000, 4001], 'PlayNow', 0, 900);
    assert.deepEqual(player.webQueue.startedWith, { item: 4000, positionTicks: 900 });
});

test('the play button on the TV starts a long playlist completely', async () => {
    const createLongPlaylist = (settings) => {
        const player = createPlayer(settings);

        player.server.playlists = [range(0, 400).map((number) => ({
            Id: itemId(number), UserData: { Played: number < 320, PlaybackPositionTicks: number === 320 ? 700 : 0 }
        }))];
        return player;
    };
    const resumed = createLongPlaylist({ resumePlaylists: true });
    const fromStart = createLongPlaylist({});

    await resumed.pressPlay();
    assert.deepEqual(resumed.webQueue.startedWith, { item: 320, positionTicks: 700 });
    assert.deepEqual(resumed.playToEnd(), range(320, 400));
    assert.equal(resumed.playButton.clicksLeftToWeb, 0);

    await fromStart.pressPlay();
    assert.deepEqual(fromStart.playToEnd(), range(0, 400), 'option off');
});

test('jellyfin-web handles the play button if there is no playlist to start', async () => {
    const offline = createPlayerWithPlaylists({ resumePlaylists: true });
    const onOtherPage = createPlayer({ resumePlaylists: true });

    offline.server.isDown = true;
    await offline.pressPlay();
    await onOtherPage.pressPlay();
    for (const player of [offline, onOtherPage]) {
        assert.equal(player.playButton.clicksLeftToWeb, 1);
        assert.equal(player.webQueue.startedWith, null);
    }
});
