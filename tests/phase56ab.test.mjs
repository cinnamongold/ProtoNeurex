import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const seeds = [1,2,3,4,5,6];

function story(b, seed) {
  ['mira lives in oslo', 'the door is blue', 'pia works at initech', 'otto owns the car', 'lena is a nurse']
    .forEach(f => b.respond(f, { seed }));
}

test('phase 56ab fault 1: negated yes/no questions answer the negated claim', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    story(b, seed);
    const cases = [
      ['does pia not work at initech?', 'no'],
      ['does pia not work at acme?', 'yes'],
      ['is mira not in oslo?', 'no'],
      ['is mira not in turku?', 'yes'],
      ['does otto not own the car?', 'no'],
      ['does otto not own the bike?', SYSTEM_NOTICE_TEXT],
      ['is the door not blue?', 'no'],
      ['is the door not red?', 'yes'],
      ['is lena not a nurse?', 'no'],
      ['is lena not a baker?', 'yes'],
    ];
    for (const [q, want] of cases) {
      const reply = b.respond(q, { seed }).text;
      assert.ok(reply === 'yes' || reply === 'no' || reply === SYSTEM_NOTICE_TEXT, 'seed ' + seed + ' ' + q + ' -> ' + reply);
      assert.equal(reply, want, 'seed ' + seed + ' ' + q);
    }
  }
});

test('phase 56ab fault 2: malformed disjunction abstains', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the door is blue', { seed });
    assert.equal(b.respond('is the door blue or?', { seed }).text, SYSTEM_NOTICE_TEXT);
    assert.equal(b.respond('is the door blue or blue?', { seed }).text, SYSTEM_NOTICE_TEXT);
    assert.equal(b.respond('is the door blue or red?', { seed }).text, 'blue');
    assert.equal(b.respond('is the door green or red?', { seed }).text, 'no');
    assert.equal(b.respond('is the door blue or purple?', { seed }).text, SYSTEM_NOTICE_TEXT);
  }
});

test('phase 56ab fault 3: coverage gaps and sentence-not-yes', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    story(b, seed);
    assert.equal(b.respond('is mira in oslo?', { seed }).text, 'yes');
    assert.equal(b.respond('is mira in turku?', { seed }).text, 'no');
    assert.equal(b.respond('is the car owned by otto?', { seed }).text, 'yes');
    assert.equal(b.respond('is the car owned by mira?', { seed }).text, 'no');
    assert.equal(b.respond('is lena a nurse?', { seed }).text, 'yes');
    assert.equal(b.respond('is lena a baker?', { seed }).text, 'no');
    const unknown = new Brain({ seed });
    assert.equal(unknown.respond('is mira in oslo?', { seed }).text, SYSTEM_NOTICE_TEXT);
    assert.equal(unknown.respond('is the car owned by otto?', { seed }).text, SYSTEM_NOTICE_TEXT);
    assert.equal(unknown.respond('is lena a nurse?', { seed }).text, SYSTEM_NOTICE_TEXT);
  }
});
