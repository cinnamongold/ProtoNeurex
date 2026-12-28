import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const seeds = [1, 2, 3, 4, 5, 6];
const facts = ['ravi is a baker', 'nina is a nurse', 'the gate is green', 'petra is the owner of the mill', 'the kettle is tin', 'the morning fog is thick'];

test('phase 56ay job A: describe takes the tell and know path', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of facts) b.respond(f, { seed });
    assert.equal(b.respond('describe the gate', { seed }).text, 'green');
    assert.equal(b.respond('describe petra', { seed }).text, 'the owner of the mill');
    assert.equal(b.respond('describe the cord', { seed }).text, SYSTEM_NOTICE_TEXT);
    assert.equal(b.respond('describe the gate and the kettle', { seed }).text, 'the gate is green and the kettle is tin');
    assert.equal(b.respond('describe it', { seed }).text, SYSTEM_NOTICE_TEXT);

    const b2 = new Brain({ seed });
    b2.respond('ravi is a baker', { seed });
    b2.respond('the gate is green', { seed });
    assert.equal(b2.respond('describe the gate', { seed }).text, 'green');
    assert.equal(b2.respond('describe the cord', { seed }).text, SYSTEM_NOTICE_TEXT);

    const b3 = new Brain({ seed });
    for (const f of facts) b3.respond(f, { seed });
    assert.equal(b3.respond('describe the gate tonight', { seed }).text, b3.respond('tell me about the gate tonight', { seed }).text);
  }
});

test('phase 56ay job B: ask-forms only produce the notice, a stored value, or a stored fact', () => {
  const storeValues = new Set(['a baker', 'a nurse', 'green', 'the owner of the mill', 'tin', 'thick']);
  const factWordings = new Set(facts);
  const subjects = ['the gate', 'ravi', 'the cord', 'petra', 'the kettle', 'aunt mary'];
  const forms = ['tell me about X', 'describe X', 'what do you know about X?', 'what is X like?', 'what is X?', 'describe X and Y', 'describe it'];

  function valid(reply) {
    if (reply === SYSTEM_NOTICE_TEXT) return true;
    if (factWordings.has(reply)) return true;
    const parts = reply.split(/\s*,\s*|\s+and\s+/i).map(s => s.trim()).filter(Boolean);
    return parts.length > 0 && parts.every(p => storeValues.has(p) || factWordings.has(p));
  }

  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of facts) b.respond(f, { seed });
    for (const subject of subjects) {
      for (const form of forms) {
        const q = form === 'describe it' ? form : form.replace('X', subject).replace('Y', 'the kettle');
        const reply = b.respond(q, { seed }).text;
        assert.ok(valid(reply), seed + ' ' + q + ' -> ' + reply);
      }
    }
  }
});

test('phase 56ay job C: other wordings never use another thing\'s fact', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of facts) b.respond(f, { seed });
    assert.equal(b.respond('info on the cord', { seed }).text, SYSTEM_NOTICE_TEXT);
    assert.equal(b.respond('details about the cord', { seed }).text, SYSTEM_NOTICE_TEXT);
    assert.equal(b.respond('details about the gate', { seed }).text, 'green');
  }
});