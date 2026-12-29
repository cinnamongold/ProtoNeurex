import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

test('phase 56x job A: totals and there', () => {
  for (const seed of [1, 2, 3, 4, 5, 7]) {
    const b = new Brain({ seed });
    b.respond('noor lives in oslo', { seed: 7 });
    b.respond('ingrid lives in oslo', { seed: 7 });
    b.respond('tomas lives in lund', { seed: 7 });
    assert.equal(b.respond('how many people are there?', { seed: 7 }).text, 'three', 'seed ' + seed);
    assert.equal(b.respond('where does noor live?', { seed: 7 }).text, 'oslo', 'seed ' + seed);
    assert.equal(b.respond('who else lives there?', { seed: 7 }).text, 'ingrid', 'seed ' + seed);
    assert.equal(b.respond('how many people live there?', { seed: 7 }).text, 'two', 'seed ' + seed);

    const none = new Brain({ seed });
    assert.equal(none.respond('how many people are there?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);

    const noplace = new Brain({ seed });
    assert.equal(noplace.respond('who else lives there?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
  }
});

test('phase 56x job B: negation in set and count', () => {
  for (const seed of [1, 2, 3, 4, 5, 7]) {
    const b = new Brain({ seed });
    b.respond('noor lives in oslo', { seed: 7 });
    b.respond('ingrid lives in oslo', { seed: 7 });
    b.respond('tomas lives in lund', { seed: 7 });
    assert.equal(b.respond('who does not live in oslo?', { seed: 7 }).text, 'tomas', 'seed ' + seed);
    assert.equal(b.respond("who doesn't live in oslo?", { seed: 7 }).text, 'tomas', 'seed ' + seed);
    assert.equal(b.respond('how many people do not live in oslo?', { seed: 7 }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('who lives in oslo?', { seed: 7 }).text, 'noor and ingrid', 'seed ' + seed);
    assert.equal(b.respond('how many people live in oslo?', { seed: 7 }).text, 'two', 'seed ' + seed);

    // no match -> abstain for set, none for count
    const c = new Brain({ seed });
    c.respond('noor lives in oslo', { seed: 7 });
    assert.equal(c.respond('who does not live in oslo?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(c.respond('how many people do not live in oslo?', { seed: 7 }).text, 'none', 'seed ' + seed);
  }
});

test('phase 56x job C: yes and no questions', () => {
  for (const seed of [1, 2, 3, 4, 5, 7]) {
    const b = new Brain({ seed });
    b.respond('noor lives in oslo', { seed: 7 });
    b.respond('tomas lives in lund', { seed: 7 });
    b.respond('the door is blue', { seed: 7 });
    assert.equal(b.respond('does noor live in oslo?', { seed: 7 }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('does tomas live in oslo?', { seed: 7 }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is the door blue?', { seed: 7 }).text, 'yes', 'seed ' + seed);
    assert.equal(b.respond('is the door red?', { seed: 7 }).text, 'no', 'seed ' + seed);

    const u = new Brain({ seed });
    assert.equal(u.respond('does noor live in oslo?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(u.respond('is the door blue?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
  }
});

test('phase 56x job D: gender-aware pronouns', () => {
  for (const seed of [1, 2, 3, 4, 5, 7]) {
    const b = new Brain({ seed });
    b.respond('noor works at acme', { seed: 7 });
    b.respond('ingrid works at bank', { seed: 7 });
    assert.equal(b.respond('where does ingrid work?', { seed: 7 }).text, 'bank', 'seed ' + seed);
    assert.equal(b.respond('where does he work?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);

    const m = new Brain({ seed });
    m.respond('tomas is a man', { seed: 7 });
    m.respond('tomas works at bank', { seed: 7 });
    assert.equal(m.respond('where does he work?', { seed: 7 }).text, 'bank', 'seed ' + seed);

    const f = new Brain({ seed });
    f.respond('ingrid is a woman', { seed: 7 });
    f.respond('ingrid works at bank', { seed: 7 });
    assert.equal(f.respond('where does she work?', { seed: 7 }).text, 'bank', 'seed ' + seed);

    const boy = new Brain({ seed });
    boy.respond('tomas is a boy', { seed: 7 });
    boy.respond('tomas works at bank', { seed: 7 });
    assert.equal(boy.respond('where does he work?', { seed: 7 }).text, 'bank', 'seed ' + seed);

    const girl = new Brain({ seed });
    girl.respond('noor is a girl', { seed: 7 });
    girl.respond('noor works at bank', { seed: 7 });
    assert.equal(girl.respond('where does she work?', { seed: 7 }).text, 'bank', 'seed ' + seed);
  }
});
