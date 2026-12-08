import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeLengthGap } from '../js/ui.js';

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
