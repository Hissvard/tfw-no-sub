const SHORTS_URL = 'https://www.youtube.com/shorts/';

/** Shorts can't be longer than this, so anything longer is a regular video without asking YouTube. */
export const SHORT_MAX_SECONDS = 180;

/**
 * The Data API has no "is a Short" field. youtube.com/shorts/<id> answers 200 for a Short
 * and redirects to /watch for any other video, which is the most reliable signal available.
 * Returns null when the answer is anything else (rate limit, consent page), so a later run retries.
 */
export async function checkShort(id) {
    const response = await fetch(`${SHORTS_URL}${encodeURIComponent(id)}`, {
        method: 'HEAD',
        redirect: 'manual',
        headers: {
            // Skips the cookie consent page YouTube shows to requests from the EU.
            cookie: 'SOCS=CAI',
            'user-agent': 'Mozilla/5.0',
        },
    });
    if (response.status === 200) {
        return true;
    }
    if (response.status >= 300 && response.status < 400 && /\/watch\b/.test(response.headers.get('location') ?? '')) {
        return false;
    }
    return null;
}
