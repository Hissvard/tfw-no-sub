const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const OFFSET = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;
const CAPTION_LANG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const GAME_SLUG = /^[a-z0-9-]{1,64}$/;

const YOUTUBE_HOSTS = new Set([
    'youtube.com',
    'www.youtube.com',
    'm.youtube.com',
    'music.youtube.com',
    'youtu.be',
    'youtube-nocookie.com',
    'www.youtube-nocookie.com',
]);
const ID_PATH_PREFIXES = new Set(['shorts', 'embed', 'live']);

export const DEFAULT_OFFSET = 0;
export const DEFAULT_CAPTION_LANG = 'en';

export function parseVideoId(input) {
    const text = String(input ?? '').trim();
    if (VIDEO_ID.test(text)) {
        return text;
    }

    const url = toUrl(text);
    if (!url || !YOUTUBE_HOSTS.has(url.hostname.toLowerCase())) {
        return null;
    }

    const candidate = idFromUrl(url);
    return VIDEO_ID.test(candidate ?? '') ? candidate : null;
}

export function parseOffset(input) {
    const text = String(input ?? '').trim().replace(',', '.');
    if (text === '') {
        return DEFAULT_OFFSET;
    }
    if (!OFFSET.test(text)) {
        return null;
    }
    return roundOffset(Number(text));
}

export function roundOffset(value) {
    // `|| 0` turns -0 into 0, so it never renders as "-0".
    return Math.round(value * 100) / 100 || 0;
}

export function formatOffset(offset) {
    return String(roundOffset(offset));
}

export function parseCaptionLang(input) {
    const text = String(input ?? '').trim();
    return CAPTION_LANG.test(text) ? text : DEFAULT_CAPTION_LANG;
}

export function parseGameSlug(input) {
    const text = String(input ?? '').trim();
    return GAME_SLUG.test(text) ? text : null;
}

export function readParams(search) {
    const params = new URLSearchParams(search);
    const video = parseVideoId(params.get('v'));
    const audio = parseVideoId(params.get('a'));
    const offset = parseOffset(params.get('o'));

    return {
        video,
        audio,
        offset,
        captionLang: parseCaptionLang(params.get('cc')),
        game: parseGameSlug(params.get('g')),
        subtitles: params.get('subs') === '1',
        debug: params.get('debug') === '1',
        complete: Boolean(video && audio && offset !== null),
    };
}

export function buildSearch({
    video,
    audio,
    offset = DEFAULT_OFFSET,
    captionLang = DEFAULT_CAPTION_LANG,
    subtitles = false,
    game = null,
    debug = false,
}) {
    const params = new URLSearchParams({ v: video, a: audio });

    if (roundOffset(offset) !== DEFAULT_OFFSET) {
        params.set('o', formatOffset(offset));
    }
    if (captionLang !== DEFAULT_CAPTION_LANG) {
        params.set('cc', captionLang);
    }
    if (subtitles) {
        params.set('subs', '1');
    }
    if (game) {
        params.set('g', game);
    }
    if (debug) {
        params.set('debug', '1');
    }

    return `?${params}`;
}

export function youtubeVideoUrl(id) {
    return `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
}

export function youtubeChannelUrl(channelId) {
    return `https://www.youtube.com/channel/${encodeURIComponent(channelId)}`;
}

export function buildGameSearch(game) {
    return `?${new URLSearchParams({ g: game })}`;
}

function toUrl(text) {
    try {
        return new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    } catch {
        return null;
    }
}

function idFromUrl(url) {
    const segments = url.pathname.split('/').filter(Boolean);

    if (url.hostname.toLowerCase() === 'youtu.be') {
        return segments[0];
    }
    if (segments[0] === 'watch') {
        return url.searchParams.get('v');
    }
    if (ID_PATH_PREFIXES.has(segments[0])) {
        return segments[1];
    }
    return null;
}
