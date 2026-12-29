/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/*
 * Keep the TV in the cast menu of the phone.
 */
(function () {
    'use strict';

    // jellyfin-web reports once after login that this device can be controlled.
    // The server keeps that only in memory (DeviceManager, 12.4): after a
    // restart of the server the TV is missing in the cast menu of the phone.
    // So report it on every new connection. Same list as jellyfin-web 12.
    var CAPABILITIES = {
        PlayableMediaTypes: ['Audio', 'Video'],
        SupportedCommands: [
            'MoveUp', 'MoveDown', 'MoveLeft', 'MoveRight', 'PageUp', 'PageDown',
            'PreviousLetter', 'NextLetter', 'ToggleOsd', 'ToggleContextMenu',
            'Select', 'Back', 'SendKey', 'SendString', 'GoHome', 'GoToSettings',
            'VolumeUp', 'VolumeDown', 'Mute', 'Unmute', 'ToggleMute', 'SetVolume',
            'SetAudioStreamIndex', 'SetSubtitleStreamIndex', 'DisplayContent',
            'GoToSearch', 'DisplayMessage', 'SetRepeatMode', 'SetShuffleQueue',
            'ChannelUp', 'ChannelDown', 'PlayMediaSource', 'PlayTrailers'
        ],
        SupportsPersistentIdentifier: false,
        SupportsMediaControl: true
    };
    var CHECK_INTERVAL_MS = 5000;
    var reportedSocket = null;

    setInterval(function () {
        var client = window.ApiClient;
        var sdk = client && client._sdk && client._sdk.webSocket;
        var socket = sdk && sdk.socket;

        if (!socket || socket === reportedSocket || socket.readyState !== 1) return;
        if (!client.getCurrentUserId()) return;
        reportedSocket = socket;
        client.reportCapabilities(CAPABILITIES).catch(function (error) {
            console.log('Capabilities not reported, next try follows: ' + error);
            if (reportedSocket === socket) reportedSocket = null;
        });
    }, CHECK_INTERVAL_MS);
})();
