import { pairVideos } from './pairing.js';
import { SHORT_MAX_SECONDS } from './shorts.js';

// Spreads the first checks of a big channel over a few runs instead of one burst of requests.
const MAX_CHECKS_PER_RUN = 2500;
const CHECK_CONCURRENCY = 8;
const DEFAULT_VOICE_LANGUAGE = 'jp';

/** `voice` is a single channel (Japanese) or one channel per language, in the order they are offered. */
export function voiceChannels(game) {
    return typeof game.voice === 'string' ? [[DEFAULT_VOICE_LANGUAGE, game.voice]] : Object.entries(game.voice ?? {});
}

/**
 * Brings one game's catalog up to date. The RSS feed tells which videos are new;
 * the Data API is only called for those (or for the full upload list the first time a channel is seen).
 */
export async function updateGame(game, previous, sources) {
    const voices = voiceChannels(game);
    const unavailable = [...(previous?.unavailable ?? [])];

    const picture = await updateChannel(game.picture, previousPicture(previous), unavailable, sources);
    const voiceSides = {};
    for (const [language, reference] of voices) {
        voiceSides[language] = await updateChannel(reference, previousVoice(previous, reference), unavailable, sources);
    }

    await classifyShorts(picture.videos, sources.checkShort);
    await checkEach(picture.videos, 'maxres', sources.checkMaxresThumbnail);

    const catalog = {
        slug: game.slug,
        name: game.name,
        subtitles: Boolean(game.subtitles),
        languages: voices.map(([language]) => language),
        channels: { picture: picture.channel, voices: {} },
        videos: { picture: picture.videos, voices: {} },
        unavailable,
    };
    for (const [language, side] of Object.entries(voiceSides)) {
        catalog.channels.voices[language] = side.channel;
        catalog.videos.voices[language] = side.videos;
    }

    catalog.pairs = mergeVoices(catalog.languages.map(language => [
        language,
        pairVideos(picture.videos, catalog.videos.voices[language], {
            matching: game.matching,
            manualPairs: game.pairs,
            ignore: game.ignore,
        }),
    ]));
    return catalog;
}

/** One entry per picture video, with the voice it got in each language that has one. */
export function mergeVoices(pairsByLanguage) {
    const merged = new Map();
    for (const [language, pairs] of pairsByLanguage) {
        for (const { picture, voice, offset } of pairs) {
            if (!merged.has(picture.id)) {
                merged.set(picture.id, { picture, voices: {} });
            }
            merged.get(picture.id).voices[language] = { ...voice, offset };
        }
    }
    return [...merged.values()].sort((a, b) => Date.parse(b.picture.publishedAt) - Date.parse(a.picture.publishedAt));
}

async function updateChannel(reference, previous, unavailable, { api, fetchFeed }) {
    let channel = previous?.channel;
    let videos = { ...previous?.videos };
    let candidateIds;

    if (channel?.reference !== reference) {
        channel = { reference, ...(await api.resolveChannel(reference)) };
        videos = {};
        candidateIds = await api.listUploadIds(channel.uploadsPlaylistId);
    } else {
        candidateIds = (await fetchFeed(channel.id)).map(entry => entry.id);
    }

    const newIds = candidateIds.filter(id => !(id in videos) && !unavailable.includes(id));
    if (newIds.length > 0) {
        await addVideos(api, newIds, videos, unavailable);
    }
    await fillMissingCaptions(api, videos);
    return { channel, videos };
}

function previousPicture(previous) {
    return previous ? { channel: previous.channels?.picture, videos: previous.videos?.picture } : null;
}

/**
 * Found by channel rather than by language, so a channel keeps its videos when its language key is renamed.
 * Catalogs from before games had several voice languages hold their only voice channel in `voice`.
 */
function previousVoice(previous, reference) {
    const channels = previous?.channels?.voices ?? { legacy: previous?.channels?.voice };
    const videos = previous?.videos?.voices ?? { legacy: previous?.videos?.voice };
    const language = Object.keys(channels).find(key => channels[key]?.reference === reference);
    return language ? { channel: channels[language], videos: videos[language] } : null;
}

/** A pair is a Short when the video side is: that's the one the page shows. */
async function classifyShorts(videos, checkShort) {
    for (const video of Object.values(videos)) {
        if (video.short === undefined && video.duration > SHORT_MAX_SECONDS) {
            video.short = false;
        }
    }
    await checkEach(videos, 'short', checkShort);
}

/** Sets `field` on each video that doesn't have it yet. A null answer leaves it unset, for a later run. */
async function checkEach(videos, field, check) {
    const queue = Object.keys(videos).filter(id => videos[id][field] === undefined).slice(0, MAX_CHECKS_PER_RUN);
    const worker = async () => {
        for (let id = queue.shift(); id; id = queue.shift()) {
            const answer = await check(id).catch(() => null);
            if (answer !== null) {
                videos[id][field] = answer;
            }
        }
    };
    await Promise.all(Array.from({ length: CHECK_CONCURRENCY }, worker));
}

async function addVideos(api, ids, known, unavailable) {
    const details = await api.fetchVideos(ids);
    const returned = new Set(details.map(video => video.id));

    for (const { id, title, publishedAt, duration, finished, captions } of details) {
        // Premieres and live streams have no final duration yet: leave them out so a later run picks them up.
        if (finished) {
            known[id] = { title, publishedAt, duration, captions: captions === true };
        }
    }
    unavailable.push(...ids.filter(id => !returned.has(id)));
}

/**
 * Videos added before the catalog kept `captions` get it in one pass, 50 per API unit.
 * A video YouTube no longer returns has no subtitles to show either.
 */
async function fillMissingCaptions(api, videos) {
    const ids = Object.keys(videos).filter(id => videos[id].captions === undefined);
    if (ids.length === 0) {
        return;
    }
    const details = new Map((await api.fetchVideos(ids)).map(video => [video.id, video]));
    for (const id of ids) {
        videos[id].captions = details.get(id)?.captions === true;
    }
}
