// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { run, FakeSocket } = require('./helper');

test('only messages of the control socket are handled', () => {
    const page = run(['inject/controlSocket.js'], { WebSocket: FakeSocket });
    const received = [];
    const send = (url) => new page.WebSocket(url).dispatchEvent(new MessageEvent('message', {
        data: JSON.stringify({ MessageType: 'Play', Data: { from: url } })
    }));

    page.AppControlSocket.onMessage('Play', (message) => received.push(message.Data.from));
    send('wss://s/other?ApiKey=a');
    send('wss://s/socket?ApiKey=a');
    assert.deepEqual(received, ['wss://s/socket?ApiKey=a']);
});
