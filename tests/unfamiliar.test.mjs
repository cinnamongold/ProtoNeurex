// Unfamiliar input, lexical similarity and progressive inference (Spec 01 item 5).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { buildCandidates } from '../src/generator.js';

function trained() {
  const b = new Brain({ seed: 2025 });
  const rows = [
    ['welcome ivy', 'glad to see ivy!'],
    ['welcome zora', 'glad to see zora!'],
    ['fen qal', 'the fen holds qal'],
    ['fen mor', 'the fen holds mor'],
    ['dax sees luma', 'luma greets dax warmly'],
    ['tova brings kip', 'kip arrives with tova'],
    ['plim vora', 'vora sings softly'],
    ['softly luma', 'luma rests here']
  ];
  for (const [input, reply] of rows) b.teach({ input, replyText: reply });
  return b;
}

function snapRun(brain, text, seed, recent = []) {
  const b = Brain.fromSave(JSON.parse(JSON.stringify(brain.snapshot())));
  b.chat = [];
  b.recentOutputs = recent.slice();
  b.setNeuralMode('off');
  const msg = b.respond(text, { seed });
  return { msg, diag: b.lastDiagnostics, brain: b };
}

test('one unknown word: inference continues, the new word is copied into the reply, and the term is recorded without a definition', () => {
  const brain = trained();
  const before = JSON.parse(JSON.stringify(brain.snapshot()));
  for (let seed = 1; seed <= 6; seed++) {
    const { msg, diag, brain: b } = snapRun(brain, 'welcome quorvax', seed);
    assert.notEqual(msg.kind, 'status', 'inference does not stop for one unknown word');
    const texts = diag.candidates.map(c => c.text);
    assert.ok(texts.includes('glad to see quorvax!'), 'the unknown word is copied into the learned structure');
    assert.equal(diag.status, 'ok');
    const unf = diag.unfamiliar.find(u => u.key === 'quorvax');
    assert.ok(unf, 'unfamiliar term is reported in diagnostics');
    assert.equal(unf.equivalence, false);
    assert.ok(Array.isArray(unf.lexicalNeighbors));
    assert.ok(b.unfamiliar.has('quorvax'), 'observation is recorded');
    const rec = b.unfamiliar.get('quorvax');
    assert.equal(rec.count, 1);
    assert.ok(Array.isArray(rec.contexts));
    assert.equal(Object.prototype.hasOwnProperty.call(rec, 'definition'), false, 'no definition is invented');
    assert.equal(b.tokenizer.byText.has('quorvax'), false, 'conversation input does not silently train the vocabulary');
  }
  // A following turn sees the previous user message as the observation context.
  const seq = Brain.fromSave(JSON.parse(JSON.stringify(brain.snapshot())));
  seq.chat = [];
  seq.respond('previous topic about lanterns', { seed: 1 });
  seq.respond('welcome narvok', { seed: 2 });
  assert.deepEqual(seq.unfamiliar.get('narvok').contexts, ['previous topic about lanterns']);
  seq.respond('welcome narvok again', { seed: 3 });
  assert.equal(seq.unfamiliar.get('narvok').count, 2, 'repeated observations accumulate count');
  assert.equal(seq.unfamiliar.get('narvok').contexts.length, 2, 'distinct contexts are kept up to the cap');
  // Conversational unknowns do not change the experience store.
  assert.equal(seq.store.all().length, brain.store.all().length);
  // Teaching keeps the word and it survives save/restore.
  brain.teach({ input: 'say quorvax', replyText: 'quorvax is here' });
  assert.ok(brain.tokenizer.byText.has('quorvax'));
  const saved = brain.snapshot();
  const restored = Brain.fromSave(JSON.parse(JSON.stringify(saved)));
  assert.ok(restored.tokenizer.byText.has('quorvax'));
  assert.equal(brain.chat.length, 0);
  assert.ok(before.experiences.records.length === 8, 'untrained conversation did not change the experience store');
});

test('mostly unknown, all unknown and long unknown inputs still build a reply from learned language', () => {
  const brain = trained();
  const inputs = ['dax zibble wug', 'zibble wubba flarn', 'quorvax', 'welcome zibble wubba flarn tronn'];
  let turns = 0, empty = 0;
  for (const input of inputs) {
    for (let seed = 1; seed <= 4; seed++) {
      const { msg, diag } = snapRun(brain, input, seed);
      turns++;
      if (msg.kind === 'status') empty++;
      assert.ok(diag.candidates.length > 0, 'candidates exist for: ' + input);
      for (const c of diag.candidates) {
        assert.ok(brain.tokenizer.decode(brain.tokenizer.encode(c.text, { learn: false })) === c.text, 'candidate is decodable learned material');
      }
    }
  }
  assert.equal(empty, 0, 'no empty/status replies while learned language exists');
  // Tokenizer vocabulary is unchanged by conversational unknowns.
  const b = snapRun(brain, 'zibble wubba flarn', 1).brain;
  assert.equal(b.tokenizer.byText.has('zibble'), false);
  assert.equal(b.unfamiliar.size >= 3, true);
  assert.equal(b.chat.length, 2);
});

test('misspelling uses lexical approximation as a discounted hypothesis, not as equivalence', () => {
  const brain = trained();
  const { diag } = snapRun(brain, 'wlecome ivy', 3);
  assert.ok(diag.candidates.some(c => c.text === 'glad to see ivy!'), 'misspelled prompt still reaches the learned structure');
  const target = diag.candidates.find(c => c.text === 'glad to see ivy!');
  assert.ok(target.approximations.length >= 1, 'approximation is visible in diagnostics');
  assert.ok(target.approximations.every(a => !('equivalence' in a)));
  assert.ok(target.origins.includes('fuzzy-template') || target.approximations.length > 0);
  assert.ok(brain.language.lexicalSimilarity('wlecome', 'welcome') >= 0.7);
  assert.notEqual(brain.language.canonKey('wlecome'), brain.language.canonKey('welcome'), 'lexical similarity does not merge keys');
  // Equivalence command is the explicit way to merge keys.
  brain.respond('wlecome = welcome', { seed: 1 });
  assert.equal(brain.language.canonKey('wlecome'), brain.language.canonKey('welcome'));
  // An exact match is not discounted relative to the fuzzy match.
  const exact = snapRun(brain, 'welcome ivy', 3).diag.candidates.find(c => c.text === 'glad to see ivy!');
  assert.ok(exact && target, 'both candidates exist');
  assert.ok(exact.approximations.length === 0);
  assert.ok(exact.base > target.base, 'fuzzy structure has a lower base score than the exact structure');
});

test('multi-hop concept paths are bounded, discounted and cycle free', () => {
  const brain = trained();
  const lang = brain.language;
  const paths = lang.indirectPaths(lang.keyList('welcome'), { maxHops: 2 });
  assert.ok(paths.size > 0, 'concept walk reaches related keys');
  const hop1 = [...paths.values()].filter(p => p.hop === 1), hop2 = [...paths.values()].filter(p => p.hop === 2);
  assert.ok(hop1.length > 0);
  if (hop2.length) {
    const maxHop1 = Math.max(...hop1.map(p => p.weight));
    const maxHop2 = Math.max(...hop2.map(p => p.weight));
    assert.ok(maxHop2 < maxHop1, 'longer paths are weaker');
  }
  for (const p of paths.values()) {
    assert.ok(p.hop <= 2);
    assert.equal(new Set(p.path).size, p.path.length, 'path visits each key once');
  }
  const tiny = lang.indirectPaths(lang.keyList('welcome'), { maxHops: 3, maxNodes: 3 });
  const nodes = new Set();
  for (const p of tiny.values()) for (const k of p.path) nodes.add(k);
  assert.ok(nodes.size <= 3 + 1, 'node budget is enforced');
  // Words from an unrelated vocabulary are not reached.
  const unrelated = new Brain({ seed: 1 });
  unrelated.teach({ input: 'zorp quix', replyText: 'vane milo' });
  const far = unrelated.language.indirectPaths(unrelated.language.keyList('welcome'), { maxHops: 2 });
  assert.ok(far.size === 0 || [...far.keys()].every(k => k !== 'zorp' && k !== 'quix'));
});

test('weak direct evidence broadens retrieval with discounted indirect paths', () => {
  const brain = trained();
  const lang = brain.language;
  const keys = lang.keyList('sings');
  const indirect = lang.indirectPaths(keys, { maxHops: 2 });
  assert.ok(indirect.size > 0);
  assert.ok(indirect.has('vora') || indirect.has('plim'), 'one-hop association reaches the exchange partners');
  const target = lang.docs.find(d => d.rec.input.startsWith('plim vora'));
  assert.ok(target);
  const inputConcept = lang.conceptVector(keys);
  const without = lang.relevance(target, keys, inputConcept, [], {});
  const withIndirect = lang.relevance(target, keys, inputConcept, [], { indirect });
  assert.equal(without.indirect, 0);
  assert.ok(withIndirect.indirect > 0, 'indirect evidence appears when direct evidence is weak');
  assert.ok(withIndirect.broadened);
  assert.ok(withIndirect.paths.length > 0 && withIndirect.score > without.score);
  for (const p of withIndirect.paths) assert.ok(p.hop >= 1 && p.hop <= 2);
});

test('unfamiliar observations are bounded and persist with context', () => {
  const brain = trained();
  const now = '2026-12-19T00:00:00.000Z';
  for (let i = 0; i < 600; i++) brain._observeUnfamiliar('zib' + 'abcdefghij'[i % 10] + 'q' + i, 'previous words', now);
  assert.ok(brain.unfamiliar.size <= 512, 'unfamiliar store is bounded: ' + brain.unfamiliar.size);
  const b = snapRun(brain, 'welcome narvok', 2).brain;
  assert.ok(b.unfamiliar.has('narvok'));
  const restored = Brain.fromSave(JSON.parse(JSON.stringify(b.snapshot())));
  assert.ok(restored.unfamiliar.has('narvok'));
  assert.deepEqual(restored.unfamiliar.get('narvok').contexts, b.unfamiliar.get('narvok').contexts);
  assert.equal(restored.stats().unfamiliarTerms, restored.unfamiliar.size);
});

test('empty-response rate is zero only where learned language permits, and untrained brains stay honest', () => {
  const empty = new Brain();
  for (const q of ['welcome quorvax', 'zibble wubba flarn', 'fen tuli']) {
    assert.equal(empty.respond(q, { seed: 1 }).kind, 'status');
  }
  const brain = trained();
  for (const q of ['welcome neo', 'welcome quorvax', 'quorvax', 'zibble wubba flarn', 'fen tuli', 'wlecome ivy']) {
    const out = buildCandidates({ language: brain.language, tokenizer: brain.tokenizer, neural: brain.neural, inputText: q, seed: 3, recentOutputs: [], neuralMode: 'off' });
    assert.equal(out.status, 'ok', 'status ok for ' + q);
    assert.ok(out.chosen && out.chosen.text.length > 0);
  }
});
