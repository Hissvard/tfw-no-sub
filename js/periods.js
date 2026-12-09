/*
 * Year and month filter of a game's list. Dates are read in the viewer's time zone, the same one the cards show,
 * so a video dated 1 Dec on its card is never filed under November.
 */
const YEAR = /^\d{4}$/;
const MONTH = /^(?:[1-9]|1[0-2])$/;
const MONTHS_IN_YEAR = 12;
const monthFormat = new Intl.DateTimeFormat('en-GB', { month: 'short' });

export const ALL_TIME = Object.freeze({ year: null, month: null });

/** A month only counts together with its year. */
export function readPeriod(search) {
    const params = new URLSearchParams(search);
    const year = YEAR.test(params.get('y') ?? '') ? Number(params.get('y')) : null;
    const month = year !== null && MONTH.test(params.get('m') ?? '') ? Number(params.get('m')) : null;
    return { year, month };
}

/** The query string with the period in place of any previous one, other parameters kept. */
export function writePeriod(search, { year, month }) {
    const params = new URLSearchParams(search);
    params.delete('y');
    params.delete('m');
    if (year !== null) {
        params.set('y', String(year));
    }
    if (year !== null && month !== null) {
        params.set('m', String(month));
    }
    const query = params.toString();
    return query ? `?${query}` : '';
}

export function isInPeriod(pair, { year, month }) {
    const published = new Date(pair.picture.publishedAt);
    return (year === null || published.getFullYear() === year)
        && (month === null || published.getMonth() + 1 === month);
}

/** Newest first, only years with at least one pair. */
export function listYears(pairs) {
    const years = new Set(pairs.map(pair => new Date(pair.picture.publishedAt).getFullYear()));
    return [...years].sort((a, b) => b - a);
}

/** Every month of the year, in calendar order, with how many pairs it has. */
export function listMonths(pairs, year) {
    const counts = new Array(MONTHS_IN_YEAR).fill(0);
    for (const pair of pairs) {
        const published = new Date(pair.picture.publishedAt);
        if (published.getFullYear() === year) {
            counts[published.getMonth()] += 1;
        }
    }
    return counts.map((count, index) => ({ month: index + 1, count }));
}

export function monthName(month) {
    return monthFormat.format(new Date(2000, month - 1, 15));
}
