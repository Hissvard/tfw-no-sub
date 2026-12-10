import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSearch, normalizeText } from '../js/search.js';

const DANICA = {
    picture: { title: 'Character Teaser - "Danica: Sea of Ice and Steel" | Genshin Impact' },
    voices: { jp: { title: '【原神】エピソード ダニカ「氷鋒の海」' }, kr: { title: '원신 | 다니카 캐릭터 PV' } },
};
const DAILY = { picture: { title: 'Daily Commissions' }, voices: {} };
const search = createSearch([DANICA, DAILY]);
const finds = (query, pair = DANICA) => search(query).has(pair);

test('text is compared without case or accents', () => {
    assert.equal(normalizeText('Pokémon ÉTÉ'), 'pokemon ete');
});

test('every word typed must be found, in any title', () => {
    assert.equal(finds('danica teaser'), true);
    assert.equal(finds('TEASER   danica'), true);
    assert.equal(finds('ダニカ'), true);
    assert.equal(finds('다니카'), true);
    assert.equal(finds('danica trailer'), false);
    assert.equal(search('').size, 2);
});

test('from five letters on, one typo at the start of a word is forgiven', () => {
    assert.equal(finds('dannica'), true);
    assert.equal(finds('danca'), true);
    assert.equal(finds('genshn'), true);
    assert.equal(finds('tesaer'), false);
    assert.equal(finds('dani', DAILY), false);
});
