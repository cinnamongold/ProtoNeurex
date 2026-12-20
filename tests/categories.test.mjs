// Safe category inference: "is a" chains, category properties, member
// overrides, refusals for loops and conflicts, and the default flag.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain, ABSTAIN_TEXT } from '../src/brain.js';
import { featureReadout } from '../src/feature-catalog.js';

const clone = value => JSON.parse(JSON.stringify(value));

function ask(brain, text, seed = 7) {
  const b = Brain.fromSave(clone(brain.snapshot()));
  b.chat = [];
  b.recentOutputs = [];
  const msg = b.respond(text, { seed });
  return { msg, brain: b };
}

function animalBrain() {
  const b = new Brain({ seed: 1 });
  b.teach({ input: 'a robin is a bird', replyText: 'noted' });
  b.teach({ input: 'a bird is an animal', replyText: 'noted' });
  return b;
}

test('one-step and two-step is-a questions answer with the chain and live readout', () => {
  const b = animalBrain();
  assert.equal(b.settings.features.categoryinference, true, 'flag defaults on');
  assert.equal(b.categorySummary().categoryLinks, 2);
  assert.equal(featureReadout(b, 'categoryinference'), 'on · 2 category links');
  const facts = b.listFacts();
  assert.equal(facts[0].relation, 'category');
  assert.equal(facts[0].subject, 'a robin');
  assert.equal(facts[0].object, 'a bird');

  const one = ask(b, 'is a robin a bird?').msg;
  assert.equal(one.replyKind, 'category-inference');
  assert.equal(one.text, 'Yes, a robin is a bird.\na robin is a bird');
  assert.equal(one.categoryInference.inferred, true);

  const two = ask(b, 'is a robin an animal?').msg;
  assert.equal(two.text, 'Yes, a robin is an animal.\na robin is a bird, and a bird is an animal');
  assert.deepEqual(two.categoryInference.chain, ['a robin is a bird', 'a bird is an animal']);

  // "is a kind of" stores the same link shape and answers the same way.
  const kind = new Brain({ seed: 1 });
  const taught = kind.teach({ input: 'a robin is a kind of bird', replyText: 'noted' });
  assert.equal(taught.ok, true);
  assert.equal(taught.record.fact.relation, 'category');
  assert.equal(taught.record.fact.object, 'a bird');
  kind.teach({ input: 'a bird is an animal', replyText: 'noted' });
  assert.equal(ask(kind, 'is a robin an animal?').msg.text,
    'Yes, a robin is an animal.\na robin is a bird, and a bird is an animal');
});

test('what is a robin lists the direct category and the chain', () => {
  const b = animalBrain();
  const msg = ask(b, 'what is a robin?').msg;
  assert.equal(msg.replyKind, 'category-inference');
  assert.equal(msg.text,
    'A robin is a bird.\nDirect category: a bird. Chain: a robin is a bird, and a bird is an animal');
  assert.equal(msg.categoryInference.type, 'what-is');
  assert.equal(msg.categoryInference.chain.length, 2);

  const directOnly = new Brain({ seed: 1 });
  directOnly.teach({ input: 'a whale is a mammal', replyText: 'noted' });
  assert.equal(ask(directOnly, 'what is a whale?').msg.text,
    'A whale is a mammal.\nDirect category: a mammal. Chain: a whale is a mammal');
});

test('category properties answer from the nearest category and show the chain', () => {
  const b = animalBrain();
  b.teach({ input: 'birds can fly', replyText: 'noted' });
  b.teach({ input: 'a bird has feathers', replyText: 'noted' });
  b.teach({ input: 'animals can breathe', replyText: 'noted' });

  const fly = ask(b, 'can a robin fly?').msg;
  assert.equal(fly.text, 'Yes, a robin can fly.\na robin is a bird, and birds can fly');
  assert.equal(fly.categoryInference.property, 'fly');

  const feathers = ask(b, 'does a robin have feathers?').msg;
  assert.equal(feathers.text, 'Yes, a robin has feathers.\na robin is a bird, and a bird has feathers');

  // The nearest category that has the property wins: bird has fly, animal has breathe.
  const breathe = ask(b, 'can a robin breathe?').msg;
  assert.equal(breathe.text, 'Yes, a robin can breathe.\na robin is a bird, a bird is an animal, and animals can breathe');

  const direct = ask(b, 'can a bird fly?').msg;
  assert.equal(direct.text, 'Yes, a bird can fly.\nbirds can fly');
  assert.equal(ask(b, 'does a robin swim?').msg.text, ABSTAIN_TEXT);
});

test('a taught member property overrides the category property and says it has its own fact', () => {
  const b = animalBrain();
  b.teach({ input: 'birds can fly', replyText: 'noted' });
  b.teach({ input: 'a penguin is a bird', replyText: 'noted' });
  b.teach({ input: 'the penguin cannot fly', replyText: 'noted' });

  const msg = ask(b, 'can a penguin fly?').msg;
  assert.equal(msg.replyKind, 'category-inference');
  assert.equal(msg.categoryInference.override, true);
  assert.equal(msg.text, 'No, a penguin cannot fly.\nThe penguin has its own fact: the penguin cannot fly.');
  assert.match(msg.text, /has its own fact/i);

  // A positive member fact also overrides a negative category fact.
  const swimming = animalBrain();
  swimming.teach({ input: 'birds cannot swim', replyText: 'noted' });
  swimming.teach({ input: 'a duck is a bird', replyText: 'noted' });
  swimming.teach({ input: 'the duck can swim', replyText: 'noted' });
  const duck = ask(swimming, 'can a duck swim?').msg;
  assert.equal(duck.text, 'Yes, a duck can swim.\nThe duck has its own fact: the duck can swim.');

  // Other members still inherit the category property.
  swimming.teach({ input: 'a robin is a bird', replyText: 'noted' });
  assert.equal(ask(swimming, 'can a robin swim?').msg.text, ABSTAIN_TEXT,
    'a negative category property is not inferred for a positive question');
});

test('a negative category property is never inferred from a positive one or the reverse', () => {
  const b = animalBrain();
  b.teach({ input: 'a robin is a bird', replyText: 'noted' });
  b.teach({ input: 'birds can fly', replyText: 'noted' });
  const noNegative = ask(b, 'can a robin not fly?').msg;
  assert.equal(noNegative.text, ABSTAIN_TEXT);
  assert.equal(noNegative.abstained, true);

  const c = animalBrain();
  c.teach({ input: 'birds cannot swim', replyText: 'noted' });
  const noPositive = ask(c, 'can a robin swim?').msg;
  assert.equal(noPositive.text, ABSTAIN_TEXT);
  assert.equal(noPositive.abstained, true);
  const negativeAsked = ask(c, 'can a robin not swim?').msg;
  assert.equal(negativeAsked.text, 'Yes, a robin cannot swim.\na robin is a bird, and birds cannot swim');

  // Positive have property is not used to answer a negative have question.
  b.teach({ input: 'a bird has feathers', replyText: 'noted' });
  assert.equal(ask(b, 'does a robin not have feathers?').msg.text, ABSTAIN_TEXT);
});

test('loops and conflicting categories are refused with a plain message and stored facts unchanged', () => {
  const b = animalBrain();
  const before = clone(b.listFacts());
  const size = b.store.size;

  const loop = b.teach({ input: 'an animal is a robin', replyText: 'noted' });
  assert.equal(loop.ok, false);
  assert.equal(loop.reason, 'category-loop');
  assert.equal(loop.message,
    'That conflicts with what I know. A robin is a bird, and a bird is an animal, so an animal cannot be a robin.');

  const self = b.teach({ input: 'a bird is a bird', replyText: 'noted' });
  assert.equal(self.ok, false);
  assert.equal(self.reason, 'category-loop');
  assert.equal(self.message, 'That conflicts with what I know. A bird cannot be a bird.');

  const conflict = b.teach({ input: 'a robin is a fish', replyText: 'noted' });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.reason, 'category-conflict');
  assert.equal(conflict.message,
    'That conflicts with what I know. A robin is already a bird, so it cannot also be a fish.');

  assert.deepEqual(b.listFacts(), before, 'stored facts are unchanged after refusals');
  assert.equal(b.store.size, size, 'no refused record is stored');
  assert.equal(ask(b, 'is a robin an animal?').msg.text,
    'Yes, a robin is an animal.\na robin is a bird, and a bird is an animal');
});

test('untaught members and unmodelled rules abstain in the usual words', () => {
  const b = animalBrain();
  b.teach({ input: 'a robin is a bird', replyText: 'noted' });
  b.teach({ input: 'birds can fly', replyText: 'noted' });
  b.teach({ input: 'all animals need water', replyText: 'noted' });
  b.teach({ input: 'most birds fly', replyText: 'noted' });
  const before = clone(b.listFacts());

  for (const q of [
    'is a whale an animal?',
    'what is a whale?',
    'can a whale fly?',
    'can a robin swim?',
    'does a robin need water?',
    'is a robin a fish?',
    'does a robin need to breathe?'
  ]) {
    const { msg } = ask(b, q);
    assert.equal(msg.text, ABSTAIN_TEXT, q);
    assert.equal(msg.abstained, true, q);
    assert.equal(msg.categoryInference, undefined, q + ' has no inferred answer');
  }
  assert.deepEqual(b.listFacts(), before, 'questions never add or change facts');
});

test('flag off restores today\'s behaviour exactly for category statements', () => {
  const b = new Brain({ seed: 1 });
  b.setFeature('categoryinference', false);
  const taught = b.teach({ input: 'a robin is a bird', replyText: 'noted' });
  assert.equal(taught.ok, true);
  assert.equal(taught.record.fact.relation, 'property');
  assert.equal(taught.record.fact.object, 'a bird');
  assert.equal(b.listFacts()[0].relation, 'property');
  assert.equal(b.categorySummary().categoryLinks, 0);
  assert.equal(featureReadout(b, 'categoryinference'), 'off · 0 category links');

  const { msg } = ask(b, 'is a robin a bird?');
  assert.equal(msg.text, ABSTAIN_TEXT);
  assert.equal(msg.replyKind, 'unsupported-question');
  assert.equal(msg.categoryInference, undefined);

  const reverse = b.teach({ input: 'a bird is a robin', replyText: 'noted' });
  assert.equal(reverse.ok, true, 'no loop refusal while the flag is off');
  const conflict = b.teach({ input: 'a robin is a fish', replyText: 'noted' });
  assert.equal(conflict.ok, true, 'no category conflict refusal while the flag is off');
});
