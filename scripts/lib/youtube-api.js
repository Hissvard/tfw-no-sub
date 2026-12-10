import { parseIsoDuration } from './pairing.js';

const API_BASE = 'https://www.googleapis.com/youtube/v3/';
const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
const PAGE_SIZE = 50;

/** YouTube Data API v3. Every call used here costs 1 quota unit per page of up to 50 items. */
export class YouTubeApi {
    #key;

    constructor(key) {
        this.#key = key;
    }

    async resolveChannel(reference) {
        const filter = CHANNEL_ID.test(reference) ? { id: reference } : { forHandle: reference };
        const { items = [] } = await this.#get('channels', { part: 'snippet,contentDetails', ...filter });
        if (items.length === 0) {
            throw new Error(`No YouTube channel found for ${reference}`);
        }
        const [channel] = items;
        return {
            id: channel.id,
            title: channel.snippet.title,
            uploadsPlaylistId: channel.contentDetails.relatedPlaylists.uploads,
        };
    }

    /** Newest first; `maxPages` stops after that many pages of 50. */
    async listUploadIds(uploadsPlaylistId, maxPages = Infinity) {
        const ids = [];
        let pageToken;
        let pages = 0;
        do {
            const page = await this.#get('playlistItems', {
                part: 'contentDetails',
                playlistId: uploadsPlaylistId,
                maxResults: PAGE_SIZE,
                ...(pageToken ? { pageToken } : {}),
            });
            ids.push(...page.items.map(item => item.contentDetails.videoId));
            pageToken = page.nextPageToken;
            pages += 1;
        } while (pageToken && pages < maxPages);
        return ids;
    }

    /** Returns details only for videos YouTube still serves; private or removed ones are simply missing. */
    async fetchVideos(ids) {
        const videos = [];
        for (let start = 0; start < ids.length; start += PAGE_SIZE) {
            const { items = [] } = await this.#get('videos', {
                part: 'snippet,contentDetails',
                id: ids.slice(start, start + PAGE_SIZE).join(','),
                maxResults: PAGE_SIZE,
            });
            videos.push(...items.map(item => ({
                id: item.id,
                title: item.snippet.title,
                publishedAt: item.snippet.publishedAt,
                duration: parseIsoDuration(item.contentDetails.duration),
                finished: item.snippet.liveBroadcastContent === 'none',
                // Subtitles the channel uploaded, in any language; YouTube's automatic ones don't count.
                captions: item.contentDetails.caption === 'true',
            })));
        }
        return videos;
    }

    async #get(resource, params) {
        const query = new URLSearchParams({ ...params, key: this.#key });
        const response = await fetch(`${API_BASE}${resource}?${query}`);
        const body = await response.json();
        if (!response.ok) {
            throw new Error(`YouTube API ${resource} answered ${response.status}: ${body.error?.message ?? 'no details'}`);
        }
        return body;
    }
}
