// Structure and context induction, generation behavior and reinforcement
// (Spec 01 items 6, 7 and 8).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { buildCandidates, repetitionFactor, signature } from '../src/generator.js';

function fresh(brain, input, seed, { prev = [], mode = 'off' } = {}) {
  const b = Brain.fromSave(JSON.parse(JSON.stringify(brain.snapshot())));
  b.chat = [];
  b.recentOutputs = [];
  b.setNeuralMode(mode);
  for (const p of prev) b.respond(p, { seed: 1 });
  const msg = b.respond(input, { seed });
  return { msg, b, diag: b.lastDiagnostics };
}

test('multi-slot frames compose a reply from two novel fillers in learned positions', () => {
  const brain = new Brain({ seed: 31 });
  brain.teach({ input: 'dax sees luma', replyText: 'luma greets dax warmly' });
  brain.teach({ input: 'dax sees brik', replyText: 'brik greets dax warmly' });
  assert.ok(brain.language.frames.length >= 1, 'frames learned');
  for (const seed of [1, 2, 3, 4, 5]) {
    const { diag } = fresh(brain, 'mira sees vora', seed);
    const c = diag.candidates.find(x => x.text === 'vora greets mira warmly');
    assert.ok(c, 'multi-slot candidate exists for seed ' + seed);
    assert.ok(c.origins.includes('frame') || c.origins.includes('template'));
    assert.ok(diag.candidates.some(x => x.verbatim), 'natural reuse candidates are still available');
  }
  // The frame can be selected and is reproducible for one seed.
  const a = fresh(brain, 'mira sees vora', 17), b = fresh(brain, 'mira sees vora', 17);
  assert.equal(a.msg.text, b.msg.text);
  let picked = 0;
  for (let seed = 1; seed <= 20; seed++) if (fresh(brain, 'mira sees vora', seed).msg.text === 'vora greets mira warmly') picked++;
  assert.ok(picked > 0, 'the composed multi-slot reply can be chosen');
  // Lexically close fixed word still matches with a discounted approximation.
  const fuzzy = fresh(brain, 'mira seez vora', 2);
  const fc = fuzzy.diag.candidates.find(x => x.text === 'vora greets mira warmly');
  assert.ok(fc && fc.approximations && fc.approximations.length >= 1, 'fuzzy fixed-token frame match is marked');
});

test('frames without any fixed content token are not learned as structures', () => {
  const brain = new Brain({ seed: 32 });
  brain.teach({ input: 'fen qal', replyText: 'the fen holds qal' });
  brain.teach({ input: 'fen mor', replyText: 'the fen holds mor' });
  brain.teach({ input: 'lori at dusk', replyText: 'lori rests at dusk.' });
  const generic = brain.language.frames.filter(f => !f.patternKeys.some(k => k !== '*' && /[\p{L}\p{N}]/u.test(k)));
  assert.equal(generic.length, 0, 'no frame may match arbitrary inputs of the same length');
  const { diag } = fresh(brain, 'welcome neo', 3);
  assert.ok(!diag.candidates.some(c => c.text === 'the welcome holds neo'), 'no generic positional spill-over');
  // Template substitution still works normally.
  brain.teach({ input: 'welcome ivy', replyText: 'glad to see ivy!' });
  brain.teach({ input: 'welcome zora', replyText: 'glad to see zora!' });
  const ok = fresh(brain, 'welcome neo', 3);
  assert.ok(ok.diag.candidates.some(c => c.text === 'glad to see neo!'));
});

test('contextual similarity selects the right interpretation of an ambiguous input across turns', () => {
  const brain = new Brain({ seed: 41 });
  brain.teach({ input: 'tea', replyText: 'start with toast', context: 'morning table' });
  brain.teach({ input: 'tea', replyText: 'chamomile before bed', context: 'evening lamp' });
  brain.teach({ input: 'morning table', replyText: 'the table is set' });
  brain.teach({ input: 'evening lamp', replyText: 'the lamp is lit' });
  assert.equal(brain.stats().contradictoryInputs, 1, 'both interpretations are kept');
  const morning = fresh(brain, 'tea', 5, { prev: ['early morning table'] });
  const evening = fresh(brain, 'tea', 5, { prev: ['late evening lamp'] });
  assert.ok(morning.diag.candidates.some(c => c.text === 'start with toast'), 'morning wording is contextually similar without exact match');
  assert.ok(evening.diag.candidates.some(c => c.text === 'chamomile before bed'));
  const mt = morning.diag.candidates.find(c => c.text === 'start with toast');
  const et = evening.diag.candidates.find(c => c.text === 'chamomile before bed');
  assert.ok(mt.context > 0 && et.context > 0, 'context association evidence is reported');
  assert.ok(mt.final > morning.diag.candidates.find(c => c.text === 'chamomile before bed').final, 'context changes ranking');
  assert.ok(et.final > evening.diag.candidates.find(c => c.text === 'start with toast').final);
  // Without any matching context, neither scoped reply is forced.
  const none = fresh(brain, 'tea', 5);
  assert.ok(none.diag.candidates.every(c => c.text !== 'start with toast' || c.context === 0));
  assert.notEqual(none.msg.kind, 'status', 'the brain still explores learned language');
});

test('context similarity uses evidence from the two preceding turns', () => {
  const brain = new Brain({ seed: 42 });
  brain.teach({ input: 'tea', replyText: 'start with toast', context: 'morning table' });
  brain.teach({ input: 'tea', replyText: 'chamomile before bed', context: 'evening lamp' });
  brain.teach({ input: 'morning table', replyText: 'the table is set' });
  brain.teach({ input: 'evening lamp', replyText: 'the lamp is lit' });
  const out = fresh(brain, 'tea', 6, { prev: ['late evening lamp', 'something unrelated entirely'] });
  assert.ok(out.diag.candidates.some(c => c.text === 'chamomile before bed' && c.context > 0), 'two-turn context is still matched');
});

test('a scoped correction does not apply its structure outside its context', () => {
  const brain = new Brain({ seed: 43 });
  brain.teach({ input: 'sprig alpha', replyText: 'small alpha' });
  brain.teach({ input: 'sprig beta', replyText: 'small beta' });
  brain.respond('morning table', { seed: 1 });
  const msg = brain.respond('sprig alpha', { seed: 2 });
  const fixed = brain.fixAnswer({ messageId: msg.id, text: 'tiny alpha', scopeToPrevious: true });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.record.context.after, 'morning table');
  const tpl = brain.language.templates.find(t => t.experienceId === fixed.record.id);
  assert.ok(tpl && tpl.contextKeys.includes('morning'));
  const outside = fresh(brain, 'sprig gamma', 3, { prev: ['totally different words'] });
  assert.ok(!outside.diag.candidates.some(c => c.text === 'tiny gamma'), 'scoped template stays out of other contexts');
  const inside = fresh(brain, 'sprig gamma', 3, { prev: ['morning table'] });
  assert.ok(inside.diag.candidates.some(c => c.text === 'tiny gamma'), 'scoped template applies after similar context');
});

test('contradictory replies are retained and flagged as ambiguous when close', () => {
  const brain = new Brain({ seed: 44 });
  brain.teach({ input: 'signal', replyText: 'the amber lamp glows' });
  brain.teach({ input: 'signal', replyText: 'the blue lamp fades' });
  assert.equal(brain.store.all().length, 2, 'contradictory observations are not merged');
  assert.equal(brain.stats().contradictoryInputs, 1);
  const { diag } = fresh(brain, 'signal', 2);
  assert.ok(diag.candidates.some(c => c.text === 'the amber lamp glows'));
  assert.ok(diag.candidates.some(c => c.text === 'the blue lamp fades'));
  assert.equal(typeof diag.selection.ambiguous, 'boolean');
  assert.ok(diag.selection.poolSize >= 2);
  assert.ok(diag.selection.topMargin >= 0);
  // Later evidence can revise the balance without deleting the other reply.
  brain.fixAnswer({ messageId: fresh(brain, 'signal', 1).msg.id, text: 'the amber lamp glows' });
  assert.equal(brain.store.all().length, 2);
});

test('self-generated replies never change learned evidence or weights', () => {
  const brain = new Brain({ seed: 45 });
  brain.teach({ input: 'ping', replyText: 'pong' });
  brain.teach({ input: 'lamp', replyText: 'the lamp glows bright' });
  const storeBefore = JSON.stringify(brain.store.snapshot());
  const tokBefore = JSON.stringify(brain.tokenizer.serialize());
  const netBefore = JSON.parse(JSON.stringify(brain.neural.snapshot()));
  const countsBefore = { templates: brain.language.templates.length, docs: brain.language.docs.length };
  for (let i = 0; i < 8; i++) {
    const out = brain.respond(i % 2 ? 'lamp' : 'ping', { seed: i + 1 });
    assert.notEqual(out.kind, 'status');
  }
  assert.equal(JSON.stringify(brain.store.snapshot()), storeBefore, 'store unchanged by generation');
  assert.equal(JSON.stringify(brain.tokenizer.serialize()), tokBefore, 'vocabulary unchanged by generation');
  const netAfter = brain.neural.snapshot();
  assert.deepEqual(netAfter.weights, netBefore.weights, 'synapse weights unchanged');
  assert.deepEqual(netAfter.readout, netBefore.readout, 'readout weights unchanged');
  assert.equal(brain.language.docs.length, countsBefore.docs);
  assert.equal(brain.language.templates.length, countsBefore.templates);
  assert.equal(brain.selfGeneratedTurns, 8);
  assert.equal(brain.hypotheses.length, 8);
  assert.ok(brain.hypotheses.every(h => typeof h.text === 'string' && h.kind));
  // Repeating the same generated output ten more times still adds no support.
  const rec = brain.store.all()[0];
  const support = rec.support;
  for (let i = 0; i < 10; i++) brain.respond('ping', { seed: 100 + i });
  assert.equal(brain.store.all()[0].support, support);
  // Hypotheses are bounded.
  for (let i = 0; i < 40; i++) brain.respond('ping', { seed: 200 + i });
  assert.ok(brain.hypotheses.length <= 24);
});

test('repeat teaching counts confirmations, but repeated identical corrections do not double count', () => {
  const brain = new Brain({ seed: 46 });
  const r1 = brain.teach({ input: 'plink vorb', replyText: 'vorb rings soft' });
  brain.teach({ input: 'plink vorb', replyText: 'vorb rings soft' });
  assert.equal(r1.record.support, 2);
  assert.equal(brain.store.all().length, 1);
  const msg = brain.respond('plink vorb', { seed: 1 });
  const before = JSON.stringify(brain.store.snapshot());
  brain.fixAnswer({ messageId: msg.id, text: 'vorb rings clear' });
  const afterFirst = brain.store.get(r1.record.id);
  assert.equal(afterFirst.support, 2, 'a correction does not add support');
  const f2 = brain.fixAnswer({ messageId: msg.id, text: 'vorb rings clear' });
  assert.equal(f2.changed, false, 'the same correction again changes nothing');
  assert.equal(afterFirst.revisions.length, 2, 'taught revision plus one correction');
  assert.equal(afterFirst.corrections.length, 1, 'one differential analysis for one real change');
  assert.notEqual(before, JSON.stringify(brain.store.snapshot()));
  // Weight of repeated confirmations is logarithmic, not a new independent fact.
  assert.ok(brain.language.docs.length <= 1);
});

test('generation combines structures and guidance with bounded exploration and never forces novelty over correctness', () => {
  const brain = new Brain({ seed: 47 });
  brain.teach({ input: 'ping', replyText: 'pong' });
  // A single supported short answer repeats naturally.
  for (let seed = 1; seed <= 6; seed++) {
    const { msg } = fresh(brain, 'ping', seed);
    assert.equal(msg.text, 'pong');
  }
  // Repetition penalty never reaches zero.
  assert.ok(repetitionFactor(signature('pong'), Array(12).fill(signature('pong'))) >= 0.25);
  // With two supported replies, fixed seeds reproduce and varied seeds explore.
  const two = new Brain({ seed: 48 });
  two.teach({ input: 'weather', replyText: 'the sky is clear' });
  two.teach({ input: 'weather', replyText: 'the sky is grey' });
  const a = fresh(two, 'weather', 99), b = fresh(two, 'weather', 99);
  assert.equal(a.msg.text, b.msg.text);
  const seen = new Set();
  for (let seed = 1; seed <= 24; seed++) seen.add(fresh(two, 'weather', seed).msg.text);
  assert.ok(seen.size >= 2, 'varied seeds explore both supported replies');
  // After both replies were used recently, they are still candidates.
  const c = two.respond('weather', { seed: 5 });
  assert.ok(two.lastDiagnostics.candidates.filter(x => ['the sky is clear', 'the sky is grey'].includes(x.text)).length === 2);
  void c;
});
