// Declarative fact layer: extraction, paraphrase retrieval, persistence and
// truthful abstention.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractFactFromStatement, extractFactFromQuestion, extractFactFromPair,
  lookupFacts, collectFacts, contentTokens
} from '../src/facts.js';
import { Brain, ABSTAIN_TEXT } from '../src/brain.js';
import { BrainStorage, MemoryBackend } from '../src/persistence.js';

const clone = value => JSON.parse(JSON.stringify(value));

test('statement extraction handles several plain-English capital patterns', () => {
  const a = extractFactFromStatement('the capital of peru is lima');
  const b = extractFactFromStatement("peru's capital is lima");
  const c = extractFactFromStatement('lima is the capital of peru');
  for (const f of [a, b, c]) {
    assert.ok(f, 'fact extracted');
    assert.equal(f.relation, 'capital');
    assert.equal(f.subject, 'peru');
    assert.equal(f.object, 'lima');
    assert.equal(f.kind, 'statement');
    assert.ok(f.wording.length > 0);
  }
});

test('statement extraction is general across common relations and rejects non-facts', () => {
  const color = extractFactFromStatement('the car is red');
  assert.equal(color.relation, 'color');
  assert.equal(color.subjectKey, 'car');
  assert.equal(color.object, 'red');
  const material = extractFactFromStatement('the box is made of wood');
  assert.equal(material.relation, 'material');
  assert.equal(material.subjectKey, 'box');
  assert.equal(material.object, 'wood');
  const location = extractFactFromQuestion('where is the museum?', 'the old town');
  assert.equal(location.relation, 'location');
  assert.equal(location.subjectKey, 'museum');
  assert.equal(extractFactFromStatement('hello there'), null);
  assert.equal(extractFactFromStatement('what color is the car?'), null);
  assert.equal(extractFactFromQuestion('what color is the car?', ''), null);
});

test('question/answer pairs become typed facts and support reworded questions', () => {
  const fact = extractFactFromPair('what color is the car?', 'red');
  assert.equal(fact.subjectKey, 'car');
  assert.equal(fact.relation, 'color');
  assert.equal(fact.object, 'red');
  assert.equal(fact.kind, 'question');
  const par = extractFactFromQuestion('which color does the car have?', 'red');
  assert.equal(par.subjectKey, 'car');
  assert.equal(par.relation, 'color');
  const matches = lookupFacts([{ ...fact, recordId: 'exp_1', support: 1 }], 'which color does the car have?');
  assert.equal(matches.length, 1);
  assert.equal(matches[0].object, 'red');
  assert.equal(lookupFacts([{ ...fact, recordId: 'exp_1', support: 1 }], 'what color is the bike?').length, 0);
  assert.equal(lookupFacts([{ ...fact, recordId: 'exp_1', support: 1 }], 'what shape is the car?').length, 0);
});

test('teaching a declarative sentence stores a typed fact and answers a paraphrase', () => {
  const b = new Brain({ seed: 1 });
  const res = b.teach({ input: 'the capital of peru is lima', replyText: 'lima' });
  assert.equal(res.ok, true);
  const facts = b.listFacts();
  assert.equal(facts.length, 1);
  assert.equal(facts[0].subject, 'peru');
  assert.equal(facts[0].relation, 'capital');
  assert.equal(facts[0].object, 'lima');
  assert.ok(res.record.fact, 'typed fact is attached to the experience record');

  for (const q of ["what is peru's capital?", 'what is the capital of peru?']) {
    const b2 = Brain.fromSave(clone(b.snapshot()));
    b2.chat = []; b2.recentOutputs = [];
    const msg = b2.respond(q, { seed: 7 });
    assert.equal(msg.text, 'lima', q);
    assert.equal(b2.lastDiagnostics.factMatches.length, 1);
    assert.equal(b2.lastDiagnostics.candidates.some(c => c.factMatch), true);
  }
});

test('taught question/answer pair is retrieved by a new paraphrase wording', () => {
  const b = new Brain({ seed: 1 });
  b.teach({ input: 'what color is the car?', replyText: 'red' });
  b.chat = []; b.recentOutputs = [];
  const msg = b.respond('which color does the car have?', { seed: 7 });
  assert.equal(msg.text, 'red');
  assert.equal(b.lastDiagnostics.factMatches[0].object, 'red');
});

test('multiple matching facts stay separate candidates for the confidence path', () => {
  const b = new Brain({ seed: 1 });
  b.teach({ input: 'what color is the car?', replyText: 'red' });
  b.teach({ input: 'what is the color of the car?', replyText: 'blue' });
  b.chat = []; b.recentOutputs = [];
  const msg = b.respond('which color does the car have?', { seed: 7 });
  assert.equal(b.lastDiagnostics.factMatches.length, 2);
  assert.match(msg.text, /red|blue/, 'chosen answer comes from matched facts');
  assert.equal(b.lastDiagnostics.candidates.filter(c => c.factMatch).length, 2);
  assert.equal(b.lastDiagnostics.candidates.some(c => c.directMatch), false, 'conflicting facts are not forced into a direct tier');
});

test('facts survive snapshot, reload and the storage layer; old saves extract them', () => {
  const b = new Brain({ seed: 2 });
  b.teach({ input: 'the capital of peru is lima', replyText: 'lima' });
  const raw = b.snapshot();
  assert.ok(raw.experiences.records.some(r => r.fact && r.fact.relation === 'capital'));

  const fromSnapshot = Brain.fromSave(clone(raw));
  fromSnapshot.chat = []; fromSnapshot.recentOutputs = [];
  assert.equal(fromSnapshot.respond("what is peru's capital?", { seed: 7 }).text, 'lima');

  const storage = new BrainStorage(new MemoryBackend());
  assert.equal(storage.save(raw).ok, true);
  const loaded = storage.load();
  assert.equal(loaded.ok, true);
  const restored = Brain.fromSave(loaded.save);
  restored.chat = []; restored.recentOutputs = [];
  assert.equal(restored.listFacts().length, 1);
  assert.equal(restored.respond('what is the capital of peru?', { seed: 7 }).text, 'lima');

  // A save written before facts existed has no fact property; loading derives it.
  const legacy = clone(raw);
  for (const r of legacy.experiences.records) delete r.fact;
  const old = Brain.fromSave(legacy);
  old.chat = []; old.recentOutputs = [];
  assert.equal(old.listFacts().length, 1);
  assert.equal(old.respond("what is peru's capital?", { seed: 7 }).text, 'lima');
});

test('unsupported questions abstain plainly and ask to be taught', () => {
  const b = new Brain({ seed: 1 });
  b.teach({ input: 'the capital of peru is lima', replyText: 'lima' });
  b.teach({ input: 'what color is the car?', replyText: 'red' });

  const questions = [
    'what is the capital of france?',
    'what color is the bike?',
    'what shape is the car?',
    'what is the population of the city?'
  ];
  for (const q of questions) {
    b.chat = []; b.recentOutputs = [];
    const msg = b.respond(q, { seed: 7 });
    assert.equal(msg.kind, 'status', q);
    assert.equal(msg.replyKind, 'unsupported-question', q);
    assert.equal(msg.abstained, true, q);
    assert.equal(msg.text, ABSTAIN_TEXT, q);
    assert.match(msg.text, /know how to respond.*teach/i);
    assert.equal(b.lastDiagnostics.status, 'abstained', q);
    assert.equal(b.lastDiagnostics.abstention.abstain, true, q);
    assert.equal(b.lastDiagnostics.candidates.length, 0, q);
  }
});

test('withdrawing a fact removes it from lookup and restores abstention', () => {
  const b = new Brain({ seed: 1 });
  b.teach({ input: 'what color is the car?', replyText: 'red' });
  const res = b.teach({ input: 'the capital of peru is lima', replyText: 'lima' });
  assert.equal(b.listFacts().length, 2);
  const w = b.withdrawExperience(res.record.id, { reason: 'not-true' });
  assert.equal(w.ok, true);
  assert.equal(b.listFacts().length, 1);
  assert.equal(b.listFacts().some(f => f.relation === 'capital'), false);
  b.chat = []; b.recentOutputs = [];
  const msg = b.respond("what is peru's capital?", { seed: 7 });
  assert.equal(msg.kind, 'status');
  assert.equal(msg.abstained, true);
  assert.equal(msg.text, ABSTAIN_TEXT);
  assert.equal(collectFacts(b.store).some(f => f.relation === 'capital'), false);
  assert.deepEqual(contentTokens("Peru's capital."), ['peru', 'capital']);
});
