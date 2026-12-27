import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const seeds = [1, 2, 3, 4, 5, 6];
const notice = "The system doesn't know how to respond. Double-tap to teach it";

test('phase 56aq Job A: time phrase inside subject name stays part of subject', () => {
  for (const seed of seeds) {
    const story = ['the morning fog is thick', 'the evening train is late', 'the night bus is empty'];
    const b = new Brain({ seed });
    for (const s of story) b.respond(s, { seed });
    b.chat = []; b.recentOutputs = [];
    assert.equal(b.respond('what kind of fog is there in the morning?', { seed }).text, 'thick');
    assert.equal(b.respond('what is the fog like in the morning?', { seed }).text, 'thick');
    assert.equal(b.respond('what is the morning fog like?', { seed }).text, 'thick');

    const c = new Brain({ seed });
    c.respond('the cup is white in the morning', { seed });
    c.chat = []; c.recentOutputs = [];
    assert.equal(c.respond('what color is the cup in the morning?', { seed }).text, 'white');
    assert.equal(c.respond('what color is the cup?', { seed }).text, 'white');

    const g = new Brain({ seed });
    g.respond('the gate is green', { seed });
    g.respond('the sky is orange at dusk', { seed });
    g.chat = []; g.recentOutputs = [];
    assert.equal(g.respond('what color is the gate tonight?', { seed }).text, 'green');
  }
});

test('phase 56aq Job B: closed-world yes/no from learned facts', () => {
  for (const seed of seeds) {
    // single-valued colour
    const b = new Brain({ seed });
    b.respond('the gate is green', { seed });
    b.chat = []; b.recentOutputs = [];
    assert.equal(b.respond('the gate is green?', { seed }).text, 'yes');
    assert.equal(b.respond('the gate is not green?', { seed }).text, 'no');
    assert.equal(b.respond('the gate is red?', { seed }).text, 'no');
    assert.equal(b.respond('the gate is purple?', { seed }).text, 'no');

    // two taught colours -> untaught value is notice
    const b2 = new Brain({ seed });
    b2.respond('the gate is green at dawn', { seed });
    b2.respond('the gate is blue at dusk', { seed });
    b2.chat = []; b2.recentOutputs = [];
    assert.equal(b2.respond('the gate is purple?', { seed }).text, notice);
    assert.equal(b2.respond('the gate is green?', { seed }).text, 'yes');

    // quantity
    const b3 = new Brain({ seed });
    b3.respond('the crate holds nine stones', { seed });
    b3.chat = []; b3.recentOutputs = [];
    assert.equal(b3.respond('the crate holds nine stones?', { seed }).text, 'yes');
    assert.equal(b3.respond('the crate holds not nine stones?', { seed }).text, 'no');
    assert.equal(b3.respond('is the crate having nine stones?', { seed }).text, 'yes');

    // owner
    const b4 = new Brain({ seed });
    b4.respond('petra is the owner of the mill', { seed });
    b4.chat = []; b4.recentOutputs = [];
    assert.equal(b4.respond('petra is the owner of the mill?', { seed }).text, 'yes');
    assert.equal(b4.respond('petra is not the owner of the mill?', { seed }).text, 'no');

    // category
    const b5 = new Brain({ seed });
    b5.respond('hari is a tailor', { seed });
    b5.chat = []; b5.recentOutputs = [];
    assert.equal(b5.respond('hari is a tailor?', { seed }).text, 'yes');
    assert.equal(b5.respond('hari is not a tailor?', { seed }).text, 'no');

    // unknown subject
    const b6 = new Brain({ seed });
    b6.respond('the gate is green', { seed });
    b6.chat = []; b6.recentOutputs = [];
    assert.equal(b6.respond('does the cord hold nine stones?', { seed }).text, notice);
  }
});

test('phase 56aq Job C: negated who/where questions', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('ravi is a baker', { seed });
    b.respond('nina is a nurse', { seed });
    b.respond('otto is a pilot', { seed });
    b.chat = []; b.recentOutputs = [];
    assert.equal(b.respond('who is not a baker?', { seed }).text, 'nina and otto');

    const b2 = new Brain({ seed });
    b2.respond('selma lives in bergen', { seed });
    b2.respond('milan lives in turku', { seed });
    b2.chat = []; b2.recentOutputs = [];
    assert.equal(b2.respond('who does not live in bergen?', { seed }).text, 'milan');

    const b3 = new Brain({ seed });
    b3.respond('ravi is a baker', { seed });
    b3.respond('nina is a baker', { seed });
    b3.chat = []; b3.recentOutputs = [];
    assert.equal(b3.respond('who is not a baker?', { seed }).text, 'none');

    const b4 = new Brain({ seed });
    b4.respond('ravi is a baker', { seed });
    b4.chat = []; b4.recentOutputs = [];
    assert.equal(b4.respond('who is not a tailor?', { seed }).text, notice);

    const b5 = new Brain({ seed });
    b5.respond('petra is the owner of the mill', { seed });
    b5.chat = []; b5.recentOutputs = [];
    assert.equal(b5.respond("isn't petra the owner of the mill?", { seed }).text, notice);
  }
});

test('phase 56aq Job D: when and what time agree on conflict and trailing marker', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the shop opens at nine tomorrow', { seed });
    b.chat = []; b.recentOutputs = [];
    assert.equal(b.respond('when does the shop open tomorrow?', { seed }).text, 'nine tomorrow');
    assert.equal(b.respond('at what time does the shop open tomorrow?', { seed }).text, 'nine tomorrow');
    assert.equal(b.respond('when does the shop open?', { seed }).text, 'nine');
    assert.equal(b.respond('what time does the shop open?', { seed }).text, 'nine');
  }
});
