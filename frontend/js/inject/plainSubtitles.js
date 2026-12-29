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
    var POSITIONED = /\{[^}]*\\(pos|move)\(/;
    var LINE_BREAK = /\r?\n|\\N/gi;
    var HARD_SPACE = /\\h/g;
    var SHORTEST_TICKS = 2000000; // 0.2 seconds
    var MOST_TEXTS = 3; // at the same time
    var MOST_LINES_TO_PLACE = 3000; // more take too long on a TV
    var LABEL_LENGTH = 20; // a sign up to this length is a label, such as a word on a drawing
    var LABEL_SEPARATOR = ' · ';
    var SIGN_START = '<span style="display:inline-block;font-size:70%;line-height:1.2">';
    var SIGN_END = '</span>';
    var STYLED_FILE = /\/Stream\.(ass|ssa)(?=\?|$)/i;

    var styledStreams = {}; // by path, with the aspect ratio of the video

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
            var streams = source.MediaStreams || [];
            var video = streams.filter(function (stream) { return stream.Type === 'Video'; })[0] || {};

            streams.filter(isStyledSubtitle).forEach(function (stream) {
                styledStreams[streamPath(stream.DeliveryUrl)] = { videoRatio: video.AspectRatio || '' };
                stream.Codec = 'vtt';
                stream.DeliveryUrl = stream.DeliveryUrl.replace(STYLED_FILE, '/Stream.vtt');
            });
        });
    });

    function plainText(styledText) {
        return styledText.replace(DRAWING, '').replace(TAGS_AND_COMMENTS, '').replace(HARD_SPACE, ' ')
            .replace(LINE_BREAK, '\n').split('\n').map(function (row) { return row.trim(); }).filter(Boolean).join('\n');
    }

    // Sorted by start. Old browsers do not keep the order of equal elements.
    function readLines(trackEvents, picture) {
        return trackEvents.map(function (event, order) {
            var text = plainText(event.Text);
            var isSign = POSITIONED.test(event.Text);

            return {
                text: text,
                isSign: isSign,
                box: isSign && picture ? window.AppSignPlaces.findBox(event.Text, text, picture) : null,
                order: order,
                start: event.StartPositionTicks,
                end: event.EndPositionTicks
            };
        }).filter(function (line) {
            return line.text && line.end > line.start;
        }).sort(function (a, b) {
            return a.start - b.start || a.order - b.order;
        });
    }

    // The times at which the visible text changes, without very short steps
    function findChangeTimes(lines) {
        var times = [];
        var changeTimes = [];

        lines.forEach(function (line) { times.push(line.start, line.end); });
        times.sort(function (a, b) { return a - b; });
        times.forEach(function (time) {
            if (!changeTimes.length || time - changeTimes[changeTimes.length - 1] >= SHORTEST_TICKS) changeTimes.push(time);
        });
        return changeTimes;
    }

    function isLabel(line) {
        return line.isSign && line.text.length <= LABEL_LENGTH && line.text.indexOf('\n') === -1;
    }

    function withoutRepeats(lines) {
        return lines.filter(function (line, i) {
            return !lines.slice(i + 1).some(function (later) { return later.text === line.text; });
        });
    }

    // A drawing can have more labels than there is room for rows.
    function joinLabels(lines) {
        var labels = lines.filter(isLabel);
        var others = lines.filter(function (line) { return !isLabel(line); });

        if (lines.length <= MOST_TEXTS || labels.length < 2) return lines;
        return [{
            text: labels.map(function (label) { return label.text; }).join(LABEL_SEPARATOR),
            isSign: true
        }].concat(others);
    }

    function isSpoken(line) {
        return !line.isSign;
    }

    // Signs at their place and spoken text below, or null
    function placedText(visibleLines) {
        var signs = visibleLines.filter(function (line) { return line.isSign; });
        var spoken = withoutRepeats(visibleLines.filter(isSpoken)).slice(-MOST_TEXTS);
        var spokenText = spoken.map(function (line) { return line.text; }).join('\n');
        var placedSigns = signs.length ? window.AppSignPlaces.placeSigns(signs, spokenText) : null;

        return placedSigns === null ? null : placedSigns + spokenText;
    }

    // Signs above and smaller, spoken text below, so that it stays in its place
    function listedText(visibleLines) {
        var signs = visibleLines.filter(function (line) { return line.isSign; });
        var spoken = visibleLines.filter(isSpoken);

        return joinLabels(withoutRepeats(signs.concat(spoken))).slice(-MOST_TEXTS).map(function (line) {
            return line.isSign ? SIGN_START + line.text + SIGN_END : line.text;
        }).join('\n');
    }

    // Without a picture, no sign can be placed.
    function joinTexts(visibleLines, picture) {
        var placed = picture ? placedText(visibleLines) : null;

        return placed === null ? listedText(visibleLines) : placed;
    }

    // One event for each moment, with all texts that are visible then
    function mergeOverlaps(trackEvents, picture) {
        var lines = readLines(trackEvents, picture);
        var changeTimes = findChangeTimes(lines);
        var nextLine = 0;
        var visibleLines = [];
        var merged = [];

        changeTimes.slice(1).forEach(function (end, i) {
            var start = changeTimes[i];
            var middle = (start + end) / 2;
            var previous = merged[merged.length - 1];
            var text;

            while (nextLine < lines.length && lines[nextLine].start <= middle) visibleLines.push(lines[nextLine++]);
            visibleLines = visibleLines.filter(function (line) { return line.end > middle; });
            text = joinTexts(visibleLines, picture);
            if (!text) return;
            if (previous && previous.Text === text && previous.EndPositionTicks === start) {
                previous.EndPositionTicks = end;
            } else {
                merged.push({ Text: text, StartPositionTicks: start, EndPositionTicks: end });
            }
        });
        return merged;
    }

    function canPlaceSigns(trackEvents) {
        return trackEvents.length <= MOST_LINES_TO_PLACE
            && trackEvents.some(function (event) { return POSITIONED.test(event.Text); });
    }

    // The converted text still has the drawings as numbers, and jellyfin-web
    // shows only the first of several lines at the same time.
    window.AppServerAnswers.onAnswer(SUBTITLE_URL, function (subtitles, url, mayAnswerLater) {
        var stream = styledStreams[streamPath(url)];

        function merge(picture) {
            subtitles.TrackEvents = mergeOverlaps(subtitles.TrackEvents, picture);
        }

        if (!stream) return undefined;
        if (!mayAnswerLater || !canPlaceSigns(subtitles.TrackEvents)) return merge(null);
        // Only the original file says to which size the positions refer.
        return window.AppSignPlaces.loadPicture(url.replace(/Stream\.js/i, 'Stream.ass'), stream.videoRatio).then(merge);
    });
})();
