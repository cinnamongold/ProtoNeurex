import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const seeds = [1, 2, 3, 4, 5, 6];

function storyB(b, seed) {
  ['milan lives in turku', 'the kettle is tin', 'dev works at acme', 'nina owns the barn', 'ravi is a baker']
    .forEach(f => b.respond(f, { seed }));
}

function storyA(b, seed) {
  ['rita lives in lima', 'the gate is green', 'boris works at hilton', 'zara owns the boat', 'tomas is a pilot']
    .forEach(f => b.respond(f, { seed }));
}

const malformed = new Set([
  'is ravi a?',
  'is ravi an?',
  'is ravi a  ?',
  'is ravi in?',
  'is the barn owned by?',
  'is the barn?',
  'does dev not work at acme or?',
  'is ravi not a baker or?',
]);

test('phase 56ac job A: seed-invariant replies and malformed abstention', () => {
  const questions = [
    'is ravi a?',
    'is ravi an?',
    'is ravi a  ?',
    'is ravi in?',
    'is the barn owned by?',
    'is the barn?',
    'does dev not work at acme or?',
    'is ravi not a baker or?',
    'is ravi a baker?',
    'is ravi a nurse?',
    'is milan in turku?',
    'is milan in oslo?',
    'does dev work at acme?',
    'does dev work at initech?',
    'is the barn owned by nina?',
    'is the barn owned by dev?',
    'is the kettle tin?',
    'is the kettle copper?',
    'is ravi not a baker?',
    'does dev not work at acme?',
    'is milan not in turku?',
    'is the barn not owned by nina?',
  ];

  const byQuestion = new Map(questions.map(q => [q, []]));
  for (const seed of seeds) {
    const b = new Brain({ seed });
    storyB(b, seed);
    for (const q of questions) {
      const reply = b.respond(q, { seed }).text;
      byQuestion.get(q).push(reply);
      if (malformed.has(q)) {
        assert.equal(reply, SYSTEM_NOTICE_TEXT, 'seed ' + seed + ' ' + q);
      }
    }
  }
  for (const q of questions) {
    const replies = byQuestion.get(q);
    const first = replies[0];
    for (const r of replies) {
      assert.equal(r, first, 'non-invariant reply for ' + q);
    }
  }
});

test('phase 56ac job B: disjunction covers location, role, ownership and material', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    storyB(b, seed);
    storyA(b, seed);
    // location
    assert.equal(b.respond('is milan in turku or oslo?', { seed }).text, 'in turku');
    assert.equal(b.respond('is milan in oslo or turku?', { seed }).text, 'in turku');
    assert.equal(b.respond('is milan in oslo or hanoi?', { seed }).text, 'no');
    // role
    assert.equal(b.respond('is ravi a baker or a nurse?', { seed }).text, 'a baker');
    assert.equal(b.respond('is ravi a nurse or a baker?', { seed }).text, 'a baker');
    assert.equal(b.respond('is ravi a nurse or a lawyer?', { seed }).text, 'no');
    // ownership
    assert.equal(b.respond('is the barn owned by nina or dev?', { seed }).text, 'owned by nina');
    assert.equal(b.respond('is the barn owned by dev or nina?', { seed }).text, 'owned by nina');
    assert.equal(b.respond('is the barn owned by dev or boris?', { seed }).text, 'no');
    // material
    assert.equal(b.respond('is the kettle tin or plastic?', { seed }).text, 'tin');
    assert.equal(b.respond('is the kettle plastic or tin?', { seed }).text, 'tin');
    assert.equal(b.respond('is the kettle plastic or wood?', { seed }).text, 'no');
    // colour (regression)
    assert.equal(b.respond('is the gate green or grey?', { seed }).text, 'green');
    assert.equal(b.respond('is the gate grey or green?', { seed }).text, 'green');
    assert.equal(b.respond('is the gate red or grey?', { seed }).text, 'no');
    // untaught side
    assert.equal(b.respond('is the gate green or purple?', { seed }).text, SYSTEM_NOTICE_TEXT);
  }
});

test('phase 56ac job C: -ing phrasing gives yes/no/notice and work accepts working', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    storyA(b, seed);
    // work
    assert.equal(b.respond('is boris working at hilton?', { seed }).text, 'yes');
    assert.equal(b.respond('is boris working at initech?', { seed }).text, 'no');
    assert.equal(b.respond('is zara working at hilton?', { seed }).text, SYSTEM_NOTICE_TEXT);
    // role
    assert.equal(b.respond('is tomas being a pilot?', { seed }).text, 'yes');
    assert.equal(b.respond('is tomas being a baker?', { seed }).text, 'no');
    assert.equal(b.respond('is rita being a pilot?', { seed }).text, SYSTEM_NOTICE_TEXT);
    // location
    assert.equal(b.respond('is rita living in lima?', { seed }).text, 'yes');
    assert.equal(b.respond('is rita living in turku?', { seed }).text, 'no');
    assert.equal(b.respond('is boris living in lima?', { seed }).text, SYSTEM_NOTICE_TEXT);
    // unsupported -ing abstains
    assert.equal(b.respond('is ravi running?', { seed }).text, SYSTEM_NOTICE_TEXT);
  }
});
