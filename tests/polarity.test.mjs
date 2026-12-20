// Negative polarity and simple tense: negative facts stay negative, opposite
// facts conflict until corrected, negative questions never answer as positive,
// and past/future questions state the present with clear wording.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain, ABSTAIN_TEXT } from '../src/brain.js';
import { extractFactFromStatement, extractFactFromQuestion, extractFactFromPair } from '../src/facts.js';
import { BrainStorage, MemoryBackend } from '../src/persistence.js';

const clone = value => JSON.parse(JSON.stringify(value));

function ask(brain, text, seed = 7) {
  const b = Brain.fromSave(clone(brain.snapshot()));
  b.chat = [];
  b.recentOutputs = [];
  const msg = b.respond(text, { seed });
  return { msg, brain: b };
}

test('statement negation is extracted as a negative fact for not, never and contractions', () => {
  for (const input of ['the ball is not red', 'the ball is never red', "the ball isn't red"]) {
    const fact = extractFactFromStatement(input);
    assert.ok(fact, input + ' parses');
    assert.equal(fact.subject, 'the ball');
    assert.equal(fact.relation, 'color');
    assert.equal(fact.object, 'red');
    assert.equal(fact.polarity, 'negative', input + ' is stored negative');
    assert.equal(fact.wording, input);
  }
  const material = extractFactFromStatement('the clay jug is not made of glass');
  assert.equal(material.relation, 'material');
  assert.equal(material.object, 'glass');
  assert.equal(material.polarity, 'negative');
  const tool = extractFactFromStatement('the small cart is not a tool');
  assert.equal(tool.relation, 'property');
  assert.equal(tool.object, 'a tool');
  assert.equal(tool.polarity, 'negative');
  const positive = extractFactFromStatement('the ball is red');
  assert.equal(positive.polarity, undefined, 'positive facts keep the old fact shape');
});

test('a negative statement is stored as negative and never surfaces as a positive answer', () => {
  const brain = new Brain({ seed: 1 });
  const res = brain.teach({ input: 'the ball is not red', replyText: 'noted' });
  assert.equal(res.ok, true);
  assert.equal(res.record.fact.polarity, 'negative');
  assert.equal(res.record.fact.object, 'red');
  const facts = brain.listFacts();
  assert.equal(facts.length, 1);
  assert.equal(facts[0].polarity, 'negative');
  assert.equal(facts[0].object, 'red');

  const { msg, brain: asked } = ask(brain, 'what color is the ball?');
  assert.equal(msg.text, ABSTAIN_TEXT, 'positive question does not answer from a negative fact');
  assert.equal(msg.abstained, true);
  assert.equal(msg.text === 'red' || msg.text === 'not red', false);
  assert.equal(asked.lastDiagnostics.factMatches.length, 0);
});

test('negative questions abstain without negative facts and answer from matching negative facts', () => {
  const onlyPositive = new Brain({ seed: 1 });
  onlyPositive.teach({ input: 'the ball is red', replyText: 'noted' });
  onlyPositive.teach({ input: 'the box is a tool', replyText: 'noted' });
  const noNegColor = ask(onlyPositive, 'what is not red?').msg;
  assert.equal(noNegColor.text, ABSTAIN_TEXT);
  assert.equal(noNegColor.abstained, true);
  assert.equal(noNegColor.text === 'the ball', false, 'positive fact is not used as a negative answer');
  const noNegTool = ask(onlyPositive, 'which object is not a tool?').msg;
  assert.equal(noNegTool.text, ABSTAIN_TEXT);
  assert.equal(noNegTool.abstained, true);

  const brain = new Brain({ seed: 1 });
  brain.teach({ input: 'the brass scale is silver', replyText: 'noted' });
  brain.teach({ input: 'the copper kettle is not silver', replyText: 'noted' });
  brain.teach({ input: 'the small cart is not a tool', replyText: 'noted' });
  brain.teach({ input: 'the harbor bell is not red', replyText: 'noted' });

  assert.equal(ask(brain, 'what is not silver?').msg.text, 'the copper kettle');
  assert.equal(ask(brain, "which object isn't silver?").msg.text, 'the copper kettle');
  assert.equal(ask(brain, 'which object is not a tool?').msg.text, 'the small cart');
  assert.equal(ask(brain, 'what is not red?').msg.text, 'the harbor bell');
  assert.notEqual(ask(brain, 'what is not red?').msg.text, 'red');
  const missing = ask(brain, 'what is not blue?').msg;
  assert.equal(missing.text, ABSTAIN_TEXT);
  assert.equal(missing.abstained, true);
});

test('a conflicting statement is refused with plain words and the original fact stays unchanged', () => {
  const brain = new Brain({ seed: 1 });
  brain.teach({ input: 'the ball is not red', replyText: 'noted' });
  const refused = brain.teach({ input: 'the ball is red', replyText: 'noted' });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'fact-conflict');
  assert.equal(
    refused.message,
    'That conflicts with what I know. The ball is not red. Teach it again with a correction if you want to change it.'
  );
  assert.equal(brain.listFacts().length, 1);
  assert.equal(brain.listFacts()[0].polarity, 'negative');
  assert.equal(brain.listFacts()[0].object, 'red');
  assert.equal(brain.store.size, 1, 'no conflicting record was stored');

  const reverse = new Brain({ seed: 1 });
  reverse.teach({ input: 'what color is the ball?', replyText: 'red' });
  const refusedReverse = reverse.teach({ input: 'the ball is not red', replyText: 'noted' });
  assert.equal(refusedReverse.ok, false);
  assert.equal(refusedReverse.reason, 'fact-conflict');
  assert.equal(
    refusedReverse.message,
    'That conflicts with what I know. The ball is red. Teach it again with a correction if you want to change it.'
  );
  assert.equal(reverse.listFacts().length, 1);
  assert.equal(reverse.listFacts()[0].object, 'red');
  assert.equal(reverse.listFacts()[0].polarity, undefined);
  assert.match(ask(reverse, 'what color is the ball?').msg.text, /^red$/);
});

test('the existing correction path resolves a conflict without deleting lineage', () => {
  const brain = new Brain({ seed: 1 });
  brain.teach({ input: 'what color is the ball?', replyText: 'red' });
  const refused = brain.teach({ input: 'the ball is not red', replyText: 'noted' });
  assert.equal(refused.ok, false);
  brain.chat = []; brain.recentOutputs = [];
  const answered = brain.respond('what color is the ball?', { seed: 7 });
  assert.equal(answered.text, 'red');
  const fixed = brain.fixAnswer({ messageId: answered.id, text: 'blue' });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.changed, true);
  assert.equal(brain.listFacts().length, 1);
  assert.equal(brain.listFacts()[0].object, 'blue');
  assert.equal(brain.listFacts()[0].polarity, undefined);
  assert.equal(brain.store.get(fixed.record.id).originalReply, 'red', 'original reply stays in history');

  const negative = new Brain({ seed: 1 });
  negative.teach({ input: 'what is not red?', replyText: 'the ball' });
  assert.equal(negative.listFacts()[0].polarity, 'negative');
  negative.chat = []; negative.recentOutputs = [];
  const negAnswered = negative.respond('what is not red?', { seed: 7 });
  assert.equal(negAnswered.text, 'the ball');
  const negFixed = negative.fixAnswer({ messageId: negAnswered.id, text: 'the ball is red' });
  assert.equal(negFixed.ok, true);
  assert.equal(negative.listFacts()[0].object, 'red');
  assert.equal(negative.listFacts()[0].polarity, undefined);
  assert.equal(
    negative.teach({ input: 'the ball is not red', replyText: 'noted' }).ok,
    false,
    'the corrected positive fact now conflicts with a new negative statement'
  );

  const statementFirst = new Brain({ seed: 1 });
  statementFirst.teach({ input: 'the ball is not red', replyText: 'noted' });
  statementFirst.chat = []; statementFirst.recentOutputs = [];
  const negStatementAnswer = statementFirst.respond('what is not red?', { seed: 7 });
  assert.equal(negStatementAnswer.text, 'the ball');
  const statementFixed = statementFirst.fixAnswer({ messageId: negStatementAnswer.id, text: 'the ball is red' });
  assert.equal(statementFixed.ok, true);
  assert.equal(statementFixed.changed, true);
  assert.equal(statementFirst.listFacts().length, 1);
  assert.equal(statementFirst.listFacts()[0].polarity, undefined);
  assert.equal(statementFirst.listFacts()[0].object, 'red');
});

test('past and future questions state only the present and are never plain present answers', () => {
  const brain = new Brain({ seed: 1 });
  brain.teach({ input: 'the ball is red', replyText: 'noted' });
  const expected = 'I only know the current state: the ball is red.';
  for (const question of [
    'what was the color of the ball?',
    'what will the color of the ball be?',
    'what color did the ball have?',
    'which color did the ball used to have?'
  ]) {
    const { msg } = ask(brain, question);
    assert.equal(msg.text, expected, question);
    assert.equal(msg.kind, 'generated');
    assert.equal(msg.replyKind, 'present-state-only');
    assert.equal(msg.tenseOnly, true);
    assert.equal(msg.abstained, undefined);
    assert.notEqual(msg.replyKind, 'fact', 'not counted as a plain present fact answer');
  }
  const unknown = ask(brain, 'what was the color of the moon?').msg;
  assert.equal(unknown.abstained, false, 'past/future questions do not abstain');
  assert.equal(unknown.tenseOnly, true);
  assert.match(unknown.text, /^I only know the current state/);
});

test('negative and tense facts and flags survive save, reload and storage', () => {
  const brain = new Brain({ seed: 2 });
  brain.teach({ input: 'the ball is not red', replyText: 'noted' });
  const storage = new BrainStorage(new MemoryBackend());
  assert.equal(storage.save(brain.snapshot()).ok, true);
  const loaded = storage.load();
  assert.equal(loaded.ok, true);
  const restored = Brain.fromSave(clone(loaded.save));
  assert.equal(restored.listFacts()[0].polarity, 'negative');
  assert.equal(restored.settings.features.negativepolarity, true);
  restored.chat = []; restored.recentOutputs = [];
  assert.equal(restored.respond('what color is the ball?', { seed: 7 }).abstained, true);
  assert.equal(restored.respond('what is not red?', { seed: 7 }).text, 'the ball');
});

test('flag off restores the old behaviour exactly for negation and tense', () => {
  const off = new Brain({ seed: 1 });
  assert.equal(off.settings.features.negativepolarity, true, 'flag defaults on');
  off.setFeature('negativepolarity', false);

  // Old parser keeps the cue inside the object and does not create polarity.
  const oldNeg = extractFactFromPair('the ball is not red', 'noted', { negativePolarity: false });
  assert.equal(oldNeg.object, 'not red');
  assert.equal(oldNeg.polarity, undefined);
  const oldTense = extractFactFromQuestion('what was the color of the ball?', 'red', { negativePolarity: false });
  assert.equal(oldTense, null);

  const taughtNeg = off.teach({ input: 'the ball is not red', replyText: 'noted' });
  assert.equal(taughtNeg.ok, true);
  assert.equal(taughtNeg.record.fact.object, 'not red');
  assert.equal(taughtNeg.record.fact.polarity, undefined);
  assert.equal(off.listFacts()[0].polarity, undefined);
  assert.equal(ask(off, 'what color is the ball?').msg.text, 'not red');

  // No conflict refusal when the flag is off.
  const both = off.teach({ input: 'the ball is red', replyText: 'noted' });
  assert.equal(both.ok, true);
  assert.equal(off.listFacts().length, 2);

  // Old negative question and tense question paths are untouched.
  const oldNegativeQuestion = ask(off, 'what is not red?').msg;
  assert.equal(oldNegativeQuestion.text, ABSTAIN_TEXT);
  assert.equal(oldNegativeQuestion.replyKind, 'unsupported-question');

  const legacy = new Brain({ seed: 1 });
  legacy.setFeature('negativepolarity', false);
  legacy.teach({ input: 'the ball is red', replyText: 'noted' });
  const oldTenseAnswer = ask(legacy, 'what was the color of the ball?').msg;
  assert.equal(oldTenseAnswer.text, ABSTAIN_TEXT);
  assert.equal(oldTenseAnswer.tenseOnly, undefined);
  assert.equal(oldTenseAnswer.replyKind, 'unsupported-question');
});
