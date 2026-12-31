import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

test('phase 56v job A: set questions', () => {
  for (const seed of [1, 2, 3, 4, 5, 7]) {
    const b = new Brain({ seed });
    b.respond('noor lives in oslo', { seed: 7 });
    b.respond('ingrid lives in oslo', { seed: 7 });
    b.respond('tomas lives in lund', { seed: 7 });
    assert.equal(b.respond('who lives in oslo?', { seed: 7 }).text, 'noor and ingrid', 'seed ' + seed);
    assert.equal(b.respond('which people live in oslo?', { seed: 7 }).text, 'noor and ingrid', 'seed ' + seed);

    const one = new Brain({ seed });
    one.respond('noor lives in oslo', { seed: 7 });
    assert.equal(one.respond('who lives in oslo?', { seed: 7 }).text, 'noor', 'seed ' + seed);

    const none = new Brain({ seed });
    assert.equal(none.respond('who lives in oslo?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
  }
});

test('phase 56v job B: counting', () => {
  for (const seed of [1, 2, 3, 4, 5, 7]) {
    const b = new Brain({ seed });
    b.respond('noor lives in oslo', { seed: 7 });
    b.respond('ingrid lives in oslo', { seed: 7 });
    b.respond('tomas lives in lund', { seed: 7 });
    assert.equal(b.respond('how many people live in oslo?', { seed: 7 }).text, 'two', 'seed ' + seed);
    assert.equal(b.respond('how many people live in lund?', { seed: 7 }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('how many people live in paris?', { seed: 7 }).text, 'none', 'seed ' + seed);
    assert.equal(b.respond('how many things are in oslo?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
  }
});

test('phase 56v job C: pronoun follow-up', () => {
  for (const seed of [1, 2, 3, 4, 5, 7]) {
    const b = new Brain({ seed });
    b.respond('noor lives in oslo', { seed: 7 });
    b.respond('ingrid lives in turku', { seed: 7 });
    assert.equal(b.respond('where does noor live?', { seed: 7 }).text, 'oslo', 'seed ' + seed);
    assert.equal(b.respond('what about ingrid?', { seed: 7 }).text, 'turku', 'seed ' + seed);
    assert.equal(b.respond('where does she live?', { seed: 7 }).text, 'turku', 'seed ' + seed);

    const none = new Brain({ seed });
    assert.equal(none.respond('where does she work?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
  }
});