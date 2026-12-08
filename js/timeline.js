import { roundOffset } from './url.js';

const PX_PER_SECOND = 72;
const CUE_POSITION = 0.3;
const MAX_INTERPOLATION_S = 0.5;
const REDUCED_MOTION_FRAME_MS = 250;
const DRAG_THRESHOLD_PX = 3;
const KEY_STEP_S = 0.1;
const KEY_STEP_LARGE_S = 1;
const LABEL_EVERY_S = 2;
const CLIP_HEIGHT = 0.5;
const CLIP_CENTER = 0.3;
const CLIP_RADIUS = 6;

/**
 * The rythmo band: both tracks scroll past the red cue bar, the voice track shifted by the offset.
 * Dragging the voice track (or using the arrow keys) slides it.
 */
export class Timeline {
    #canvas;
    #context;
    #getSnapshot;
    #onPreview;
    #onCommit;
    #onNudge;
    #colors;
    #titles = { video: '', audio: '' };
    #width = 0;
    #height = 0;

    #drag = null;
    #previewOffset = null;
    #lastRawTime = 0;
    #lastRawAt = 0;
    #frameRequest = null;
    #frameTimer = null;

    constructor(canvas, { getSnapshot, onPreview, onCommit, onNudge }) {
        this.#canvas = canvas;
        this.#context = canvas.getContext('2d');
        this.#getSnapshot = getSnapshot;
        this.#onPreview = onPreview;
        this.#onCommit = onCommit;
        this.#onNudge = onNudge;
        this.#colors = readColors(canvas);

        new ResizeObserver(() => this.#resize()).observe(canvas);
        canvas.addEventListener('pointerdown', event => this.#startDrag(event));
        canvas.addEventListener('pointermove', event => this.#moveDrag(event));
        canvas.addEventListener('pointerup', event => this.#endDrag(event));
        canvas.addEventListener('pointercancel', () => this.#cancelDrag());
        canvas.addEventListener('keydown', event => this.#handleKey(event));
    }

    run() {
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
            this.#frameTimer = setInterval(() => this.#draw(), REDUCED_MOTION_FRAME_MS);
            return;
        }
        const loop = () => {
            this.#draw();
            this.#frameRequest = requestAnimationFrame(loop);
        };
        loop();
    }

    halt() {
        cancelAnimationFrame(this.#frameRequest);
        clearInterval(this.#frameTimer);
    }

    #resize() {
        const ratio = window.devicePixelRatio || 1;
        this.#width = this.#canvas.clientWidth;
        this.#height = this.#canvas.clientHeight;
        this.#canvas.width = Math.round(this.#width * ratio);
        this.#canvas.height = Math.round(this.#height * ratio);
        this.#context.setTransform(ratio, 0, 0, ratio, 0, 0);
        this.#draw();
    }

    #draw() {
        const context = this.#context;
        const snapshot = this.#getSnapshot();
        const offset = this.#previewOffset ?? snapshot.offset;
        const now = this.#smoothVideoTime(snapshot);
        const cueX = Math.round(this.#width * CUE_POSITION);
        const rowHeight = this.#height / 2;

        context.clearRect(0, 0, this.#width, this.#height);

        this.#drawTrack({
            top: 0,
            height: rowHeight,
            startX: cueX - now * PX_PER_SECOND,
            color: this.#colors.picture,
            title: this.#titles.video,
            duration: snapshot.videoDuration,
        });
        this.#drawTrack({
            top: rowHeight,
            height: rowHeight,
            startX: cueX - (now + offset) * PX_PER_SECOND,
            color: this.#colors.voice,
            title: this.#titles.audio,
            duration: snapshot.audioDuration,
        });

        context.fillStyle = this.#colors.cue;
        context.fillRect(cueX - 1, 0, 2, this.#height);

        if (snapshot.started && this.#previewOffset === null) {
            const drift = snapshot.audioTime - (snapshot.videoTime + snapshot.offset);
            this.#drawDriftMarker(cueX + drift * PX_PER_SECOND, rowHeight + rowHeight * CLIP_CENTER);
        }
    }

    /** Each source is drawn as a clip, like in a video editor, with its seconds marked underneath. */
    #drawTrack({ top, height, startX, color, title, duration }) {
        const context = this.#context;
        const clipTop = top + 4;
        const clipHeight = height * CLIP_HEIGHT;
        const endX = duration > 0 ? startX + duration * PX_PER_SECOND : this.#width + CLIP_RADIUS;
        const clipStart = Math.max(startX, -CLIP_RADIUS);
        const clipEnd = Math.min(endX, this.#width + CLIP_RADIUS);

        if (clipEnd > clipStart) {
            context.globalAlpha = 0.16;
            context.fillStyle = color;
            context.beginPath();
            context.roundRect(clipStart, clipTop, clipEnd - clipStart, clipHeight, CLIP_RADIUS);
            context.fill();
            context.globalAlpha = 1;

            if (title) {
                context.save();
                context.beginPath();
                context.rect(clipStart, clipTop, clipEnd - clipStart, clipHeight);
                context.clip();
                context.fillStyle = color;
                context.font = this.#colors.titleFont;
                context.textBaseline = 'middle';
                context.fillText(title, Math.max(startX, 0) + 10, clipTop + clipHeight / 2);
                context.restore();
            }
        }

        const firstSecond = Math.max(0, Math.floor(-startX / PX_PER_SECOND));
        const lastSecond = Math.ceil((this.#width - startX) / PX_PER_SECOND);
        const baseline = top + height - 2;

        context.fillStyle = this.#colors.text;
        context.font = this.#colors.numberFont;
        context.textBaseline = 'alphabetic';

        for (let second = firstSecond; second <= lastSecond; second += 1) {
            if (duration > 0 && second > duration) {
                break;
            }
            const x = Math.round(startX + second * PX_PER_SECOND);
            context.fillRect(x, baseline - 5, 1, 5);
            if (second % LABEL_EVERY_S === 0) {
                context.fillText(formatClock(second), x + 4, baseline);
            }
        }
    }

    #drawDriftMarker(x, y) {
        const context = this.#context;
        context.fillStyle = this.#colors.cue;
        context.beginPath();
        context.arc(x, y, 4.5, 0, Math.PI * 2);
        context.fill();
    }

    #smoothVideoTime({ videoTime, playing, rate }) {
        // getCurrentTime() only refreshes a few times per second; interpolate between updates for a steady scroll.
        const now = performance.now();
        if (videoTime !== this.#lastRawTime) {
            this.#lastRawTime = videoTime;
            this.#lastRawAt = now;
        }
        if (!playing) {
            return videoTime;
        }
        const elapsed = Math.min((now - this.#lastRawAt) / 1000, MAX_INTERPOLATION_S);
        return videoTime + elapsed * rate;
    }

    #startDrag(event) {
        if (event.button !== 0) {
            return;
        }
        this.#canvas.setPointerCapture(event.pointerId);
        this.#drag = { x: event.clientX, offset: this.#getSnapshot().offset, moved: false };
    }

    #moveDrag(event) {
        if (!this.#drag) {
            return;
        }
        const dx = event.clientX - this.#drag.x;
        if (!this.#drag.moved && Math.abs(dx) < DRAG_THRESHOLD_PX) {
            return;
        }
        // Sliding the voice track right makes the voice come later, so the offset goes down.
        this.#drag.moved = true;
        this.#previewOffset = roundOffset(this.#drag.offset - dx / PX_PER_SECOND);
        this.#onPreview(this.#previewOffset);
    }

    #endDrag(event) {
        if (!this.#drag) {
            return;
        }
        this.#canvas.releasePointerCapture(event.pointerId);
        const committed = this.#drag.moved ? this.#previewOffset : null;
        this.#drag = null;
        this.#previewOffset = null;
        if (committed !== null) {
            this.#onCommit(committed);
        }
    }

    #cancelDrag() {
        if (this.#drag) {
            this.#onPreview(this.#drag.offset);
        }
        this.#drag = null;
        this.#previewOffset = null;
    }

    #handleKey(event) {
        const step = event.shiftKey ? KEY_STEP_LARGE_S : KEY_STEP_S;
        const deltas = { ArrowRight: -step, ArrowUp: step, ArrowLeft: step, ArrowDown: -step };
        if (!(event.key in deltas)) {
            return;
        }
        event.preventDefault();
        this.#onNudge(deltas[event.key]);
    }

    setTitles(titles) {
        this.#titles = titles;
    }
}

function readColors(element) {
    const style = getComputedStyle(element);
    const value = name => style.getPropertyValue(name).trim();
    return {
        picture: value('--tl-picture'),
        voice: value('--tl-voice'),
        text: value('--tl-text'),
        cue: value('--tl-cue'),
        numberFont: '700 10px "Atkinson Hyperlegible", sans-serif',
        titleFont: '700 12px "Atkinson Hyperlegible", sans-serif',
    };
}

function formatClock(totalSeconds) {
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = String(totalSeconds % 60).padStart(2, '0');
    return `${minutes}:${seconds}`;
}
