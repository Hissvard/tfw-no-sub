/*
 * Text search of a game's list. Every word typed must be found in a pair's titles (the English one or any voice's),
 * either as written or, from five letters on, as the start of a word with one typo.
 */
const WORD_SEPARATOR = /[^\p{L}\p{N}]+/u;
const FUZZY_MIN_LENGTH = 5;
const MAX_TYPOS = 1;

/** Lowercase, without accents, so "Ayaka" finds "AYAKA" and "pokemon" finds "Pokémon". */
export function normalizeText(text) {
    return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

/**
 * Returns a function from a query to the set of matching pairs. The titles are prepared once, and the typo check,
 * the slow part, runs once per distinct word of the whole list rather than once per word of every pair.
 */
export function createSearch(pairs) {
    const entries = pairs.map(pair => ({ pair, ...searchableText(pair) }));
    const vocabulary = [...new Set(entries.flatMap(entry => entry.words))];

    return query => {
        const terms = normalizeText(query).split(WORD_SEPARATOR).filter(Boolean);
        const nearWords = terms.map(term => (term.length >= FUZZY_MIN_LENGTH
            ? new Set(vocabulary.filter(word => startsWithTypo(word, term)))
            : new Set()));
        const matches = entries.filter(({ text, words }) => terms.every(
            (term, index) => text.includes(term) || words.some(word => nearWords[index].has(word)),
        ));
        return new Set(matches.map(entry => entry.pair));
    };
}

function searchableText({ picture, voices }) {
    const titles = [picture.title, ...Object.values(voices).map(voice => voice.title)];
    const text = normalizeText(titles.join(' '));
    return { text, words: [...new Set(text.split(WORD_SEPARATOR).filter(Boolean))] };
}

/** The word starts with the term give or take one letter changed, missing or added. */
function startsWithTypo(word, term) {
    for (const length of [term.length - 1, term.length, term.length + 1]) {
        if (editDistance(word.slice(0, length), term) <= MAX_TYPOS) {
            return true;
        }
    }
    return false;
}

function editDistance(a, b) {
    let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i += 1) {
        const current = [i];
        for (let j = 1; j <= b.length; j += 1) {
            const substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
            current.push(Math.min(previous[j] + 1, current[j - 1] + 1, substitution));
        }
        previous = current;
    }
    return previous[b.length];
}
