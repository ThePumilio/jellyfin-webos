// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

'use strict';

// Old TVs run the scripts as they are: no newer syntax, no missing files.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const FRONTEND = path.join(__dirname, '..', 'frontend');
const read = (file) => fs.readFileSync(path.join(FRONTEND, file), 'utf8');

test('all scripts and styles that are loaded exist', () => {
    const html = read('index.html');
    const index = read('js/index.js');
    const files = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1])
        .concat([...index.matchAll(/'((?:js|css)\/[^']+)'/g)].map((match) => match[1]));

    assert.ok(files.length > 12);
    files.forEach((file) => assert.ok(fs.existsSync(path.join(FRONTEND, file)), file));
});

test('every injected script is in the load list', () => {
    const index = read('js/index.js');

    fs.readdirSync(path.join(FRONTEND, 'js/inject')).forEach((name) => {
        // A line of its own, so that a commented out entry does not count.
        const entry = new RegExp("^\\s*'js/inject/" + name.replace('.', '\\.') + "',?\\s*$", 'm');

        assert.match(index, entry, name);
    });
});

test('new scripts use only syntax that old TVs know', () => {
    const files = ['settings.js', 'settingsPanel.js', 'tvVolume.js']
        .concat(fs.readdirSync(path.join(FRONTEND, 'js/inject')).map((name) => 'inject/' + name));

    files.forEach((name) => {
        const code = read('js/' + name).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
        assert.doesNotMatch(code, /=>|`|\b(?:let|const|class(?!=)|async|await)\b|\?\.|\?\?/, name);
    });
});
