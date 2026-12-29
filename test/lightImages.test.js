// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./helper');

function loadPage(isOptionOn) {
    const stored = {
        jellyfin_credentials: JSON.stringify({ Servers: [{ UserId: 'u' }, {}] }), 'u-blurhash': 'true'
    };
    const attributes = [];
    const page = run(['inject/lightImages.js'], {
        AppSettings: { lightImages: isOptionOn },
        devicePixelRatio: 2,
        document: { documentElement: { setAttribute: (name) => attributes.push(name) } },
        localStorage: {
            getItem: (key) => key in stored ? stored[key] : null,
            setItem: (key, text) => { stored[key] = text; }
        }
    });

    return { page, stored, attributes };
}

test('lighter images: small images, but the choice in Jellyfin wins', () => {
    const enabled = loadPage(true);
    const disabled = loadPage(false);

    assert.equal(enabled.page.devicePixelRatio, 1);
    assert.equal(enabled.stored['u-blurhash'], 'true');
    assert.equal(enabled.stored['u-fastFadein'], 'false');
    assert.deepEqual(enabled.attributes, ['data-light-images']);
    assert.equal(disabled.page.devicePixelRatio, 2);
    assert.equal(disabled.stored['u-fastFadein'], undefined);
    assert.deepEqual(disabled.attributes, []);
});
