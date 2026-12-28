import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const seeds = [1, 2, 3, 4, 5, 6];

test('phase 56av job A: quantity in a mixed store', () => {
  for (const seed of seeds) {
    const facts = ['ravi is a baker', 'nina is a nurse', 'otto is a pilot', 'hari is a tailor', 'selma lives in bergen', 'milan lives in turku', 'the gate is green', 'the crate holds nine stones'];
    const b = new Brain({ seed });
    for (const f of facts) b.respond(f, { seed });
    assert.equal(b.respond('does the crate hold nine stones?', { seed }).text, 'yes');
    assert.equal(b.respond('does the crate hold ten stones?', { seed }).text, 'no');
    assert.equal(b.respond('how many stones does the crate hold?', { seed }).text, 'nine');
    assert.equal(b.respond('what does the crate hold?', { seed }).text, 'nine');

    const b2 = new Brain({ seed });
    for (const f of [...facts, 'the morning fog is thick', 'petra is the owner of the mill']) b2.respond(f, { seed });
    assert.equal(b2.respond('does the crate hold nine stones?', { seed }).text, 'yes');
    assert.equal(b2.respond('does the crate hold ten stones?', { seed }).text, 'no');
    assert.equal(b2.respond('how many stones does the crate hold?', { seed }).text, 'nine');
    assert.equal(b2.respond('what does the crate hold?', { seed }).text, 'nine');
  }
});

test('phase 56av job B: quantity is a property like colour', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the crate holds nine stones', { seed });
    assert.equal(b.respond('what is the crate like?', { seed }).text, 'nine stones');

    const b2 = new Brain({ seed });
    b2.respond('the gate is green', { seed });
    b2.respond('the crate holds nine stones', { seed });
    assert.equal(b2.respond('what is the crate like?', { seed }).text, 'nine stones');
    assert.equal(b2.respond('what is the gate like?', { seed }).text, 'green');

    const b3 = new Brain({ seed });
    b3.respond('the crate holds nine stones at noon', { seed });
    b3.respond('the crate holds ten stones at night', { seed });
    assert.equal(b3.respond('what is the crate like?', { seed }).text, SYSTEM_NOTICE_TEXT);
    assert.equal(b3.respond('what is the crate like at noon?', { seed }).text, 'nine stones');

    const b4 = new Brain({ seed });
    b4.respond('the crate holds nine stones', { seed });
    b4.respond('the crate is wooden', { seed });
    assert.equal(b4.respond('what is the crate like?', { seed }).text, 'nine stones and wooden');
  }
});

test('phase 56av job C: a timeless fact answers a time-word question', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the gate is green', { seed });
    assert.equal(b.respond('what is the gate like at noon?', { seed }).text, 'green');

    const b2 = new Brain({ seed });
    b2.respond('the gate is green at noon', { seed });
    assert.equal(b2.respond('what is the gate like?', { seed }).text, 'green');
    assert.equal(b2.respond('what is the gate like at noon?', { seed }).text, 'green');
    assert.equal(b2.respond('what is the gate like at night?', { seed }).text, SYSTEM_NOTICE_TEXT);

    const b3 = new Brain({ seed });
    b3.respond('the sky is orange at dusk', { seed });
    assert.equal(b3.respond('what is the sky like?', { seed }).text, 'orange');
    assert.equal(b3.respond('what is the sky like at dusk?', { seed }).text, 'orange');
  }
});