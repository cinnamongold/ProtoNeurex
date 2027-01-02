import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

test('phase 56y job A: yes/no does not leak another relation', () => {
  for (const seed of [1, 2, 3, 4, 5, 7]) {
    const a = new Brain({ seed });
    a.respond('the car is owned by otto', { seed: 7 });
    assert.equal(a.respond('is the car steel?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);

    const b = new Brain({ seed });
    b.respond('mira lives in bergen', { seed: 7 });
    assert.equal(b.respond('is mira blue?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);

    const c = new Brain({ seed });
    c.respond('the door is blue', { seed: 7 });
    c.respond('the lamp is wood', { seed: 7 });
    assert.equal(c.respond('is the lamp blue?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);

    const d = new Brain({ seed });
    d.respond('the door is blue', { seed: 7 });
    assert.equal(d.respond('is the door green?', { seed: 7 }).text, 'no', 'seed ' + seed);

    const e = new Brain({ seed });
    assert.equal(e.respond('is the car steel?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
  }
});

test('phase 56y job B: conjunctions in set and count', () => {
  for (const seed of [1, 2, 3, 4, 5, 7]) {
    const b = new Brain({ seed });
    b.respond('mira lives in oslo', { seed: 7 });
    b.respond('mira works at acme', { seed: 7 });
    b.respond('otto lives in oslo', { seed: 7 });

    assert.equal(b.respond('how many people live in oslo and work at acme?', { seed: 7 }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('who lives in oslo and works at acme?', { seed: 7 }).text, 'mira', 'seed ' + seed);

    // negation inside a conjunction follows the stored-value rule
    assert.equal(b.respond('who lives in oslo and does not work at acme?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('how many people live in oslo and do not work at acme?', { seed: 7 }).text, 'none', 'seed ' + seed);

    // unsupported half abstains
    assert.equal(b.respond('who lives in oslo and works at beta?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('how many people live in oslo and work at beta?', { seed: 7 }).text, "The system doesn't know how to respond. Double-tap to teach it", 'seed ' + seed);
  }
});

test('phase 56y job C: works in is an employer/place relation', () => {
  for (const seed of [1, 2, 3, 4, 5, 7]) {
    const b = new Brain({ seed });
    b.respond('mira works in oslo', { seed: 7 });
    assert.equal(b.respond('where does mira work?', { seed: 7 }).text, 'oslo', 'seed ' + seed);
    assert.equal(b.respond('who works in oslo?', { seed: 7 }).text, 'mira', 'seed ' + seed);
    assert.equal(b.respond('how many people work in oslo?', { seed: 7 }).text, 'one', 'seed ' + seed);

    const c = new Brain({ seed });
    c.respond('mira works at acme', { seed: 7 });
    assert.equal(c.respond('where does mira work?', { seed: 7 }).text, 'acme', 'seed ' + seed);
  }
});

test('phase 56y job D: remaining three-link wording', () => {
  for (const seed of [1, 2, 3, 4, 5, 7]) {
    const b = new Brain({ seed });
    b.respond('the violin is owned by mira', { seed: 7 });
    b.respond('mira owns the shop', { seed: 7 });
    b.respond('mira lives in oslo', { seed: 7 });
    assert.equal(b.respond('where is the shop owned by the owner of the violin?', { seed: 7 }).text, 'oslo', 'seed ' + seed);
    assert.equal(b.respond('which city is the owner of the violin in?', { seed: 7 }).text, 'oslo', 'seed ' + seed);
    assert.equal(b.respond('what city does the owner of the violin live in?', { seed: 7 }).text, 'oslo', 'seed ' + seed);

    // missing link abstains
    const m = new Brain({ seed });
    m.respond('mira owns the shop', { seed: 7 });
    m.respond('mira lives in oslo', { seed: 7 });
    assert.equal(m.respond('where is the shop owned by the owner of the violin?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);

    // ambiguous owner abstains
    const a = new Brain({ seed });
    a.respond('the violin is owned by mira', { seed: 7 });
    a.respond('lena owns the shop', { seed: 7 });
    a.respond('mira owns the shop', { seed: 7 });
    a.respond('mira lives in oslo', { seed: 7 });
    assert.equal(a.respond('where is the shop owned by the owner of the violin?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
  }
});
