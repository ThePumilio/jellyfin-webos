// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { run, plain } = require('./helper');

function loadSettings(stored, extraGlobals) {
    const store = { app_settings: stored };
    const context = run(['settings.js'], Object.assign({
        storage: { get: (name) => store[name], set: (name, value) => { store[name] = value; } }
    }, extraGlobals));

    return { appSettings: context.appSettings, store };
}

test('small TVs get the light variants, others do not', () => {
    const { appSettings } = loadSettings();
    const isLowMemory = (ddrSize) => appSettings.isLowMemory({ ddrSize });
    const resolve = (ddrSize) => appSettings.resolve({ ddrSize });

    ['1.5G', '1G', '1536M', '768M'].forEach((size) => assert.equal(isLowMemory(size), true, size));
    ['2G', '2.5G', '3G', '4096M'].forEach((size) => assert.equal(isLowMemory(size), false, size));
    assert.equal(resolve('1.5G').lightImages, true);
    assert.equal(resolve('1.5G').plainSubtitles, true);
    assert.equal(resolve('3G').lightImages, false);
    assert.equal(resolve('3G').plainSubtitles, false);
});

test('without a memory size the browser decides', () => {
    assert.equal(loadSettings().appSettings.isLowMemory({}), false);
    assert.equal(loadSettings(undefined, { WebAssembly: undefined }).appSettings.isLowMemory(null), true);
});

test('a chosen value beats the detection', () => {
    const resolve = (stored, ddrSize) => loadSettings(stored).appSettings.resolve({ ddrSize });

    assert.equal(resolve({ lightImages: 'off' }, '1G').lightImages, false);
    assert.equal(resolve({ plainSubtitles: 'on' }, '4G').plainSubtitles, true);
});

test('defaults, broken values and the sound bar', () => {
    const resolveSoundBar = (stored) => loadSettings(stored).appSettings.resolve({});

    assert.deepEqual(plain(loadSettings().appSettings.resolve({ ddrSize: '4G' })), {
        lightImages: false, plainSubtitles: false, nextEpisodeSeconds: 0, countdownAction: 'nextEpisode', resumePlaylists: false, remoteVolume: true, arcMax: 0, arcFull: 0
    });
    assert.equal(loadSettings({ nextEpisodeSeconds: 'x' }).appSettings.load().nextEpisodeSeconds, 0);
    assert.equal(resolveSoundBar({ arcMax: 32 }).arcFull, 32);
    assert.equal(resolveSoundBar({ arcMax: 32, arcFull: 24 }).arcFull, 24);
    assert.equal(resolveSoundBar({ arcMax: 32, arcFull: 50 }).arcFull, 32);
    assert.equal(resolveSoundBar({ arcFull: 24 }).arcFull, 0);
});
