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

const SAVED_SERVERS = {
    a: { baseurl: 'https://tv.example', auto_connect: true, id: 'a', Name: 'TV', Address: 'https://tv.example' }
};

test('the saved server connects by itself', () => {
    const { page, requests } = loadStartPage({ connected_servers: JSON.stringify(SAVED_SERVERS) });

    page.Init();
    assert.equal(requests.length, 1);
    assert.match(requests[0], /^https:\/\/tv\.example\/System\/Info\/Public/);
});

test('after a changed server id a second try connects', () => {
    const { page, savedServers } = loadStartPage({ connected_servers: JSON.stringify(SAVED_SERVERS) });
    const connect = () => page.handleSuccessServerInfo({ Id: 'c', ServerName: 'S' }, SAVED_SERVERS.a.baseurl, false);

    page.Init();
    assert.equal(connect(), false, 'warns first');
    assert.equal(connect(), true);
    assert.deepEqual(Object.keys(savedServers()), ['c']);
});
