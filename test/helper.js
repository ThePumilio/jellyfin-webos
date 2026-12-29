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

// The XMLHttpRequest of a page whose server always answers with server.answer
exports.createServerAnswers = function () {
    const server = { status: 200, answer: '' };

    server.XMLHttpRequest = class {
        static get DONE() { return 4; }
        open(method, url) { this.url = url; }
        get readyState() { return 4; }
        get status() { return server.status; }
        get responseText() { return server.answer; }
    };
    server.Response = class {
        constructor(text) { this.status = server.status; this.content = text; }
        async text() { return this.content; }
    };
    server.fetch = async () => new server.Response(server.answer);
    server.request = (url) => {
        const request = new server.XMLHttpRequest();

        request.open('GET', url);
        return request.responseText;
    };
    return server;
};
