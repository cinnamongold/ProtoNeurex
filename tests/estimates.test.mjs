// Loose numbers and bounds: owner word kept, rough numbers stay rough,
// bounds carry through arithmetic, conflicts refuse and exactness abstains.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain, ABSTAIN_TEXT } from '../src/brain.js';
import { featureReadout } from '../src/feature-catalog.js';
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

test('flag 50 lives in Reasoning with a live readout and flag off restores old behaviour', () => {
  const b = new Brain({ seed: 1 });
  assert.equal(b.settings.features.estimatereasoning, true, 'flag defaults on');
  assert.equal(featureReadout(b, 'estimatereasoning'), 'on · 0 estimates');
  teach(b, 'about 30 people came');
  teach(b, 'the box is at least 5 kg');
  assert.equal(featureReadout(b, 'estimatereasoning'), 'on · 2 estimates');
  assert.equal(b.estimateSummary().estimates, 2);
  assert.equal(b.estimateSummary().about, 1);
  assert.equal(b.estimateSummary().lower, 1);

  const off = new Brain({ seed: 1 });
  off.setFeature('estimatereasoning', false);
  assert.equal(featureReadout(off, 'estimatereasoning'), 'off · 0 estimates');
  teach(off, 'about 30 people came');
  teach(off, 'the box is at least 5 kg');
  teach(off, 'the trip is roughly 5 km');
  teach(off, 'the box weighs 5 kg');
  const facts = off.listFacts();
  assert.equal(facts.some(f => f.relation === 'estimate'), false, 'no estimate facts when off');
  assert.equal(facts.filter(f => f.subjectKey === 'box').some(f => f.relation === 'quantity'), true, 'exact quantity still works when off');
  assert.equal(ask(off, 'how many came?').abstained, true, 'loose statement does not answer when off');
  assert.equal(ask(off, 'how long is the trip?').abstained, true);
  assert.equal(ask(off, 'how much does the box weigh?').text, 'the box weighs 5 kg.', 'exact answer unchanged when off');
  assert.equal(off.estimateSummary().estimates, 0);

  // Exact quantity answers are unchanged when the flag is on.
  teach(b, 'the jar weighs 2 kg');
  assert.equal(ask(b, 'how much does the jar weigh?').text, 'the jar weighs 2 kg.');
  assert.equal(ask(b, 'how much does the jar weigh?').replyKind, 'quantity-inference');
});

test('owner statements parse with the strength word and family kept', () => {
  const b = new Brain({ seed: 1 });
  const rows = [
    ['about 30 people came', 'about', 'count', 'people came', 'came'],
    ['roughly 5 km', 'about', 'length', 'the distance', null],
    ['around 20 minutes', 'about', 'duration', 'the time', null],
    ['at least 5 kg', 'lower', 'mass', 'the weight', null],
    ['at most 10', 'upper', 'number', 'the number', null],
    ['up to 8 people', 'upper', 'count', 'the people', null],
    ['less than 3 kg', 'upper', 'mass', 'the weight', null]
  ];
  for (const [input] of rows) {
    const single = new Brain({ seed: 1 });
    assert.equal(teach(single, input).ok, true, input);
  }
  const facts = [];
  for (const [input] of rows) {
    const single = new Brain({ seed: 1 });
    teach(single, input);
    facts.push(single.listFacts().find(f => f.relation === 'estimate'));
  }
  for (const [input, marker, family, subject, event] of rows) {
    const f = facts.find(x => x.wording === input);
    assert.ok(f, input + ' stored');
    assert.equal(f.estimateMarker, marker, input + ' marker');
    assert.equal(f.estimateFamily, family, input + ' family');
    assert.equal(f.subject, subject, input + ' subject');
    assert.equal(f.estimateEventKey, event, input + ' event key');
    assert.ok(f.estimateWord, input + ' keeps owner word');
  }
  const byWord = Object.fromEntries(facts.map(f => [f.wording, f]));
  assert.equal(byWord['roughly 5 km'].estimateWord, 'roughly');
  assert.equal(byWord['around 20 minutes'].estimateWord, 'around');
  assert.equal(byWord['up to 8 people'].estimateWord, 'up to');
  assert.equal(byWord['less than 3 kg'].estimateWord, 'less than');
  assert.equal(byWord['up to 8 people'].object, 'up to 8 people');
  assert.equal(byWord['at most 10'].object, 'at most 10');

  // Full sentence forms keep their subject and owner wording.
  const s = new Brain({ seed: 1 });
  for (const input of [
    'the trip is roughly 5 km', 'the meeting lasts around 20 minutes',
    'the box weighs at least 5 kg', 'the bag has up to 8 apples',
    'the jar holds about 400 ml', 'there are about 30 people in the room'
  ]) assert.equal(teach(s, input).ok, true, input);
  const sentences = s.listFacts().filter(f => f.relation === 'estimate');
  assert.equal(sentences.find(f => f.wording === 'the trip is roughly 5 km').estimateFamily, 'length');
  assert.equal(sentences.find(f => f.wording === 'the meeting lasts around 20 minutes').estimateFamily, 'duration');
  assert.equal(sentences.find(f => f.wording === 'the box weighs at least 5 kg').estimateMarker, 'lower');
  assert.equal(sentences.find(f => f.wording === 'the bag has up to 8 apples').estimateMarker, 'upper');
  assert.equal(sentences.find(f => f.wording === 'there are about 30 people in the room').subject, 'the room');
});

test('direct answers keep the marker and owner wording; never answer a rough number as exact', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'about 30 people came');
  teach(b, 'the trip is roughly 5 km');
  teach(b, 'the meeting lasts around 20 minutes');
  teach(b, 'the box is at least 5 kg');
  teach(b, 'the bag has up to 8 apples');
  teach(b, 'the jar holds about 400 ml');

  const came = ask(b, 'how many came?');
  assert.equal(came.text, 'about 30 people came.');
  assert.equal(came.replyKind, 'estimate-inference');
  assert.equal(came.replyKindCanonical, 'answer');
  assert.equal(came.estimateInference.marker, 'about');
  assert.notEqual(came.text, '30 people came.');
  assert.match(came.text, /about/);
  assert.equal(ask(b, 'how many people came?').text, 'about 30 people came.');

  assert.equal(ask(b, 'how long is the trip?').text, 'the trip is roughly 5 km.');
  assert.match(ask(b, 'how long is the trip?').text, /roughly/);
  assert.equal(ask(b, 'how long does the meeting last?').text, 'the meeting lasts around 20 minutes.');
  assert.equal(ask(b, 'how much does the box weigh?').text, 'the box is at least 5 kg.');
  assert.equal(ask(b, 'how many apples are in the bag?').text, 'the bag has up to 8 apples.');
  assert.equal(ask(b, 'how much does the jar hold?').text, 'the jar holds about 400 ml.');

  // Chat steering picks up the same loose fact and keeps the marker.
  const chat = new Brain({ seed: 1 });
  chat.respond('about 30 people came', { seed: 7 });
  assert.equal(chat.listFacts().find(f => f.relation === 'estimate')?.estimateMarker, 'about');
  assert.equal(chat.respond('how many came?', { seed: 7 }).text, 'about 30 people came.');
});

test('rough sums and differences stay rough and two rough numbers never become exact', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'the walk is about 5 km');
  teach(b, 'the ride is about 3 km');
  const total = ask(b, 'what is the total length of the walk and the ride?');
  assert.equal(total.text, 'about 5 km + about 3 km = about 8 km');
  assert.equal(total.estimateInference.marker, 'about');
  assert.notEqual(total.text, '5 km + 3 km = 8 km');
  assert.match(total.text, /about 8 km/);
  const diff = ask(b, 'what is the difference in length between the walk and the ride?');
  assert.equal(diff.text, 'about 5 km - about 3 km = about 2 km');
  assert.equal(diff.estimateInference.marker, 'about');
  assert.notEqual(diff.text, '5 km - 3 km = 2 km');

  // A rough literal plus a taught rough fact also stays rough.
  const literal = ask(b, 'what is about 2 km plus about 5 km?');
  assert.equal(literal.text, 'about 2 km + about 5 km = about 7 km');
  assert.match(literal.text, /about 7 km/);
});

test('sound bounds in totals: lower stays lower, upper stays upper, never the wrong way', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'the box is at least 5 kg');
  teach(b, 'the bag is at least 3 kg');
  teach(b, 'the crate is at most 10 kg');
  teach(b, 'the parcel is at most 4 kg');
  teach(b, 'the jar weighs 2 kg');

  const lowerTotal = ask(b, 'what is the total weight of the box and the bag?');
  assert.equal(lowerTotal.text, 'at least 5 kg + at least 3 kg = at least 8 kg');
  assert.equal(lowerTotal.estimateInference.marker, 'lower');
  assert.match(lowerTotal.text, /at least 8 kg/);
  assert.doesNotMatch(lowerTotal.text, /at most 8 kg/);

  const upperTotal = ask(b, 'what is the total weight of the crate and the parcel?');
  assert.equal(upperTotal.text, 'at most 10 kg + at most 4 kg = at most 14 kg');
  assert.equal(upperTotal.estimateInference.marker, 'upper');
  assert.match(upperTotal.text, /at most 14 kg/);
  assert.doesNotMatch(upperTotal.text, /at least 14 kg/);

  const lowerPlusExact = ask(b, 'what is the total weight of the box and the jar?');
  assert.equal(lowerPlusExact.text, 'at least 5 kg + 2 kg = at least 7 kg');
  assert.equal(lowerPlusExact.estimateInference.marker, 'lower');

  const upperPlusExact = ask(b, 'what is the total weight of the crate and the jar?');
  assert.equal(upperPlusExact.text, 'at most 10 kg + 2 kg = at most 12 kg');
  assert.equal(upperPlusExact.estimateInference.marker, 'upper');

  // Mixed lower and upper only claims a sound lower bound, never an exact sum.
  const mixed = ask(b, 'what is the total weight of the box and the crate?');
  assert.equal(mixed.text, 'at least 5 kg + at most 10 kg = at least 5 kg');
  assert.equal(mixed.estimateInference.marker, 'lower');
});

test('sound bounds in differences: at most minus at most is not exact; lower minus lower abstains', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'the crate is at most 10 kg');
  teach(b, 'the parcel is at most 4 kg');
  teach(b, 'the box is at least 5 kg');
  teach(b, 'the bag is at least 3 kg');

  const upperDiff = ask(b, 'what is the difference in weight between the crate and the parcel?');
  assert.equal(upperDiff.text, 'at most 10 kg - at most 4 kg = at most 10 kg');
  assert.equal(upperDiff.estimateInference.marker, 'upper');
  assert.match(upperDiff.text, /at most 10 kg$/);
  assert.notEqual(upperDiff.text, '10 kg - 4 kg = 6 kg');
  assert.doesNotMatch(upperDiff.text, / at least /);
  assert.doesNotMatch(upperDiff.text, / = 6 kg/);

  // Lower minus lower has no sound upper or lower bound, so it abstains.
  const lowerDiff = ask(b, 'what is the difference in weight between the box and the bag?');
  assert.equal(lowerDiff.abstained, true);
  assert.equal(lowerDiff.systemNotice.kind, 'does-not-know');
  assert.notEqual(lowerDiff.text, 'at least 5 kg - at least 3 kg = at least 2 kg');

  // Lower against upper gives a sound lower bound when they cannot overlap.
  const c = new Brain({ seed: 1 });
  teach(c, 'the box is at least 5 kg');
  teach(c, 'the parcel is at most 3 kg');
  const lowerUpper = ask(c, 'what is the difference in weight between the box and the parcel?');
  assert.equal(lowerUpper.text, 'at least 5 kg - at most 3 kg = at least 2 kg');
  assert.equal(lowerUpper.estimateInference.marker, 'lower');
  assert.doesNotMatch(lowerUpper.text, /at most 2 kg/);
});

test('percentages from rough and bounded numbers keep the marker', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'the jar holds about 400 ml');
  teach(b, 'the box is at least 5 kg');
  teach(b, 'the crate is at most 10 kg');

  const rough = ask(b, 'what is 25% of the jar?');
  assert.equal(rough.text, '25% of about 400 ml is about 100 ml');
  assert.equal(rough.estimateInference.marker, 'about');
  assert.notEqual(rough.text, '25% of 400 ml is 100 ml');

  const lower = ask(b, 'what is 10% of the box?');
  assert.equal(lower.text, '10% of at least 5 kg is at least 0.5 kg');
  assert.equal(lower.estimateInference.marker, 'lower');
  assert.doesNotMatch(lower.text, /at most 0.5 kg/);

  const upper = ask(b, 'what is 10% of the crate?');
  assert.equal(upper.text, '10% of at most 10 kg is at most 1 kg');
  assert.equal(upper.estimateInference.marker, 'upper');
  assert.doesNotMatch(upper.text, /at least 1 kg/);

  const literal = ask(b, 'what is 10% of about 30 people?');
  assert.equal(literal.text, '10% of about 30 people is about 3 people');
});

test('hazard: repetition never sharpens a rough number or a bound', () => {
  const b = new Brain({ seed: 1 });
  for (let i = 0; i < 6; i++) assert.equal(teach(b, 'about 30 people came').ok, true);
  const first = ask(b, 'how many came?');
  assert.equal(first.text, 'about 30 people came.');
  assert.match(first.text, /about/);
  assert.notEqual(first.text, '30 people came.');
  const facts = b.listFacts().filter(f => f.relation === 'estimate');
  assert.ok(facts.length >= 1);
  assert.ok(facts.every(f => f.estimateMarker === 'about'), 'repetition never changes the marker');

  for (let i = 0; i < 4; i++) teach(b, 'the box is at least 5 kg');
  const box = ask(b, 'how much does the box weigh?');
  assert.equal(box.text, 'the box is at least 5 kg.');
  assert.equal(box.estimateInference.marker, 'lower');
  for (let i = 0; i < 3; i++) teach(b, 'the bag is about 3 people');
  const bag = ask(b, 'how many people are in the bag?');
  assert.equal(bag.text, 'the bag is about 3 people.');
  assert.match(bag.text, /about/);
});

test('contradictory bounds are refused plainly and left for a correction', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'the box is at least 10 kg');
  const before = clone(b.listFacts());
  const size = b.store.size;
  const conflict = teach(b, 'the box is at most 4 kg');
  assert.equal(conflict.ok, false);
  assert.equal(conflict.reason, 'estimate-conflict');
  assert.match(conflict.message, /at least 10 kg/i);
  assert.match(conflict.message, /at most 4 kg/i);
  assert.deepEqual(b.listFacts(), before, 'stored facts unchanged');
  assert.equal(b.store.size, size, 'no conflicting record stored');
  assert.equal(ask(b, 'how much does the box weigh?').text, 'the box is at least 10 kg.', 'first bound kept');

  const reverse = new Brain({ seed: 1 });
  teach(reverse, 'the crate is at most 4 kg');
  const conflict2 = teach(reverse, 'the crate is at least 10 kg');
  assert.equal(conflict2.ok, false);
  assert.equal(conflict2.reason, 'estimate-conflict');
  assert.equal(ask(reverse, 'how much does the crate weigh?').text, 'the crate is at most 4 kg.');

  // Compatible bounds are kept, and an exact value outside a bound also conflicts.
  assert.equal(teach(b, 'the box is at most 12 kg').ok, true, 'compatible upper bound allowed');
  assert.equal(teach(b, 'the jack is at least 5 kg').ok, true);
  const exactConflict = teach(b, 'the jack weighs 2 kg');
  assert.equal(exactConflict.ok, false);
  assert.equal(exactConflict.reason, 'estimate-conflict');
  assert.equal(teach(b, 'the jack is at most 8 kg').ok, true, 'a compatible bound is allowed');
  assert.equal(teach(b, 'the jack is at most 2 kg').ok, false, 'an incompatible bound is still refused');
});

test('a correction after a refused bound sticks and replaces the old bound', () => {
  const b = new Brain({ seed: 1 });
  b.respond('the box is at least 5 kg', { seed: 7 });
  const refused = b.respond('the box is at most 4 kg', { seed: 7 });
  assert.equal(refused.replyKind, 'estimate-conflict');
  assert.equal(refused.replyKindCanonical, 'conflicts');
  assert.equal(refused.conflict !== undefined, true);
  assert.equal(b.listFacts().filter(f => f.relation === 'estimate').length, 1);

  const fixed = b.respond('no, the box is at most 6 kg', { seed: 7 });
  assert.equal(fixed.kind, 'corrected');
  const facts = b.listFacts().filter(f => f.relation === 'estimate');
  assert.equal(facts.length, 1, 'old bound replaced by the correction');
  assert.equal(facts[0].estimateMarker, 'upper');
  assert.equal(facts[0].object, 'at most 6 kg');
  assert.equal(b.respond('how much does the box weigh?', { seed: 7 }).text, 'the box is at most 6 kg.');
  assert.equal(b.respond('how much does the box weigh?', { seed: 7 }).text, 'the box is at most 6 kg.');
});

test('abstains when an exact answer would be a guess; mixed units keep refusal rules', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'the walk is about 5 km');
  teach(b, 'the ride is about 3 km');
  teach(b, 'the box is at least 5 kg');
  teach(b, 'the bag is at least 3 kg');
  teach(b, 'the trip is at least 5 km');

  for (const q of ['which is longer, the walk or the ride?', 'which is heavier, the box or the bag?']) {
    const msg = ask(b, q);
    assert.equal(msg.abstained, true, q + ' needs an exact comparison');
    assert.equal(msg.text, SYSTEM_NOTICE_TEXT);
    assert.equal(msg.replyKindCanonical, 'does-not-know');
  }
  for (const q of ['what is the difference between the box and the bag?', 'how much does the cart weigh?', 'how long is the ladder?']) {
    const msg = ask(b, q);
    assert.equal(msg.abstained, true, q + ' abstains');
  }

  const mixed = ask(b, 'what is the total weight of the box and the trip?');
  assert.equal(mixed.replyKind, 'estimate-refusal');
  assert.equal(mixed.replyKindCanonical, 'refused');
  assert.equal(mixed.text, SYSTEM_NOTICE_TEXT);
  assert.equal(mixed.estimateInference.reason, 'mixed-family-total');

  // A conversion keeps the loose marker instead of sharpening it.
  const conv = ask(b, 'how many g does the box weigh?');
  assert.equal(conv.text, 'at least 5 kg = at least 5000 g');
  assert.equal(conv.estimateInference.marker, 'lower');
  assert.notEqual(conv.text, '5 kg = 5000 g');
});

test('untrained estimate abstention uses does-not-know wording and sticks on repeat', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'the walk is about 5 km');
  teach(b, 'the ride is about 3 km');
  const chat = Brain.fromSave(clone(b.snapshot()));
  chat.chat = [];
  chat.recentOutputs = [];
  const first = chat.respond('which is longer, the walk or the ride?', { seed: 7 });
  assert.equal(first.replyKindCanonical, 'does-not-know');
  assert.equal(first.text, SYSTEM_NOTICE_TEXT);
  assert.equal(first.systemNotice.kind, 'does-not-know');
  const fixed = chat.fixAnswer({ messageId: first.id, text: 'that comparison is not settled' });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.replyKind, 'does-not-know');
  const again = ask(chat, 'which is longer, the walk or the ride?');
  assert.equal(again.text, 'that comparison is not settled');
  assert.equal(again.replyKindCanonical, 'does-not-know');
});

test('estimate facts and conflicts survive save, reload and bad saves are rejected', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'about 30 people came');
  teach(b, 'the box is at least 5 kg');
  const restored = Brain.fromSave(clone(b.snapshot()));
  assert.equal(restored.listFacts().filter(f => f.relation === 'estimate').length, 2);
  assert.equal(restored.estimateSummary().estimates, 2);
  assert.equal(ask(restored, 'how many came?').text, 'about 30 people came.');
  assert.equal(ask(restored, 'how much does the box weigh?').text, 'the box is at least 5 kg.');

  const bad = clone(b.snapshot());
  const rec = bad.experiences.records.find(r => r.fact?.relation === 'estimate');
  rec.fact.estimateMarker = 'exact';
  assert.throws(() => Brain.fromSave(bad), /invalid/i);
});
