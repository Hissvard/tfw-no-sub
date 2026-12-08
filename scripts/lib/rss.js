const FEED_URL = 'https://www.youtube.com/feeds/videos.xml?channel_id=';
const ENTRY = /<entry>([\s\S]*?)<\/entry>/g;

/** The feed only lists a channel's latest 15 uploads, which is enough to notice new ones. */
export async function fetchFeed(channelId) {
    const response = await fetch(`${FEED_URL}${encodeURIComponent(channelId)}`);
    if (!response.ok) {
        throw new Error(`RSS feed of ${channelId} answered ${response.status}`);
    }
    return parseFeed(await response.text());
}

export function parseFeed(xml) {
    return [...xml.matchAll(ENTRY)].map(([, entry]) => ({
        id: tagText(entry, 'yt:videoId'),
        title: decodeEntities(tagText(entry, 'title')),
        publishedAt: tagText(entry, 'published'),
    })).filter(entry => entry.id);
}

function tagText(xml, tag) {
    const match = new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(xml);
    return match ? match[1].trim() : '';
}

function decodeEntities(text) {
    return text
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
}
