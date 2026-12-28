import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const seeds = [1, 2, 3, 4, 5, 6];

const facts = ['ravi is a baker', 'nina is a nurse', 'otto is a pilot', 'hari is a tailor', 'selma lives in bergen', 'milan lives in turku', 'the gate is green', 'the crate holds nine stones', 'the morning fog is thick', 'petra is the owner of the mill', 'the kettle is tin'];

const storeValues = new Set(['a baker', 'a nurse', 'a pilot', 'a tailor', 'bergen', 'turku', 'green', 'nine stones', 'thick', 'the owner of the mill', 'tin']);

const factWordings = new Set(facts);

const forms = [
  'list what you know about X',
  'list everything you know about X',
  'what all do you know about X',
  'sum up X',
  'summarise X',
  'summarize X',
  'tell me everything about X',
  'tell me all about X',
  'give me everything about X',
  'give me the facts about X',
  'give me information about X',
  'what have you learned about X',
  'what do you know of X',
  'info about X',
  'info on X',
  'information about X',
  'details about X',
  'details on X',
  'more about X',
  'anything about X',
  'what can you tell me about X',
  'what is known about X',
  'say something about X',
  'describe X for me',
  'could you describe X',
  'can you tell me about X',
  'do you know anything about X',
  'what is there to know about X',
  'explain X',
  'define X',
  'what does the brain know about X',
  'show me what you know about X',
  'what data do you have on X',
  'describe everything about X',
  'describe X',
  'tell me about X',
  'what do you know about X',
  'tell me about X?',
  'describe X?',
  'explain X to me',
];

function valid(reply) {
  if (reply === SYSTEM_NOTICE_TEXT) return true;
  if (factWordings.has(reply)) return true;
  const parts = reply.split(/\s*,\s*|\s+and\s+/i).map(s => s.trim()).filter(Boolean);
  return parts.length > 0 && parts.every(p => storeValues.has(p));
}

test('phase 56az job A: every listed ask-form takes the tell and know path', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of facts) b.respond(f, { seed });
    for (const form of forms) {
      const qTaught = form.replace(/X/g, 'the gate');
      assert.equal(b.respond(qTaught, { seed }).text, 'green', seed + ' ' + qTaught);
      const qUntaught = form.replace(/X/g, 'the cord');
      assert.equal(b.respond(qUntaught, { seed }).text, SYSTEM_NOTICE_TEXT, seed + ' ' + qUntaught);
    }
  }
});

test('phase 56az job B: broad guard - 40+ wordings x 5 subjects x seeds 1-6', () => {
  const subjects = ['ravi', 'the gate', 'the cord', 'petra', 'the kettle'];
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of facts) b.respond(f, { seed });
    for (const form of forms) {
      for (const subject of subjects) {
        const q = form.replace(/X/g, subject);
        const reply = b.respond(q, { seed }).text;
        assert.ok(valid(reply), seed + ' | ' + q + ' -> ' + reply);
      }
    }
  }
});
