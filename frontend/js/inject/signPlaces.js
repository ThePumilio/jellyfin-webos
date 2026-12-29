/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/*
 * Signs of styled subtitles at their place in the picture, for the plain text of
 * plainSubtitles.js. The text of a line says where the sign belongs, the original
 * file to which size that refers. All sizes on the screen are percent of it, and
 * the screen is 16:9 like a TV.
 */
(function () {
    'use strict';

    // The end of a movement counts.
    var POSITION = /\\(?:pos\(|move\([^,)]+,[^,)]+,)\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)/;
    var ALIGNMENT_TAG = /\\an([1-9])/;
    var BOTTOM_CENTER = 2; // alignments are numbered like the keys of a number pad
    var LINE_BREAK = /\r\n|\\n/gi;
    var SCREEN_RATIO = 16 / 9;
    var HTTP_OK = 200;
    var WAIT_MILLISECONDS = 2000;
    var SCREEN_MARGIN = 3;
    var MOST_SIGNS = 15; // at the same time, more are karaoke or animated letters
    var FARTHEST_SHIFT = 20;
    // Measured on screenshots of a TV with the default subtitle size
    var SIGN_SIZE = { row: 1.2, letter: 0.275, padding: 1 }; // row and letter for each percent of letter height
    var SPOKEN_SIZE = { row: 7.8, letter: 1.6, padding: 1 };
    var SPOKEN_BOTTOM = 84.6;
    var SIGN_STYLE = 'transform:translateX(-50%);white-space:nowrap;padding:0 .5vw;'
        + 'line-height:1.2;font-size:';

    // The rows of one kind, with their fields named as in the Format line of the section
    function readRows(styledFile, section, kind) {
        var currentSection = '';
        var columns = [];
        var rows = [];

        // Not split by a pattern: that takes 0.3 seconds on a TV with Chrome 53.
        styledFile.split('\n').forEach(function (line) {
            var colon = line.indexOf(':');
            var label = line.slice(0, colon);
            var content = line.slice(colon + 1);
            var fields;
            var row = {};

            if (line.charAt(0) === '[') currentSection = line.trim();
            if (currentSection !== section) return;
            if (label === 'Format') columns = content.split(',').map(function (name) { return name.trim(); });
            if (label !== kind) return;
            fields = content.split(',');
            columns.forEach(function (name, i) {
                // The last column is the only one that may contain commas.
                row[name] = i < columns.length - 1 ? String(fields[i]).trim() : fields.slice(i).join(',');
            });
            rows.push(row);
        });
        return rows;
    }

    // The server writes line breaks of the file as real ones.
    function comparableText(styledText) {
        return styledText.replace(LINE_BREAK, '\n').trim();
    }

    // The server does not say which style a line has. It is found by its text.
    function readTextStyles(styledFile) {
        var styles = Object.create(null);
        var styleOfText = Object.create(null);

        readRows(styledFile, '[V4+ Styles]', 'Style').forEach(function (style) {
            styles[style.Name] = style;
        });
        readRows(styledFile, '[Events]', 'Dialogue').forEach(function (dialogue) {
            if (POSITION.test(dialogue.Text)) styleOfText[comparableText(dialogue.Text)] = styles[dialogue.Style];
        });
        return styleOfText;
    }

    // The size to which positions refer and the picture without black bars, or null
    function readPicture(styledFile, videoRatio) {
        var columns = /^PlayResX: *(\d+)/m.exec(styledFile);
        var rows = /^PlayResY: *(\d+)/m.exec(styledFile);
        var ratio = videoRatio.split(':');
        var widthToScreen = ratio[0] / ratio[1] / SCREEN_RATIO; // over 1: bars above and below
        var width = Math.min(1, widthToScreen) * 100;
        var height = Math.min(1, 1 / widthToScreen) * 100;

        if (!columns || !rows || !(widthToScreen > 0)) return null;
        return {
            columns: Number(columns[1]), rows: Number(rows[1]),
            left: (100 - width) / 2, top: (100 - height) / 2, width: width, height: height,
            textStyles: readTextStyles(styledFile)
        };
    }

    // Resolves to null if the signs cannot be placed.
    function loadPicture(styledFileUrl, videoRatio) {
        var download = fetch(styledFileUrl).then(function (response) {
            if (response.status !== HTTP_OK) throw new Error('status ' + response.status);
            return response.text();
        });
        var timeout = new Promise(function (resolve, reject) { setTimeout(reject, WAIT_MILLISECONDS, 'no answer'); });

        return Promise.race([download, timeout]).then(function (styledFile) {
            return readPicture(styledFile, videoRatio);
        }).catch(function (error) {
            console.log('Signs without position: ' + error);
            return null;
        });
    }

    function boxSize(text, size) {
        var rows = text.split('\n');
        var longest = Math.max.apply(null, rows.map(function (row) { return row.length; }));

        return { width: longest * size.letter + size.padding, height: rows.length * size.row };
    }

    function keepOnScreen(start, length) {
        return Math.max(SCREEN_MARGIN, Math.min(start, 100 - SCREEN_MARGIN - length));
    }

    // A sign that is too wide gets smaller letters.
    function signSize(text, wantedSize) {
        var width = boxSize(text, SIGN_SIZE).width - SIGN_SIZE.padding; // of one percent
        var fittingSize = (100 - 2 * SCREEN_MARGIN - SIGN_SIZE.padding) / width;

        return Math.max(window.AppSignLooks.SMALLEST_SIZE, Math.min(wantedSize, fittingSize));
    }

    // Where a sign belongs on the screen and its look, or null if it has no place or is too large
    function findBox(styledText, text, picture) {
        var position = POSITION.exec(styledText);
        var tag = ALIGNMENT_TAG.exec(styledText);
        var style = picture.textStyles[comparableText(styledText)] || {};
        var alignment = tag ? Number(tag[1]) : Number(style.Alignment) || BOTTOM_CENTER;
        var look = window.AppSignLooks.readLook(styledText, style, picture);
        var size = signSize(text, look.size);
        var box = boxSize(text, {
            row: SIGN_SIZE.row * size, letter: SIGN_SIZE.letter * size, padding: SIGN_SIZE.padding
        });
        var widthsLeftOfAnchor = (alignment - 1) % 3 / 2;
        var heightsAboveAnchor = (2 - Math.floor((alignment - 1) / 3)) / 2;
        var anchorLeft;
        var anchorTop;

        if (!position || box.width > 100 - 2 * SCREEN_MARGIN || box.height > 100 - 2 * SCREEN_MARGIN) return null;
        anchorLeft = picture.left + position[1] / picture.columns * picture.width;
        anchorTop = picture.top + position[2] / picture.rows * picture.height;
        box.left = keepOnScreen(anchorLeft - box.width * widthsLeftOfAnchor, box.width);
        box.top = keepOnScreen(anchorTop - box.height * heightsAboveAnchor, box.height);
        box.look = tenths(size) + 'vh;' + look.colors;
        return box;
    }

    function findSpokenBox(spokenText) {
        var box = boxSize(spokenText, SPOKEN_SIZE);

        box.left = (100 - box.width) / 2;
        box.top = SPOKEN_BOTTOM - box.height;
        return box;
    }

    function overlap(box, taken) {
        return box.left < taken.left + taken.width && taken.left < box.left + box.width
            && box.top < taken.top + taken.height && taken.top < box.top + box.height;
    }

    function isFree(box, takenBoxes) {
        return box.top >= SCREEN_MARGIN && box.top + box.height <= 100 - SCREEN_MARGIN
            && !takenBoxes.some(function (taken) { return overlap(box, taken); });
    }

    // The nearest free place at, above or below the box, or null
    function findFreePlace(box, takenBoxes) {
        var shift;
        var above;
        var below;

        for (shift = 0; shift <= FARTHEST_SHIFT; shift++) {
            above = { left: box.left, top: box.top - shift, width: box.width, height: box.height };
            if (isFree(above, takenBoxes)) return above;
            below = { left: box.left, top: box.top + shift, width: box.width, height: box.height };
            if (isFree(below, takenBoxes)) return below;
        }
        return null;
    }

    // Outlines and shadows are often further lines with the same text.
    function withoutLayers(signs) {
        return signs.filter(function (sign, i) {
            return !signs.slice(i + 1).some(function (later) {
                return later.text === sign.text && later.box && sign.box && overlap(sign.box, later.box);
            });
        });
    }

    function tenths(percent) {
        return Math.round(percent * 10) / 10;
    }

    function signMarkup(text, box, look) {
        return '<span style="position:fixed;left:' + tenths(box.left + box.width / 2) + 'vw;top:' + tenths(box.top)
            + 'vh;' + SIGN_STYLE + look + '">' + text + '</span>';
    }

    // The signs ({ text, box }) at their places, or null if there is no room for all of them
    function placeSigns(signs, spokenText) {
        var visibleSigns = withoutLayers(signs);
        var takenBoxes = spokenText ? [findSpokenBox(spokenText)] : [];
        var markup = '';
        var fits = visibleSigns.length <= MOST_SIGNS && visibleSigns.every(function (sign) {
            var box = sign.box && findFreePlace(sign.box, takenBoxes);

            if (!box) return false;
            takenBoxes.push(box);
            markup += signMarkup(sign.text, box, sign.box.look);
            return true;
        });

        return fits ? markup : null;
    }

    window.AppSignPlaces = { loadPicture: loadPicture, findBox: findBox, placeSigns: placeSigns };
})();
