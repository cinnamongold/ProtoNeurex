import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const seeds = [1, 2, 3, 4, 5, 6];

test('phase 56ax job A: untaught tell-me-about gives the notice', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the gate is green', { seed });
    b.respond('ravi is a baker', { seed });
    assert.equal(b.respond('tell me about the cord', { seed }).text, SYSTEM_NOTICE_TEXT);
    assert.equal(b.respond('tell me about it', { seed }).text, SYSTEM_NOTICE_TEXT);
    assert.equal(b.respond('what do you know about the cord?', { seed }).text, SYSTEM_NOTICE_TEXT);
    assert.equal(b.respond('tell me about the cord', { seed }).text, b.respond('what do you know about the cord?', { seed }).text);

    const b2 = new Brain({ seed });
    const facts = ['ravi is a baker', 'nina is a nurse', 'otto is a pilot', 'hari is a tailor', 'selma lives in bergen', 'milan lives in turku', 'the gate is green', 'the crate holds nine stones', 'the morning fog is thick', 'petra is the owner of the mill', 'the kettle is tin'];
    for (const f of facts) b2.respond(f, { seed });
    for (const thing of ['the cord', 'the ladder', 'the box', 'the window', 'the shop', 'aunt mary']) {
      assert.equal(b2.respond('tell me about ' + thing, { seed }).text, SYSTEM_NOTICE_TEXT, thing);
    }
    assert.equal(b2.respond('tell me about the gate and the kettle', { seed }).text, 'the gate is green and the kettle is tin');
    assert.equal(b2.respond('tell me about the gate and the cord', { seed }).text, SYSTEM_NOTICE_TEXT);
    assert.equal(b2.respond('tell me about the gate', { seed }).text, b2.respond('what do you know about the gate?', { seed }).text);
    assert.equal(b2.respond('tell me about petra', { seed }).text, b2.respond('what do you know about petra?', { seed }).text);
  }

  const texts = seeds.map(seed => {
    const b = new Brain({ seed });
    b.respond('the gate is green', { seed });
    b.respond('ravi is a baker', { seed });
    return b.respond('tell me about the cord', { seed }).text;
  });
  for (const t of texts) assert.equal(t, texts[0]);
});

test('phase 56ax job B: ownership questions and extra wording', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('petra is the owner of the mill', { seed });
    b.respond('zara owns the boat', { seed });
    b.respond('otto is a pilot', { seed });
    assert.equal(b.respond('who is the owner of the mill?', { seed }).text, 'petra');
    assert.equal(b.respond('what does petra own?', { seed }).text, 'the mill');
    assert.equal(b.respond('does petra own the mill?', { seed }).text, 'yes');
    assert.equal(b.respond('does petra own the boat?', { seed }).text, 'no');
    assert.equal(b.respond('is petra the owner of the boat?', { seed }).text, 'no');

    const b2 = new Brain({ seed });
    b2.respond('dana is the owner of the shop', { seed });
    b2.respond('luca owns the van', { seed });
    assert.equal(b2.respond('who is the owner of the shop?', { seed }).text, 'dana');
    assert.equal(b2.respond('what does dana own?', { seed }).text, 'the shop');
    assert.equal(b2.respond('does dana own the van?', { seed }).text, 'no');
    assert.equal(b2.respond('who owns the van?', { seed }).text, 'luca');
    assert.equal(b2.respond('what does luca own?', { seed }).text, 'the van');
  }
});

test('phase 56ax job C: negated who for ownership', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('petra is the owner of the mill', { seed });
    assert.equal(b.respond('who does not own the mill?', { seed }).text, SYSTEM_NOTICE_TEXT);
    assert.equal(b.respond('who does not own the boat?', { seed }).text, 'petra');

    const b2 = new Brain({ seed });
    b2.respond('petra is the owner of the mill', { seed });
    b2.respond('zara owns the boat', { seed });
    assert.equal(b2.respond('who does not own the mill?', { seed }).text, 'zara');
    assert.equal(b2.respond('who does not own the boat?', { seed }).text, 'petra');
  }
});