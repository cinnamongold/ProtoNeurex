import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const seeds = [1, 2, 3, 4, 5, 6];
const facts = ['ravi is a baker', 'nina is a nurse', 'otto is a pilot', 'hari is a tailor', 'selma lives in bergen', 'milan lives in turku', 'the gate is green', 'the crate holds nine stones', 'the morning fog is thick', 'petra is the owner of the mill', 'the kettle is tin'];

test('phase 56bc job A: no throw on compound questions', () => {
  const qs = [
    'who is a baker and who is a nurse?',
    'who is a baker and who is a nurse and who is a pilot?',
    'what color is the gate and what color is the kettle?',
    'what is the gate made of and what is the kettle made of?',
    'where is the gate and where is the kettle?',
  ];
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of facts) b.respond(f, { seed });
    for (const q of qs) {
      let reply;
      assert.doesNotThrow(() => { reply = b.respond(q, { seed }); }, seed + ' ' + q);
      assert.equal(typeof reply.text, 'string', seed + ' ' + q);
    }
  }
});

test('phase 56bc job B: compound questions answer both sides', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of facts) b.respond(f, { seed });

    assert.equal(b.respond('where does selma live and where does milan live?', { seed }).text, 'bergen and turku');
    assert.equal(b.respond('who is a baker and who is a nurse?', { seed }).text, 'ravi and nina');
    assert.equal(b.respond('who lives in bergen and who lives in turku?', { seed }).text, 'selma and milan');
    assert.equal(b.respond('which things are green and which things are tin?', { seed }).text, 'the gate and the kettle');
    assert.equal(b.respond('how many stones does the crate hold and how many things are green?', { seed }).text, 'nine and one');
    assert.equal(b.respond('what is the gate and the kettle?', { seed }).text, 'the gate is green and the kettle is tin');

    const color = b.respond('what color is the gate and what color is the kettle?', { seed }).text;
    assert.ok(color === SYSTEM_NOTICE_TEXT || /green/.test(color), seed + ' color -> ' + color);

    const factsBefore = b.factEntries.length;
    b.respond('where does selma live and where does milan live?', { seed });
    assert.equal(b.factEntries.length, factsBefore, seed + ' fact count');
  }
});

test('phase 56bc job C: no fragments on near-miss asks', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of facts) b.respond(f, { seed });

    const expected = 'the gate is green and the kettle is tin';
    assert.equal(b.respond('tell me what you know about the gate and the kettle', { seed }).text, expected);
    assert.equal(b.respond('describ the gate and the kettle', { seed }).text, expected);
    assert.equal(b.respond('tell my about the gate and the kettle', { seed }).text, expected);
    assert.equal(b.respond('tell me about the gate and the kettle, both of them', { seed }).text, SYSTEM_NOTICE_TEXT);
  }
});
