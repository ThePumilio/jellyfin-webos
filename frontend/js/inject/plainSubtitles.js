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
    var SUBTITLE_URL = /\/Videos\/[^?]+\/Subtitles\/\d+\/(\d+\/)?Stream\.js(\?|$)/i;
    var STREAM_PATH = /\/Videos\/[^?]+\/Subtitles\/\d+\//i;
    // \p1 starts a drawing, for example the box behind a sign, and \p0 ends it.
    var DRAWING = /\{[^}]*\\p[1-9][^}]*\}[\s\S]*?(?=\{[^}]*\\p0[^}]*\}|$)/g;
    var TAGS_AND_COMMENTS = /\{[^}]*\}/g;
    var STYLED_FILE = /\/Stream\.(ass|ssa)(?=\?|$)/i;

    var styledStreams = {}; // by path

    if (!window.AppSettings || !window.AppSettings.plainSubtitles) return;

    function isStyledSubtitle(stream) {
        return stream.Type === 'Subtitle'
            && stream.DeliveryMethod === 'External'
            && STYLED_CODEC.test(stream.Codec || '')
            && STYLED_FILE.test(stream.DeliveryUrl || '');
    }

    function streamPath(url) {
        return (STREAM_PATH.exec(url) || [''])[0].toLowerCase();
    }

    // The server converts to the format that the file name asks for.
    window.AppServerAnswers.onAnswer(PLAYBACK_INFO_URL, function (playback) {
        (playback.MediaSources || []).forEach(function (source) {
            (source.MediaStreams || []).filter(isStyledSubtitle).forEach(function (stream) {
                styledStreams[streamPath(stream.DeliveryUrl)] = true;
                stream.Codec = 'vtt';
                stream.DeliveryUrl = stream.DeliveryUrl.replace(STYLED_FILE, '/Stream.vtt');
            });
        });
    });

    // The converted text still has the drawings as numbers, and jellyfin-web
    // shows only one of several lines at the same time.
    window.AppServerAnswers.onAnswer(SUBTITLE_URL, function (subtitles, url) {
        if (!styledStreams[streamPath(url)]) return;
        subtitles.TrackEvents = subtitles.TrackEvents.filter(function (line) {
            line.Text = line.Text.replace(DRAWING, '').replace(TAGS_AND_COMMENTS, '');
            return line.Text.trim();
        });
    });
})();
