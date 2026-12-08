const API_URL = 'https://www.youtube.com/iframe_api';

let apiPromise = null;

export const PlayerState = Object.freeze({
    UNSTARTED: -1,
    ENDED: 0,
    PLAYING: 1,
    PAUSED: 2,
    BUFFERING: 3,
    CUED: 5,
});

export function loadYouTubeApi() {
    apiPromise ??= new Promise((resolve, reject) => {
        if (window.YT?.Player) {
            resolve(window.YT);
            return;
        }
        window.onYouTubeIframeAPIReady = () => resolve(window.YT);

        const script = document.createElement('script');
        script.src = API_URL;
        script.onerror = () => reject(new Error('The YouTube IFrame API did not load.'));
        document.head.append(script);
    });
    return apiPromise;
}

export function createPlayer(YT, elementId, { videoId, playerVars, events = {} }) {
    return new Promise(resolve => {
        new YT.Player(elementId, {
            videoId,
            width: '100%',
            height: '100%',
            playerVars,
            events: { ...events, onReady: event => resolve(event.target) },
        });
    });
}
