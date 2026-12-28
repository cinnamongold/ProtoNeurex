import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const seeds = [1, 2, 3, 4, 5, 6];

const smallFacts = ['ravi is a baker', 'nina is a nurse', 'the gate is green', 'the kettle is tin'];
const allFacts = ['ravi is a baker', 'nina is a nurse', 'otto is a pilot', 'hari is a tailor', 'selma lives in bergen', 'milan lives in turku', 'the gate is green', 'the crate holds nine stones', 'the morning fog is thick', 'petra is the owner of the mill', 'the kettle is tin'];

test('phase 56ba job A: no throw on either/or is questions', () => {
  const qs = [
    'is the gate green or is the kettle tin?',
    'is the gate green or is the crate full?',
    'is the gate green or is it blue?',
    'is ravi a baker or is nina a nurse?',
    'is petra the owner of the mill or is the kettle tin?',
  ];
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of allFacts) b.respond(f, { seed });
    for (const q of qs) {
      let reply;
      assert.doesNotThrow(() => { reply = b.respond(q, { seed }); }, seed + ' ' + q);
      assert.equal(typeof reply.text, 'string', seed + ' ' + q);
    }
  }
});

test('phase 56ba job B: asking does not teach', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of smallFacts) b.respond(f, { seed });

    // Polluting ask-forms must not change the taught green set.
    assert.equal(b.respond('which things are green?', { seed }).text, 'the gate');
    b.respond('name something that is green', { seed });
    assert.equal(b.respond('which things are green?', { seed }).text, 'the gate');
    assert.equal(b.respond('what is green?', { seed }).text, 'the gate');
    assert.equal(b.respond('tell me about name something that', { seed }).text, SYSTEM_NOTICE_TEXT);
    assert.equal(b.respond('how many things are green?', { seed }).text, 'one');

    // Full store: ask-forms never add or change a fact.
    const b2 = new Brain({ seed });
    for (const f of allFacts) b2.respond(f, { seed });
    const probes = ['which things are green?', 'what is green?', 'how many things are green?', 'tell me about the gate', 'tell me about the kettle'];
    const askForms = ['is anything green?', 'what is made of tin?', 'say something about the gate'];
    for (const ask of askForms) {
      const before = probes.map(q => b2.respond(q, { seed }).text);
      const factsBefore = b2.factEntries.length;
      b2.respond(ask, { seed });
      const after = probes.map(q => b2.respond(q, { seed }).text);
      assert.deepEqual(after, before, seed + ' ' + ask);
      assert.equal(b2.factEntries.length, factsBefore, seed + ' ' + ask);
    }
  }
});

test('phase 56ba job C: closed-world edge answers', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of allFacts) b.respond(f, { seed });
    assert.equal(b.respond('is the gate green or is it blue?', { seed }).text, 'green');
    assert.equal(b.respond('is the gate made of green?', { seed }).text, SYSTEM_NOTICE_TEXT);
  }
});
