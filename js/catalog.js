import { buildGameSearch, buildSearch } from './url.js';

const GAMES_URL = 'data/games.json';
const gameUrl = slug => `data/games/${slug}.json`;
// hqdefault exists for every video; its 4:3 letterbox is cropped away by object-fit: cover.
const thumbnailUrl = id => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function formatDuration(totalSeconds) {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = String(totalSeconds % 60).padStart(2, '0');
    return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

export function formatDate(isoDate) {
    return dateFormat.format(new Date(isoDate));
}

async function fetchJson(url) {
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) {
        throw new Error(`${url} answered ${response.status}`);
    }
    return response.json();
}

export async function showGameList(home) {
    const list = home.querySelector('#games-list');
    const empty = home.querySelector('#games-empty');
    let games = [];
    try {
        ({ games } = await fetchJson(GAMES_URL));
    } catch {
        // Without a catalog the home still works: the manual pairing form is below.
    }

    empty.hidden = games.length > 0;
    const byName = [...games].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
    list.replaceChildren(...byName.map(renderGameCard));
}

export async function openGameView(root, slug) {
    root.hidden = false;
    const message = root.querySelector('#game-message');
    let catalog;

    try {
        catalog = await fetchJson(gameUrl(slug));
    } catch {
        root.querySelector('#game-name').textContent = 'Unknown game';
        showMessage(message, `There's no list for "${slug}" here.`);
        return;
    }

    document.title = `${catalog.name} · TfwNoSub`;
    root.querySelector('#game-name').textContent = catalog.name;
    root.querySelector('#picture-channel').textContent = catalog.channels.picture.title;
    root.querySelector('#voice-channel').textContent = catalog.channels.voice.title;
    root.querySelector('#game-sources').hidden = false;

    const cover = catalog.pairs[0]?.picture.id;
    if (cover) {
        root.querySelector('#game-hero').style.setProperty('--cover', `url("${thumbnailUrl(cover)}")`);
    }

    if (catalog.pairs.length === 0) {
        showMessage(message, 'No pairs yet. The list checks for new uploads every half hour.');
        return;
    }

    const list = root.querySelector('#pair-list');
    list.replaceChildren(...catalog.pairs.map(pair => renderVideoCard(pair, slug, catalog.subtitles)));
    list.hidden = false;
}

function renderGameCard(game) {
    const link = element('a', 'game-card', { href: buildGameSearch(game.slug) });
    if (game.cover) {
        link.append(element('img', 'game-card__image', { src: thumbnailUrl(game.cover), alt: '' }));
    }
    const body = element('span', 'game-card__body');
    body.append(
        element('span', 'game-card__name', {}, game.name),
        element('span', 'game-card__meta', {}, describeGame(game)),
    );
    link.append(body);
    return wrapInItem(link);
}

function renderVideoCard({ picture, voice, offset }, slug, subtitles) {
    const link = element('a', 'video-card', {
        href: buildSearch({ video: picture.id, audio: voice.id, offset, subtitles, game: slug }),
    });

    const thumb = element('span', 'video-card__thumb');
    thumb.append(
        element('img', '', { src: thumbnailUrl(picture.id), alt: '', loading: 'lazy' }),
        element('span', 'video-card__length', {}, formatDuration(picture.duration)),
    );

    link.append(
        thumb,
        element('span', 'video-card__title', {}, picture.title),
        element('span', 'video-card__voice', {}, voice.title),
        element('time', 'video-card__date', { dateTime: picture.publishedAt }, formatDate(picture.publishedAt)),
    );
    return wrapInItem(link);
}

function describeGame({ pairCount, latest }) {
    const count = pairCount === 1 ? '1 trailer' : `${pairCount} trailers`;
    return latest ? `${count} · latest ${formatDate(latest)}` : count;
}

function wrapInItem(node) {
    const item = element('li');
    item.append(node);
    return item;
}

function showMessage(message, text) {
    message.textContent = text;
    message.hidden = false;
}

function element(tag, className, properties = {}, text) {
    const node = document.createElement(tag);
    if (className) {
        node.className = className;
    }
    Object.assign(node, properties);
    if (text !== undefined) {
        node.textContent = text;
    }
    return node;
}
