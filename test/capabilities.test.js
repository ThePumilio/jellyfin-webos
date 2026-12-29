// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { run, settle } = require('./helper');

test('capabilities are reported once per connection', async () => {
    const reports = [];
    const intervalCallbacks = [];
    const webSocket = { socket: null };
    let userId = 'u';
    let isReportRejected = false;
    const page = run(['inject/capabilities.js'], { setInterval: (callback) => intervalCallbacks.push(callback) });
    const checkConnection = async () => {
        intervalCallbacks[0]();
        await settle();
    };

    await checkConnection();
    page.ApiClient = {
        _sdk: { webSocket },
        getCurrentUserId: () => userId,
        reportCapabilities: (capabilities) => {
            reports.push(capabilities);
            return isReportRejected ? Promise.reject(new Error('502')) : Promise.resolve();
        }
    };
    await checkConnection();
    webSocket.socket = { readyState: 0 };
    await checkConnection();
    webSocket.socket.readyState = 1;
    userId = null;
    await checkConnection();
    assert.equal(reports.length, 0);
    userId = 'u';
    await checkConnection();
    await checkConnection();
    assert.equal(reports.length, 1);
    assert.equal(reports[0].SupportsMediaControl, true);

    webSocket.socket = { readyState: 1 }; // server restarted
    isReportRejected = true;
    await checkConnection();
    isReportRejected = false;
    await checkConnection();
    await checkConnection();
    assert.equal(reports.length, 3, 'again after an error');
});
