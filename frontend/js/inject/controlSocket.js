/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/*
 * The socket the server sends remote control commands on. Must run before
 * jellyfin-web, so that the handlers of this app come first.
 */
(function () {
    'use strict';

    var NativeWebSocket = window.WebSocket;
    var handlers = [];

    function parseMessage(text) {
        try {
            return JSON.parse(text);
        } catch (error) {
            console.log('Unreadable message from the server: ' + error);
            return null;
        }
    }

    // Other scripts of this app register here. The text is searched first,
    // because most messages are of no interest and need not be parsed.
    window.AppControlSocket = {
        onMessage: function (messageType, handle) {
            handlers.push(function (event) {
                var message;

                if (typeof event.data !== 'string' || event.data.indexOf('"' + messageType + '"') === -1) return;
                message = parseMessage(event.data);
                if (message && message.MessageType === messageType && message.Data) handle(message, event);
            });
        }
    };

    // Jellyfin 12 rejects the legacy api_key parameter on /socket (403), so an
    // older jellyfin-web never becomes a remote control target.
    function useCurrentKeyName(url) {
        return String(url).replace(/(\/socket\?(?:.*&)?)api_key=/, '$1ApiKey=');
    }

    function PatchedWebSocket(url, protocols) {
        var address = useCurrentKeyName(url);
        var socket = protocols === undefined ? new NativeWebSocket(address) : new NativeWebSocket(address, protocols);

        if (/\/socket\?/.test(address)) {
            handlers.forEach(function (handler) { socket.addEventListener('message', handler); });
        }
        return socket;
    }

    PatchedWebSocket.prototype = NativeWebSocket.prototype;
    PatchedWebSocket.CONNECTING = 0;
    PatchedWebSocket.OPEN = 1;
    PatchedWebSocket.CLOSING = 2;
    PatchedWebSocket.CLOSED = 3;
    window.WebSocket = PatchedWebSocket;
})();
