// Safe quantity reasoning: taught numbers with units, same-family conversion,
// safe sums and differences, refusals for mixed families and unknown amounts.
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

function stores() {
  const b = new Brain({ seed: 1 });
  const rows = [
    'the box weighs 5 kg',
    'the jar weighs 2 kg',
    'the bottle holds 3 litres',
    'the plank is 2 m long',
    'the rope is 150 cm long',
    'the bag has 12 apples',
    'the basket has 5 apples'
  ];
  for (const input of rows) {
    const res = b.teach({ input, replyText: 'noted' });
    assert.equal(res.ok, true, input);
  }
  return b;
}

test('quantity facts parse and answer mass, length, volume and count questions', () => {
  const b = new Brain({ seed: 1 });
  assert.equal(b.settings.features.quantityreasoning, true, 'flag defaults on');
  const cases = [
    ['the box weighs 5 kg', 'mass', 'kg', '5', 'how much does the box weigh?', 'The box weighs 5 kg.'],
    ['the plank is 2 m long', 'length', 'm', '2', 'how long is the plank?', 'The plank is 2 m long.'],
    ['the jar holds 3 litres', 'volume', 'litres', '3', 'how much does the jar hold?', 'The jar holds 3 litres.'],
    ['the bag has 12 apples', 'count', 'apple', '12', 'how many apples are in the bag?', 'The bag has 12 apples.']
  ];
  for (const [input, family, unit, amount, question, reply] of cases) {
    const brain = new Brain({ seed: 1 });
    const taught = brain.teach({ input, replyText: 'noted' });
    assert.equal(taught.ok, true, input);
    const fact = brain.listFacts().find(f => f.relation === 'quantity');
    assert.ok(fact, input + ' stores a quantity fact');
    assert.equal(fact.quantityFamily, family, input + ' family');
    assert.equal(fact.quantityUnit, unit, input + ' unit');
    assert.equal(fact.quantityValue, amount, input + ' amount');
    assert.equal(fact.quantityKnown, true, input + ' known');
    assert.equal(fact.object, amount + ' ' + (family === 'count' ? 'apples' : unit), input + ' display');
    const msg = ask(brain, question).msg;
    assert.equal(msg.replyKind, 'quantity-inference', question);
    assert.equal(msg.text, reply, question);
    assert.equal(msg.abstained, undefined, question + ' is a real answer');
  }
  assert.equal(featureReadout(b, 'quantityreasoning'), 'on · 0 quantities');
  const s = stores();
  assert.equal(s.quantitySummary().quantities, 7);
  assert.equal(featureReadout(s, 'quantityreasoning'), 'on · 7 quantities');
});

test('exact conversions work inside one family and mixed families refuse', () => {
  const b = new Brain({ seed: 1 });
  assert.equal(ask(b, 'how many g are in 5 kg?').msg.text, '5 kg is 5000 g.');
  assert.equal(ask(b, 'how many cm are in 2 m?').msg.text, '2 m is 200 cm.');
  assert.equal(ask(b, 'how many km are in 2000 m?').msg.text, '2000 m is 2 km.');
  assert.equal(ask(b, 'how many ml are in 3 litres?').msg.text, '3 litres is 3000 ml.');
  assert.equal(ask(b, 'convert 750 g to kg').msg.text, '750 g is 0.75 kg.');

  const mixed = ask(b, 'how many litres are in 5 kg?').msg;
  assert.equal(mixed.replyKind, 'quantity-refusal');
  assert.equal(mixed.text, 'I cannot convert mass to volume.');
  assert.equal(mixed.abstained, undefined);
  assert.match(ask(b, 'how many kg are in 3 litres?').msg.text, /^I cannot convert volume to mass\.$/);
  assert.match(ask(b, 'how many kg are in 12 apples?').msg.text, /^I cannot convert count to mass\.$/);

  const s = stores();
  assert.equal(ask(s, 'how many g does the box weigh?').msg.text, '5 kg is 5000 g.');
  assert.equal(ask(s, 'how many cm long is the plank?').msg.text, '2 m is 200 cm.');
  assert.equal(ask(s, 'how long is the rope in m?').msg.text, '150 cm is 1.5 m.');
  assert.equal(ask(s, 'how many litres does the bottle hold?').msg.text, 'The bottle holds 3 litres.');
  assert.equal(ask(s, 'how many apples in the bag?').msg.text, 'The bag has 12 apples.');
  assert.equal(ask(s, 'how many g in 5 kg?').msg.text, '5 kg is 5000 g.');
});

test('heavier and lighter comparisons answer from two taught masses in either order', () => {
  const b = stores();
  const forward = ask(b, 'which is heavier, the box or the jar?').msg;
  assert.equal(forward.replyKind, 'quantity-inference');
  assert.equal(forward.text, 'The box is heavier than the jar: 5 kg is more than 2 kg.');

  const reverse = ask(b, 'which is heavier, the jar or the box?').msg;
  assert.equal(reverse.text, 'The box is heavier than the jar: 5 kg is more than 2 kg.');

  const lighter = ask(b, 'which is lighter, the box or the jar?').msg;
  assert.equal(lighter.text, 'The jar is lighter than the box: 2 kg is less than 5 kg.');

  const longer = ask(b, 'which is longer, the plank or the rope?').msg;
  assert.equal(longer.text, 'The plank is longer than the rope: 2 m is more than 150 cm.');
  const shorter = ask(b, 'which is shorter, the planck or the rope?').msg;
  assert.equal(shorter.text, ABSTAIN_TEXT, 'a misspelled untaught subject abstains');
});

test('same-family difference and total show working; cross-family questions refuse', () => {
  const b = stores();
  const diff = ask(b, 'what is the difference between the box and the jar?').msg;
  assert.equal(diff.replyKind, 'quantity-inference');
  assert.equal(diff.text, 'The difference is 3 kg: 5 kg - 2 kg = 3 kg.');
  assert.equal(diff.quantityInference.working, '5 kg - 2 kg = 3 kg');
  assert.equal(ask(b, 'what is the difference in weight between the box and the jar?').msg.text,
    'The difference is 3 kg: 5 kg - 2 kg = 3 kg.');
  assert.equal(ask(b, 'how much heavier is the box than the jar?').msg.text,
    'The box is 3 kg heavier than the jar: 5 kg - 2 kg = 3 kg.');
  assert.equal(ask(b, 'how many more apples does the bag have than the basket?').msg.text,
    'The bag has 7 more apples than the basket: 12 apples - 5 apples = 7 apples.');

  const total = ask(b, 'what is the total weight of the box and the jar?').msg;
  assert.equal(total.text, 'The total is 7 kg: 5 kg + 2 kg = 7 kg.');
  assert.equal(total.quantityInference.working, '5 kg + 2 kg = 7 kg');
  assert.equal(ask(b, 'what is the total of the box and the jar?').msg.text,
    'The total is 7 kg: 5 kg + 2 kg = 7 kg.');
  assert.equal(ask(b, 'what is the total number of apples in the bag and the basket?').msg.text,
    'The total is 17 apples: 12 apples + 5 apples = 17 apples.');
  assert.equal(ask(b, 'what is 5 kg plus 2 kg?').msg.text,
    'The total is 7 kg: 5 kg + 2 kg = 7 kg.');

  const crossDiff = ask(b, 'what is the difference in weight between the box and the bottle?').msg;
  assert.equal(crossDiff.replyKind, 'quantity-refusal');
  assert.equal(crossDiff.text, 'I cannot compare mass with volume.');
  assert.equal(crossDiff.abstained, undefined);
  const crossTotal = ask(b, 'what is the total of 5 kg and 3 litres?').msg;
  assert.equal(crossTotal.replyKind, 'quantity-refusal');
  assert.equal(crossTotal.text, 'I cannot add mass and volume.');
  const pair = new Brain({ seed: 1 });
  pair.teach({ input: 'the bag has 12 apples', replyText: 'noted' });
  pair.teach({ input: 'the box weighs 5 kg', replyText: 'noted' });
  const countMass = ask(pair, 'what is the difference between the bag and the box?').msg;
  assert.equal(countMass.replyKind, 'quantity-refusal');
  assert.equal(countMass.text, 'I cannot compare count with mass.');
  const countMassTotal = ask(pair, 'what is the total of the bag and the box?').msg;
  assert.equal(countMassTotal.replyKind, 'quantity-refusal');
  assert.equal(countMassTotal.text, 'I cannot add count and mass.');
});

test('an unparseable quantity is stored as unknown and questions about it abstain', () => {
  const b = stores();
  const unknown = b.teach({ input: 'the sack weighs a few kg', replyText: 'noted' });
  assert.equal(unknown.ok, true);
  const fact = b.listFacts().find(f => f.subjectKey === 'sack');
  assert.ok(fact, 'unknown amount still stores a quantity fact');
  assert.equal(fact.relation, 'quantity');
  assert.equal(fact.quantityKnown, false);
  assert.equal(fact.quantityValue, null);
  assert.equal(fact.quantityRaw, 'a few');
  assert.equal(fact.quantityFamily, 'mass');
  assert.equal(b.quantitySummary().unknown, 1);

  for (const q of [
    'how much does the sack weigh?',
    'which is heavier, the sack or the box?',
    'what is the difference in weight between the sack and the box?',
    'what is the total weight of the sack and the box?',
    'how many g does the sack weigh?'
  ]) {
    const msg = ask(b, q).msg;
    assert.equal(msg.text, ABSTAIN_TEXT, q);
    assert.equal(msg.abstained, true, q);
  }
  assert.equal(ask(b, 'how many apples are in a few apples?').msg.text, ABSTAIN_TEXT);
});

test('questions about untaught subjects abstain', () => {
  const b = stores();
  for (const q of [
    'how much does the cart weigh?',
    'how long is the ladder?',
    'how much does the tank hold?',
    'how many apples are in the crate?',
    'which is heavier, the box or the cart?',
    'what is the difference between the jar and the cart?',
    'what is the total weight of the box and the cart?'
  ]) {
    const msg = ask(b, q).msg;
    assert.equal(msg.text, ABSTAIN_TEXT, q);
    assert.equal(msg.abstained, true, q);
  }
});

test('answers never print a number the taught facts do not support', () => {
  const b = stores();
  const msgs = [
    ask(b, 'what is the total weight of the box and the cart?').msg,
    ask(b, 'which is heavier, the jar and the bag?').msg,
    ask(b, 'what is the difference in weight between the bag and the bottle?').msg,
    ask(b, 'what is 5 kg times 2?').msg,
    ask(b, 'what is 5 kg as a percentage of 2 kg?').msg,
    ask(b, 'what is the average weight of the box and the jar?').msg,
    ask(b, 'how many g are in 5 kg?').msg
  ];
  for (const msg of msgs.slice(0, 6)) {
    assert.doesNotMatch(msg.text, /\d/, 'unsupported question prints no number: ' + msg.text);
  }
  // The only printed conversion numbers are the source and exact converted value.
  assert.equal(msgs[6].text, '5 kg is 5000 g.');
  assert.deepEqual(msgs[6].quantityInference.values, []);

  // A mixed total never adds count to mass.
  const mixed = ask(b, 'how many more apples does the bag have than the box?').msg;
  assert.equal(mixed.replyKind, 'quantity-refusal');
  assert.doesNotMatch(mixed.text, /\d/);
});

test('flag off restores today\'s behaviour for quantity statements and questions', () => {
  const b = new Brain({ seed: 1 });
  b.setFeature('quantityreasoning', false);
  assert.equal(b.settings.features.quantityreasoning, false);
  assert.equal(featureReadout(b, 'quantityreasoning'), 'off · 0 quantities');

  const box = b.teach({ input: 'the box weighs 5 kg', replyText: 'noted' });
  assert.equal(box.ok, true);
  assert.equal(box.record.fact, undefined, 'old parser makes no fact for this statement');
  const bag = b.teach({ input: 'the bag has 12 apples', replyText: 'noted' });
  assert.equal(bag.ok, true);
  assert.equal(bag.record.fact.quantityFamily, undefined, 'no new quantity fields are stored');
  assert.equal(b.listFacts().filter(f => f.quantityFamily).length, 0);
  assert.equal(b.quantitySummary().active, false);
  assert.equal(featureReadout(b, 'quantityreasoning'), 'off · 0 quantities');

  for (const q of [
    'how much does the box weigh?',
    'how many g are in 5 kg?',
    'which is heavier, the box or the jar?',
    'what is the difference between the box and the jar?'
  ]) {
    const msg = ask(b, q).msg;
    assert.equal(msg.replyKind, 'unsupported-question', q);
    assert.equal(msg.quantityInference, undefined, q);
    assert.notEqual(msg.replyKind, 'quantity-inference', q);
    assert.notEqual(msg.replyKind, 'quantity-refusal', q);
  }
  const oldAnswer = ask(b, 'how many apples are in the bag?').msg;
  assert.equal(oldAnswer.text, '12', 'old quantity path answers as it did before');
  assert.equal(oldAnswer.quantityInference, undefined);

});
