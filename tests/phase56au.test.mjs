import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const seeds = [1, 2, 3, 4, 5, 6];

test('phase 56au job A: what is X like?', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the gate is green', { seed });
    assert.equal(b.respond('what is the gate like?', { seed }).text, 'green');
    assert.equal(b.respond('what color is the gate?', { seed }).text, 'green');
    assert.equal(b.respond('what is the gate made of?', { seed }).text, SYSTEM_NOTICE_TEXT);

    const b2 = new Brain({ seed });
    b2.respond('the gate is green', { seed });
    b2.respond('the gate is wet', { seed });
    assert.equal(b2.respond('what is the gate like?', { seed }).text, 'green and wet');

    const b3 = new Brain({ seed });
    b3.respond('the sky is orange at dusk', { seed });
    b3.respond('the sky is blue at noon', { seed });
    b3.respond('the sky is thick with cloud at night', { seed });
    assert.equal(b3.respond('what is the sky like at dusk?', { seed }).text, 'orange');
    assert.equal(b3.respond('what is the sky like at noon?', { seed }).text, 'blue');
    assert.equal(b3.respond('what is the sky like?', { seed }).text, SYSTEM_NOTICE_TEXT);

    const b4 = new Brain({ seed });
    b4.respond('the cord is wood', { seed });
    assert.equal(b4.respond('what is the cord like?', { seed }).text, 'wood');

    const b5 = new Brain({ seed });
    assert.equal(b5.respond('what is the gate like?', { seed }).text, SYSTEM_NOTICE_TEXT);
  }
});

test('phase 56au job B: self-contradicting claims', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the crate holds nine stones', { seed });
    assert.equal(b.respond('does the crate hold nine stones and ten stones?', { seed }).text, 'no');
    assert.equal(b.respond('does the crate hold nine stones and nine stones?', { seed }).text, 'yes');
    assert.equal(b.respond('does the crate hold ten stones and nine stones?', { seed }).text, 'no');
    assert.equal(b.respond('does the crate hold nine stones or ten stones?', { seed }).text, 'nine stones');
    assert.equal(b.respond('does the crate hold nine stones and seven stones?', { seed }).text, SYSTEM_NOTICE_TEXT);
  }
});

test('phase 56au job C: what do you know about X?', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('milan lives in turku', { seed });
    assert.equal(b.respond('what do you know about milan?', { seed }).text, 'turku');

    const b2 = new Brain({ seed });
    b2.respond('the gate is green', { seed });
    b2.respond('the gate is wet', { seed });
    assert.equal(b2.respond('what do you know about the gate?', { seed }).text, 'green and wet');

    const b3 = new Brain({ seed });
    assert.equal(b3.respond('what do you know about the gate?', { seed }).text, SYSTEM_NOTICE_TEXT);

    const b4 = new Brain({ seed });
    assert.equal(b4.respond('what do you know?', { seed }).text, SYSTEM_NOTICE_TEXT);

    const b5 = new Brain({ seed });
    b5.respond('the gate is green', { seed });
    b5.respond('the crate is wooden', { seed });
    assert.equal(b5.respond('what do you know about the gate and the crate?', { seed }).text, 'the gate is green and the crate is wooden');
  }
});
