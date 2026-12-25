import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

test('phase 56w fault 1: stale facts after a move', () => {
  for (const seed of [1, 2, 3, 4, 5, 7]) {
    const b = new Brain({ seed });
    b.respond('teach: noor lives in oslo => noor lives in oslo', { seed: 7 });
    b.respond('teach: ingrid lives in oslo => ingrid lives in oslo', { seed: 7 });
    b.respond('teach: noor lives in lund => noor lives in lund', { seed: 7 });
    assert.equal(b.respond('who lives in oslo?', { seed: 7 }).text, 'ingrid', 'seed ' + seed);
    assert.equal(b.respond('how many people live in oslo?', { seed: 7 }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('who lives in lund?', { seed: 7 }).text, 'noor', 'seed ' + seed);
    assert.equal(b.respond('how many people live in lund?', { seed: 7 }).text, 'one', 'seed ' + seed);
  }
});

test('phase 56w fault 2: employer facts, set, count and pronoun', () => {
  for (const seed of [1, 2, 3, 4, 5, 7]) {
    const one = new Brain({ seed });
    one.respond('noor works at acme', { seed: 7 });
    assert.equal(one.respond('where does noor work?', { seed: 7 }).text, 'acme', 'seed ' + seed);

    const two = new Brain({ seed });
    two.respond('noor works for acme', { seed: 7 });
    assert.equal(two.respond('where does noor work?', { seed: 7 }).text, 'acme', 'seed ' + seed);

    const job = new Brain({ seed });
    job.respond('noor works as a teacher', { seed: 7 });
    assert.equal(job.respond("what is noor's job?", { seed: 7 }).text, 'teacher', 'seed ' + seed);

    const setc = new Brain({ seed });
    setc.respond('noor works at acme', { seed: 7 });
    setc.respond('ingrid works at acme', { seed: 7 });
    setc.respond('tomas works at beta', { seed: 7 });
    assert.equal(setc.respond('who works at acme?', { seed: 7 }).text, 'noor and ingrid', 'seed ' + seed);
    assert.equal(setc.respond('how many people work at acme?', { seed: 7 }).text, 'two', 'seed ' + seed);

    const pron = new Brain({ seed });
    pron.respond('noor works at acme', { seed: 7 });
    assert.equal(pron.respond('where does she work?', { seed: 7 }).text, 'acme', 'seed ' + seed);
  }
});

test('phase 56w fault 3: pronoun after a statement turn', () => {
  for (const seed of [1, 2, 3, 4, 5, 7]) {
    const a = new Brain({ seed });
    a.respond('noor lives in oslo', { seed: 7 });
    assert.equal(a.respond('where does she live?', { seed: 7 }).text, 'oslo', 'seed ' + seed);

    const b = new Brain({ seed });
    b.respond('ingrid lives in turku', { seed: 7 });
    assert.equal(b.respond('where does she live?', { seed: 7 }).text, 'turku', 'seed ' + seed);

    const c = new Brain({ seed });
    c.respond('noor works at acme', { seed: 7 });
    assert.equal(c.respond('where does she work?', { seed: 7 }).text, 'acme', 'seed ' + seed);

    const d = new Brain({ seed });
    assert.equal(d.respond('where does she live?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    const e = new Brain({ seed });
    assert.equal(e.respond('where does she work?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);

    const f = new Brain({ seed });
    f.respond('hi', { seed: 7 });
    assert.equal(f.respond('where does she live?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);

    const g = new Brain({ seed });
    g.respond('noor works at acme', { seed: 7 });
    g.respond('ingrid works at beta', { seed: 7 });
    g.respond('what about ingrid?', { seed: 7 });
    assert.equal(g.respond('where does she work?', { seed: 7 }).text, 'beta', 'seed ' + seed);
  }
});