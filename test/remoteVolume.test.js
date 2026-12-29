// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { run, plain, FakeSocket } = require('./helper');

function generalCommand(name, commandArguments) {
    return new MessageEvent('message', { data: JSON.stringify({
        MessageType: 'GeneralCommand', Data: { Name: name, Arguments: commandArguments }
    }) });
}

test('volume commands go to the TV', () => {
    const sentToTv = [];
    const video = { volume: 1, muted: false };
    const listeners = {};
    const tvPage = { postMessage: (message) => sentToTv.push(message) };
    const page = run(['inject/controlSocket.js', 'inject/remoteVolume.js'], {
        WebSocket: FakeSocket,
        AppSettings: { remoteVolume: true },
        document: { querySelector: () => video, addEventListener() {} },
        addEventListener: (type, listener) => { listeners[type] = listener; },
        setTimeout() {},
        top: tvPage
    });
    const socket = new page.WebSocket('wss://s/socket?ApiKey=a');
    const sendCommand = (name, commandArguments) => socket.dispatchEvent(generalCommand(name, commandArguments));
    const lastSentToTv = () => plain(sentToTv[sentToTv.length - 1]);
    const reportLevel = (level, sender = tvPage) => {
        listeners.message({ source: sender, data: { type: 'Volume.level', data: level } });
    };

    reportLevel({ level: 12, muted: false, full: 24 });
    assert.equal(Math.round(100 * Math.cbrt(video.volume)), 50, 'phone shows half');
    sendCommand('SetVolume', { Volume: '75' });
    assert.deepEqual(lastSentToTv(), { type: 'Volume.change', data: { steps: 6 } });
    sendCommand('VolumeDown');
    assert.deepEqual(lastSentToTv(), { type: 'Volume.change', data: { steps: -1 } });
    sendCommand('ToggleMute');
    assert.deepEqual(lastSentToTv(), { type: 'Volume.mute', data: { muted: true } });

    reportLevel({ level: 1, muted: false, full: 24 }, {});
    sendCommand('SetVolume', { Volume: '75' });
    assert.equal(lastSentToTv().data.steps, 6, 'other senders are ignored');

    reportLevel({ level: 12, muted: false, full: null });
    video.volume = 1;
    sendCommand('SetVolume', { Volume: '80' });
    assert.equal(lastSentToTv().data.steps, -4, 'unknown level: small steps');

    reportLevel({ level: 0, muted: true, full: null });
    video.muted = false;
    sendCommand('ToggleMute');
    assert.deepEqual(lastSentToTv(), { type: 'Volume.mute', data: { muted: false } }, 'state of the TV counts');
});
