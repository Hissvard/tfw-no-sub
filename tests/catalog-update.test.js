import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed } from '../scripts/lib/rss.js';
import { updateGame, voiceChannels } from '../scripts/lib/game-update.js';

const FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom">
 <title>Wuthering Waves</title>
 <published>2022-04-01T09:01:19+00:00</published>
 <entry>
  <id>yt:video:SRfd3lRPFaQ</id>
  <yt:videoId>SRfd3lRPFaQ</yt:videoId>
  <title>The feast is about to unfold... Step in, my honored guest.</title>
  <published>2026-12-08T04:00:28+00:00</published>
 </entry>
 <entry>
  <id>yt:video:b3n6VvCsGxg</id>
  <yt:videoId>b3n6VvCsGxg</yt:videoId>
  <title>Special Record &amp; &quot;Echoes&quot;</title>
  <published>2026-12-04T03:05:16+00:00</published>
 </entry>
</feed>`;

const GAME = { slug: 'demo', name: 'Demo', picture: '@en', voice: '@jp' };

test('parseFeed reads entries and skips the channel header', () => {
    assert.deepEqual(parseFeed(FEED), [
        { id: 'SRfd3lRPFaQ', title: 'The feast is about to unfold... Step in, my honored guest.', publishedAt: '2026-12-08T04:00:28+00:00' },
        { id: 'b3n6VvCsGxg', title: 'Special Record & "Echoes"', publishedAt: '2026-12-04T03:05:16+00:00' },
    ]);
});

function fakeSources({ uploads, feeds, videos, shorts = {}, maxres = {} }) {
    const calls = { resolveChannel: [], listUploadIds: [], fetchVideos: [], fetchFeed: [], checkShort: [], checkMaxresThumbnail: [] };
    const api = {
        async resolveChannel(reference) {
            calls.resolveChannel.push(reference);
            return { id: `id${reference}`, title: reference, uploadsPlaylistId: `uploads${reference}` };
        },
        async listUploadIds(playlistId) {
            calls.listUploadIds.push(playlistId);
            return uploads[playlistId];
        },
        async fetchVideos(ids) {
            calls.fetchVideos.push(ids);
            return ids.filter(id => videos[id]).map(id => ({ id, ...videos[id] }));
        },
    };
    const fetchFeed = async channelId => {
        calls.fetchFeed.push(channelId);
        return feeds[channelId].map(id => ({ id }));
    };
    const checkShort = async id => {
        calls.checkShort.push(id);
        return id in shorts ? shorts[id] : false;
    };
    const checkMaxresThumbnail = async id => {
        calls.checkMaxresThumbnail.push(id);
        return id in maxres ? maxres[id] : true;
    };
    return { api, fetchFeed, checkShort, checkMaxresThumbnail, calls };
}

const finished = (publishedAt, duration) => ({ title: 't', publishedAt, duration, finished: true });

test('first run backfills both channels from their full upload lists', async () => {
    const { calls, ...sources } = fakeSources({
        uploads: { 'uploads@en': ['en1'], 'uploads@jp': ['jp1', 'gone'] },
        feeds: {},
        videos: {
            en1: finished('2026-01-01T00:00:00Z', 60),
            jp1: finished('2026-01-01T00:00:02Z', 61),
        },
    });

    const catalog = await updateGame(GAME, null, sources);

    assert.deepEqual(calls.resolveChannel, ['@en', '@jp']);
    assert.equal(catalog.subtitles, false);
    assert.equal(calls.fetchFeed.length, 0);
    assert.deepEqual(catalog.unavailable, ['gone']);
    assert.deepEqual(catalog.languages, ['jp']);
    assert.deepEqual(catalog.pairs.map(pair => [pair.picture.id, pair.voices.jp.id, pair.voices.jp.offset]), [['en1', 'jp1', 0]]);
});

test('each voice language is paired on its own and merged by picture video', async () => {
    const sources = fakeSources({
        uploads: { 'uploads@en': ['en1', 'en2'], 'uploads@jp': ['jp1', 'jp2'], 'uploads@kr': ['kr2'] },
        feeds: {},
        videos: {
            en1: finished('2026-01-01T00:00:00Z', 60),
            en2: finished('2026-02-01T00:00:00Z', 90),
            jp1: finished('2026-01-01T00:00:05Z', 60),
            jp2: finished('2026-02-01T00:00:05Z', 90),
            kr2: finished('2026-02-01T00:01:00Z', 91),
        },
    });

    const catalog = await updateGame({ ...GAME, voice: { jp: '@jp', kr: '@kr' } }, null, sources);

    assert.deepEqual(catalog.languages, ['jp', 'kr']);
    assert.deepEqual(Object.keys(catalog.channels.voices), ['jp', 'kr']);
    assert.deepEqual(
        catalog.pairs.map(pair => [pair.picture.id, Object.fromEntries(Object.entries(pair.voices).map(([language, voice]) => [language, voice.id]))]),
        [['en2', { jp: 'jp2', kr: 'kr2' }], ['en1', { jp: 'jp1' }]],
    );
});

test('a catalog from before several voice languages keeps its Japanese videos', async () => {
    const previous = {
        channels: {
            picture: { reference: '@en', id: 'idEN' },
            voice: { reference: '@jp', id: 'idJP' },
        },
        videos: {
            picture: { en1: { title: 't', publishedAt: '2026-01-01T00:00:00Z', duration: 600, captions: false } },
            voice: { jp1: { title: 't', publishedAt: '2026-01-01T00:00:00Z', duration: 600, captions: false } },
        },
        unavailable: [],
        pairs: [],
    };
    const { calls, ...sources } = fakeSources({
        uploads: { 'uploads@kr': [] },
        feeds: { idEN: ['en1'], idJP: ['jp1'] },
        videos: {},
    });

    const catalog = await updateGame({ ...GAME, voice: { jp: '@jp', kr: '@kr' } }, previous, sources);

    assert.deepEqual(calls.resolveChannel, ['@kr']);
    assert.equal(calls.fetchVideos.length, 0);
    assert.equal(catalog.channels.voices.jp.id, 'idJP');
    assert.equal(catalog.pairs[0].voices.jp.id, 'jp1');
    assert.equal('voice' in catalog.channels, false);
});

test('a single voice channel is the Japanese one', () => {
    assert.deepEqual(voiceChannels({ voice: '@jp' }), [['jp', '@jp']]);
    assert.deepEqual(voiceChannels({ voice: { kr: '@kr', jp: '@jp' } }), [['kr', '@kr'], ['jp', '@jp']]);
});

test('later runs read the feed and only fetch details for new videos', async () => {
    const previous = {
        channels: {
            picture: { reference: '@en', id: 'idEN', uploadsPlaylistId: 'uEN' },
            voices: { jp: { reference: '@jp', id: 'idJP', uploadsPlaylistId: 'uJP' } },
        },
        videos: {
            picture: { en1: { title: 't', publishedAt: '2026-01-01T00:00:00Z', duration: 60, captions: false } },
            voices: { jp: { jp1: { title: 't', publishedAt: '2026-01-01T00:00:00Z', duration: 60, captions: false } } },
        },
        unavailable: [],
    };
    const { calls, ...sources } = fakeSources({
        uploads: {},
        feeds: { idEN: ['en2', 'en1'], idJP: ['jp1'] },
        videos: { en2: finished('2026-02-01T00:00:00Z', 30) },
    });

    const catalog = await updateGame(GAME, previous, sources);

    assert.equal(calls.resolveChannel.length, 0);
    assert.deepEqual(calls.fetchVideos, [['en2']]);
    assert.ok(catalog.videos.picture.en2);
    assert.equal(catalog.pairs.length, 1);
});

test('nothing new in the feed means no API call at all', async () => {
    const previous = {
        channels: {
            picture: { reference: '@en', id: 'idEN' },
            voice: { reference: '@jp', id: 'idJP' },
        },
        videos: { picture: { en1: { ...finished('2026-01-01T00:00:00Z', 60), captions: false } }, voice: {} },
        unavailable: ['old'],
    };
    const { calls, ...sources } = fakeSources({
        uploads: {},
        feeds: { idEN: ['en1'], idJP: ['old'] },
        videos: {},
    });

    await updateGame(GAME, previous, sources);

    assert.equal(calls.fetchVideos.length, 0);
});

test('each video keeps whether it has subtitles, and older catalogs get the flag in one pass', async () => {
    const previous = {
        channels: {
            picture: { reference: '@en', id: 'idEN' },
            voices: { jp: { reference: '@jp', id: 'idJP' } },
        },
        videos: {
            picture: { en1: { title: 't', publishedAt: '2026-01-01T00:00:00Z', duration: 60 } },
            voices: { jp: { jp1: { title: 't', publishedAt: '2026-01-01T00:00:00Z', duration: 60 }, gone: { title: 't', publishedAt: '2026-01-01T00:00:00Z', duration: 9 } } },
        },
        unavailable: [],
    };
    const { calls, ...sources } = fakeSources({
        uploads: {},
        feeds: { idEN: ['en2', 'en1'], idJP: ['jp1'] },
        videos: {
            en1: { ...finished('2026-01-01T00:00:00Z', 60), captions: false },
            en2: { ...finished('2026-02-01T00:00:00Z', 30), captions: true },
            jp1: { ...finished('2026-01-01T00:00:00Z', 60), captions: true },
        },
    });

    const catalog = await updateGame(GAME, previous, sources);

    assert.deepEqual(calls.fetchVideos, [['en2'], ['en1'], ['jp1', 'gone']]);
    assert.equal(catalog.videos.picture.en1.captions, false);
    assert.equal(catalog.videos.picture.en2.captions, true);
    assert.equal(catalog.videos.voices.jp.jp1.captions, true);
    assert.equal(catalog.videos.voices.jp.gone.captions, false);
    assert.equal(catalog.pairs[0].voices.jp.captions, true);
});

test('premieres are left for a later run', async () => {
    const sources = fakeSources({
        uploads: { 'uploads@en': ['live'], 'uploads@jp': [] },
        feeds: {},
        videos: { live: { title: 't', publishedAt: '2026-01-01T00:00:00Z', duration: 0, finished: false } },
    });

    const catalog = await updateGame(GAME, null, sources);

    assert.deepEqual(catalog.videos.picture, {});
    assert.deepEqual(catalog.unavailable, []);
});

test('the subtitles setting of a game reaches its catalog', async () => {
    const sources = fakeSources({
        uploads: { 'uploads@en': [], 'uploads@jp': [] },
        feeds: {},
        videos: {},
    });

    const catalog = await updateGame({ ...GAME, subtitles: true }, null, sources);

    assert.equal(catalog.subtitles, true);
});

test('only short-length videos are checked for being Shorts', async () => {
    const { calls, ...sources } = fakeSources({
        uploads: { 'uploads@en': ['clip', 'trailer', 'long', 'unknown'], 'uploads@jp': ['jpClip'] },
        feeds: {},
        videos: {
            clip: finished('2026-01-01T00:00:00Z', 30),
            trailer: finished('2026-01-02T00:00:00Z', 120),
            long: finished('2026-01-03T00:00:00Z', 600),
            unknown: finished('2026-01-04T00:00:00Z', 45),
            jpClip: finished('2026-01-01T00:00:01Z', 30),
        },
        shorts: { clip: true, trailer: false, unknown: null },
    });

    const catalog = await updateGame(GAME, null, sources);

    assert.deepEqual(calls.checkShort.sort(), ['clip', 'trailer', 'unknown']);
    const { picture } = catalog.videos;
    assert.equal(picture.clip.short, true);
    assert.equal(picture.trailer.short, false);
    assert.equal(picture.long.short, false);
    assert.equal(picture.unknown.short, undefined);
    assert.equal(catalog.pairs[0].picture.short, true);
});

test('videos already classified are not checked again', async () => {
    const previous = {
        channels: {
            picture: { reference: '@en', id: 'idEN' },
            voice: { reference: '@jp', id: 'idJP' },
        },
        videos: { picture: { clip: { title: 't', publishedAt: '2026-01-01T00:00:00Z', duration: 30, short: true } }, voice: {} },
        unavailable: [],
    };
    const { calls, ...sources } = fakeSources({ uploads: {}, feeds: { idEN: ['clip'], idJP: [] }, videos: {} });

    await updateGame(GAME, previous, sources);

    assert.equal(calls.checkShort.length, 0);
});

test('each picture video is checked once for a large thumbnail', async () => {
    const { calls, ...sources } = fakeSources({
        uploads: { 'uploads@en': ['big', 'small', 'unknown'], 'uploads@jp': ['jp1'] },
        feeds: {},
        videos: {
            big: finished('2026-01-01T00:00:00Z', 600),
            small: finished('2026-01-02T00:00:00Z', 600),
            unknown: finished('2026-01-03T00:00:00Z', 600),
            jp1: finished('2026-01-01T00:00:01Z', 600),
        },
        maxres: { small: false, unknown: null },
    });

    const catalog = await updateGame(GAME, null, sources);

    assert.deepEqual(calls.checkMaxresThumbnail.sort(), ['big', 'small', 'unknown']);
    const { picture } = catalog.videos;
    assert.deepEqual([picture.big.maxres, picture.small.maxres, picture.unknown.maxres], [true, false, undefined]);
    assert.equal(catalog.pairs.find(pair => pair.picture.id === 'big').picture.maxres, true);

    const { calls: later, ...again } = fakeSources({ uploads: {}, feeds: { 'id@en': ['big'], 'id@jp': [] }, videos: {} });
    await updateGame(GAME, catalog, again);
    assert.deepEqual(later.checkMaxresThumbnail, ['unknown']);
});
