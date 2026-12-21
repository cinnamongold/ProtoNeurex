// Safe quantifier rules: all, most, some, no and not all, with chains,
// weak-rule abstentions, conflicts, loops and learned wording.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain, ABSTAIN_TEXT } from '../src/brain.js';
import { featureReadout } from '../src/feature-catalog.js';
import { parseQuantifierStatement, parseQuantifierQuestion, answerQuantifierQuestion } from '../src/quantifiers.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const clone = value => JSON.parse(JSON.stringify(value));

function ask(brain, text, seed = 7) {
  const b = Brain.fromSave(clone(brain.snapshot()));
  b.chat = [];
  b.recentOutputs = [];
  return b.respond(text, { seed });
}

function teach(brain, text) {
  return brain.teach({ input: text, replyText: 'noted' });
}

test('flag 49 lives in Reasoning with a live readout and flag off restores old behaviour', () => {
  const b = new Brain({ seed: 1 });
  assert.equal(b.settings.features.quantifierreasoning, true, 'flag defaults on');
  assert.equal(featureReadout(b, 'quantifierreasoning'), 'on · 0 rules');
  teach(b, 'all dogs are animals');
  teach(b, 'most birds can fly');
  assert.equal(featureReadout(b, 'quantifierreasoning'), 'on · 2 rules');
  assert.equal(b.quantifierSummary().rules, 2);

  const off = new Brain({ seed: 1 });
  off.setFeature('quantifierreasoning', false);
  assert.equal(featureReadout(off, 'quantifierreasoning'), 'off · 0 rules');
  teach(off, 'all dogs are animals');
  teach(off, 'most birds can fly');
  teach(off, 'no fish have feathers');
  teach(off, 'some students like math');
  const facts = off.listFacts();
  assert.equal(facts.some(f => f.relation === 'quantifier'), false, 'no quantifier facts when off');
  assert.equal(facts.some(f => f.subject === 'dogs'), false, 'all dogs are animals stores no fact when off');
  assert.equal(facts.find(f => f.subject === 'most birds')?.relation, 'category-property', 'most birds can fly keeps old category-property form when off');
  assert.equal(facts.find(f => f.subject === 'no fish')?.relation, 'category-property', 'no fish have feathers keeps old category-property form when off');
  for (const q of ['is a dog an animal?', 'can a bird fly?', 'is a bird probably able to fly?', 'do fish have feathers?']) {
    const msg = ask(off, q);
    assert.equal(msg.abstained, true, q + ' abstains when off');
    assert.equal(msg.quantifierInference, undefined);
  }
  assert.equal(off.quantifierSummary().rules, 0);
});

test('owner statements parse as quantifier facts with the strength word kept in chat and teaching', () => {
  const b = new Brain({ seed: 1 });
  for (const s of ['all dogs are animals', 'most birds can fly', 'no fish have feathers', 'some students like math', 'not all cats are friendly']) {
    assert.equal(teach(b, s).ok, true, s);
  }
  const bySubject = Object.fromEntries(b.listFacts().filter(f => f.relation === 'quantifier').map(f => [f.subject, f]));
  assert.equal(bySubject.dogs.quantifier, 'all');
  assert.equal(bySubject.dogs.quantifierWord, 'all');
  assert.equal(bySubject.dogs.object, 'animals');
  assert.equal(bySubject.dogs.wording, 'all dogs are animals');
  assert.equal(bySubject.birds.quantifier, 'most');
  assert.equal(bySubject.birds.quantifierForm, 'can');
  assert.equal(bySubject.fish.quantifier, 'no');
  assert.equal(bySubject.fish.quantifierForm, 'have');
  assert.equal(bySubject.students.quantifier, 'some');
  assert.equal(bySubject.students.quantifierForm, 'verb');
  assert.equal(bySubject.students.quantifierVerb, 'like');
  assert.equal(bySubject.cats.quantifier, 'not-all');
  assert.equal(bySubject.cats.quantifierWord, 'not all');

  // Normal chat picks up the same rule, not only the Teach panel.
  const chat = new Brain({ seed: 1 });
  chat.respond('all dogs are animals', { seed: 7 });
  const fact = chat.listFacts().find(f => f.relation === 'quantifier');
  assert.ok(fact, 'chat statement becomes a quantifier fact');
  assert.equal(fact.quantifierWord, 'all');
  assert.equal(ask(chat, 'is a dog an animal?').text, 'all dogs are animals');
});

test('all and no answer with certainty; most and some plainly abstain; probably keeps owner strength', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'all dogs are animals');
  teach(b, 'no fish have feathers');
  teach(b, 'most birds can fly');
  teach(b, 'some students like math');

  const all = ask(b, 'is a dog an animal?');
  assert.equal(all.text, 'all dogs are animals');
  assert.equal(all.replyKindCanonical, 'answer');
  assert.equal(all.quantifierInference.certainty, true);
  assert.equal(all.quantifierInference.strength, 'all');
  assert.equal(ask(b, 'are dogs animals?').text, 'all dogs are animals');

  const no = ask(b, 'do fish have feathers?');
  assert.equal(no.text, 'no fish have feathers');
  assert.equal(no.replyKindCanonical, 'answer');
  assert.equal(no.quantifierInference.certainty, true);
  assert.equal(no.quantifierInference.strength, 'no');
  assert.equal(ask(b, 'does a fish probably have feathers?').text, 'no fish have feathers');

  for (const q of ['can a bird fly?', 'do students like math?']) {
    const msg = ask(b, q);
    assert.equal(msg.abstained, true, q + ' is undecided');
    assert.equal(msg.text, SYSTEM_NOTICE_TEXT);
    assert.equal(msg.replyKind, 'quantifier-undecided');
    assert.equal(msg.abstentionReason, 'weak-quantifier');
    assert.equal(msg.quantifierInference.undecided, true);
    assert.equal(msg.quantifierInference.certainty, undefined, 'weak rule never becomes certain');
  }
  assert.equal(ask(b, 'is a bird probably able to fly?').text, 'most birds can fly');
  assert.equal(ask(b, 'do students probably like math?').text, 'some students like math');
  assert.equal(ask(b, 'is a bird probably able to fly?').replyKindCanonical, 'answer');
});

test('all chains work for two and three steps, including inheritance of an all property', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'all puppies are dogs');
  teach(b, 'all dogs are animals');
  teach(b, 'all animals are living things');
  const two = ask(b, 'is a puppy an animal?');
  assert.equal(two.text, 'all puppies are dogs\nall dogs are animals\nall puppies are animals');
  assert.equal(two.quantifierInference.chain.length, 2);
  assert.equal(two.quantifierInference.certainty, true);
  const three = ask(b, 'is a puppy a living thing?');
  assert.equal(three.text, 'all puppies are dogs\nall dogs are animals\nall animals are living things\nall puppies are living things');

  const p = new Brain({ seed: 1 });
  teach(p, 'all birds can fly');
  teach(p, 'all robins are birds');
  assert.equal(ask(p, 'can a robin fly?').text, 'all robins are birds\nall birds can fly\nall robins can fly');
  assert.equal(ask(p, 'can a robin probably fly?').text, 'all robins are birds\nall birds can fly\nall robins can fly');
});

test('loops and contradicting rules are refused plainly and stored facts stay unchanged', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'all dogs are animals');
  teach(b, 'all puppies are dogs');
  const before = clone(b.listFacts());
  const size = b.store.size;

  const conflict = teach(b, 'no dogs are animals');
  assert.equal(conflict.ok, false);
  assert.equal(conflict.reason, 'quantifier-conflict');
  assert.match(conflict.message, /all dogs are animals/i);
  assert.match(conflict.message, /no dogs are animals/i);
  assert.equal(b.store.size, size, 'no conflicting record is stored');
  assert.deepEqual(b.listFacts(), before, 'stored facts unchanged after conflict');
  assert.equal(ask(b, 'is a dog an animal?').text, 'all dogs are animals', 'the first rule is kept for correction');

  const implied = teach(b, 'no puppies are animals');
  assert.equal(implied.ok, false);
  assert.equal(implied.reason, 'quantifier-conflict');
  assert.deepEqual(b.listFacts(), before);

  const loop = teach(b, 'all animals are dogs');
  assert.equal(loop.ok, false);
  assert.equal(loop.reason, 'quantifier-loop');
  assert.match(loop.message, /all dogs are animals/i);
  assert.match(loop.message, /all animals are dogs/i);
  assert.deepEqual(b.listFacts(), before);
  assert.equal(b.store.size, size);

  const self = teach(b, 'all dogs are dogs');
  assert.equal(self.ok, false);
  assert.equal(self.reason, 'quantifier-loop');
  assert.deepEqual(b.listFacts(), before);

  const c = new Brain({ seed: 1 });
  teach(c, 'no fish have feathers');
  const noConflict = teach(c, 'all fish have feathers');
  assert.equal(noConflict.ok, false);
  assert.equal(noConflict.reason, 'quantifier-conflict');
  assert.equal(ask(c, 'do fish have feathers?').text, 'no fish have feathers');
});

test('hazard: most is never upgraded to all after repetition and never answers yes or no', () => {
  const b = new Brain({ seed: 1 });
  for (let i = 0; i < 6; i++) assert.equal(teach(b, 'most dogs are friendly').ok, true);
  const plain = ask(b, 'is a dog friendly?');
  assert.equal(plain.abstained, true, 'most stays undecided after repetition');
  assert.equal(plain.replyKind, 'quantifier-undecided');
  assert.equal(plain.quantifierInference.strength, 'most');
  assert.equal(plain.quantifierInference.certainty, undefined);
  assert.equal(ask(b, 'is a dog probably friendly?').text, 'most dogs are friendly');
  const mostFacts = b.listFacts().filter(f => f.relation === 'quantifier' && f.subject === 'dogs');
  assert.ok(mostFacts.every(f => f.quantifier === 'most'), 'repetition never changes the strength word');
  assert.equal(mostFacts.some(f => f.quantifier === 'all'), false);
});

test('hazard: one statement never strengthens another', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'most dogs are friendly');
  teach(b, 'all dogs are animals');
  teach(b, 'all puppies are dogs');
  teach(b, 'some birds can fly');
  teach(b, 'all birds are animals');

  assert.equal(ask(b, 'is a dog friendly?').abstained, true, 'the all animal rule does not strengthen friendly');
  assert.equal(ask(b, 'is a dog probably friendly?').text, 'most dogs are friendly');
  assert.equal(ask(b, 'is a puppy friendly?').abstained, true, 'a subclass gets no certain friendly');
  assert.equal(ask(b, 'is a puppy probably friendly?').abstained, true, 'a subclass of a most rule gets no probably answer');
  assert.equal(ask(b, 'is a dog an animal?').text, 'all dogs are animals');
  assert.equal(ask(b, 'can a bird fly?').abstained, true, 'some birds can fly does not become all');
  assert.equal(ask(b, 'is a bird probably able to fly?').text, 'some birds can fly');
});

test('hazard: a whole-class rule is not applied to a part of the class it does not cover', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'all dogs are animals');
  teach(b, 'some puppies are dogs');
  teach(b, 'most kittens are cats');
  teach(b, 'all cats are animals');
  teach(b, 'most birds can fly');
  teach(b, 'all robins are birds');

  assert.equal(ask(b, 'is a puppy an animal?').abstained, true, 'some puppies are dogs does not chain to animals');
  assert.equal(ask(b, 'is a kitten an animal?').abstained, true, 'most kittens are cats does not chain to animals');
  assert.equal(ask(b, 'can a robin fly?').abstained, true, 'most birds can fly gives no certain answer for a robin');
  assert.equal(ask(b, 'is a robin probably able to fly?').abstained, true, 'most birds can fly gives no probably answer for a robin');

  const p = new Brain({ seed: 1 });
  teach(p, 'all birds can fly');
  teach(p, 'all robins are birds');
  assert.equal(ask(p, 'can a robin fly?').text, 'all robins are birds\nall birds can fly\nall robins can fly', 'an all rule does cover the subclass');
});

test('hazard: negation never flips the strength word; not all is neither all nor none', () => {
  const b = new Brain({ seed: 1 });
  assert.equal(teach(b, 'not all dogs are animals').ok, true);
  const fact = b.listFacts().find(f => f.relation === 'quantifier');
  assert.equal(fact.quantifier, 'not-all');
  assert.equal(fact.quantifierWord, 'not all');
  assert.equal(fact.object, 'animals');

  const plain = ask(b, 'is a dog an animal?');
  assert.equal(plain.abstained, true, 'not all does not answer yes and does not answer no');
  assert.equal(plain.quantifierInference.strength, 'not-all');
  assert.equal(plain.quantifierInference.certainty, undefined);
  assert.equal(ask(b, 'is a dog probably an animal?').abstained, true, 'not all never becomes probable');

  const conflict = teach(b, 'all dogs are animals');
  assert.equal(conflict.ok, false);
  assert.equal(conflict.reason, 'quantifier-conflict');
  assert.equal(b.listFacts().filter(f => f.relation === 'quantifier' && f.subject === 'dogs').length, 1, 'not-all stays as taught');

  // "no" is its own strength and is not produced by not-all.
  const n = new Brain({ seed: 1 });
  teach(n, 'not all fish have feathers');
  assert.equal(ask(n, 'do fish have feathers?').abstained, true);
  assert.equal(n.listFacts().some(f => f.quantifier === 'no'), false);
});

test('abstains on unknown subjects and never invents coverage for a named thing', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'all dogs are animals');
  for (const q of ['is a whale an animal?', 'is a rex an animal?', 'can a dog fly?', 'do dogs have feathers?']) {
    const msg = ask(b, q);
    assert.equal(msg.abstained, true, q + ' abstains');
  }
  assert.equal(ask(b, 'is a dog an animal?').text, 'all dogs are animals');
  assert.equal(b.listFacts().some(f => /rex/.test(f.subject || '')), false, 'no fact invented for a named thing');

  // When the owner names the individual, the chain is allowed to use it.
  teach(b, 'a rex is a dog');
  const named = ask(b, 'is rex an animal?');
  assert.equal(named.text, 'a rex is a dog\nall dogs are animals');
  assert.equal(named.quantifierInference.certainty, true);
});

test('weak quantifier abstention uses the learned does-not-know wording and sticks on repeat', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'most birds can fly');
  const chat = Brain.fromSave(clone(b.snapshot()));
  chat.chat = [];
  chat.recentOutputs = [];
  const first = chat.respond('can a bird fly?', { seed: 7 });
  assert.equal(first.replyKindCanonical, 'does-not-know');
  assert.equal(first.replyKind, 'quantifier-undecided');
  assert.equal(first.text, SYSTEM_NOTICE_TEXT);
  assert.equal(first.systemNotice.kind, 'does-not-know');

  const fixed = chat.fixAnswer({ messageId: first.id, text: 'that rule does not decide it' });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.replyKind, 'does-not-know');

  const again = ask(chat, 'can a bird fly?');
  assert.equal(again.replyKindCanonical, 'does-not-know');
  assert.equal(again.text, 'that rule does not decide it');
  assert.equal(again.systemNotice, undefined);
  assert.equal(ask(chat, 'is a bird probably able to fly?').text, 'most birds can fly', 'the probably case still answers');

  // A fresh kind with no owner wording keeps the system notice.
  const fresh = new Brain({ seed: 1 });
  teach(fresh, 'some students like math');
  const unknown = ask(fresh, 'do students like math?');
  assert.equal(unknown.text, SYSTEM_NOTICE_TEXT);
  assert.equal(unknown.systemNotice.kind, 'does-not-know');
});

test('quantifier facts and rules survive save, reload and backup import', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'all dogs are animals');
  teach(b, 'most birds can fly');
  const restored = Brain.fromSave(clone(b.snapshot()));
  assert.equal(restored.listFacts().filter(f => f.relation === 'quantifier').length, 2);
  assert.equal(restored.quantifierSummary().rules, 2);
  assert.equal(ask(restored, 'is a dog an animal?').text, 'all dogs are animals');
  assert.equal(ask(restored, 'can a bird fly?').abstained, true);
  const bad = clone(b.snapshot());
  const rec = bad.experiences.records.find(r => r.fact?.relation === 'quantifier');
  rec.fact.quantifier = 'maybe';
  assert.throws(() => Brain.fromSave(bad), /invalid/i);
});

test('all rules chain through a plain class property for a named member and a class', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'all robins are birds');
  teach(b, 'birds can fly');
  teach(b, 'miri is a robin');
  const member = ask(b, 'can miri fly?');
  assert.equal(member.replyKind, 'quantifier-inference');
  assert.equal(member.quantifierInference.strength, 'all');
  assert.equal(member.quantifierInference.certainty, true);
  assert.equal(member.text, 'miri is a robin\nall robins are birds\nbirds can fly');
  assert.deepEqual(member.quantifierInference.chain, ['miri is a robin', 'all robins are birds', 'birds can fly']);

  const direct = new Brain({ seed: 1 });
  teach(direct, 'all zafos are miris');
  teach(direct, 'miris can fly');
  const cls = ask(direct, 'can a zafo fly?');
  assert.equal(cls.quantifierInference.strength, 'all');
  assert.equal(cls.quantifierInference.certainty, true);
  assert.match(cls.text, /all zafos are miris/);
  assert.match(cls.text, /miris can fly/);
});

test('all rules chain two levels deep through plain class properties and all rules', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'all robins are birds');
  teach(b, 'all birds are animals');
  teach(b, 'animals can fly');
  const plain = ask(b, 'can a robin fly?');
  assert.equal(plain.replyKind, 'quantifier-inference');
  assert.equal(plain.quantifierInference.strength, 'all');
  assert.equal(plain.quantifierInference.certainty, true);
  assert.ok(plain.text.includes('all robins are birds'));
  assert.ok(plain.text.includes('all birds are animals'));
  assert.ok(plain.text.includes('animals can fly'));

  const rules = new Brain({ seed: 1 });
  teach(rules, 'all robins are birds');
  teach(rules, 'all birds can fly');
  teach(rules, 'miri is a robin');
  const both = ask(rules, 'can miri fly?');
  assert.equal(both.replyKind, 'quantifier-inference');
  assert.equal(both.text, 'miri is a robin\nall robins are birds\nall birds can fly');
});

test('some and most class properties never become an all rule chain', () => {
  for (const weak of ['some', 'most']) {
    const b = new Brain({ seed: 1 });
    teach(b, 'all robins are birds');
    teach(b, weak + ' birds can fly');
    teach(b, 'miri is a robin');
    const msg = ask(b, 'can miri fly?');
    assert.equal(msg.abstained, true, weak + ' chain abstains');
    assert.equal(msg.quantifierInference?.strength, undefined, weak + ' never claims a certain strength');
    assert.equal(b.listFacts().some(f => f.relation === 'quantifier' && f.quantifier === 'all' && f.subject === 'birds'), false);
  }
});

test('conflicting class properties are refused with the normal conflict path and member exceptions stay', () => {
  const a = new Brain({ seed: 1 });
  teach(a, 'all robins are birds');
  teach(a, 'all birds can fly');
  teach(a, 'miri is a robin');
  const before = clone(a.listFacts());
  const refused = teach(a, 'birds cannot fly');
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'quantifier-conflict');
  assert.match(refused.message, /all birds can fly/i);
  assert.match(refused.message, /birds cannot fly/i);
  assert.deepEqual(a.listFacts(), before, 'refused conflict leaves stored facts unchanged');
  assert.equal(ask(a, 'can miri fly?').quantifierInference.strength, 'all', 'the kept rule still answers');

  const b = new Brain({ seed: 1 });
  teach(b, 'birds cannot fly');
  const reverseBefore = clone(b.listFacts());
  const reverse = teach(b, 'all birds can fly');
  assert.equal(reverse.ok, false);
  assert.equal(reverse.reason, 'quantifier-conflict');
  assert.deepEqual(b.listFacts(), reverseBefore);
  teach(b, 'all robins are birds');
  teach(b, 'miri is a robin');
  assert.equal(ask(b, 'can miri fly?').abstained, true, 'no positive answer from the refused rule');

  const member = new Brain({ seed: 1 });
  teach(member, 'all robins are birds');
  teach(member, 'all birds can fly');
  teach(member, 'miri is a robin');
  teach(member, 'the robin cannot fly');
  const own = ask(member, 'can the robin fly?');
  assert.equal(own.text, 'The robin cannot fly.', 'an explicit member exception is not silently overridden');
  assert.equal(own.replyKind, 'category-inference');
});

test('parsers keep statement and question forms apart', () => {
  assert.equal(parseQuantifierStatement('all dogs are animals').quantifier, 'all');
  assert.equal(parseQuantifierStatement('most birds can fly').quantifierForm, 'can');
  assert.equal(parseQuantifierStatement('no fish have feathers').quantifierForm, 'have');
  assert.equal(parseQuantifierStatement('some students like math').quantifierVerb, 'like');
  assert.equal(parseQuantifierStatement('not all dogs are animals').quantifier, 'not-all');
  assert.equal(parseQuantifierStatement('is a dog an animal?'), null);
  assert.equal(parseQuantifierQuestion('is a dog an animal?').probably, false);
  assert.equal(parseQuantifierQuestion('is a dog probably an animal?').probably, true);
  assert.equal(parseQuantifierQuestion('can a bird fly?').form, 'can');
  assert.equal(parseQuantifierQuestion('do students like math?').form, 'verb');
  assert.equal(answerQuantifierQuestion([], parseQuantifierQuestion('is a dog an animal?')).status, 'no-quantifier');
});
