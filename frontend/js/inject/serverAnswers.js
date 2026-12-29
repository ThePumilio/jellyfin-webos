/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/*
 * Change answers of the server before jellyfin-web reads them. jellyfin-web 12
 * asks through axios, which reads responseText, and loads subtitles with fetch.
 */
(function () {
    'use strict';

    var HTTP_OK = 200;
    var changes = [];
    var nativeOpen = XMLHttpRequest.prototype.open;
    var nativeText = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'responseText');
    // Before Chrome 43 this property cannot be replaced.
    var nativeFetch = window.fetch;
    var canChange = !!(nativeText && nativeText.get && nativeText.configurable);

    // change(answer, url, mayAnswerLater) gets the parsed answer and modifies it.
    // Only if mayAnswerLater, it may return a promise and finish the change then.
    window.AppServerAnswers = {
        onAnswer: function (urlPattern, change) {
            if (canChange) changes.push({ urlPattern: urlPattern, change: change });
        }
    };

    if (!canChange) return;

    function unchanged(text, error) {
        console.log('Answer not changed: ' + error);
        return text;
    }

    function changedText(text, url, wantedChanges) {
        var answer;

        try {
            answer = JSON.parse(text);
            wantedChanges.forEach(function (entry) { entry.change(answer, url, false); });
            return JSON.stringify(answer);
        } catch (error) {
            return unchanged(text, error);
        }
    }

    function changedTextLater(text, url, wantedChanges) {
        return Promise.resolve(text).then(JSON.parse).then(function (answer) {
            var changesDone = wantedChanges.map(function (entry) { return entry.change(answer, url, true); });

            return Promise.all(changesDone).then(function () { return JSON.stringify(answer); });
        }).catch(function (error) {
            return unchanged(text, error);
        });
    }

    function findChanges(address) {
        return changes.filter(function (entry) { return entry.urlPattern.test(address); });
    }

    if (nativeFetch) {
        window.fetch = function (request) {
            var address = String(request.url || request);
            var wantedChanges = findChanges(address);
            var answer = nativeFetch.apply(window, arguments);

            if (!wantedChanges.length) return answer;
            return answer.then(function (response) {
                if (response.status !== HTTP_OK) return response;
                return response.text().then(function (text) {
                    return changedTextLater(text, address, wantedChanges);
                }).then(function (text) {
                    return new Response(text, { headers: response.headers });
                });
            });
        };
    }

    XMLHttpRequest.prototype.open = function (method, url) {
        var address = String(url);
        var wantedChanges = findChanges(address);

        if (wantedChanges.length) {
            Object.defineProperty(this, 'responseText', {
                configurable: true,
                get: function () {
                    var text = nativeText.get.call(this);
                    var isComplete = this.readyState === XMLHttpRequest.DONE && this.status === HTTP_OK;

                    return isComplete ? changedText(text, address, wantedChanges) : text;
                }
            });
        }
        return nativeOpen.apply(this, arguments);
    };
})();
