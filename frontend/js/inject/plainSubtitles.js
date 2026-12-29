/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/*
 * Option: show styled subtitles (ASS/SSA) as plain text. Their renderer needs
 * several hundred MB (495 MB measured on a TV with 1.5 GB), and the TV then
 * restarts the app. The device still claims to support ASS: without it the
 * server would burn the subtitles in and transcode the whole video.
 */
(function () {
    'use strict';

    var PLAYBACK_INFO_URL = /\/Items\/[^/?]+\/PlaybackInfo(\?|$)/i;
    var STYLED_CODEC = /^(ass|ssa)$/i;
    var STYLED_FILE = /\/Stream\.(ass|ssa)(?=\?|$)/i;
    var HTTP_OK = 200;

    var nativeOpen, nativeText;

    if (!window.AppSettings || !window.AppSettings.plainSubtitles) return;

    nativeOpen = XMLHttpRequest.prototype.open;
    nativeText = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'responseText');

    // Before Chrome 43 this property cannot be replaced.
    if (!nativeText || !nativeText.get || !nativeText.configurable) return;

    function isStyledSubtitle(stream) {
        return stream.Type === 'Subtitle'
            && stream.DeliveryMethod === 'External'
            && STYLED_CODEC.test(stream.Codec || '')
            && STYLED_FILE.test(stream.DeliveryUrl || '');
    }

    // The server converts to the format that the file name asks for.
    function requestPlainText(playbackJson) {
        var playback = JSON.parse(playbackJson);

        (playback.MediaSources || []).forEach(function (source) {
            (source.MediaStreams || []).filter(isStyledSubtitle).forEach(function (stream) {
                stream.Codec = 'vtt';
                stream.DeliveryUrl = stream.DeliveryUrl.replace(STYLED_FILE, '/Stream.vtt');
            });
        });
        return JSON.stringify(playback);
    }

    function readChangedText() {
        var original = nativeText.get.call(this);

        if (this.readyState !== XMLHttpRequest.DONE || this.status !== HTTP_OK) return original;
        try {
            return requestPlainText(original);
        } catch (error) {
            console.log('Subtitles not changed: ' + error);
            return original;
        }
    }

    // jellyfin-web 12 asks for the playback info through axios, which reads
    // responseText.
    XMLHttpRequest.prototype.open = function (method, url) {
        if (PLAYBACK_INFO_URL.test(String(url))) {
            Object.defineProperty(this, 'responseText', { configurable: true, get: readChangedText });
        }
        return nativeOpen.apply(this, arguments);
    };
})();
