const ISO_DURATION = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

export const DEFAULT_MATCHING = Object.freeze({
    maxPublishGapHours: 48,
    maxDurationGapSeconds: 10,
});

export function parseIsoDuration(text) {
    const match = ISO_DURATION.exec(text ?? '');
    if (!match) {
        return 0;
    }
    const [days, hours, minutes, seconds] = match.slice(1).map(part => Number(part ?? 0));
    return ((days * 24 + hours) * 60 + minutes) * 60 + seconds;
}

/**
 * Pairs each picture video with at most one voice video: same upload of one trailer on two channels
 * is published at almost the same time and runs almost the same length.
 * Manual pairs win over automatic ones; ignored IDs never pair.
 */
export function pairVideos(pictureVideos, voiceVideos, { matching = {}, manualPairs = [], ignore = [] } = {}) {
    const { maxPublishGapHours, maxDurationGapSeconds } = { ...DEFAULT_MATCHING, ...matching };
    const picture = new Map(Object.entries(pictureVideos));
    const voice = new Map(Object.entries(voiceVideos));
    const used = new Set(ignore);
    const pairs = [];

    for (const manual of manualPairs) {
        if (picture.has(manual.picture) && voice.has(manual.voice)) {
            pairs.push(toPair(manual.picture, manual.voice, picture, voice, manual.offset));
            used.add(manual.picture).add(manual.voice);
        }
    }

    const candidates = [];
    for (const [pictureId, pictureVideo] of picture) {
        for (const [voiceId, voiceVideo] of voice) {
            const publishGapHours = Math.abs(Date.parse(pictureVideo.publishedAt) - Date.parse(voiceVideo.publishedAt)) / 3_600_000;
            const durationGap = Math.abs(pictureVideo.duration - voiceVideo.duration);
            if (publishGapHours <= maxPublishGapHours && durationGap <= maxDurationGapSeconds) {
                const score = publishGapHours / maxPublishGapHours + durationGap / maxDurationGapSeconds;
                candidates.push({ pictureId, voiceId, score });
            }
        }
    }

    candidates.sort((a, b) => a.score - b.score);
    for (const { pictureId, voiceId } of candidates) {
        if (!used.has(pictureId) && !used.has(voiceId)) {
            pairs.push(toPair(pictureId, voiceId, picture, voice));
            used.add(pictureId).add(voiceId);
        }
    }

    return pairs.sort((a, b) => Date.parse(b.picture.publishedAt) - Date.parse(a.picture.publishedAt));
}

function toPair(pictureId, voiceId, picture, voice, offset) {
    const pictureVideo = picture.get(pictureId);
    const voiceVideo = voice.get(voiceId);
    return {
        picture: { id: pictureId, ...pictureVideo },
        voice: { id: voiceId, ...voiceVideo },
        // A longer voice upload usually means a longer intro; a manual offset overrides the guess.
        offset: offset ?? voiceVideo.duration - pictureVideo.duration,
    };
}
