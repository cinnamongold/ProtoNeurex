import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const seeds = [1, 2, 3, 4, 5, 6];
const notice = "The system doesn't know how to respond. Double-tap to teach it";



test('phase 56al job A: plain fact and time-modified fact coexist', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the door is green', { seed });
    b.respond('the door is red at noon', { seed });
    const facts = b.listFacts();
    assert.equal(facts.length, 2, 'both facts remain');
    b.chat = []; b.recentOutputs = [];
    assert.equal(b.respond('what color is the door?', { seed }).text, 'green');
    b.chat = []; b.recentOutputs = [];
    assert.equal(b.respond('what color is the door at noon?', { seed }).text, 'red');
  }
});

test('phase 56al job B: bare time words never pollute values', () => {
  const cases = [
    ['milan lives in turku now', 'where does milan live?', 'turku', 'where does milan live now?', 'milan lives in turku now'],
    ['noor works at acme today', 'where does noor work?', 'acme', 'where does noor work today?', 'noor works at acme today'],
    ['the shop opens at nine tomorrow', 'when does the shop open?', 'nine', null],
    ['the kettle is tin yesterday', 'what is the kettle made of?', 'tin', null],
    ['the door is red tonight', 'what color is the door?', 'red', null],
  ];
  for (const seed of seeds) {
    for (const [stmt, q, exp, q2, exp2] of cases) {
      const b = new Brain({ seed });
      b.respond(stmt, { seed });
      b.chat = []; b.recentOutputs = [];
      assert.equal(b.respond(q, { seed }).text, exp, stmt + ' / ' + q);
      if (q2) {
        b.chat = []; b.recentOutputs = [];
        assert.equal(b.respond(q2, { seed }).text, exp2 || exp, stmt + ' / ' + q2);
      }
    }
  }
});

test('phase 56al job B: this morning in both directions', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the door is red this morning', { seed });
    b.chat = []; b.recentOutputs = [];
    assert.equal(b.respond('what color is the door?', { seed }).text, 'red');
    b.chat = []; b.recentOutputs = [];
    assert.equal(b.respond('what color is the door this morning?', { seed }).text, 'the door is red this morning');
  }
});

test('phase 56al job B: all bare time words in both directions', () => {
  const words = ['now', 'today', 'tomorrow', 'yesterday', 'tonight'];
  for (const seed of seeds) {
    for (const w of words) {
      const b = new Brain({ seed });
      b.respond('the door is red ' + w, { seed });
      b.chat = []; b.recentOutputs = [];
      assert.equal(b.respond('what color is the door?', { seed }).text, 'red', w + ' fact');
      b.chat = []; b.recentOutputs = [];
      assert.equal(b.respond('what color is the door ' + w + '?', { seed }).text, 'the door is red ' + w, w + ' question');
    }
  }
});

test('phase 56al job C: timeless fact answers time phrase (colour/location/work/role/ownership/material/quantity)', () => {
  const cases = [
    ['the gate is green', 'what color is the gate today?', 'green'],
    ['selma lives in bergen', 'where does selma live today?', 'bergen'],
    ['ivo works at nordic', 'where does ivo work today?', 'nordic'],
    ['hari is a tailor', 'what is hari today?', 'a tailor'],
    ['petra owns the mill', 'what does petra own today?', 'the mill'],
    ['the lamp is made of brass', 'what is the lamp made of today?', 'brass'],
    ['the crate holds nine stones', 'how many stones does the crate hold today?', 'nine'],
  ];
  for (const seed of seeds) {
    for (const [stmt, q, exp] of cases) {
      const b = new Brain({ seed });
      b.respond(stmt, { seed });
      b.chat = []; b.recentOutputs = [];
      assert.equal(b.respond(q, { seed }).text, exp, stmt + ' / ' + q);
    }
  }
});

