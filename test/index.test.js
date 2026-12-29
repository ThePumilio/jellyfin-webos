// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { run, plain } = require('./helper');

function fakeElement() {
    return { style: {}, focus() {}, appendChild() {}, offsetWidth: 0, offsetHeight: 0 };
}

// The start page with what it has saved on the TV
function loadStartPage(saved) {
    const elements = {};
    const requests = [];
    const page = run(['index.js'], {
        storage: {
            exists: (name) => !!saved[name],
            get: (name) => saved[name] && JSON.parse(saved[name]),
            set: (name, value) => { saved[name] = JSON.stringify(value); },
            remove: (name) => { delete saved[name]; }
        },
        ajax: { request: (url) => { requests.push(url); return { abort() {} }; } },
        webOS: { deviceInfo() {}, fetchAppInfo() {}, service: { request: () => ({ cancel() {} }) } },
        navigator: { userAgent: 'x' },
        btoa,
        document: {
            querySelector: (selector) => elements[selector] = elements[selector] || fakeElement(),
            getElementById: () => null,
            createElement: fakeElement
        },
        addEventListener() {}
    });

    page.renderServerList = () => {};
    return { page, requests, savedServers: () => plain(JSON.parse(saved.connected_servers || 'null')) };
}

// As version 1.2.2 saved it
const OLD_SERVER = { baseurl: 'https://tv.example', auto_connect: true, id: 'a', hosturl: 'https://tv.example/web/' };

test('the server saved by version 1.2.2 is taken over', () => {
    const { page, requests, savedServers } = loadStartPage({ connected_server: JSON.stringify(OLD_SERVER) });

    page.Init();
    assert.equal(savedServers().a.baseurl, OLD_SERVER.baseurl);
    assert.equal(savedServers().a.Name, OLD_SERVER.baseurl);
    assert.equal(requests.length, 1, 'connects by itself');
    assert.match(requests[0], /System\/Info\/Public/);
});

test('newer entries and unusable old ones are left alone', () => {
    const newerServers = { b: { baseurl: 'https://new.example', auto_connect: false, id: 'b', Name: 'New' } };
    const withNewerEntries = loadStartPage({
        connected_server: JSON.stringify(OLD_SERVER), connected_servers: JSON.stringify(newerServers)
    });

    withNewerEntries.page.Init();
    assert.deepEqual(withNewerEntries.savedServers(), newerServers);

    const withUnusableEntry = loadStartPage({ connected_server: JSON.stringify(newerServers) });

    withUnusableEntry.page.Init();
    assert.equal(withUnusableEntry.savedServers(), null);
});

test('after a changed server id a second try connects', () => {
    const { page, savedServers } = loadStartPage({ connected_server: JSON.stringify(OLD_SERVER) });
    const connect = () => page.handleSuccessServerInfo({ Id: 'c', ServerName: 'S' }, OLD_SERVER.baseurl, false);

    page.Init();
    assert.equal(connect(), false, 'warns first');
    assert.equal(connect(), true);
    assert.deepEqual(Object.keys(savedServers()), ['c']);
});
