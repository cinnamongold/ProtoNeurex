// Safe transitive comparison inference: chains on one scale, cycle refusal,
// ties, cross-scale abstention and the default flag.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain, ABSTAIN_TEXT } from '../src/brain.js';

const clone = value => JSON.parse(JSON.stringify(value));

function ask(brain, text, seed = 7) {
  const b = Brain.fromSave(clone(brain.snapshot()));
  b.chat = [];
  b.recentOutputs = [];
  const msg = b.respond(text, { seed });
  return { msg, brain: b };
}

function sizeChain() {
  const b = new Brain({ seed: 1 });
  b.teach({ input: 'the box is bigger than the jar', replyText: 'noted' });
  b.teach({ input: 'the jar is bigger than the coin', replyText: 'noted' });
  b.teach({ input: 'the coin is bigger than the spoon', replyText: 'noted' });
  return b;
}

test('one-step comparison answers with the chain shown', () => {
  const b = new Brain({ seed: 1 });
  const taught = b.teach({ input: 'the box is bigger than the jar', replyText: 'noted' });
  assert.equal(taught.ok, true);
  assert.equal(taught.record.fact.relation, 'comparison');
  assert.equal(taught.record.fact.subject, 'the box');
  assert.equal(taught.record.fact.object, 'the jar');
  assert.equal(taught.record.fact.direction, 'more');
  assert.equal(taught.record.fact.scale, 'size');
  const facts = b.listFacts();
  assert.equal(facts[0].relation, 'comparison');
  assert.equal(facts[0].scale, 'size');

  const { msg } = ask(b, 'is the box bigger than the jar?');
  assert.equal(msg.replyKind, 'comparison-inference');
  assert.equal(msg.comparisonInference.inferred, true);
  assert.equal(msg.comparisonInference.chain.length, 1);
  assert.equal(msg.text, 'Yes, the box is bigger than the jar.\nthe box is bigger than the jar');
});

test('two-step and three-step chains answer correctly with the chain shown and live count', () => {
  const b = sizeChain();
  assert.equal(b.comparisonSummary().chainsReady, 6, '4 ordered items give 6 comparable pairs');
  const two = ask(b, 'is the box bigger than the coin?').msg;
  assert.equal(two.text,
    'Yes, the box is bigger than the coin.\nthe box is bigger than the jar, and the jar is bigger than the coin');
  assert.equal(two.comparisonInference.chain.length, 2);
  assert.equal(two.replyKind, 'comparison-inference');

  const three = ask(b, 'is the box bigger than the spoon?').msg;
  assert.equal(three.text,
    'Yes, the box is bigger than the spoon.\nthe box is bigger than the jar, the jar is bigger than the coin, and the coin is bigger than the spoon');
  assert.equal(three.comparisonInference.chain.length, 3);

  const biggest = ask(b, 'which is the biggest of the box, the jar and the coin?').msg;
  assert.equal(biggest.text,
    'The biggest is the box.\nthe box is bigger than the jar, and the jar is bigger than the coin');
  assert.equal(biggest.comparisonInference.inferred, true);
});

test('the reverse question works with the opposite comparison word', () => {
  const b = sizeChain();
  const reverse2 = ask(b, 'is the coin smaller than the box?').msg;
  assert.equal(reverse2.text,
    'Yes, the coin is smaller than the box.\nthe box is bigger than the jar, and the jar is bigger than the coin');
  assert.equal(reverse2.comparisonInference.inferred, true);
  const reverse3 = ask(b, 'is the spoon smaller than the box?').msg;
  assert.equal(reverse3.text,
    'Yes, the spoon is smaller than the box.\nthe box is bigger than the jar, the jar is bigger than the coin, and the coin is bigger than the spoon');

  // Teaching the opposite word stores the same scale as the positive word.
  const mixed = new Brain({ seed: 1 });
  mixed.teach({ input: 'the anvil is heavier than the kettlebell', replyText: 'noted' });
  mixed.teach({ input: 'the satchel is lighter than the kettlebell', replyText: 'noted' });
  const facts = mixed.listFacts();
  assert.equal(facts[0].scale, 'mass');
  assert.equal(facts[1].scale, 'mass');
  assert.equal(facts[0].direction, 'more');
  assert.equal(facts[1].direction, 'less');
  assert.equal(ask(mixed, 'is the anvil heavier than the satchel?').msg.text,
    'Yes, the anvil is heavier than the satchel.\nthe anvil is heavier than the kettlebell, and the satchel is lighter than the kettlebell');
});

test('a cycle is refused with a plain message and the stored facts stay unchanged', () => {
  const b = sizeChain();
  const before = clone(b.listFacts());
  const refused = b.teach({ input: 'the jar is bigger than the box', replyText: 'noted' });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'comparison-cycle');
  assert.equal(refused.message,
    'That conflicts with what I know. The box is bigger than the jar, so the jar is bigger than the box.');
  assert.deepEqual(b.listFacts(), before, 'stored facts are unchanged after a refused cycle');
  assert.equal(b.store.size, 3);

  const longCycle = b.teach({ input: 'the box is smaller than the spoon', replyText: 'noted' });
  assert.equal(longCycle.ok, false, 'a long cycle is also refused');
  assert.equal(longCycle.reason, 'comparison-cycle');
  assert.deepEqual(b.listFacts(), before);

  const self = b.teach({ input: 'the box is bigger than the box', replyText: 'noted' });
  assert.equal(self.ok, false, 'a self comparison is refused');
  assert.equal(b.listFacts().length, 3);
});

test('cross-scale and untaught comparisons abstain and never guess', () => {
  const b = sizeChain();
  b.teach({ input: 'the jar is heavier than the coin', replyText: 'noted' });
  for (const q of [
    'is the box heavier than the coin?',
    'is the box heavier than the jar?',
    'is the box bigger than the moon?',
    'is the spoon faster than the box?',
    'which is the heaviest of the box, the jar and the coin?',
    'which is the biggest of the box, the jar and the moon?'
  ]) {
    const { msg } = ask(b, q);
    assert.equal(msg.text, ABSTAIN_TEXT, q);
    assert.equal(msg.abstained, true, q);
    assert.equal(msg.comparisonInference, undefined, q + ' has no inferred answer');
  }
});

test('a three-way biggest question answers a clear winner and says tie plainly for a tie', () => {
  const b = sizeChain();
  const win = ask(b, 'which is the biggest of the box, the jar and the coin?').msg;
  assert.match(win.text, /^The biggest is the box\./);
  assert.match(win.text, /the box is bigger than the jar, and the jar is bigger than the coin/);

  const mass = new Brain({ seed: 1 });
  mass.teach({ input: 'the anvil is heavier than the kettlebell', replyText: 'noted' });
  mass.teach({ input: 'the kettlebell is heavier than the satchel', replyText: 'noted' });
  mass.teach({ input: 'the barrel is heavier than the satchel', replyText: 'noted' });
  const tie = ask(mass, 'which is the heaviest of the anvil, the barrel and the satchel?').msg;
  assert.match(tie.text, /^It is a tie between the anvil and the barrel\./i);
  assert.match(tie.text, /tie/i);
  assert.equal(tie.comparisonInference.tie, true);
  assert.equal(/^The heaviest is /i.test(tie.text), false, 'a tie does not pick one winner');
});

test('flag off restores today\'s behaviour exactly for comparison statements', () => {
  const b = new Brain({ seed: 1 });
  assert.equal(b.settings.features.transitivecomparison, true, 'flag defaults on');
  b.setFeature('transitivecomparison', false);
  const taught = b.teach({ input: 'the box is bigger than the jar', replyText: 'noted' });
  assert.equal(taught.ok, true);
  assert.equal(taught.record.fact.relation, 'property');
  assert.equal(taught.record.fact.object, 'bigger than the jar');
  assert.equal(b.listFacts()[0].relation, 'property');
  assert.equal(b.comparisonSummary().chainsReady, 0);
  const { msg } = ask(b, 'is the box bigger than the jar?');
  assert.equal(msg.text, ABSTAIN_TEXT);
  assert.equal(msg.replyKind, 'unsupported-question');
  assert.equal(msg.comparisonInference, undefined);
  assert.equal(b.teach({ input: 'the jar is bigger than the box', replyText: 'noted' }).ok, true,
    'no cycle refusal while the flag is off');
});

test('no inferred answer is ever produced from a chain that does not exist', () => {
  const b = new Brain({ seed: 1 });
  b.teach({ input: 'the box is bigger than the jar', replyText: 'noted' });
  b.teach({ input: 'the jar is bigger than the coin', replyText: 'noted' });
  b.teach({ input: 'the spoon is bigger than the fork', replyText: 'noted' });
  const before = clone(b.listFacts());
  for (const q of [
    'is the box bigger than the spoon?',
    'is the jar bigger than the fork?',
    'is the coin smaller than the fork?',
    'is the spoon bigger than the box?',
    'which is the biggest of the box, the jar and the spoon?',
    'which is the biggest of the box, the jar, the coin and the fork?'
  ]) {
    const { msg } = ask(b, q);
    assert.equal(msg.text, ABSTAIN_TEXT, q);
    assert.equal(msg.abstained, true, q);
    assert.equal(msg.comparisonInference, undefined, q);
  }
  assert.deepEqual(b.listFacts(), before, 'questions never add or change facts');
});
