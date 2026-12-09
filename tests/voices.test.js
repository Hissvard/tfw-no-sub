import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chooseVoiceLanguage, collectLanguages, languageName } from '../js/voices.js';

const voices = { jp: { id: 'jp1' }, cn: { id: 'cn1' } };

test('the preferred voice language wins when the video has it', () => {
    assert.equal(chooseVoiceLanguage(voices, ['jp', 'kr', 'cn'], 'cn'), 'cn');
});

test('without the preferred language the game order decides', () => {
    assert.equal(chooseVoiceLanguage(voices, ['jp', 'kr', 'cn'], 'kr'), 'jp');
    assert.equal(chooseVoiceLanguage(voices, ['cn', 'jp'], null), 'cn');
    assert.equal(chooseVoiceLanguage({ kr: { id: 'kr1' } }, ['jp', 'kr'], 'jp'), 'kr');
});

test('a preference never matches inherited object keys', () => {
    assert.equal(chooseVoiceLanguage(voices, ['jp'], 'toString'), 'jp');
});

test('languages across games keep the order they first appear in', () => {
    assert.deepEqual(collectLanguages([{ languages: ['jp'] }, { languages: ['jp', 'kr'] }, {}, { languages: ['cn', 'kr'] }]), ['jp', 'kr', 'cn']);
});

test('unknown language codes read as their code', () => {
    assert.equal(languageName('kr'), 'Korean');
    assert.equal(languageName('th'), 'TH');
});
