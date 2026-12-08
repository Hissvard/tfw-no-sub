import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pairVideos, parseIsoDuration } from '../scripts/lib/pairing.js';

const video = (publishedAt, duration, title = 'trailer') => ({ title, publishedAt, duration });

test('parseIsoDuration reads YouTube durations', () => {
    assert.equal(parseIsoDuration('PT45S'), 45);
    assert.equal(parseIsoDuration('PT2M5S'), 125);
    assert.equal(parseIsoDuration('PT1H0M3S'), 3603);
    assert.equal(parseIsoDuration('P1DT1S'), 86401);
    assert.equal(parseIsoDuration('P0D'), 0);
    assert.equal(parseIsoDuration('nonsense'), 0);
    assert.equal(parseIsoDuration(undefined), 0);
});

test('pairs uploads published together with the same length', () => {
    const picture = {
        en1: video('2026-12-08T04:00:28Z', 95),
        en2: video('2026-12-04T03:05:16Z', 312),
    };
    const voice = {
        jp1: video('2026-12-08T04:00:31Z', 95),
        jp2: video('2026-12-04T03:05:18Z', 314),
        jpOnly: video('2026-12-08T13:00:35Z', 600),
    };

    const pairs = pairVideos(picture, voice);

    assert.deepEqual(pairs.map(pair => [pair.picture.id, pair.voice.id, pair.offset]), [
        ['en1', 'jp1', 0],
        ['en2', 'jp2', 2],
    ]);
});

test('prefers the closest candidate when several fit', () => {
    const picture = { en: video('2026-01-10T10:00:00Z', 120) };
    const voice = {
        farther: video('2026-01-11T10:00:00Z', 120),
        closer: video('2026-01-10T10:00:05Z', 121),
    };

    assert.equal(pairVideos(picture, voice)[0].voice.id, 'closer');
});

test('never reuses a video in two pairs', () => {
    const picture = {
        a: video('2026-01-10T10:00:00Z', 60),
        b: video('2026-01-10T10:00:10Z', 60),
    };
    const voice = { only: video('2026-01-10T10:00:01Z', 60) };

    const pairs = pairVideos(picture, voice);

    assert.equal(pairs.length, 1);
    assert.equal(pairs[0].picture.id, 'a');
});

test('rejects candidates beyond the configured gaps', () => {
    const picture = { en: video('2026-01-10T10:00:00Z', 60) };

    assert.equal(pairVideos(picture, { late: video('2026-01-13T10:00:00Z', 60) }).length, 0);
    assert.equal(pairVideos(picture, { longer: video('2026-01-10T10:00:00Z', 90) }).length, 0);
    assert.equal(
        pairVideos(picture, { longer: video('2026-01-10T10:00:00Z', 90) }, { matching: { maxDurationGapSeconds: 30 } }).length,
        1,
    );
});

test('manual pairs win and ignored videos never pair', () => {
    const picture = {
        en1: video('2026-01-10T10:00:00Z', 60),
        en2: video('2026-01-10T10:00:00Z', 60),
    };
    const voice = {
        jp1: video('2026-01-10T10:00:00Z', 60),
        jp2: video('2026-03-01T10:00:00Z', 300),
    };

    const pairs = pairVideos(picture, voice, {
        manualPairs: [{ picture: 'en1', voice: 'jp2', offset: 1.5 }],
        ignore: ['en2'],
    });

    assert.deepEqual(pairs.map(pair => [pair.picture.id, pair.voice.id, pair.offset]), [['en1', 'jp2', 1.5]]);
});

test('lists the newest pairs first', () => {
    const picture = {
        old: video('2025-01-01T00:00:00Z', 60),
        recent: video('2026-01-01T00:00:00Z', 60),
    };
    const voice = {
        oldJp: video('2025-01-01T00:00:00Z', 60),
        recentJp: video('2026-01-01T00:00:00Z', 60),
    };

    assert.deepEqual(pairVideos(picture, voice).map(pair => pair.picture.id), ['recent', 'old']);
});
