import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain, ABSTAIN_TEXT } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

test('phase 56u fault 1: multi-word greetings classify and teach', () => {
  const b = new Brain({ seed: 9 });
  const m = b.respond('hello there', { seed: 7 });
  assert.equal(m.replyKind, 'greeting');
  b.fixAnswer({ messageId: m.id, text: 'well hello there' });
  assert.equal(b.respond('hello there', { seed: 7 }).text, 'Well hello there.');
  assert.equal(b.respond('hi friend', { seed: 7 }).text, 'Well hello there.');

  for (const [input, kind] of [['howdy', 'greeting'], ['hey you', 'greeting'], ['cheers', 'acknowledge']]) {
    const bb = new Brain({ seed: 9 });
    const mm = bb.respond(input, { seed: 7 });
    assert.equal(mm.replyKind, kind, input);
  }
  const bs = new Brain({ seed: 9 });
  const ms = bs.respond('my cat sleeps all day', { seed: 7 });
  assert.equal(ms.replyKind, 'acknowledge');
});

test('phase 56u fault 2: learned does-not-know wording does not leak to strangers', () => {
  const b = new Brain({ seed: 9 });
  const m = b.respond('zzz qqq', { seed: 7 });
  b.fixAnswer({ messageId: m.id, text: 'any time' });
  assert.equal(b.respond('zzz qqq', { seed: 7 }).text, 'any time');
  assert.equal(b.respond('quantum flux capacitor resonance', { seed: 7 }).text, SYSTEM_NOTICE_TEXT);
});

test('phase 56u fault 3: two-hop questions are repeatable across seeds', () => {
  for (const seed of [1, 2, 3, 5, 7, 9]) {
    const b = new Brain({ seed });
    b.respond('the violin is owned by noor', { seed: 7 });
    b.respond('noor lives in oslo', { seed: 7 });
    assert.equal(b.respond('where does the owner of the violin live?', { seed: 7 }).text, 'oslo', 'seed ' + seed + ' first');
    assert.equal(b.respond('where does the owner of the violin live?', { seed: 7 }).text, 'oslo', 'seed ' + seed + ' second');
    const b2 = new Brain({ seed });
    b2.respond('the violin is owned by noor', { seed: 7 });
    b2.respond('noor lives in oslo', { seed: 7 });
    assert.equal(b2.respond('what city does the owner of the violin live in?', { seed: 7 }).text, 'oslo', 'seed ' + seed + ' equiv');
    assert.equal(b2.respond('where does the owner of the violin live?', { seed: 7 }).text, 'oslo', 'seed ' + seed + ' after equiv');
  }
});

test('phase 56u fault 4: comparison superlatives name chain ends', () => {
  const run = (facts, lighterExpected, heavierExpected) => {
    const b = new Brain({ seed: 1 });
    for (const f of facts) b.respond(f, { seed: 2 });
    assert.equal(b.respond('which is lighter?', { seed: 2 }).text, lighterExpected);
    assert.equal(b.respond('which is heavier?', { seed: 2 }).text, heavierExpected);
  };
  run(['the kettle weighs less than the pan', 'the pan weighs less than the tray'],
      'the kettle is lighter than the tray', 'the tray is heavier than the kettle');
  run(['the kettle weighs more than the pan', 'the pan weighs more than the tray'],
      'the tray is lighter than the kettle', 'the kettle is heavier than the tray');
});