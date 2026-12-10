import { formatOffset, parseOffset, parseVideoId, youtubeVideoUrl } from './url.js';
import { SyncStatus } from './sync.js';
import { languageName } from './voices.js';

const COPIED_LABEL_MS = 2000;

const STATUS_ANNOUNCEMENTS = {
    [SyncStatus.BLOCKED]: 'The browser blocked the voice. Use the button on the video to start it.',
    [SyncStatus.ERROR]: 'Playback stopped.',
};

const ERROR_REASONS = {
    2: 'that is not a valid YouTube video ID',
    5: "it can't be played in the HTML5 player",
    100: "it wasn't found. It may be private or removed",
    101: "its channel doesn't allow embedding, so it can't be used here",
    150: "its channel doesn't allow embedding, so it can't be used here",
};

const ROLE_NAMES = { video: 'video', audio: 'voice' };

export function describePlayerError(role, code) {
    const reason = ERROR_REASONS[code] ?? `YouTube reported error ${code}`;
    return `The ${ROLE_NAMES[role]} source won't play: ${reason}.`;
}

/** Returns null when the two lengths match to the second. */
export function describeLengthGap(videoDuration, audioDuration) {
    const gap = Math.round(Math.abs(videoDuration - audioDuration));
    if (gap === 0) {
        return null;
    }
    const seconds = gap === 1 ? '1 second' : `${gap} seconds`;
    return `The two videos differ in length by ${seconds}. If they're out of sync, adjust the offset.`;
}

export function formatSignedOffset(offset) {
    const sign = offset > 0 ? '+' : offset < 0 ? '−' : '';
    return `${sign}${Math.abs(offset).toFixed(2)}`;
}

export function announce(message) {
    const region = document.getElementById('announcer');
    region.textContent = '';
    // A fresh text node after clearing makes screen readers repeat identical messages.
    requestAnimationFrame(() => {
        region.textContent = message;
    });
}

/** The site-wide voice language, in the top bar. Only shown when there is more than one to pick from. */
export function showVoicePreference(languages, current, onChange) {
    const root = document.getElementById('voice-preference');
    const select = document.getElementById('voice-preference-select');
    if (languages.length < 2) {
        root.hidden = true;
        return;
    }
    select.replaceChildren(...languages.map(language => new Option(languageName(language), language)));
    select.value = languages.includes(current) ? current : languages[0];
    select.onchange = () => onChange(select.value);
    root.hidden = false;
}

export class LandingView {
    #form;
    #fields;
    #touched = new Set();
    #onSubmit;

    constructor(root, { initial, onSubmit }) {
        this.#form = root.querySelector('#pair-form');
        this.#fields = {
            video: { input: root.querySelector('#video-input'), feedback: root.querySelector('#video-feedback') },
            audio: { input: root.querySelector('#audio-input'), feedback: root.querySelector('#audio-feedback') },
            offset: { input: root.querySelector('#offset-input'), feedback: root.querySelector('#offset-feedback') },
        };
        this.#onSubmit = onSubmit;
        this.#fields.offset.hint = this.#fields.offset.feedback.textContent;

        this.#fields.video.input.value = initial.video ?? '';
        this.#fields.audio.input.value = initial.audio ?? '';
        this.#fields.offset.input.value = initial.offset ? formatOffset(initial.offset) : '';

        for (const [name, { input }] of Object.entries(this.#fields)) {
            input.addEventListener('blur', () => {
                this.#touched.add(name);
                this.#validate();
            });
            input.addEventListener('input', () => this.#validate());
        }
        root.querySelector('#swap').addEventListener('click', () => this.#swap());
        this.#form.addEventListener('submit', event => this.#submit(event));

        root.hidden = false;
        if (initial.video || initial.audio) {
            this.#touched.add('video').add('audio');
        }
        this.#validate();
        if (initial.video || initial.audio) {
            this.#fields.video.input.scrollIntoView({ block: 'center' });
            this.#fields.video.input.focus({ preventScroll: true });
        }
    }

    #swap() {
        const { video, audio } = this.#fields;
        [video.input.value, audio.input.value] = [audio.input.value, video.input.value];
        this.#validate();
    }

    #submit(event) {
        event.preventDefault();
        Object.keys(this.#fields).forEach(name => this.#touched.add(name));
        const pair = this.#validate();
        if (pair) {
            this.#onSubmit(pair);
            return;
        }
        Object.values(this.#fields).find(({ input }) => input.getAttribute('aria-invalid') === 'true')?.input.focus();
    }

    #validate() {
        const video = parseVideoId(this.#fields.video.input.value);
        const audio = parseVideoId(this.#fields.audio.input.value);
        const offset = parseOffset(this.#fields.offset.input.value);

        this.#showIdFeedback('video', video);
        this.#showIdFeedback('audio', audio);
        if (video && video === audio) {
            this.#show('audio', 'Same video on both tracks. Allowed, but you will only get the video.', false);
        }
        if (offset === null && this.#touched.has('offset')) {
            this.#show('offset', 'Seconds as a number, like 2 or -1.25.', true);
        } else {
            this.#show('offset', this.#fields.offset.hint, false);
        }

        return video && audio && offset !== null ? { video, audio, offset } : null;
    }

    #showIdFeedback(name, id) {
        const typed = this.#fields[name].input.value.trim();
        if (id) {
            this.#show(name, id === typed ? '' : `reads as ${id}`, false);
        } else if (!this.#touched.has(name)) {
            this.#show(name, '', false);
        } else if (typed === '') {
            this.#show(name, 'Paste a YouTube link or an 11-character video ID.', true);
        } else {
            this.#show(name, "That doesn't read as a YouTube link or an 11-character video ID.", true);
        }
    }

    #show(name, message, invalid) {
        const { input, feedback } = this.#fields[name];
        feedback.textContent = message;
        feedback.classList.toggle('is-error', invalid);
        input.setAttribute('aria-invalid', String(invalid));
    }
}

export class PlayerView {
    #elements;
    #announcedSync = false;

    constructor(root, { debug, onStart, onUnblock, onResync, onOffset, onNudge, onVolume, onCopy, onShare }) {
        this.#elements = {
            gate: root.querySelector('#gate'),
            unblock: root.querySelector('#unblock'),
            failure: root.querySelector('#failure'),
            failureText: root.querySelector('#failure-text'),
            debugStatus: root.querySelector('#debug-status'),
            back: root.querySelector('#player-back'),
            lengthWarning: root.querySelector('#length-warning'),
            voiceLanguages: root.querySelector('#voice-languages'),
            voiceLanguageOptions: root.querySelector('#voice-language-options'),
            videoTitle: root.querySelector('#video-title'),
            audioTitle: root.querySelector('#audio-title'),
            debug: root.querySelector('#debug'),
            timeline: root.querySelector('#timeline'),
            offsetInput: root.querySelector('#offset-value'),
            volume: root.querySelector('#volume'),
            copy: root.querySelector('#copy'),
            share: root.querySelector('#share'),
            editLinks: root.querySelectorAll('[data-edit-link]'),
            videoChoice: root.querySelector('#video-choice'),
            videoChoiceOptions: root.querySelector('#video-choice-options'),
        };
        const elements = this.#elements;

        elements.gate.addEventListener('click', () => {
            this.hideGate();
            onStart();
        });
        elements.unblock.addEventListener('click', onUnblock);
        root.querySelector('#resync').addEventListener('click', onResync);
        root.querySelectorAll('[data-nudge]').forEach(button => {
            button.addEventListener('click', () => onNudge(Number(button.dataset.nudge)));
        });
        elements.offsetInput.addEventListener('change', () => this.#commitTypedOffset(onOffset));
        elements.offsetInput.addEventListener('keydown', event => {
            if (event.key === 'Enter') {
                this.#commitTypedOffset(onOffset);
            }
        });
        elements.volume.addEventListener('input', () => onVolume(Number(elements.volume.value)));
        elements.copy.addEventListener('click', onCopy);
        if (navigator.share) {
            elements.share.hidden = false;
            elements.share.addEventListener('click', onShare);
        }

        document.getElementById('voice-player').classList.toggle('is-debug', debug);
        elements.debug.hidden = !debug;
        root.hidden = false;
    }

    markReady() {
        const { gate, failure } = this.#elements;
        if (!failure.hidden) {
            return;
        }
        gate.disabled = false;
        gate.querySelector('.gate__button').textContent = 'Play';
        announce('Both videos are loaded. Use the Play button on the video to start.');
    }

    hideGate() {
        this.#elements.gate.hidden = true;
    }

    showStatus(status) {
        const { debugStatus, unblock } = this.#elements;
        debugStatus.textContent = status;
        unblock.hidden = status !== SyncStatus.BLOCKED;
        if (status !== SyncStatus.WAITING) {
            this.hideGate();
        }

        if (STATUS_ANNOUNCEMENTS[status]) {
            announce(STATUS_ANNOUNCEMENTS[status]);
        } else if (status === SyncStatus.SYNCED && !this.#announcedSync) {
            this.#announcedSync = true;
            announce('Video and voice are in sync.');
        }
    }

    showFailure(message) {
        const { failure, failureText, gate, unblock } = this.#elements;
        failureText.textContent = message;
        failure.hidden = false;
        gate.hidden = true;
        unblock.hidden = true;
        announce(message);
    }

    showTitles({ video, audio }) {
        showTitleOrPlaceholder(this.#elements.videoTitle, video, 'skeleton skeleton-line');
        showTitleOrPlaceholder(this.#elements.audioTitle, audio, 'skeleton skeleton-line skeleton-line--short');
    }

    showSources({ video, audio }) {
        this.#elements.videoTitle.href = youtubeVideoUrl(video);
        this.#elements.audioTitle.href = youtubeVideoUrl(audio);
    }

    showOffset(offset) {
        const label = formatSignedOffset(offset);
        this.#elements.offsetInput.value = label;
        this.#elements.timeline.setAttribute('aria-valuenow', String(offset));
        this.#elements.timeline.setAttribute('aria-valuetext', `${label} seconds`);
    }

    showLengthWarning(message) {
        this.#elements.lengthWarning.textContent = message;
        this.#elements.lengthWarning.hidden = false;
    }

    hideLengthWarning() {
        this.#elements.lengthWarning.hidden = true;
    }

    /** Holds the place of the choices that wait for the game's list. */
    showChoicesLoading() {
        const { videoChoice, videoChoiceOptions, voiceLanguages, voiceLanguageOptions } = this.#elements;
        for (const options of [videoChoiceOptions, voiceLanguageOptions]) {
            options.replaceChildren(segmentedPlaceholder(), segmentedPlaceholder());
        }
        videoChoice.hidden = false;
        voiceLanguages.hidden = false;
    }

    hideChoices() {
        this.#elements.videoChoice.hidden = true;
        this.#elements.voiceLanguages.hidden = true;
    }

    /** `current` is 'picture' (the English upload) or 'voice' (the voice's own upload). */
    showVideoChoice(voiceLanguage, current, onChoose) {
        const { videoChoice, videoChoiceOptions } = this.#elements;
        fillSegmented(videoChoiceOptions, [
            { value: 'picture', label: 'English' },
            { value: 'voice', label: languageName(voiceLanguage) },
        ], onChoose);
        markPressed(videoChoiceOptions, current);
        videoChoice.hidden = false;
    }

    hideVoiceLanguages() {
        this.#elements.voiceLanguages.hidden = true;
    }

    showVoiceLanguages(languages, current, onChoose) {
        const { voiceLanguages, voiceLanguageOptions } = this.#elements;
        fillSegmented(voiceLanguageOptions, languages.map(language => ({ value: language, label: languageName(language) })), onChoose);
        voiceLanguages.hidden = false;
        this.showVoiceLanguage(current);
    }

    showVoiceLanguage(current) {
        markPressed(this.#elements.voiceLanguageOptions, current);
    }

    showVolume(level) {
        this.#elements.volume.value = String(level);
    }

    showEditHref(href) {
        this.#elements.editLinks.forEach(link => {
            link.href = href;
        });
    }

    showBackLink(href, label) {
        this.#elements.back.href = href;
        this.#elements.back.textContent = label;
    }

    showDebug({ videoTime, audioTime, drift, seekBias, reason }) {
        const values = {
            'debug-video': videoTime.toFixed(2),
            'debug-audio': audioTime.toFixed(2),
            'debug-drift': `${drift >= 0 ? '+' : ''}${drift.toFixed(3)}`,
            'debug-bias': seekBias.toFixed(3),
            'debug-reason': reason || 'none yet',
        };
        for (const [id, value] of Object.entries(values)) {
            document.getElementById(id).textContent = value;
        }
    }

    flashCopied(copied) {
        const { copy } = this.#elements;
        copy.textContent = copied ? 'Copied' : 'Copy failed';
        announce(copied ? 'Link copied.' : "Couldn't copy. The address bar has the same link.");
        setTimeout(() => {
            copy.textContent = 'Copy link';
        }, COPIED_LABEL_MS);
    }

    #commitTypedOffset(onOffset) {
        const typed = this.#elements.offsetInput.value.replace('−', '-');
        const offset = parseOffset(typed);
        this.#elements.offsetInput.setAttribute('aria-invalid', String(offset === null));
        if (offset !== null) {
            onOffset(offset);
        }
    }
}

function showTitleOrPlaceholder(link, title, placeholderClass) {
    if (title) {
        link.textContent = title;
        return;
    }
    const placeholder = document.createElement('span');
    placeholder.className = placeholderClass;
    link.replaceChildren(placeholder);
}

function fillSegmented(container, options, onChoose) {
    container.replaceChildren(...options.map(({ value, label }) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'segmented__option';
        button.dataset.value = value;
        button.textContent = label;
        button.addEventListener('click', () => onChoose(value));
        return button;
    }));
}

function markPressed(container, current) {
    for (const button of container.children) {
        button.setAttribute('aria-pressed', String(button.dataset.value === current));
    }
}

function segmentedPlaceholder() {
    const placeholder = document.createElement('span');
    placeholder.className = 'segmented__option skeleton';
    placeholder.textContent = ' ';
    return placeholder;
}
