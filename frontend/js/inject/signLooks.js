/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/*
 * Size and colors of the signs in styled subtitles, for signPlaces.js. A sign keeps
 * its colors if they are easy to read. Sizes are percent of the screen height.
 */
(function () {
    'use strict';

    // Changes over time, for example \t(0,500,\fscx120). The sign is shown without them.
    var ANIMATION = /\\t\([^()]*(?:\([^()]*\)[^()]*)*\)?/g;
    var FONT_SIZE = /\\fs([\d.]+)/;
    var HEIGHT_PERCENT = /\\fscy([\d.]+)/;
    var TEXT_COLOR = /\\1?c&?H([\da-f]+)/i;
    var OUTLINE_COLOR = /\\3c&?H([\da-f]+)/i;
    var OUTLINE_WIDTH = /\\bord([\d.]+)/;
    var STYLE_COLOR = /&H([\da-f]+)/i;
    var FONT_SIZE_TO_CSS = 0.87; // the format counts the height of a row, CSS that of the letters
    var DEFAULT_SIZE = 4;
    var SMALLEST_SIZE = 3.2;
    var LARGEST_SIZE = 9;
    var THINNEST_OUTLINE = 0.25;
    var WIDEST_SHADOW = 0.4;
    var OUTLINE_CONTRAST = 3;
    var GROUND_CONTRAST = 7; // more, because the picture shines through
    var BLACK = [0, 0, 0];
    var WHITE = [255, 255, 255];
    // jellyfin-web gives all subtitles a black shadow, which blurs dark text on a light ground.
    var DARK_GROUND = 'text-shadow:none;background:rgba(0,0,0,.6)';
    var LIGHT_GROUND = 'text-shadow:none;background:rgba(255,255,255,.75)';
    var DIRECTIONS = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

    function numberIn(text, pattern, otherwise) {
        var match = pattern.exec(text);

        return match && isFinite(match[1]) ? Number(match[1]) : otherwise;
    }

    // Red, green and blue. The format has them the other way round: &HBBGGRR
    function colorIn(text, pattern) {
        var match = pattern.exec(text || '');
        var value = match && parseInt(match[1], 16);

        return match ? [value & 255, value >> 8 & 255, value >> 16 & 255] : null;
    }

    // As in the accessibility guidelines WCAG 2
    function luminance(color) {
        var parts = color.map(function (part) {
            var share = part / 255;

            return share <= 0.03928 ? share / 12.92 : Math.pow((share + 0.055) / 1.055, 2.4);
        });

        return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2];
    }

    function contrast(first, second) {
        var luminances = [luminance(first), luminance(second)];

        return (Math.max.apply(null, luminances) + 0.05) / (Math.min.apply(null, luminances) + 0.05);
    }

    function cssColor(color) {
        return 'rgb(' + color.join(',') + ')';
    }

    function outlineStyle(color, width) {
        var distance = Math.round(Math.min(width, WIDEST_SHADOW) * 100) / 100;

        return 'text-shadow:' + DIRECTIONS.map(function (direction) {
            return direction[0] * distance + 'vh ' + direction[1] * distance + 'vh 0 ' + cssColor(color);
        }).join(',');
    }

    function readColors(tags, style, rowsToPercent) {
        var textColor = colorIn(tags, TEXT_COLOR) || colorIn(style.PrimaryColour, STYLE_COLOR) || WHITE;
        var outlineColor = colorIn(tags, OUTLINE_COLOR) || colorIn(style.OutlineColour, STYLE_COLOR);
        var outlineWidth = numberIn(tags, OUTLINE_WIDTH, Number(style.Outline) || 0) * rowsToPercent;

        if (outlineColor && outlineWidth >= THINNEST_OUTLINE && contrast(textColor, outlineColor) >= OUTLINE_CONTRAST) {
            return 'color:' + cssColor(textColor) + ';' + outlineStyle(outlineColor, outlineWidth);
        }
        // Without a clear outline, the original relies on the picture or on a drawing, which is not shown.
        if (contrast(textColor, BLACK) >= GROUND_CONTRAST) return 'color:' + cssColor(textColor) + ';' + DARK_GROUND;
        if (contrast(textColor, WHITE) >= GROUND_CONTRAST) return 'color:' + cssColor(textColor) + ';' + LIGHT_GROUND;
        return 'color:' + cssColor(WHITE) + ';' + DARK_GROUND;
    }

    function readSize(tags, style, rowsToPercent) {
        var fontSize = numberIn(tags, FONT_SIZE, Number(style.Fontsize) || 0);
        var size = fontSize * numberIn(tags, HEIGHT_PERCENT, 100) / 100 * rowsToPercent * FONT_SIZE_TO_CSS;

        return size ? Math.max(SMALLEST_SIZE, Math.min(size, LARGEST_SIZE)) : DEFAULT_SIZE;
    }

    // The style has the fields of its line in the original file.
    function readLook(styledText, style, picture) {
        var tags = styledText.replace(ANIMATION, '');
        var rowsToPercent = picture.height / picture.rows;

        return { size: readSize(tags, style, rowsToPercent), colors: readColors(tags, style, rowsToPercent) };
    }

    window.AppSignLooks = { readLook: readLook, SMALLEST_SIZE: SMALLEST_SIZE };
})();
