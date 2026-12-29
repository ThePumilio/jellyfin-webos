/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/*
 * Long playlists started from a phone or with the play button on the TV.
 *
 * The phone sends a whole playlist in one Play command, but jellyfin-web loads
 * at most 300 items of it and fails when the chosen one comes later. Start
 * with one batch from the chosen item on and add the next batch when only a
 * few items are left.
 */
(function () {
    'use strict';

    var BATCH_SIZE = 50;
    var REFILL_WHEN_LEFT = 3;
    var REFILL_DELAY_MS = 5000;           // let the new item start first
    var PLAYLIST_LOOKUP_LIMIT_MS = 8000;

    var waitingIds = [];       // not in the queue of jellyfin-web yet
    var lastQueuedId = null;
    var unconfirmedIds = null; // sent, but not seen in the queue yet
    var refillTimer = null;
    var isOwnMessage = false;
    var pendingStart = null;   // the playlist whose order is still looked up, with items added meanwhile

    function lastOf(list) {
        return list[list.length - 1];
    }

    // jellyfin-web may keep the element after a stop, but without a source.
    function isPlaying() {
        return !!document.querySelector('video[src], audio[src]');
    }

    function toIds(items) {
        return items.map(function (item) { return item.Id; });
    }

    function forgetWaiting() {
        waitingIds = [];
        lastQueuedId = null;
        unconfirmedIds = null;
        clearTimeout(refillTimer);
        refillTimer = null;
    }

    function passOn(socket, message) {
        isOwnMessage = true;
        try {
            socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
        } finally {
            isOwnMessage = false;
        }
    }

    function confirmArrival(queuedIds) {
        if (!unconfirmedIds || queuedIds.indexOf(lastOf(unconfirmedIds)) === -1) return;
        waitingIds = waitingIds.slice(unconfirmedIds.length);
        lastQueuedId = lastOf(unconfirmedIds);
        unconfirmedIds = null;
    }

    function countLeft(queue, playlistItemId) {
        for (var i = 0; i < queue.length; i++) {
            if (queue[i].PlaylistItemId === playlistItemId) return queue.length - 1 - i;
        }
        return Infinity;
    }

    // Runs at the start of every item. A batch that did not arrive is still in
    // waitingIds and is sent once more at the next item.
    function refillQueue(socket, playback) {
        var queue = (playback && playback.NowPlayingQueue) || [];
        var queuedIds = toIds(queue);

        if (!waitingIds.length || !queue.length) return;
        confirmArrival(queuedIds);
        if (queuedIds.indexOf(lastQueuedId) === -1) {
            forgetWaiting(); // something else plays now
            return;
        }
        if (!waitingIds.length || refillTimer) return;
        if (countLeft(queue, playback.PlaylistItemId) > REFILL_WHEN_LEFT) return;

        refillTimer = setTimeout(function () {
            refillTimer = null;
            unconfirmedIds = waitingIds.slice(0, BATCH_SIZE);
            passOn(socket, { MessageType: 'Play', Data: { ItemIds: unconfirmedIds, PlayCommand: 'PlayLast' } });
        }, REFILL_DELAY_MS);
    }

    function watchPlayback(socket) {
        var client = window.ApiClient;
        var reportPlaybackStart = client && client.reportPlaybackStart;

        if (!reportPlaybackStart) return;
        if (!client.onPlaybackStart) {
            client.reportPlaybackStart = function (playback) {
                try {
                    client.onPlaybackStart(playback);
                } catch (error) {
                    console.log('Queue refill failed: ' + error);
                }
                return reportPlaybackStart.apply(client, arguments);
            };
        }
        client.onPlaybackStart = function (playback) { refillQueue(socket, playback); };
    }

    function startFirstBatch(socket, message) {
        var command = message.Data;
        var itemIds = command.ItemIds;

        if (itemIds.length > BATCH_SIZE) {
            if (command.StartIndex > 0 && command.StartIndex < itemIds.length) {
                itemIds = itemIds.slice(command.StartIndex);
            }
            command.StartIndex = 0;
            command.ItemIds = itemIds.slice(0, BATCH_SIZE);
            waitingIds = itemIds.slice(BATCH_SIZE);
            lastQueuedId = lastOf(command.ItemIds);
            watchPlayback(socket);
        }
        passOn(socket, message);
    }

    // A shuffled playlist must stay shuffled.
    function isSortedByName(itemIds, playlistItems) {
        var names = {};
        var ascendingPairs = 0;

        playlistItems.forEach(function (item) {
            names[item.Id] = String(item.SortName || item.Name).toLowerCase();
        });
        for (var i = 1; i < itemIds.length; i++) {
            if (names[itemIds[i - 1]] <= names[itemIds[i]]) ascendingPairs++;
        }
        return ascendingPairs >= 0.9 * (itemIds.length - 1);
    }

    function haveSameItems(firstIds, secondIds) {
        return firstIds.slice().sort().join() === secondIds.slice().sort().join();
    }

    function loadPlaylist(playlistId) {
        var client = window.ApiClient;

        return client.getJSON(client.getUrl('Playlists/' + playlistId + '/Items', {
            UserId: client.getCurrentUserId(), Fields: 'SortName', EnableImages: false
        })).then(function (result) { return result.Items; });
    }

    // Items in the order of the first playlist with exactly these, null if there is none
    function findOrder(playlists, itemIds) {
        if (!playlists.length) return null;
        return loadPlaylist(playlists[0].Id).then(function (playlistItems) {
            if (!haveSameItems(toIds(playlistItems), itemIds)) return findOrder(playlists.slice(1), itemIds);
            return isSortedByName(itemIds, playlistItems) ? playlistItems : null;
        });
    }

    function findPlaylistOrder(itemIds) {
        return window.ApiClient.getItems(window.ApiClient.getCurrentUserId(), {
            IncludeItemTypes: 'Playlist', Recursive: true, Fields: 'ChildCount', EnableImages: false
        }).then(function (result) {
            return findOrder(result.Items.filter(function (playlist) {
                return playlist.ChildCount === itemIds.length;
            }), itemIds);
        });
    }

    // The first item that is not watched yet. Not the one played last: that may
    // be an old one the user only looked into again.
    function findResumePoint(playlistItems) {
        var userData;

        for (var i = 0; i < playlistItems.length; i++) {
            userData = playlistItems[i].UserData || {};
            if (!userData.Played) return { index: i, positionTicks: userData.PlaybackPositionTicks || 0 };
        }
        return { index: 0, positionTicks: 0 };
    }

    // Returns the function that starts the message with the items of a playlist,
    // or as it is without them. Until then other commands may add items.
    function prepareStart(socket, message) {
        var ownStart = { nextIds: [], lastIds: [] };

        pendingStart = ownStart;
        return function (playlistItems) {
            var command = message.Data;
            var itemIds = playlistItems ? toIds(playlistItems) : command.ItemIds;
            var resumePoint = { index: 0, positionTicks: 0 };

            if (pendingStart !== ownStart) return; // started already or replaced
            pendingStart = null;
            if (playlistItems && window.AppSettings && window.AppSettings.resumePlaylists) {
                resumePoint = findResumePoint(playlistItems);
                command.StartIndex = resumePoint.index;
                command.StartPositionTicks = resumePoint.positionTicks;
            }
            command.ItemIds = itemIds.slice(0, resumePoint.index + 1)
                .concat(ownStart.nextIds, itemIds.slice(resumePoint.index + 1), ownStart.lastIds);
            forgetWaiting();
            startFirstBatch(socket, message);
        };
    }

    // The server sorts a playlist by name before it sends the Play command
    // (TranslateItemForPlayback, 12.4), so films end up behind all episodes.
    function startInPlaylistOrder(socket, message) {
        var start = prepareStart(socket, message);

        setTimeout(start, PLAYLIST_LOOKUP_LIMIT_MS);
        findPlaylistOrder(message.Data.ItemIds).then(start, function (error) {
            console.log('Order of the playlist not found: ' + error);
            start();
        });
    }

    // For the play button on the TV. Rejected if nothing was started.
    function startPlaylist(playlistId) {
        var socket = window.AppControlSocket.getSocket();
        var start, ownStart;

        if (!socket) return Promise.reject(new Error('not connected'));
        start = prepareStart(socket, { MessageType: 'Play', Data: { PlayCommand: 'PlayNow' } });
        ownStart = pendingStart;
        return loadPlaylist(playlistId).then(function (playlistItems) {
            if (!playlistItems.length) throw new Error('empty');
            start(playlistItems);
        }).catch(function (error) {
            if (pendingStart === ownStart) pendingStart = null;
            throw error;
        });
    }

    // jellyfin-web cannot add to a queue that is not playing yet.
    function addToPendingStart(message, event) {
        var command = message.Data;

        event.stopImmediatePropagation();
        if (command.PlayCommand === 'PlayNext') pendingStart.nextIds = command.ItemIds.concat(pendingStart.nextIds);
        else pendingStart.lastIds = pendingStart.lastIds.concat(command.ItemIds);
    }

    function addToQueue(message, event) {
        var itemIds = message.Data.ItemIds;

        // Stopped on the TV: the rest of the old playlist is not wanted.
        if (waitingIds.length && !isPlaying()) forgetWaiting();
        if (waitingIds.length) {
            waitingIds = waitingIds.concat(itemIds);
            event.stopImmediatePropagation();
        } else if (itemIds.length > BATCH_SIZE) {
            event.stopImmediatePropagation();
            startFirstBatch(event.target, message);
        }
    }

    function replaceQueue(message, event) {
        var command = message.Data;
        var isWholeList = command.PlayCommand === 'PlayNow' && command.ItemIds.length > 1 && !(command.StartIndex > 0);

        pendingStart = null;
        if (isWholeList && window.ApiClient) {
            event.stopImmediatePropagation();
            startInPlaylistOrder(event.target, message);
            return;
        }
        forgetWaiting();
        if (command.ItemIds.length <= BATCH_SIZE) return;
        event.stopImmediatePropagation();
        startFirstBatch(event.target, message);
    }

    window.AppPlayQueue = { startPlaylist: startPlaylist };

    window.AppControlSocket.onMessage('Play', function (message, event) {
        if (isOwnMessage || !message.Data.ItemIds) return;

        switch (message.Data.PlayCommand) {
            case 'PlayNext':
                if (pendingStart) addToPendingStart(message, event);
                break; // jellyfin-web handles it, the waiting items follow later
            case 'PlayLast':
                if (pendingStart) addToPendingStart(message, event); else addToQueue(message, event);
                break;
            default:
                replaceQueue(message, event);
        }
    });
})();
