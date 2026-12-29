// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { run, FakeSocket } = require('./helper');

test('control socket uses ApiKey, other sockets are left alone', () => {
    const page = run(['inject/controlSocket.js'], { WebSocket: FakeSocket });
    const openedUrl = (url) => new page.WebSocket(url).url;

    assert.equal(openedUrl('wss://s/socket?api_key=a&deviceId=b'), 'wss://s/socket?ApiKey=a&deviceId=b');
    assert.equal(openedUrl('wss://s/socket?deviceId=b&api_key=a'), 'wss://s/socket?deviceId=b&ApiKey=a');
    assert.equal(openedUrl('wss://s/other?api_key=a'), 'wss://s/other?api_key=a');
});
