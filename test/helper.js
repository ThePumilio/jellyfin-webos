// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.

'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const JS = path.join(__dirname, '..', 'frontend', 'js');

exports.FakeSocket = class extends EventTarget {
    constructor(url) {
        super();
        this.url = url;
    }
};

// The numbers from `first` up to, but without, `end`
exports.range = (first, end) => Array.from({ length: end - first }, (_, i) => first + i);

// Run scripts of the app in their own context, the way a page does.
exports.run = function (files, globals) {
    const context = vm.createContext(Object.assign({ console: { log() {}, error() {} } }, globals));

    if (!context.window) context.window = context;
    files.forEach((file) => vm.runInContext(fs.readFileSync(path.join(JS, file), 'utf8'), context, { filename: file }));
    return context;
};

exports.settle = () => new Promise((resolve) => setImmediate(resolve));

// Values from another context have other prototypes; compare their content.
exports.plain = (value) => JSON.parse(JSON.stringify(value));
