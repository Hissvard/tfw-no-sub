import { gameHref, pairHref, pathWithinSite, youtubeChannelUrl } from './url.js';
import { chooseVoiceLanguage, languageName, readPreferredLanguage } from './voices.js';
import { ALL_TIME, isInPeriod, listMonths, listYears, monthName, readPeriod, writePeriod } from './periods.js';
import { createSearch } from './search.js';

const GAMES_URL = 'data/games.json';
const gameUrl = slug => `data/games/${slug}.json`;
// hqdefault exists for every video; its 4:3 letterbox is cropped away by object-fit: cover.
const thumbnailUrl = id => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

const SHORTS_HASH = '#shorts';
const SEARCH_PARAM = 'q';
// Redrawing a long list on every key press would lag behind the typing.
const SEARCH_DELAY_MS = 150;
const LIST_POSITION_KEY = 'tfwnosub.listPosition';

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
    list.removeAttribute('aria-busy');
    const byName = [...games].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
    list.replaceChildren(...byName.map(renderGameCard));
    return games;
}

export async function loadCatalog(slug) {
    return normalizeCatalog(await fetchJson(gameUrl(slug)));
}

/** Catalogs written before games had several voice languages have a single Japanese voice per pair. */
function normalizeCatalog(catalog) {
    if (catalog.languages) {
        return catalog;
    }
    return {
        ...catalog,
        languages: ['jp'],
        channels: { picture: catalog.channels.picture, voices: { jp: catalog.channels.voice } },
        pairs: catalog.pairs.map(({ picture, voice, offset }) => ({ picture, voices: { jp: { ...voice, offset } } })),
    };
}

/** Resolves to the game's catalog and a function that redraws the list after the voice preference changes. */
export async function openGameView(root, slug) {
    root.hidden = false;
    const message = root.querySelector('#game-message');
    let catalog;

    try {
        catalog = await loadCatalog(slug);
    } catch {
        root.querySelector('#game-name').textContent = 'Unknown game';
        showMessage(message, `There's no list for "${slug}" here.`);
        hideSkeletons(root);
        return { catalog: null, redraw: () => {} };
    }

    document.title = `${catalog.name} · TfwNoSub`;
    root.querySelector('#game-name').textContent = catalog.name;
    root.querySelector('#picture-channel').replaceChildren(sourcePill(catalog.channels.picture, 'en', 'video'));
    root.querySelector('#voice-channel').replaceChildren(
        ...catalog.languages.map(language => sourcePill(catalog.channels.voices[language], language, 'voice')),
    );

    const cover = coverOf(catalog.pairs);
    if (cover) {
        root.querySelector('#game-hero').style.setProperty('--cover', `url("${thumbnailUrl(cover)}")`);
    }

    if (catalog.pairs.length === 0) {
        showMessage(message, 'No pairs yet. The list checks for new uploads every half hour.');
        hideSkeletons(root);
        return { catalog, redraw: () => {} };
    }

    const groups = {
        videos: catalog.pairs.filter(pair => !pair.picture.short),
        shorts: catalog.pairs.filter(pair => pair.picture.short),
    };
    const list = root.querySelector('#pair-list');
    const filtersEmpty = root.querySelector('#filters-empty');
    const tablist = root.querySelector('#game-tabs');
    const searchInput = root.querySelector('#game-search');
    const hasTabs = groups.videos.length > 0 && groups.shorts.length > 0;
    const search = createSearch(catalog.pairs);
    // Cards are kept and reused, so filtering only moves existing elements; a new voice preference redraws them.
    const cards = new Map();
    let cardsLanguage = null;
    let shownGroup = null;
    let period = readPeriod(location.search);
    let query = new URLSearchParams(location.search).get(SEARCH_PARAM) ?? '';
    let matches = search(query);
    let searchTimer = null;
    const passesFilters = pair => matches.has(pair) && isInPeriod(pair, period);
    const cardFor = pair => {
        if (!cards.has(pair)) {
            cards.set(pair, renderVideoCard(pair, catalog, cardsLanguage));
        }
        return cards.get(pair);
    };

    const draw = () => {
        const preferred = readPreferredLanguage();
        if (preferred !== cardsLanguage) {
            cards.clear();
            cardsLanguage = preferred;
        }
        const shown = groups[shownGroup].filter(passesFilters);
        list.replaceChildren(...shown.map(cardFor));
        list.classList.toggle('video-grid--shorts', shownGroup === 'shorts');
        filtersEmpty.hidden = shown.length > 0;
        if (hasTabs) {
            showTabCounts(tablist, groups, passesFilters);
        }
        drawPeriods(root.querySelector('#game-periods'), groups[shownGroup], period, choosePeriod);
    };
    const showGroup = name => {
        shownGroup = name;
        draw();
    };
    // The filters live in the query string, so going back from a video returns to the same filtered list.
    const choosePeriod = chosen => {
        period = chosen;
        replaceSearch(writePeriod(location.search, period));
        draw();
    };
    searchInput.value = query;
    searchInput.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
            query = searchInput.value;
            matches = search(query);
            replaceSearch(writeParam(location.search, SEARCH_PARAM, query.trim()));
            draw();
        }, SEARCH_DELAY_MS);
    });
    for (const placeholder of root.querySelectorAll('[data-toolbar-skeleton]')) {
        placeholder.hidden = true;
    }
    list.removeAttribute('aria-busy');

    if (hasTabs) {
        setUpTabs(tablist, showGroup);
    } else {
        showGroup(groups.videos.length > 0 ? 'videos' : 'shorts');
    }

    list.addEventListener('click', event => {
        const card = event.target.closest('.video-card');
        if (card) {
            rememberListPosition(slug, card);
        }
    });
    restoreListPosition(list);
    return { catalog, redraw: draw };
}

/** Years of the shown group; once a year is chosen, its months, the empty ones disabled. */
function drawPeriods(container, pairs, period, onChoose) {
    const years = listYears(pairs);
    if (period.year !== null && !years.includes(period.year)) {
        years.push(period.year);
        years.sort((a, b) => b - a);
    }

    const yearSelect = container.querySelector('#period-year');
    yearSelect.replaceChildren(option('All years', ''), ...years.map(year => option(String(year), String(year))));
    yearSelect.value = period.year === null ? '' : String(period.year);
    yearSelect.onchange = () => onChoose(yearSelect.value ? { year: Number(yearSelect.value), month: null } : ALL_TIME);

    const monthSelect = container.querySelector('#period-month');
    const months = period.year === null ? [] : listMonths(pairs, period.year).map(({ month, count }) => {
        const monthOption = option(monthName(month), String(month));
        monthOption.disabled = count === 0 && period.month !== month;
        return monthOption;
    });
    monthSelect.replaceChildren(option('All months', ''), ...months);
    monthSelect.value = period.month === null ? '' : String(period.month);
    monthSelect.disabled = period.year === null;
    monthSelect.onchange = () => onChoose({ year: period.year, month: monthSelect.value ? Number(monthSelect.value) : null });

    container.hidden = false;
}

function option(label, value) {
    return element('option', '', { value }, label);
}

function showTabCounts(tablist, groups, passesFilters) {
    for (const tab of tablist.querySelectorAll('[role="tab"]')) {
        tab.querySelector('.tabs__count').textContent = groups[tab.dataset.tab].filter(passesFilters).length;
    }
}

function replaceSearch(search) {
    history.replaceState(null, '', `${location.pathname}${search}${location.hash}`);
}

/** The query string with `name` set to `value`, or without it when `value` is empty. */
function writeParam(search, name, value) {
    const params = new URLSearchParams(search);
    if (value) {
        params.set(name, value);
    } else {
        params.delete(name);
    }
    const written = params.toString();
    return written ? `?${written}` : '';
}

/** When there is no list to show, its placeholders go too. */
function hideSkeletons(root) {
    for (const placeholder of root.querySelectorAll('[data-toolbar-skeleton]')) {
        placeholder.hidden = true;
    }
    root.querySelector('#game-sources').hidden = true;
    root.querySelector('#pair-list').hidden = true;
}

/** Named by language, never by flag: a language's channel can belong to any country (Chinese voices come from Taiwan too). */
function sourcePill({ id, title }, language, role) {
    const pill = element('a', 'source-pill', {
        href: youtubeChannelUrl(id),
        target: '_blank',
        rel: 'noopener noreferrer',
        title: `${title} on YouTube`,
    }, languageName(language));
    pill.setAttribute('aria-label', `${languageName(language)} ${role}: ${title}`);
    return pill;
}

/**
 * Where the list was left when a video was opened. The list is drawn after its data arrives,
 * too late for the browser's own scroll restoration, so the position is kept here instead.
 * It is kept as the card that was opened and where it sat on screen, not as a scroll offset:
 * cards off screen only have an estimated height (content-visibility), so offsets don't survive a reload.
 */
function rememberListPosition(game, card) {
    const cardTop = card.getBoundingClientRect().top;
    writeStorage(LIST_POSITION_KEY, JSON.stringify({ game, url: currentListUrl(), card: card.getAttribute('href'), cardTop }));
}

function restoreListPosition(list) {
    const saved = readListPosition();
    if (saved?.url !== currentListUrl()) {
        return;
    }
    forgetListPosition();
    const card = [...list.querySelectorAll('.video-card')].find(link => link.getAttribute('href') === saved.card);
    if (card) {
        scrollBy(0, card.getBoundingClientRect().top - saved.cardTop);
    }
}

export function forgetListPosition() {
    try {
        sessionStorage.removeItem(LIST_POSITION_KEY);
    } catch {
        // Without storage the list simply opens at the top.
    }
}

/** Back from a video, to the list and tab it was opened from when there is one. */
export function listHrefFor(game) {
    const saved = readListPosition();
    return saved?.game === game ? saved.url : gameHref(game);
}

function readListPosition() {
    try {
        return JSON.parse(sessionStorage.getItem(LIST_POSITION_KEY));
    } catch {
        return null;
    }
}

function writeStorage(key, value) {
    try {
        sessionStorage.setItem(key, value);
    } catch {
        // Without storage the list simply opens at the top.
    }
}

/** Relative to the site root, like every link the site makes. */
function currentListUrl() {
    return `${pathWithinSite(location.pathname, document.baseURI)}${location.search}${location.hash}`;
}

/** The selected tab lives in the hash, so going back from a Short returns to the Shorts tab. */
function setUpTabs(tablist, showGroup) {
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
    const link = element('a', 'game-card', { href: gameHref(game.slug) });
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

function renderVideoCard({ picture, voices }, { slug, subtitles, languages }, preferred) {
    const language = chooseVoiceLanguage(voices, languages, preferred);
    const voice = voices[language];
    const link = element('a', 'video-card', {
        href: pairHref({ video: picture.id, audio: voice.id, offset: voice.offset, subtitles, game: slug }),
    });

    const thumb = element('span', 'video-card__thumb');
    thumb.append(
        element('img', '', { src: thumbnailUrl(picture.id), alt: '', loading: 'lazy' }),
        element('span', 'video-card__length', {}, formatDuration(picture.duration)),
    );

    const meta = element('span', 'video-card__meta');
    meta.append(element('time', 'video-card__date', { dateTime: picture.publishedAt }, formatDate(picture.publishedAt)));
    if (languages.length > 1) {
        meta.append(renderLanguageTags(languages.filter(code => Object.hasOwn(voices, code)), language));
    }

    link.append(
        thumb,
        element('span', 'video-card__title', {}, picture.title),
        element('span', 'video-card__voice', {}, voice.title),
        meta,
    );
    return wrapInItem(link);
}

function renderLanguageTags(available, playing) {
    const tags = element('span', 'language-tags', { title: `Voice in ${available.map(languageName).join(', ')}` });
    for (const code of available) {
        tags.append(element('span', code === playing ? 'language-tag language-tag--playing' : 'language-tag', {}, code.toUpperCase()));
    }
    return tags;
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
