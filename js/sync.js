import { PlayerState } from './youtube.js';

const TICK_MS = 250;
const DRIFT_TOLERANCE_S = 0.25;
const SEEK_JUMP_S = 1;
const RESYNC_COOLDOWN_MS = 1000;
const MAX_RESYNC_COOLDOWN_MS = 4000;
const AUDIO_START_GRACE_MS = 1500;
const AUDIO_STALL_GRACE_MS = 500;
const END_MARGIN_S = 0.1;
const MAX_SEEK_BIAS_S = 0.5;
const SEEK_BIAS_LEARNING_RATE = 0.5;
const CATCH_UP_COOLDOWN_MS = 1500;

export const SyncStatus = Object.freeze({
    WAITING: 'waiting',
    SYNCED: 'synced',
    RESYNCING: 'resyncing',
    BLOCKED: 'blocked',
    ERROR: 'error',
});

/**
 * The video player is the master; the audio player is moved to follow it.
 * audioTime = videoTime + offset.
 */
export class SyncEngine {
    #video = null;
    #audio = null;
    #offset;
    #onStatus;
    #onVolumeTakeover;
    #onTick;

    #status = SyncStatus.WAITING;
    #started = false;
    #blocked = false;
    #masterState = PlayerState.UNSTARTED;
    #holdingMaster = false;
    #backgrounded = false;
    #catchingUp = false;
    #lastSample = null;
    #cooldownUntil = 0;
    #consecutiveResyncs = 0;
    #seekBias = 0;
    #measureSeekLanding = false;
    #lastResyncReason = '';

    #tickTimer = null;
    #stallTimer = null;
    #startCheckTimer = null;

    constructor({ offset = 0, onStatus = () => {}, onVolumeTakeover = () => {}, onTick = () => {} } = {}) {
        this.#offset = offset;
        this.#onStatus = onStatus;
        this.#onVolumeTakeover = onVolumeTakeover;
        this.#onTick = onTick;
    }

    attach(video, audio) {
        this.#video = video;
        this.#audio = audio;
        video.mute();
        this.#tickTimer = setInterval(() => this.#tick(), TICK_MS);
    }

    /** Must run inside a click handler: browsers only let audible playback start from a user gesture. */
    start() {
        this.#started = true;
        this.#blocked = false;
        this.#video.playVideo();
        this.#requestAudioPlay();
    }

    /** Must run inside a click handler, for the same reason as start(). */
    unblock() {
        this.#blocked = false;
        this.#align('unblocked');
    }

    resync() {
        if (!this.#started) {
            return;
        }
        this.#blocked = false;
        this.#consecutiveResyncs = 0;
        this.#align('manual');
    }

    changeOffset(offset) {
        this.#offset = offset;
        if (this.#started) {
            this.#consecutiveResyncs = 0;
            this.#align('offset');
        }
    }

    /** Swaps the voice for another upload of the same video, picking up where the picture is. */
    switchAudio(videoId, offset) {
        this.#offset = offset;
        this.#consecutiveResyncs = 0;
        this.#lastResyncReason = 'voice switched';
        const startSeconds = Math.max(0, this.#video.getCurrentTime() + offset);

        if (this.#masterState === PlayerState.PLAYING) {
            // The new video starts playing on its own; the cooldown leaves it time to load before drift is measured.
            this.#cooldownUntil = performance.now() + RESYNC_COOLDOWN_MS;
            this.#audio.loadVideoById({ videoId, startSeconds });
        } else {
            this.#audio.cueVideoById({ videoId, startSeconds });
        }
    }

    /** Swaps the picture for another upload of the same video, from the same moment; the voice then follows it. */
    switchVideo(videoId, offset) {
        this.#offset = offset;
        this.#consecutiveResyncs = 0;
        this.#lastResyncReason = 'video switched';
        const startSeconds = this.#video.getCurrentTime();
        this.#cooldownUntil = performance.now() + RESYNC_COOLDOWN_MS;

        if (this.#masterState === PlayerState.PLAYING) {
            this.#video.loadVideoById({ videoId, startSeconds });
        } else {
            this.#video.cueVideoById({ videoId, startSeconds });
        }
    }

    changeVolume(level) {
        this.#audio.setVolume(level);
        if (level === 0) {
            this.#audio.mute();
        } else {
            this.#audio.unMute();
        }
    }

    stop() {
        clearInterval(this.#tickTimer);
        clearTimeout(this.#stallTimer);
        clearTimeout(this.#startCheckTimer);
        this.#video?.pauseVideo();
        this.#audio?.pauseVideo();
        this.#setStatus(SyncStatus.ERROR);
    }

    snapshot() {
        const attached = Boolean(this.#video && this.#audio);
        return {
            offset: this.#offset,
            started: this.#started,
            playing: this.#masterState === PlayerState.PLAYING,
            rate: attached ? this.#video.getPlaybackRate() : 1,
            videoTime: attached ? this.#video.getCurrentTime() : 0,
            videoDuration: attached ? this.#video.getDuration() : 0,
            audioTime: attached ? this.#audio.getCurrentTime() : 0,
            audioDuration: attached ? this.#audio.getDuration() : 0,
        };
    }

    /**
     * Browsers pause muted, video-only playback in hidden tabs (and in covered windows on Windows).
     * The picture is muted on purpose, so while hidden the voice keeps playing on its own,
     * and the picture catches up with it when the page is visible again.
     */
    handleVisibilityChange(hidden) {
        if (!this.#video || !this.#started) {
            return;
        }
        if (hidden) {
            this.#backgrounded = this.#masterState === PlayerState.PLAYING;
            return;
        }
        if (!this.#backgrounded) {
            return;
        }
        this.#backgrounded = false;
        this.#catchingUp = true;
        this.#lastResyncReason = 'back to the page';
        this.#cooldownUntil = performance.now() + CATCH_UP_COOLDOWN_MS;

        if (this.#audio.getPlayerState() === PlayerState.PLAYING) {
            this.#video.seekTo(Math.max(0, this.#audio.getCurrentTime() - this.#offset), true);
        }
        this.#video.playVideo();
    }

    handleVideoState(state) {
        if (!this.#video) {
            return;
        }
        this.#masterState = state;
        this.#lastSample = null;

        const ignoredPause = this.#backgrounded && state === PlayerState.PAUSED;
        const ignoredBuffering = (this.#backgrounded || this.#catchingUp) && state === PlayerState.BUFFERING;
        if (ignoredPause || ignoredBuffering) {
            return;
        }

        switch (state) {
            case PlayerState.PLAYING:
                this.#started = true;
                // After a hold or a catch-up the voice is already where it should be: re-seeking it would undo that.
                if (this.#holdingMaster || this.#catchingUp) {
                    this.#holdingMaster = false;
                    this.#catchingUp = false;
                    this.#requestAudioPlay();
                    return;
                }
                this.#align('play');
                break;
            case PlayerState.PAUSED:
                // While holding, this pause is ours (the audio is buffering), not the user's.
                if (this.#holdingMaster) {
                    return;
                }
                this.#audio.pauseVideo();
                this.#align('pause');
                break;
            case PlayerState.BUFFERING:
            case PlayerState.ENDED:
                this.#audio.pauseVideo();
                break;
        }
    }

    handleAudioState(state) {
        if (!this.#audio) {
            return;
        }
        if (state === PlayerState.BUFFERING && this.#masterState === PlayerState.PLAYING) {
            // Short stalls right after our own seeks are normal; only hold the picture for a real stall.
            this.#stallTimer ??= setTimeout(() => this.#holdMasterIfStalled(), AUDIO_STALL_GRACE_MS);
            return;
        }
        if (state === PlayerState.PLAYING) {
            clearTimeout(this.#stallTimer);
            this.#stallTimer = null;
            if (this.#holdingMaster) {
                this.#video.playVideo();
            }
        }
    }

    handleRateChange(rate) {
        this.#audio?.setPlaybackRate(rate);
        this.#lastSample = null;
    }

    #tick() {
        this.#takeOverVolume();

        const now = performance.now();
        const videoTime = this.#video.getCurrentTime();
        const audioTime = this.#audio.getCurrentTime();
        const target = videoTime + this.#offset;
        const drift = audioTime - target;
        const audioState = this.#audio.getPlayerState();

        this.#onTick({ videoTime, audioTime, drift, seekBias: this.#seekBias, reason: this.#lastResyncReason });

        if (this.#backgrounded) {
            return;
        }
        if (this.#catchingUp && performance.now() >= this.#cooldownUntil) {
            this.#catchingUp = false;
        }

        if (this.#masterState === PlayerState.PAUSED || this.#masterState === PlayerState.ENDED) {
            if (!this.#holdingMaster && audioState === PlayerState.PLAYING) {
                this.#audio.pauseVideo();
            }
            return;
        }
        if (this.#masterState !== PlayerState.PLAYING) {
            return;
        }

        // The API has no seek event: a seek shows up as the master's clock not matching elapsed time.
        const jumped = this.#masterJumped(videoTime, now);
        this.#lastSample = { time: videoTime, at: now };
        if (jumped) {
            this.#align('seek');
            return;
        }

        if (!this.#inAudioRange(target)) {
            if (audioState === PlayerState.PLAYING) {
                this.#audio.pauseVideo();
            }
            return;
        }
        if (this.#blocked || now < this.#cooldownUntil || audioState === PlayerState.BUFFERING) {
            return;
        }
        if (audioState !== PlayerState.PLAYING) {
            this.#align('voice stopped');
            return;
        }

        if (this.#measureSeekLanding) {
            this.#measureSeekLanding = false;
            this.#learnSeekBias(drift);
        }
        if (Math.abs(drift) > DRIFT_TOLERANCE_S) {
            this.#align('drift');
            return;
        }
        this.#consecutiveResyncs = 0;
        this.#setStatus(SyncStatus.SYNCED);
    }

    #align(reason) {
        const target = this.#video.getCurrentTime() + this.#offset;
        const masterPlaying = this.#masterState === PlayerState.PLAYING;
        this.#lastResyncReason = reason;

        if (!this.#inAudioRange(target)) {
            this.#audio.pauseVideo();
            if (target < 0) {
                this.#audio.seekTo(0, true);
            }
            this.#setStatusUnlessBlocked(SyncStatus.SYNCED);
            return;
        }

        if (!masterPlaying) {
            // Pause before seeking: seekTo() starts playback unless the player is already paused.
            this.#audio.pauseVideo();
            this.#audio.seekTo(target, true);
            this.#setStatusUnlessBlocked(SyncStatus.SYNCED);
            return;
        }

        this.#audio.seekTo(target + this.#seekBias, true);
        this.#requestAudioPlay();
        this.#consecutiveResyncs += 1;
        // Back off while resyncs keep failing (an ad is playing in one of the players).
        this.#cooldownUntil = performance.now()
            + Math.min(RESYNC_COOLDOWN_MS * this.#consecutiveResyncs, MAX_RESYNC_COOLDOWN_MS);
        this.#measureSeekLanding = true;
        this.#setStatusUnlessBlocked(SyncStatus.RESYNCING);
    }

    #requestAudioPlay() {
        this.#audio.playVideo();
        clearTimeout(this.#startCheckTimer);
        this.#startCheckTimer = setTimeout(() => this.#checkAudioStarted(), AUDIO_START_GRACE_MS);
    }

    #checkAudioStarted() {
        const audioState = this.#audio.getPlayerState();
        const target = this.#video.getCurrentTime() + this.#offset;
        const audioMissing = audioState !== PlayerState.PLAYING && audioState !== PlayerState.BUFFERING;

        if (this.#masterState === PlayerState.PLAYING && audioMissing && this.#inAudioRange(target)) {
            this.#blocked = true;
            this.#setStatus(SyncStatus.BLOCKED);
        }
    }

    #holdMasterIfStalled() {
        this.#stallTimer = null;
        if (this.#masterState === PlayerState.PLAYING && this.#audio.getPlayerState() === PlayerState.BUFFERING) {
            this.#holdingMaster = true;
            this.#video.pauseVideo();
            this.#setStatus(SyncStatus.RESYNCING);
        }
    }

    #masterJumped(videoTime, now) {
        if (!this.#lastSample) {
            return false;
        }
        const elapsed = (now - this.#lastSample.at) / 1000;
        const expected = this.#lastSample.time + elapsed * this.#video.getPlaybackRate();
        return Math.abs(videoTime - expected) > SEEK_JUMP_S;
    }

    #learnSeekBias(drift) {
        // A large drift here means something else happened (an ad, a stall), not a seek landing late.
        if (Math.abs(drift) > SEEK_JUMP_S) {
            return;
        }
        const bias = this.#seekBias - drift * SEEK_BIAS_LEARNING_RATE;
        this.#seekBias = Math.max(-MAX_SEEK_BIAS_S, Math.min(MAX_SEEK_BIAS_S, bias));
    }

    #inAudioRange(target) {
        const duration = this.#audio.getDuration();
        return target >= 0 && (duration <= 0 || target < duration - END_MARGIN_S);
    }

    #takeOverVolume() {
        if (this.#video.isMuted()) {
            return;
        }
        // The user unmuted the visible player: move that volume to the audio player instead.
        const level = this.#video.getVolume();
        this.#video.mute();
        this.changeVolume(level);
        this.#onVolumeTakeover(level);
    }

    #setStatusUnlessBlocked(status) {
        if (!this.#blocked) {
            this.#setStatus(status);
        }
    }

    #setStatus(status) {
        if (status === this.#status) {
            return;
        }
        this.#status = status;
        this.#onStatus(status);
    }
}
