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
    var LINE_BREAK = /\r?\n|\\N/i;
    var HARD_SPACE = /\\h/g;
    var SHORTEST_TICKS = 2000000; // 0.2 seconds
    var MOST_TEXTS = 3; // at the same time
    var LABEL_LENGTH = 20; // a sign up to this length is a label, such as a word on a drawing
    var LABEL_SEPARATOR = ' · ';
    var SIGN_START = '<span style="display:inline-block;font-size:70%;line-height:1.2">';
    var SIGN_END = '</span>';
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

    function plainText(styledText) {
        return styledText.replace(DRAWING, '').replace(TAGS_AND_COMMENTS, '').replace(HARD_SPACE, ' ')
            .split(LINE_BREAK).map(function (row) { return row.trim(); }).filter(Boolean).join('\n');
    }

    // Sorted by start. Old browsers do not keep the order of equal elements.
    function readLines(trackEvents) {
        return trackEvents.map(function (event, order) {
            return {
                text: plainText(event.Text),
                isSign: POSITIONED.test(event.Text),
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

    // Signs above and smaller, spoken text below, so that it stays in its place
    function joinTexts(visibleLines) {
        var signs = visibleLines.filter(function (line) { return line.isSign; });
        var spoken = visibleLines.filter(function (line) { return !line.isSign; });

        return joinLabels(withoutRepeats(signs.concat(spoken))).slice(-MOST_TEXTS).map(function (line) {
            return line.isSign ? SIGN_START + line.text + SIGN_END : line.text;
        }).join('\n');
    }

    // One event for each moment, with all texts that are visible then
    function mergeOverlaps(trackEvents) {
        var lines = readLines(trackEvents);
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
            text = joinTexts(visibleLines);
            if (!text) return;
            if (previous && previous.Text === text && previous.EndPositionTicks === start) {
                previous.EndPositionTicks = end;
            } else {
                merged.push({ Text: text, StartPositionTicks: start, EndPositionTicks: end });
            }
        });
        return merged;
    }

    // The converted text still has the drawings as numbers, and jellyfin-web
    // shows only the first of several lines at the same time.
    window.AppServerAnswers.onAnswer(SUBTITLE_URL, function (subtitles, url) {
        if (styledStreams[streamPath(url)]) subtitles.TrackEvents = mergeOverlaps(subtitles.TrackEvents);
    });
})();
