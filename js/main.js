import { buildSearch, pairHref, pathWithinSite, readLocation, roundOffset } from './url.js';
import { forgetListPosition, listHrefFor, loadCatalog, openGameView, showGameList } from './catalog.js';
import { createPlayer, loadYouTubeApi } from './youtube.js';
import { SyncEngine, SyncStatus } from './sync.js';
import { Timeline } from './timeline.js';
import { describeLengthGap, describePlayerError, LandingView, PlayerView, showVoicePreference } from './ui.js';
import { collectLanguages, readPreferredLanguage, storePreferredLanguage } from './voices.js';
import { setUpFeedback } from './feedback.js';

const VOLUME_KEY = 'tfwnosub.volume';
const DEFAULT_VOLUME = 80;
const EDIT_HASH = '#edit';
const APP_NAME = 'TfwNoSub';

const readCurrentLocation = () => readLocation(pathWithinSite(location.pathname, document.baseURI), location.search);
const params = readCurrentLocation();
const currentView = chooseView(params, location.hash);
setUpFeedback(document.getElementById('feedback'), document.getElementById('feedback-open'));

// The edit link differs from the share link only by its hash, which doesn't reload the page by itself.
addEventListener('hashchange', () => {
    if (chooseView(readCurrentLocation(), location.hash) !== currentView) {
        location.reload();
    }
});

if (currentView === 'player') {
    openPlayer(params);
} else if (currentView === 'game') {
    // The list restores its own scroll position once it is drawn; the browser's would apply too early.
    history.scrollRestoration = 'manual';
    openGameView(document.getElementById('game'), params.game).then(({ catalog, redraw }) => {
        if (catalog) {
            showVoicePreference(catalog.languages, readPreferredLanguage(), language => {
                storePreferredLanguage(language);
                redraw();
            });
        }
    });
} else {
    openHome(params);
}

function chooseView({ complete, game, video, audio }, hash) {
    if (complete && hash !== EDIT_HASH) {
        return 'player';
    }
    if (game && !video && !audio) {
        return 'game';
    }
    return 'home';
}

function openHome(initial) {
    forgetListPosition();
    const home = document.getElementById('home');
    showGameList(home).then(games => {
        showVoicePreference(collectLanguages(games), readPreferredLanguage(), storePreferredLanguage);
    });
    new LandingView(home, {
        initial,
        onSubmit: pair => location.assign(buildSearch({
            ...pair,
            captionLang: initial.captionLang,
            debug: initial.debug,
        })),
    });
}

async function openPlayer({ video, audio, offset, captionLang, subtitles, showVoice, game, debug }) {
    // `offset` is always between the video shown and the voice heard: 0 when both are the same upload.
    const pair = { video, audio, offset, captionLang, subtitles, showVoice, game };
    const titles = { video: '', audio: '' };
    let lengthsChecked = false;
    // The voice language's uploads, from the game's list once it has loaded.
    let voices = {};
    let voiceLanguage = null;
    const shownVideo = () => (pair.showVoice ? pair.audio : pair.video);
    const shareUrl = () => new URL(pairHref(pair), document.baseURI).href;

    const view = new PlayerView(document.getElementById('player'), {
        debug,
        onStart: () => engine.start(),
        onUnblock: () => engine.unblock(),
        onResync: () => engine.resync(),
        onOffset: applyOffset,
        onNudge: delta => applyOffset(pair.offset + delta),
        onVolume: level => {
            engine.changeVolume(level);
            storeVolume(level);
        },
        onCopy: async () => {
            try {
                await navigator.clipboard.writeText(shareUrl());
                view.flashCopied(true);
            } catch {
                view.flashCopied(false);
            }
        },
        onShare: () => navigator.share({ title: document.title, url: shareUrl() }).catch(() => {}),
    });

    const engine = new SyncEngine({
        offset,
        onStatus: status => view.showStatus(status),
        onVolumeTakeover: level => {
            view.showVolume(level);
            storeVolume(level);
        },
        onTick: debug ? readout => view.showDebug(readout) : undefined,
    });

    const timeline = new Timeline(document.getElementById('timeline'), {
        getSnapshot: () => engine.snapshot(),
        onPreview: preview => view.showOffset(preview),
        onCommit: applyOffset,
        onNudge: delta => applyOffset(pair.offset + delta),
    });

    function applyOffset(next) {
        pair.offset = roundOffset(next);
        engine.changeOffset(pair.offset);
        showPair();
    }

    function showPair() {
        view.showSources({ video: shownVideo(), audio: pair.audio });
        view.showOffset(pair.offset);
        view.showEditHref(`${buildSearch(pair)}${EDIT_HASH}`);
        history.replaceState(null, '', pairHref({ ...pair, debug }));
    }

    /** Only for a video from a game's list, whose languages the list knows. */
    async function offerChoices() {
        let catalog;
        try {
            catalog = await loadCatalog(game);
        } catch {
            view.hideChoices();
            return;
        }
        voices = catalog.pairs.find(candidate => candidate.picture.id === video)?.voices ?? {};
        voiceLanguage = Object.keys(voices).find(language => voices[language].id === pair.audio) ?? null;
        if (!voiceLanguage) {
            view.hideChoices();
            return;
        }

        showVideoChoice();
        const available = catalog.languages.filter(language => Object.hasOwn(voices, language));
        if (available.length > 1) {
            view.showVoiceLanguages(available, voiceLanguage, language => switchVoice(language));
        } else {
            view.hideVoiceLanguages();
        }
    }

    function showVideoChoice() {
        view.showVideoChoice(voiceLanguage, pair.showVoice ? 'voice' : 'picture', choice => switchVideo(choice === 'voice'));
    }

    /** The English upload is synced at the list's offset; the voice's own upload needs none. */
    function switchVideo(showVoiceUpload) {
        if (showVoiceUpload === pair.showVoice) {
            return;
        }
        pair.showVoice = showVoiceUpload;
        pair.offset = showVoiceUpload ? 0 : voices[voiceLanguage].offset;
        titles.video = '';
        resetLengthCheck();
        engine.switchVideo(shownVideo(), pair.offset);
        showVideoChoice();
        showPair();
    }

    function switchVoice(language) {
        storePreferredLanguage(language);
        view.showVoiceLanguage(language);
        const voice = voices[language];
        if (voice.id === pair.audio) {
            return;
        }
        voiceLanguage = language;
        pair.audio = voice.id;
        pair.offset = pair.showVoice ? 0 : voice.offset;
        titles.audio = '';
        resetLengthCheck();
        if (pair.showVoice) {
            titles.video = '';
            engine.switchVideo(voice.id, pair.offset);
        }
        engine.switchAudio(voice.id, pair.offset);
        showVideoChoice();
        showPair();
    }

    function resetLengthCheck() {
        lengthsChecked = false;
        view.hideLengthWarning();
    }

    function fail(message) {
        engine.stop();
        view.showFailure(message);
    }

    // Durations can read 0 until a player has loaded its video, so this retries on every state change.
    function checkLengths(players) {
        if (lengthsChecked) {
            return;
        }
        const videoDuration = players.video?.getDuration?.() ?? 0;
        const audioDuration = players.audio?.getDuration?.() ?? 0;
        if (videoDuration <= 0 || audioDuration <= 0) {
            return;
        }
        lengthsChecked = true;
        const warning = describeLengthGap(videoDuration, audioDuration);
        if (warning) {
            view.showLengthWarning(warning);
        }
    }

    function refreshTitles(players) {
        for (const [role, player] of Object.entries(players)) {
            titles[role] ||= player?.getVideoData?.().title ?? '';
        }
        view.showTitles(titles);
        timeline.setTitles(titles);
        document.title = titles.video ? `${titles.video} · ${APP_NAME}` : APP_NAME;
    }

    if (game) {
        view.showBackLink(listHrefFor(game), 'Back to the list');
        view.showChoicesLoading();
    }
    view.showSources({ video: shownVideo(), audio });
    view.showOffset(offset);
    view.showEditHref(`${buildSearch(pair)}${EDIT_HASH}`);
    view.showVolume(readStoredVolume());
    view.showStatus(SyncStatus.WAITING);
    timeline.run();

    let YT;
    try {
        YT = await loadYouTubeApi();
    } catch {
        view.showFailure("The YouTube player didn't load. Check the connection, or a content blocker.");
        return;
    }

    const players = {};
    const commonVars = { playsinline: 1, rel: 0, modestbranding: 1, origin: location.origin };
    const captionVars = { cc_lang_pref: captionLang, hl: captionLang, ...(subtitles ? { cc_load_policy: 1 } : {}) };

    [players.video, players.audio] = await Promise.all([
        createPlayer(YT, 'video-player', {
            videoId: shownVideo(),
            playerVars: { ...commonVars, ...captionVars },
            events: {
                onStateChange: event => {
                    engine.handleVideoState(event.data);
                    refreshTitles(players);
                    checkLengths(players);
                },
                onPlaybackRateChange: event => engine.handleRateChange(event.data),
                onError: event => fail(describePlayerError('video', event.data)),
            },
        }),
        createPlayer(YT, 'audio-player', {
            videoId: audio,
            playerVars: { ...commonVars, controls: 0, disablekb: 1 },
            events: {
                onStateChange: event => {
                    engine.handleAudioState(event.data);
                    refreshTitles(players);
                    checkLengths(players);
                },
                onError: event => fail(describePlayerError('audio', event.data)),
            },
        }),
    ]);

    players.audio.getIframe().tabIndex = -1;
    players.audio.getIframe().title = 'Voice source (hidden)';
    engine.attach(players.video, players.audio);
    document.addEventListener('visibilitychange', () => engine.handleVisibilityChange(document.hidden));
    engine.changeVolume(readStoredVolume());
    refreshTitles(players);
    checkLengths(players);
    view.markReady();
    if (game) {
        offerChoices();
    }
}

function readStoredVolume() {
    try {
        const stored = localStorage.getItem(VOLUME_KEY);
        const level = Number(stored);
        return stored !== null && level >= 0 && level <= 100 ? level : DEFAULT_VOLUME;
    } catch {
        return DEFAULT_VOLUME;
    }
}

function storeVolume(level) {
    try {
        localStorage.setItem(VOLUME_KEY, String(level));
    } catch {
        // Storage can be unavailable (private mode, blocked cookies); the volume just won't be remembered.
    }
}
