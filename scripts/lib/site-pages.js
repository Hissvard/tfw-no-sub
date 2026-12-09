import { thumbnailUrl } from './thumbnails.js';

const SITE_NAME = 'TfwNoSub';
const LANGUAGE_NAMES = { jp: 'Japanese', kr: 'Korean', cn: 'Chinese', en: 'English' };
const REPLACED_META = /^[ \t]*<meta (?:name="description"|property="og:[^"]*"|name="twitter:[^"]*")[^>]*>\r?\n/gm;
const CHARSET = '<meta charset="utf-8">';

/** The 16:9 thumbnail when the catalog found one, otherwise the 4:3 one every video has. */
export function previewImage(id, maxres) {
    return thumbnailUrl(id, maxres ? 'maxresdefault' : 'hqdefault');
}

/**
 * Link previews (Discord, Telegram, ...) only read the HTML the server sends, so each page carries its own tags.
 * Pages live two folders below the root; the base URL makes every relative URL of the app resolve from the root.
 */
export function pageWithMeta(html, { title, description, image, base = null }) {
    const tags = [
        ...(base ? [`<base href="${escapeHtml(base)}">`] : []),
        `<meta name="description" content="${escapeHtml(description)}">`,
        `<meta property="og:site_name" content="${SITE_NAME}">`,
        '<meta property="og:type" content="website">',
        `<meta property="og:title" content="${escapeHtml(title)}">`,
        `<meta property="og:description" content="${escapeHtml(description)}">`,
        ...(image ? [
            `<meta property="og:image" content="${escapeHtml(image)}">`,
            '<meta name="twitter:card" content="summary_large_image">',
        ] : []),
    ];
    const withoutOld = html.replace(REPLACED_META, '');
    if (!withoutOld.includes(CHARSET)) {
        throw new Error(`The page template has no ${CHARSET} to put the tags after.`);
    }
    // Functions as replacements, so a `$` in a video title is not read as a replacement pattern.
    return withoutOld
        .replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)}</title>`)
        .replace(CHARSET, () => [CHARSET, ...tags].join('\n    '));
}

export function gamePageMeta(game, image) {
    const count = game.pairCount === 1 ? '1 video' : `${game.pairCount} videos`;
    return {
        title: `${game.name} · ${SITE_NAME}`,
        description: `${count} with the ${describeLanguages(game.languages ?? ['jp'])} voice, kept in sync.`,
        image,
    };
}

export function videoPageMeta(pair, gameName, languages, image) {
    const available = languages.filter(language => Object.hasOwn(pair.voices, language));
    return {
        title: pair.picture.title,
        description: `${gameName}, with the ${describeLanguages(available)} voice.`,
        image,
    };
}

function describeLanguages(languages) {
    const names = languages.map(language => LANGUAGE_NAMES[language] ?? language.toUpperCase());
    return names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0] ?? 'original';
}

function escapeHtml(text) {
    return String(text)
        .replaceAll('&', '&amp;')
        .replaceAll('"', '&quot;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;');
}
