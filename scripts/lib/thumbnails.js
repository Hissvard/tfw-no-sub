export const thumbnailUrl = (id, size) => `https://i.ytimg.com/vi/${id}/${size}.jpg`;

/**
 * maxresdefault (16:9) only exists for some uploads; hqdefault always does, letterboxed to 4:3.
 * Returns null when the answer is neither found nor missing, so a later run retries.
 */
export async function checkMaxresThumbnail(id) {
    const response = await fetch(thumbnailUrl(encodeURIComponent(id), 'maxresdefault'), { method: 'HEAD' });
    if (response.ok) {
        return true;
    }
    if (response.status === 404) {
        return false;
    }
    return null;
}
