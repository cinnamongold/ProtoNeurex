import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const seeds = [1, 2, 3, 4, 5, 6];

function story(b, seed) {
  ['selma lives in bergen', 'the lamp is brass', 'ivo works at nordic', 'petra owns the mill', 'hari is a tailor', 'the meeting is at noon', 'the crate holds nine stones']
    .forEach(f => b.respond(f, { seed }));
}

test('phase 56ae job A: -ing phrasing for ownership and quantity', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    story(b, seed);
    assert.equal(b.respond('is petra owning the mill?', { seed }).text, 'yes');
    assert.equal(b.respond('is the mill being owned by petra?', { seed }).text, 'yes');
    assert.equal(b.respond('is the crate holding nine stones?', { seed }).text, 'yes');
    assert.equal(b.respond('is the crate holding ten stones?', { seed }).text, 'no');
    assert.equal(b.respond('is the crate holding nine or ten stones?', { seed }).text, 'yes');
  }
});

test('phase 56ae job B: quantity digit and word normalization', () => {
  for (const seed of seeds) {
    let b = new Brain({ seed });
    b.respond('the crate holds nine stones', { seed });
    assert.equal(b.respond('does the crate hold 9 stones?', { seed }).text, 'yes');
    b = new Brain({ seed });
    b.respond('the crate holds 9 stones', { seed });
    assert.equal(b.respond('does the crate hold nine stones?', { seed }).text, 'yes');
    assert.equal(b.respond('how many stones does the crate hold?', { seed }).text, 'the crate holds 9 stones.');
    b = new Brain({ seed });
    b.respond('the crate holds 9 stones', { seed });
    assert.equal(b.respond('does the crate hold nine?', { seed }).text, 'yes');
    assert.equal(b.respond('does the crate hold nine stone?', { seed }).text, 'yes');
    assert.equal(b.respond('what does the crate hold?', { seed }).text, '9');
  }
});

test('phase 56ae job C: time wh questions', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    story(b, seed);
    assert.equal(b.respond('when is the meeting?', { seed }).text, 'noon');
    assert.equal(b.respond('what time is the meeting?', { seed }).text, 'noon');
    assert.equal(b.respond('when does the meeting happen?', { seed }).text, 'noon');
    assert.equal(b.respond('is the meeting at noon?', { seed }).text, 'yes');
    assert.equal(b.respond('is the meeting at midnight?', { seed }).text, 'no');
  }
});

test('phase 56ae job D: material wording', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the lamp is brass', { seed });
    assert.equal(b.respond('what is the lamp made of?', { seed }).text, 'brass');
    assert.equal(b.respond('is the lamp made of brass?', { seed }).text, 'yes');
    assert.equal(b.respond('is the lamp made of iron?', { seed }).text, 'no');
  }
});

test('phase 56ae job E: material relation consistency', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the lamp is brass', { seed });
    assert.equal(b.respond('the lamp is iron', { seed }).text, SYSTEM_NOTICE_TEXT);
    assert.equal(b.respond('is the lamp brass?', { seed }).text, 'yes');
    assert.equal(b.respond('is the lamp iron?', { seed }).text, 'no');
    assert.equal(b.respond('what colour is the lamp?', { seed }).text, 'brass');
    assert.equal(b.respond('what is the lamp made of?', { seed }).text, 'brass');
    const b2 = new Brain({ seed });
    b2.respond('the lamp is brass', { seed });
    assert.equal(b2.respond('is the lamp iron?', { seed }).text, 'no');
  }
});
