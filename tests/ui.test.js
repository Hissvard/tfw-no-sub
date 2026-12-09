import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeLengthGap } from '../js/ui.js';
import { coverOf } from '../js/catalog.js';

test('no warning when the lengths match to the second', () => {
    assert.equal(describeLengthGap(95, 95), null);
    assert.equal(describeLengthGap(95.2, 94.9), null);
});

test('the warning states the gap in whole seconds', () => {
    assert.equal(
        describeLengthGap(95, 96),
        "The two videos differ in length by 1 second. If they're out of sync, adjust the offset.",
    );
    assert.equal(
        describeLengthGap(312.4, 314),
        "The two videos differ in length by 2 seconds. If they're out of sync, adjust the offset.",
    );
});

test('the cover is the latest regular video, or the latest Short when there is nothing else', () => {
    const pair = (id, short) => ({ picture: { id, short } });
    assert.equal(coverOf([pair('short1', true), pair('video1', false)]), 'video1');
    assert.equal(coverOf([pair('short1', true)]), 'short1');
    assert.equal(coverOf([]), null);
});
