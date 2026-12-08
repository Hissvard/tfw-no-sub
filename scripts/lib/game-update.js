import { pairVideos } from './pairing.js';

const SIDES = ['picture', 'voice'];

/**
 * Brings one game's catalog up to date. The RSS feed tells which videos are new;
 * the Data API is only called for those (or for the full upload list the first time a channel is seen).
 */
export async function updateGame(game, previous, { api, fetchFeed }) {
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

    catalog.pairs = pairVideos(catalog.videos.picture, catalog.videos.voice, {
        matching: game.matching,
        manualPairs: game.pairs,
        ignore: game.ignore,
    });
    return catalog;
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
