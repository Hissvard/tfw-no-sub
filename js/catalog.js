import { buildGameSearch, buildSearch } from './url.js';

const GAMES_URL = 'data/games.json';
const gameUrl = slug => `data/games/${slug}.json`;
// hqdefault exists for every video; its 4:3 letterbox is cropped away by object-fit: cover.
const thumbnailUrl = id => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

const SHORTS_HASH = '#shorts';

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

    const cover = coverOf(catalog.pairs);
    if (cover) {
        root.querySelector('#game-hero').style.setProperty('--cover', `url("${thumbnailUrl(cover)}")`);
    }

    if (catalog.pairs.length === 0) {
        showMessage(message, 'No pairs yet. The list checks for new uploads every half hour.');
        return;
    }

    const groups = {
        videos: catalog.pairs.filter(pair => !pair.picture.short),
        shorts: catalog.pairs.filter(pair => pair.picture.short),
    };
    const list = root.querySelector('#pair-list');
    const showGroup = name => {
        list.replaceChildren(...groups[name].map(pair => renderVideoCard(pair, slug, catalog.subtitles)));
        list.classList.toggle('video-grid--shorts', name === 'shorts');
    };
    list.hidden = false;

    if (groups.videos.length === 0 || groups.shorts.length === 0) {
        showGroup(groups.videos.length > 0 ? 'videos' : 'shorts');
        return;
    }
    setUpTabs(root.querySelector('#game-tabs'), groups, showGroup);
}

/** The selected tab lives in the hash, so going back from a Short returns to the Shorts tab. */
function setUpTabs(tablist, groups, showGroup) {
    const tabs = [...tablist.querySelectorAll('[role="tab"]')];
    const select = (name, { focus = false } = {}) => {
        for (const tab of tabs) {
            const selected = tab.dataset.tab === name;
            tab.setAttribute('aria-selected', String(selected));
            tab.tabIndex = selected ? 0 : -1;
            if (selected && focus) {
                tab.focus();
            }
        }
        showGroup(name);
        const hash = name === 'shorts' ? SHORTS_HASH : '';
        history.replaceState(null, '', `${location.pathname}${location.search}${hash}`);
    };

    for (const tab of tabs) {
        tab.querySelector('.tabs__count').textContent = groups[tab.dataset.tab].length;
        tab.addEventListener('click', () => select(tab.dataset.tab));
        tab.addEventListener('keydown', event => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                select(tab.dataset.tab === 'videos' ? 'shorts' : 'videos', { focus: true });
            }
        });
    }

    tablist.hidden = false;
    select(location.hash === SHORTS_HASH ? 'shorts' : 'videos');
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

/** Shorts have vertical thumbnails, so the latest regular video makes a better wide cover. */
export function coverOf(pairs) {
    return (pairs.find(pair => !pair.picture.short) ?? pairs[0])?.picture.id ?? null;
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
