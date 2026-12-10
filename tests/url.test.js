import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    gameHref,
    pairHref,
    pathWithinSite,
    readLocation,
    buildSearch,
    formatOffset,
    parseCaptionLang,
    parseGameSlug,
    parseOffset,
    parseVideoId,
    readParams,
} from '../js/url.js';

const ID = 'dQw4w9WgXcQ';

test('parseVideoId accepts a raw ID', () => {
    assert.equal(parseVideoId(ID), ID);
    assert.equal(parseVideoId(`  ${ID}  `), ID);
    assert.equal(parseVideoId('a-b_c-d_e-f'), 'a-b_c-d_e-f');
});

test('parseVideoId accepts every common YouTube URL form', () => {
    const inputs = [
        `https://www.youtube.com/watch?v=${ID}`,
        `http://www.youtube.com/watch?v=${ID}`,
        `https://youtube.com/watch?v=${ID}`,
        `www.youtube.com/watch?v=${ID}`,
        `youtube.com/watch?v=${ID}`,
        `https://m.youtube.com/watch?v=${ID}`,
        `https://music.youtube.com/watch?v=${ID}`,
        `https://youtu.be/${ID}`,
        `youtu.be/${ID}`,
        `https://www.youtube.com/shorts/${ID}`,
        `https://www.youtube.com/embed/${ID}`,
        `https://www.youtube.com/live/${ID}`,
        `https://www.youtube-nocookie.com/embed/${ID}`,
        `youtube-nocookie.com/embed/${ID}`,
        `HTTPS://WWW.YOUTUBE.COM/watch?v=${ID}`,
    ];
    for (const input of inputs) {
        assert.equal(parseVideoId(input), ID, input);
    }
});

test('parseVideoId ignores extra params', () => {
    const inputs = [
        `https://www.youtube.com/watch?v=${ID}&t=42s`,
        `https://www.youtube.com/watch?list=PL123&v=${ID}&index=3`,
        `https://youtu.be/${ID}?si=abcdef123456`,
        `https://youtu.be/${ID}?t=10`,
        `https://www.youtube.com/shorts/${ID}?feature=share`,
        `https://www.youtube.com/live/${ID}?si=xyz`,
        `https://www.youtube.com/watch?v=${ID}#comments`,
    ];
    for (const input of inputs) {
        assert.equal(parseVideoId(input), ID, input);
    }
});

test('parseVideoId rejects anything that is not a YouTube video', () => {
    const inputs = [
        '',
        '   ',
        null,
        undefined,
        'dQw4w9WgXc',
        'dQw4w9WgXcQQ',
        'dQw4w9WgX!Q',
        `https://vimeo.com/watch?v=${ID}`,
        `https://notyoutube.com/watch?v=${ID}`,
        `https://youtube.com.evil.example/watch?v=${ID}`,
        `https://www.youtube.com/watch?v=dQw4w9WgXc`,
        `https://www.youtube.com/watch?v=dQw4w9WgXcQQ`,
        'https://www.youtube.com/watch',
        'https://www.youtube.com/@somechannel',
        'https://www.youtube.com/playlist?list=PL1234567890',
        'https://youtu.be/',
        'not a url at all',
    ];
    for (const input of inputs) {
        assert.equal(parseVideoId(input), null, String(input));
    }
});

test('parseOffset reads seconds with up to 2 decimals', () => {
    assert.equal(parseOffset('2'), 2);
    assert.equal(parseOffset('-1.25'), -1.25);
    assert.equal(parseOffset('+0.5'), 0.5);
    assert.equal(parseOffset('.75'), 0.75);
    assert.equal(parseOffset('1,5'), 1.5);
    assert.equal(parseOffset('1.239'), 1.24);
    assert.equal(parseOffset('-0.001'), 0);
    assert.equal(parseOffset(''), 0);
    assert.equal(parseOffset(null), 0);
});

test('parseOffset rejects non-numbers', () => {
    for (const input of ['abc', '1.2.3', '1e3', 'Infinity', '--1', '1s', '-']) {
        assert.equal(parseOffset(input), null, input);
    }
});

test('formatOffset is short and never shows -0', () => {
    assert.equal(formatOffset(0), '0');
    assert.equal(formatOffset(-0), '0');
    assert.equal(formatOffset(2), '2');
    assert.equal(formatOffset(1.5), '1.5');
    assert.equal(formatOffset(-0.25), '-0.25');
    assert.equal(formatOffset(0.1 + 0.2), '0.3');
    assert.equal(formatOffset(1.006), '1.01');
});

test('parseCaptionLang falls back to en', () => {
    assert.equal(parseCaptionLang('ja'), 'ja');
    assert.equal(parseCaptionLang('pt-BR'), 'pt-BR');
    assert.equal(parseCaptionLang(''), 'en');
    assert.equal(parseCaptionLang(null), 'en');
    assert.equal(parseCaptionLang('<script>'), 'en');
});

test('readParams reads a complete link', () => {
    const params = readParams(`?v=${ID}&a=abcdefghijk&o=-1.5&cc=it&debug=1`);
    assert.deepEqual(params, {
        video: ID,
        audio: 'abcdefghijk',
        offset: -1.5,
        captionLang: 'it',
        game: null,
        subtitles: false,
        showVoice: false,
        debug: true,
        complete: true,
    });
});

test('readParams applies defaults', () => {
    const params = readParams(`?v=${ID}&a=abcdefghijk`);
    assert.equal(params.offset, 0);
    assert.equal(params.captionLang, 'en');
    assert.equal(params.debug, false);
    assert.equal(params.complete, true);
});

test('readParams keeps what is valid when the link is incomplete', () => {
    assert.deepEqual(readParams(`?v=${ID}&a=short`), {
        video: ID,
        audio: null,
        offset: 0,
        captionLang: 'en',
        game: null,
        subtitles: false,
        showVoice: false,
        debug: false,
        complete: false,
    });
    assert.equal(readParams(`?v=${ID}&a=abcdefghijk&o=soon`).complete, false);
    assert.equal(readParams('').complete, false);
});

test('buildSearch omits defaults', () => {
    assert.equal(buildSearch({ video: ID, audio: 'abcdefghijk' }), `?v=${ID}&a=abcdefghijk`);
    assert.equal(
        buildSearch({ video: ID, audio: 'abcdefghijk', offset: 0, captionLang: 'en', debug: false }),
        `?v=${ID}&a=abcdefghijk`,
    );
});

test('buildSearch writes non-default values', () => {
    assert.equal(
        buildSearch({ video: ID, audio: 'abcdefghijk', offset: -2.5, captionLang: 'ja', debug: true }),
        `?v=${ID}&a=abcdefghijk&o=-2.5&cc=ja&debug=1`,
    );
});

test('buildSearch and readParams round-trip', () => {
    const pair = { video: ID, audio: 'abc_def-ghi', offset: 3.07, captionLang: 'es', game: 'wuthering-waves', subtitles: true, showVoice: true, debug: false };
    const { complete, ...read } = readParams(buildSearch(pair));
    assert.equal(complete, true);
    assert.deepEqual(read, pair);
});

test('showing the voice upload alone is part of the link', () => {
    assert.equal(pairHref({ video: ID, audio: 'abcdefghijk', showVoice: true, game: 'genshin' }), `w/${ID}/?a=abcdefghijk&show=voice&g=genshin`);
    assert.equal(readParams('?v=x').showVoice, false);
});

test('parseGameSlug accepts config slugs only', () => {
    assert.equal(parseGameSlug('wuthering-waves'), 'wuthering-waves');
    assert.equal(parseGameSlug('../secrets'), null);
    assert.equal(parseGameSlug('Wuthering'), null);
    assert.equal(parseGameSlug(''), null);
    assert.equal(parseGameSlug(null), null);
});

test('game links carry the slug', () => {
    assert.equal(gameHref('wuthering-waves'), 'g/wuthering-waves/');
    assert.equal(readParams('?g=wuthering-waves').game, 'wuthering-waves');
    assert.equal(
        buildSearch({ video: ID, audio: 'abcdefghijk', game: 'wuthering-waves' }),
        `?v=${ID}&a=abcdefghijk&g=wuthering-waves`,
    );
});

test('subtitles are off unless the link asks for them', () => {
    assert.equal(readParams(`?v=${ID}&a=abcdefghijk`).subtitles, false);
    assert.equal(readParams(`?v=${ID}&a=abcdefghijk&subs=1`).subtitles, true);
    assert.equal(buildSearch({ video: ID, audio: 'abcdefghijk', subtitles: false }), `?v=${ID}&a=abcdefghijk`);
    assert.equal(buildSearch({ video: ID, audio: 'abcdefghijk', subtitles: true }), `?v=${ID}&a=abcdefghijk&subs=1`);
});

test('game and catalog video pages are read from the path', () => {
    assert.equal(readLocation('g/wuwer/', '').game, 'wuwer');
    const pair = readLocation(`w/${ID}/`, '?a=abcdefghijk&o=1.5&g=wuwer');
    assert.deepEqual([pair.video, pair.audio, pair.offset, pair.game, pair.complete], [ID, 'abcdefghijk', 1.5, 'wuwer', true]);
    assert.equal(readLocation('', `?v=${ID}&a=abcdefghijk`).complete, true);
    assert.equal(readLocation('w/not-an-id/', '?a=abcdefghijk').complete, false);
    assert.equal(readLocation('g/../secrets/', '').game, null);
});

test('catalog videos link to their own page, other pairs to the root', () => {
    assert.equal(pairHref({ video: ID, audio: 'abcdefghijk', offset: 2, game: 'wuwer' }), `w/${ID}/?a=abcdefghijk&o=2&g=wuwer`);
    assert.equal(pairHref({ video: ID, audio: 'abcdefghijk' }), `?v=${ID}&a=abcdefghijk`);
});

test('the path within the site ignores where the site is hosted', () => {
    assert.equal(pathWithinSite('/tfw-no-sub/w/abc/', 'https://x.github.io/tfw-no-sub/'), 'w/abc/');
    assert.equal(pathWithinSite('/tfw-no-sub/', 'https://x.github.io/tfw-no-sub/?g=a'), '');
    assert.equal(pathWithinSite('/g/zzz/', 'http://localhost:8417/'), 'g/zzz/');
});
