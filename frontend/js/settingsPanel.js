/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/.
 */

/*
 * The options as a list over the page, for the remote control: up and down
 * choose a line, left and right (or OK) change it, Back closes.
 */
var settingsPanel = (function () {
    'use strict';

    var KEY = { LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, OK: 13, BACK: 461, ESCAPE: 27 };
    var HIGHEST_VOLUME_LEVEL = 100;

    var isGerman = /^de/i.test(navigator.language || '');

    function inLanguage(english, german) {
        return isGerman ? german : english;
    }

    var ON_OFF = [
        { value: 'on', text: inLanguage('On', 'An') },
        { value: 'off', text: inLanguage('Off', 'Aus') }
    ];
    var AUTO_ON_OFF = [{ value: 'auto', text: inLanguage('Automatic', 'Automatisch') }].concat(ON_OFF);

    var VOLUME_LEVELS = (function () {
        var levels = [{ value: 0, text: inLanguage('Unknown', 'Unbekannt') }];

        for (var i = 1; i <= HIGHEST_VOLUME_LEVEL; i++) levels.push({ value: i, text: String(i) });
        return levels;
    })();

    var OPTIONS = [{
        name: 'lightImages',
        choices: AUTO_ON_OFF,
        title: inLanguage('Lighter images', 'Leichte Bilder'),
        help: inLanguage('Smaller cover images, no shadows and fades. Faster on small TVs.',
            'Kleinere Titelbilder, keine Schatten und Überblendungen. Schneller auf kleinen Geräten.')
    }, {
        name: 'plainSubtitles',
        choices: AUTO_ON_OFF,
        title: inLanguage('Styled subtitles as plain text', 'Gestaltete Untertitel als einfacher Text'),
        help: inLanguage('ASS/SSA subtitles without fonts and drawings; signs keep their place, size and colors. Prevents restarts for lack of memory.',
            'ASS/SSA-Untertitel ohne Schriften und Zeichnungen; Schilder behalten Ort, Größe und Farben. Verhindert Neustarts wegen Speichermangel.')
    }, {
        name: 'nextEpisodeSeconds',
        choices: [0, 5, 10, 15, 20, 30].map(function (seconds) {
            return { value: seconds, text: seconds ? seconds + ' s' : inLanguage('As Jellyfin', 'Wie Jellyfin') };
        }),
        title: inLanguage('Start the next episode after', 'Nächste Folge starten nach'),
        help: inLanguage('Only during credits that last until the end. Other episodes play completely.',
            'Nur während eines Abspanns, der bis zum Ende geht. Andere Folgen laufen ganz durch.')
    }, {
        name: 'countdownAction',
        choices: [
            { value: 'nextEpisode', text: inLanguage('Start the next episode', 'Nächste Folge starten') },
            { value: 'skipCredits', text: inLanguage('Skip credits', 'Abspann überspringen') }
        ],
        title: inLanguage('After the countdown', 'Nach dem Countdown'),
        help: inLanguage('Skipping needs a short scene after the credits. Otherwise the next episode starts.',
            'Überspringen gilt nur, wenn nach dem Abspann noch eine kurze Szene kommt. Sonst startet die nächste Folge.')
    }, {
        name: 'resumePlaylists',
        choices: ON_OFF,
        title: inLanguage('Continue playlists', 'Playlists fortsetzen'),
        help: inLanguage('A playlist continues with the first item you have not watched, started from a phone or on the TV.',
            'Eine Playlist geht mit dem ersten Titel weiter, den du noch nicht gesehen hast, ob vom Handy oder am Fernseher gestartet.')
    }, {
        name: 'remoteVolume',
        choices: ON_OFF,
        title: inLanguage('Phone controls the TV volume', 'Handy steuert die Lautstärke'),
        help: inLanguage('For volume commands from another Jellyfin app.',
            'Für Lautstärkebefehle aus einer anderen Jellyfin-App.')
    }, {
        name: 'arcMax',
        choices: VOLUME_LEVELS,
        title: inLanguage('Sound bar (ARC): highest level', 'Soundbar (ARC): höchste Stufe'),
        help: inLanguage('Unknown: the phone changes the volume only in small steps.',
            'Unbekannt: Das Handy ändert die Lautstärke nur in kleinen Schritten.')
    }, {
        name: 'arcFull',
        choices: VOLUME_LEVELS,
        title: inLanguage('Sound bar (ARC): level shown as 100 %', 'Soundbar (ARC): Stufe für 100 %'),
        help: inLanguage('The phone cannot go louder than this. Unknown: the highest level.',
            'Lauter kann das Handy nicht stellen. Unbekannt: die höchste Stufe.')
    }];
    var DONE_LINE = OPTIONS.length; // the line below the options
    var LINE_COUNT = OPTIONS.length + 1;

    var chosenValues = null; // by option name, null while closed
    var savedText = null;    // to see on closing whether something changed
    var currentLine = 0;
    var focusBefore = null;

    function panel() {
        return document.querySelector('#settingsPanel');
    }

    function createElement(tagName, className, text) {
        var element = document.createElement(tagName);

        element.className = className;
        element.textContent = text || '';
        return element;
    }

    function choiceIndex(option) {
        for (var i = 0; i < option.choices.length; i++) {
            if (option.choices[i].value === chosenValues[option.name]) return i;
        }
        return 0;
    }

    function choiceText(option) {
        var text = option.choices[choiceIndex(option)].text;

        if (chosenValues[option.name] !== 'auto') return text;
        return text + ' (' + (appSettings.isLowMemory(deviceInfo) ? inLanguage('on', 'an') : inLanguage('off', 'aus')) + ')';
    }

    function changeChoice(step) {
        var option = OPTIONS[currentLine];
        var count;

        if (!option) return;
        count = option.choices.length;
        chosenValues[option.name] = option.choices[(choiceIndex(option) + step + count) % count].value;
        render();
    }

    function moveTo(line) {
        currentLine = (line + LINE_COUNT) % LINE_COUNT;
        render();
    }

    // For the pointer of the Magic Remote
    function createArrow(symbol, line, step) {
        var arrow = createElement('span', 'settings_arrow', symbol);

        arrow.onclick = function (event) {
            event.stopPropagation();
            currentLine = line;
            changeChoice(step);
        };
        return arrow;
    }

    function createLine(line, title, onClick) {
        var element = createElement('div', 'settings_row' + (line === currentLine ? ' settings_current' : ''));

        element.appendChild(createElement('div', 'settings_name', title));
        element.onclick = onClick;
        return element;
    }

    function createOptionLine(option, line) {
        var element = createLine(line, option.title, function () { moveTo(line); });
        var choice = createElement('div', 'settings_value');

        choice.appendChild(createArrow('\u25C0', line, -1));
        choice.appendChild(createElement('span', '', choiceText(option)));
        choice.appendChild(createArrow('\u25B6', line, 1));
        element.appendChild(choice);
        return element;
    }

    // Low resolutions do not show all lines at once.
    function scrollToCurrentLine() {
        var position = panel().querySelector('.settings_current').getBoundingClientRect();

        if (position.top < 0 || position.bottom > panel().clientHeight) {
            panel().scrollTop += position.top - panel().clientHeight / 2;
        }
    }

    function render() {
        var box = createElement('div', 'settings_box');

        box.appendChild(createElement('h1', 'settings_title', inLanguage('Options of this app', 'Einstellungen der App')));
        OPTIONS.map(createOptionLine).forEach(function (line) { box.appendChild(line); });
        box.appendChild(createLine(DONE_LINE, inLanguage('Done', 'Fertig'), close));
        box.appendChild(createElement('p', 'settings_help', OPTIONS[currentLine] && OPTIONS[currentLine].help));
        box.appendChild(createElement('p', 'settings_keys',
            inLanguage('Left and right change, Back saves.', 'Links und rechts ändern, Zurück speichert.')));

        panel().innerHTML = '';
        panel().appendChild(box);
        scrollToCurrentLine();
    }

    function open() {
        if (chosenValues) return;
        chosenValues = appSettings.load();
        savedText = JSON.stringify(chosenValues);
        currentLine = 0;
        focusBefore = document.activeElement;
        panel().style.display = '';
        render();
        // Take the keys away from jellyfin-web
        panel().setAttribute('tabindex', '-1');
        window.focus();
        panel().focus();
    }

    function close() {
        var isChanged = JSON.stringify(chosenValues) !== savedText;

        if (isChanged) appSettings.save(chosenValues);
        chosenValues = null;
        panel().style.display = 'none';
        if (focusBefore) focusBefore.focus();
        if (isChanged) reloadContent();
    }

    function onKey(event) {
        switch (event.keyCode) {
            case KEY.LEFT:
                changeChoice(-1);
                break;
            case KEY.RIGHT:
                changeChoice(1);
                break;
            case KEY.OK:
                if (currentLine === DONE_LINE) close(); else changeChoice(1);
                break;
            case KEY.UP:
                moveTo(currentLine - 1);
                break;
            case KEY.DOWN:
                moveTo(currentLine + 1);
                break;
            case KEY.BACK:
            case KEY.ESCAPE:
                close();
                break;
            default:
                return;
        }
        event.preventDefault();
        event.stopPropagation();
    }

    return { open: open, onKey: onKey, isOpen: function () { return !!chosenValues; } };
})();
