import { pairVideos } from './pairing.js';
import { SHORT_MAX_SECONDS } from './shorts.js';

const SIDES = ['picture', 'voice'];
// Spreads the first classification of a big channel over a few runs instead of one burst of requests.
const MAX_SHORT_CHECKS_PER_RUN = 2500;
const SHORT_CHECK_CONCURRENCY = 8;

/**
 * Brings one game's catalog up to date. The RSS feed tells which videos are new;
 * the Data API is only called for those (or for the full upload list the first time a channel is seen).
 */
export async function updateGame(game, previous, { api, fetchFeed, checkShort }) {
    const catalog = {
        slug: game.slug,
        name: game.name,
        subtitles: Boolean(game.subtitles),
        channels: { ...previous?.channels },
        videos: { picture: { ...previous?.videos?.picture }, voice: { ...previous?.videos?.voice } },
        unavailable: [...(previous?.unavailable ?? [])],
    };

    for (const side of SIDES) {
        const reference = game[side];
        let candidateIds;

        if (catalog.channels[side]?.reference !== reference) {
            const channel = await api.resolveChannel(reference);
            catalog.channels[side] = { reference, ...channel };
            catalog.videos[side] = {};
            candidateIds = await api.listUploadIds(channel.uploadsPlaylistId);
        } else {
            candidateIds = (await fetchFeed(catalog.channels[side].id)).map(entry => entry.id);
        }

        const known = catalog.videos[side];
        const newIds = candidateIds.filter(id => !(id in known) && !catalog.unavailable.includes(id));
        if (newIds.length > 0) {
            await addVideos(api, newIds, known, catalog.unavailable);
        }
    }

    await classifyShorts(catalog.videos.picture, checkShort);

    catalog.pairs = pairVideos(catalog.videos.picture, catalog.videos.voice, {
        matching: game.matching,
        manualPairs: game.pairs,
        ignore: game.ignore,
    });
    return catalog;
}

/** A pair is a Short when the video side is: that's the one the page shows. */
async function classifyShorts(videos, checkShort) {
    const pending = [];
    for (const [id, video] of Object.entries(videos)) {
        if (video.short !== undefined) {
            continue;
        }
        if (video.duration > SHORT_MAX_SECONDS) {
            video.short = false;
        } else {
            pending.push(id);
        }
    }

    const queue = pending.slice(0, MAX_SHORT_CHECKS_PER_RUN);
    const worker = async () => {
        for (let id = queue.shift(); id; id = queue.shift()) {
            const short = await checkShort(id).catch(() => null);
            if (short !== null) {
                videos[id].short = short;
            }
        }
    };
    await Promise.all(Array.from({ length: SHORT_CHECK_CONCURRENCY }, worker));
}

async function addVideos(api, ids, known, unavailable) {
    const details = await api.fetchVideos(ids);
    const returned = new Set(details.map(video => video.id));

    for (const { id, title, publishedAt, duration, finished } of details) {
        // Premieres and live streams have no final duration yet: leave them out so a later run picks them up.
        if (finished) {
            known[id] = { title, publishedAt, duration };
        }
    }
    unavailable.push(...ids.filter(id => !returned.has(id)));
}
