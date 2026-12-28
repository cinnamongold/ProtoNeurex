import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const seeds = [1, 2, 3, 4, 5, 6];
const facts = ['ravi is a baker', 'nina is a nurse', 'otto is a pilot', 'hari is a tailor', 'selma lives in bergen', 'milan lives in turku', 'the gate is green', 'the crate holds nine stones', 'the morning fog is thick', 'petra is the owner of the mill', 'the kettle is tin'];
const notice = SYSTEM_NOTICE_TEXT;

test('phase 56bd job A: multi-subject ask never answers one side only', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of facts) b.respond(f, { seed });

    const r1 = b.respond('what colour are the gate and the kettle?', { seed }).text;
    assert.notEqual(r1, 'green', seed + ' colour gate+kettle -> ' + r1);
    assert.notEqual(r1, 'tin', seed + ' colour gate+kettle -> ' + r1);

    const r2 = b.respond('what color are the gate and the cord?', { seed }).text;
    assert.notEqual(r2, 'green', seed + ' color gate+cord -> ' + r2);

    const r3 = b.respond('what is the gate and the kettle and the cord?', { seed }).text;
    assert.notEqual(r3, 'tin', seed + ' what is gate+kettle+cord -> ' + r3);
    assert.notEqual(r3, 'green', seed + ' what is gate+kettle+cord -> ' + r3);

    // Every valid reply is the notice or names both parts with a value or unknown.
    for (const r of [r1, r2, r3]) {
      if (r === notice) continue;
      assert.ok(/unknown|does not know|not know/i.test(r) || (/green/.test(r) && /kettle|cord/.test(r)), seed + ' -> ' + r);
    }
  }
});

test('phase 56bd job B: negated compounds do not garble', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of facts) b.respond(f, { seed });

    const r1 = b.respond('who is not a baker and who is not a nurse?', { seed }).text;
    assert.equal(r1, notice, seed + ' baker+nurse -> ' + r1);

    assert.equal(b.respond('who does not live in bergen and who does not live in turku?', { seed }).text, 'milan and selma');

    const r2 = b.respond('who is not a baker and who is not a pilot?', { seed }).text;
    assert.equal(r2, notice, seed + ' baker+pilot -> ' + r2);

    assert.equal(b.respond('which things are not green and which things are not tin?', { seed }).text, notice);
  }
});

test('phase 56bd job C: no fragments on misspelled ask forms', () => {
  const forms = ['descibe', 'describ', 'desribe', 'descrbe', 'tell me what you know about', 'tell my about', 'tell me about', 'give me the facts about', 'everything about', 'know about'];
  const subjectSets = [
    'the gate and the kettle',
    'the gate and the cord',
    'the kettle and the gate',
    'the gate and the kettle and the cord',
  ];
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of facts) b.respond(f, { seed });

    for (const fm of forms) {
      for (const s of subjectSets) {
        const q = fm + ' ' + s;
        let reply;
        assert.doesNotThrow(() => { reply = b.respond(q, { seed }); }, seed + ' ' + q);
        const text = String(reply.text);
        assert.equal(typeof text, 'string', seed + ' ' + q);
        assert.ok(!/is\s+is\b/i.test(text), seed + ' ' + q + ' -> ' + text);
        assert.ok(!/\bthe\s+(?:gate|kettle|cord)\s+(?:gate|kettle|cord)\b/i.test(text), seed + ' ' + q + ' -> ' + text);
      }
    }
  }
});
