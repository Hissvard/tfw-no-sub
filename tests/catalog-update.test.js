import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFeed } from '../scripts/lib/rss.js';
import { updateGame } from '../scripts/lib/game-update.js';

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

function fakeSources({ uploads, feeds, videos }) {
    const calls = { resolveChannel: [], listUploadIds: [], fetchVideos: [], fetchFeed: [] };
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
    return { api, fetchFeed, calls };
}

const finished = (publishedAt, duration) => ({ title: 't', publishedAt, duration, finished: true });

test('first run backfills both channels from their full upload lists', async () => {
    const { api, fetchFeed, calls } = fakeSources({
        uploads: { 'uploads@en': ['en1'], 'uploads@jp': ['jp1', 'gone'] },
        feeds: {},
        videos: {
            en1: finished('2026-01-01T00:00:00Z', 60),
            jp1: finished('2026-01-01T00:00:02Z', 61),
        },
    });

    const catalog = await updateGame(GAME, null, { api, fetchFeed });

    assert.deepEqual(calls.resolveChannel, ['@en', '@jp']);
    assert.equal(catalog.subtitles, false);
    assert.equal(calls.fetchFeed.length, 0);
    assert.deepEqual(catalog.unavailable, ['gone']);
    assert.deepEqual(catalog.pairs.map(pair => [pair.picture.id, pair.voice.id, pair.offset]), [['en1', 'jp1', 0]]);
});

test('later runs read the feed and only fetch details for new videos', async () => {
    const previous = {
        channels: {
            picture: { reference: '@en', id: 'idEN', uploadsPlaylistId: 'uEN' },
            voice: { reference: '@jp', id: 'idJP', uploadsPlaylistId: 'uJP' },
        },
        videos: {
            picture: { en1: { title: 't', publishedAt: '2026-01-01T00:00:00Z', duration: 60 } },
            voice: { jp1: { title: 't', publishedAt: '2026-01-01T00:00:00Z', duration: 60 } },
        },
        unavailable: [],
    };
    const { api, fetchFeed, calls } = fakeSources({
        uploads: {},
        feeds: { idEN: ['en2', 'en1'], idJP: ['jp1'] },
        videos: { en2: finished('2026-02-01T00:00:00Z', 30) },
    });

    const catalog = await updateGame(GAME, previous, { api, fetchFeed });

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
        videos: { picture: { en1: finished('2026-01-01T00:00:00Z', 60) }, voice: {} },
        unavailable: ['old'],
    };
    const { api, fetchFeed, calls } = fakeSources({
        uploads: {},
        feeds: { idEN: ['en1'], idJP: ['old'] },
        videos: {},
    });

    await updateGame(GAME, previous, { api, fetchFeed });

    assert.equal(calls.fetchVideos.length, 0);
});

test('premieres are left for a later run', async () => {
    const { api, fetchFeed } = fakeSources({
        uploads: { 'uploads@en': ['live'], 'uploads@jp': [] },
        feeds: {},
        videos: { live: { title: 't', publishedAt: '2026-01-01T00:00:00Z', duration: 0, finished: false } },
    });

    const catalog = await updateGame(GAME, null, { api, fetchFeed });

    assert.deepEqual(catalog.videos.picture, {});
    assert.deepEqual(catalog.unavailable, []);
});

test('the subtitles setting of a game reaches its catalog', async () => {
    const { api, fetchFeed } = fakeSources({
        uploads: { 'uploads@en': [], 'uploads@jp': [] },
        feeds: {},
        videos: {},
    });

    const catalog = await updateGame({ ...GAME, subtitles: true }, null, { api, fetchFeed });

    assert.equal(catalog.subtitles, true);
});
