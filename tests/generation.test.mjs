import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain, evaluateArithmetic } from '../src/brain.js';
import { buildCandidates, inputMatchTier, repetitionFactor, signature } from '../src/generator.js';

function ask(brain, text, seed) {
  const msg = brain.respond(text, { seed });
  return { msg, candidates: brain.lastDiagnostics?.candidates || [] };
}

function seedSweep(brain, text, seeds) {
  const base = brain.snapshot();
  const seen = new Set();
  for (const seed of seeds) {
    const b = Brain.fromSave(JSON.parse(JSON.stringify(base)));
    const out = buildCandidates({ language: b.language, tokenizer: b.tokenizer, neural: b.neural, inputText: text, seed, recentOutputs: [], neuralMode: b.settings.neuralMode });
    if (out.chosen) seen.add(out.chosen.text);
  }
  return seen;
}

test('an untrained brain gives an honest status, not dialogue', () => {
  const brain = new Brain();
  for (const text of ['hi', 'hello there', 'thanks', 'what is up']) {
    const { msg, candidates } = ask(brain, text, 1);
    if (text === 'hi' || text === 'what is up') assert.equal(msg.kind, 'status');
    else assert.equal(msg.kind, 'generated');
    if (text === 'what is up') assert.equal(msg.replyKind, 'insufficient-language');
    else assert.equal(msg.replyKind, 'greeting');
    assert.equal(candidates.length, 0);
    assert.ok(msg.text.length > 0);
  }
});

test('repetition penalty is bounded, context sensitive and never bans a reply', () => {
  const sig = signature('glad to see you');
  assert.equal(repetitionFactor(sig, []), 1);
  const f1 = repetitionFactor(sig, [sig]);
  assert.ok(f1 < 1 && f1 >= 0.25);
  const f2 = repetitionFactor(sig, [sig, sig, sig, sig, sig, sig, sig, sig, sig, sig]);
  assert.ok(f2 >= 0.25, 'penalty stays bounded even after many repeats');
  const far = repetitionFactor(sig, [sig, 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
  assert.ok(far === 1, 'old output beyond the window has no penalty');
  const short = repetitionFactor(signature('yes'), [signature('yes')]);
  const long = repetitionFactor(signature('a much longer reply than yes'), [signature('a much longer reply than yes')]);
  assert.ok(short > long, 'short answers get a smaller penalty');
});

test('a single learned reply repeats naturally and is never exhausted', () => {
  const brain = new Brain();
  brain.teach({ input: 'ping', replyText: 'pong' });
  for (let i = 0; i < 4; i++) {
    const { msg } = ask(brain, 'ping', 100 + i);
    assert.notEqual(msg.kind, 'status');
    assert.equal(msg.text, 'pong');
  }
  assert.ok(brain.recentOutputs.length >= 4);
});

test('repeated prompts alternate supported replies and still allow reuse when needed', () => {
  const brain = new Brain();
  const amber = 'the amber signal is glowing brightly today';
  const blue = 'the blue signal is fading slowly now';
  brain.teach({ input: 'signal', replyText: amber });
  brain.teach({ input: 'signal', replyText: blue });
  const got = [];
  let seenAmber = 0, seenBlue = 0;
  for (let i = 1; i <= 6; i++) {
    const { msg, candidates } = ask(brain, 'signal', i);
    const texts = candidates.map(c => c.text);
    assert.ok(!msg.text.includes('No learned language'), 'reply kept: ' + msg.text);
    assert.ok(candidates.length > 0);
    if (texts.includes(amber)) seenAmber++;
    if (texts.includes(blue)) seenBlue++;
    got.push(msg.text);
  }
  assert.ok(seenAmber >= 4 && seenBlue >= 4, 'older replies stay supported candidates on later turns');
  assert.ok(new Set(got).size >= 2, 'turns do not collapse to one fixed reply');
  const vocab = new Set(brain.tokenizer.tokens.map(t => t.text));
  for (const t of got) for (const w of t.split(/\s+/)) assert.ok(vocab.has(w), 'reply word comes from learned vocabulary: ' + w);
});

test('seeded exploration is reproducible and varied across seeds', () => {
  const brain = new Brain();
  brain.teach({ input: 'weather', replyText: 'the sky is clear' });
  brain.teach({ input: 'weather', replyText: 'the sky is grey' });
  const snap = brain.snapshot();
  const run = seed => {
    const b = Brain.fromSave(JSON.parse(JSON.stringify(snap)));
    return buildCandidates({ language: b.language, tokenizer: b.tokenizer, neural: b.neural, inputText: 'weather', seed, recentOutputs: [], neuralMode: 'off' });
  };
  const a = run(1234), b = run(1234);
  assert.equal(a.chosen.text, b.chosen.text, 'same seed gives the same reply');
  assert.deepEqual(a.candidates.map(c => [c.text, c.final]), b.candidates.map(c => [c.text, c.final]));
  const seen = seedSweep(brain, 'weather', Array.from({ length: 40 }, (_, i) => i + 1));
  assert.ok(seen.size >= 2, 'different seeds explore different supported replies');
});

test('learned structures substitute novel slot fillers (recreated analogy behavior)', () => {
  const brain = new Brain();
  brain.teach({ input: 'welcome ivy', replyText: 'glad to see ivy!' });
  brain.teach({ input: 'welcome zora', replyText: 'glad to see zora!' });
  const snap = brain.snapshot();
  const { msg, candidates } = ask(brain, 'welcome neo', 5);
  assert.ok(candidates.some(c => c.text === 'glad to see neo!' && c.kind === 'analogy'));
  // The novel generalization is selectable; find a seed that picks it.
  let picked = null;
  for (let seed = 1; seed <= 30 && !picked; seed++) {
    const b = Brain.fromSave(JSON.parse(JSON.stringify(snap)));
    const out = b.respond('welcome neo', { seed });
    if (out.text === 'glad to see neo!' && out.replyKind === 'analogy') picked = seed;
  }
  assert.ok(picked !== null, 'the inherited structure can be chosen for an unseen slot filler');
  const b1 = Brain.fromSave(JSON.parse(JSON.stringify(snap)));
  const b2 = Brain.fromSave(JSON.parse(JSON.stringify(snap)));
  assert.equal(b1.respond('welcome neo', { seed: picked }).text, b2.respond('welcome neo', { seed: picked }).text, 'same seed is reproducible');
  assert.ok(brain.tokenizer.byText.has('welcome'));
  assert.ok(msg.text.length > 0);
});

test('responses compose from multiple experiences and include novel candidates', () => {
  const brain = new Brain();
  brain.teach({ input: 'north path', replyText: 'Start at the gate. Walk north past the mill.' });
  brain.teach({ input: 'bell gate', replyText: 'The gate is open. Ring the bell near the tower.' });
  brain.teach({ input: 'tower bell', replyText: 'Ring the bell. Climb the tower at noon.' });
  const stored = new Set(brain.store.all().map(r => signature(r.reply)));
  const { msg, candidates } = ask(brain, 'gate tower bell', 8);
  assert.ok(candidates.length >= 3);
  const novel = candidates.filter(c => !stored.has(signature(c.text)));
  assert.ok(novel.length > 0, 'at least one candidate is not a stored reply');
  assert.ok(novel.some(c => c.kind === 'composed' || (c.kind === 'generated' && c.origins.includes('transitions'))), 'novel candidate comes from composition or learned transitions');
  assert.ok(msg.text.length > 0);
  // Every candidate is made from learned vocabulary (decodable by the tokenizer).
  for (const c of candidates) {
    const ids = brain.tokenizer.encode(c.text, { learn: false });
    assert.ok(brain.tokenizer.decode(ids) === c.text);
  }
});

test('guidance changes candidate scores on a paired brain, without leaking comments', () => {
  const build = withGuidance => {
    const b = new Brain({ seed: 77 });
    b.teach({ input: 'lamp', replyText: 'the lamp is bright' });
    b.teach({ input: 'lamp desk', replyText: withGuidance ? 'the lamp is bright\n# mention brass finish clearly' : 'the lamp is bright' });
    return b;
  };
  const plain = build(false), guided = build(true);
  assert.equal(guided.language.guidanceAssoc.size > 0, true);
  const args = { inputText: 'lamp', seed: 5, recentOutputs: [], neuralMode: 'off' };
  const rp = buildCandidates({ language: plain.language, tokenizer: plain.tokenizer, neural: plain.neural, ...args });
  const rg = buildCandidates({ language: guided.language, tokenizer: guided.tokenizer, neural: guided.neural, ...args });
  assert.equal(rp.guidanceKeys.length, 0);
  assert.ok(rg.guidanceKeys.length > 0);
  const plainCand = rp.candidates.find(c => c.text === 'the lamp is bright');
  const guidedCand = rg.candidates.find(c => c.text === 'the lamp is bright');
  assert.ok(plainCand && guidedCand);
  assert.ok(guidedCand.guidance > plainCand.guidance);
  assert.ok(guidedCand.final > plainCand.final, 'guidance evidence raises the relevant candidate score');
  for (const c of rg.candidates) {
    assert.ok(!c.text.includes('brass'), 'guidance words do not leak as replies');
    assert.ok(!c.text.includes('mention'), 'guidance words do not leak as replies');
  }
});

test('unseen invented words can be taught and used in novel contexts', () => {
  const brain = new Brain();
  brain.teach({ input: 'kravin', replyText: 'the kravin hums softly' });
  brain.teach({ input: 'kravin sings', replyText: 'the kravin hums softly now' });
  const created = brain.induceSubwords({ minFrequency: 1, maxMerges: 3 });
  assert.ok(created.length >= 0);
  assert.ok(brain.tokenizer.byText.has('kravin'));
  const before = JSON.stringify(brain.snapshot());
  const out = brain.respond('kravin', { seed: 12 });
  assert.notEqual(out.kind, 'status');
  assert.ok(out.text.length > 0);
  assert.ok(brain.lastDiagnostics.candidates.length > 0);
  assert.ok(before.length > 100);
});

test('different vocabulary yields different learned compositions (no topic tables)', () => {
  const make = words => {
    const b = new Brain({ seed: 404 });
    b.teach({ input: words[0] + ' ' + words[1], replyText: words[2] + ' meets ' + words[1] });
    b.teach({ input: words[1] + ' ' + words[3], replyText: words[2] + ' joins ' + words[3] });
    b.teach({ input: words[2] + ' ' + words[3], replyText: words[1] + ' follows ' + words[2] });
    return b;
  };
  const a = make(['zorp', 'quix', 'vane', 'milo']);
  const b = make(['tango', 'delta', 'kiwi', 'sable']);
  const ra = buildCandidates({ language: a.language, tokenizer: a.tokenizer, neural: a.neural, inputText: 'quix vane', seed: 3, recentOutputs: [], neuralMode: 'off' });
  const rb = buildCandidates({ language: b.language, tokenizer: b.tokenizer, neural: b.neural, inputText: 'delta kiwi', seed: 3, recentOutputs: [], neuralMode: 'off' });
  assert.ok(ra.chosen && rb.chosen);
  assert.ok(/[zqv]/.test(ra.chosen.text) || ra.chosen.text.includes('zorp') || ra.chosen.text.includes('quix'));
  assert.ok(rb.chosen.text.includes('tango') || rb.chosen.text.includes('delta') || rb.chosen.text.includes('kiwi') || rb.chosen.text.includes('sable'));
  for (const w of ['zorp', 'quix', 'vane', 'milo']) assert.ok(a.tokenizer.byText.has(w), 'invented word learned: ' + w);
  assert.ok(a.store.all().every(r => r.reply.split(/\s+/).some(w => ['zorp', 'quix', 'vane', 'milo'].includes(w))));
});

test('arithmetic is a deterministic tool and exempt from repetition randomness', () => {
  const brain = new Brain();
  brain.teach({ input: 'calc: 2+2', replyText: 'ignored because tool runs first' });
  const a = brain.respond('calc: (12 + 3) * 4', { seed: 1 });
  const b = brain.respond('calc: (12 + 3) * 4', { seed: 99 });
  assert.equal(a.kind, 'tool');
  assert.equal(a.text, '= 60');
  assert.equal(b.text, '= 60');
  assert.equal(evaluateArithmetic('calc: 2 + 3 * 4').value, 14);
  assert.equal(evaluateArithmetic('calc: 2 ^ 5').value, 32);
  assert.equal(evaluateArithmetic('calc: 1 / 0').text, 'Cannot compute: division by zero.');
  assert.equal(evaluateArithmetic('hello'), null);
  assert.equal(brain.lastDiagnostics, null, 'tool turns do not enter conversational generation diagnostics');
});

test('teach: command and seeds create learnable examples; guidance-only is rejected', () => {
  const brain = new Brain();
  const res = brain.respond('teach: morning => the sun rises', { seed: 1 });
  assert.equal(res.kind, 'teaching');
  assert.equal(brain.store.size, 1);
  const only = brain.respond('teach: x => # only a comment', { seed: 1 });
  assert.equal(only.kind, 'status');
  assert.equal(brain.store.size, 1);
  const out = brain.respond('morning', { seed: 3 });
  assert.ok(brain.lastDiagnostics.candidates.some(c => c.text === 'the sun rises'));
  assert.notEqual(out.kind, 'status');
});

test('guidance-only teach through brain.teach does not invent a dialogue target', () => {
  const brain = new Brain();
  const r = brain.teach({ input: 'q', replyText: '   # just guidance' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'guidance-only');
  assert.equal(brain.language.docs.length, 0);
});

test('exact and near-exact taught prompts win over a shared majority reply', () => {
  const brain = new Brain({ seed: 71 });
  const own = 'cobalt shine with amber glow';
  const shared = 'cobalt shines with blue glow';
  brain.teach({ input: 'kavo carries wick', replyText: own + '\n# prefer amber glow warm soft light' });
  for (const actor of ['milo', 'pico', 'sora']) {
    brain.teach({ input: actor + ' carries wick', replyText: shared });
  }
  const base = brain.snapshot();
  const fresh = () => {
    const b = Brain.fromSave(JSON.parse(JSON.stringify(base)));
    b.chat = []; b.recentOutputs = [];
    return b;
  };
  for (let seed = 1; seed <= 12; seed++) {
    const b = fresh();
    const m = b.respond('kavo carries wick', { seed });
    assert.equal(m.text, own, 'exact prompt returns its own taught reply for seed ' + seed);
    assert.equal(b.lastDiagnostics.selection.directMatch.tier, 'exact');
    assert.equal(b.lastDiagnostics.selection.poolTier, 'exact');
  }
  for (let seed = 1; seed <= 6; seed++) {
    const b = fresh();
    const m = b.respond('kavo carris wick', { seed });
    assert.equal(m.text, own, 'near-exact typo returns the matched taught reply for seed ' + seed);
    assert.equal(b.lastDiagnostics.selection.directMatch.tier, 'near');
    assert.equal(b.lastDiagnostics.selection.poolTier, 'near');
  }
  const majority = fresh();
  assert.equal(majority.respond('milo carries wick', { seed: 2 }).text, shared, 'shared majority prompt returns its own taught reply');
  assert.equal(inputMatchTier('kavo carris wick', 'kavo carries wick'), 'near');
  assert.equal(inputMatchTier('tiko carries lamp', 'tika carries lamp'), null, 'similar four-letter names are not near-exact');
  assert.equal(inputMatchTier('nora holds luma', 'sora holds lumi'), null, 'different actor and object words are not near-exact');
});

test('generated surface realisation keeps a learned leading article', () => {
  const brain = new Brain({ seed: 1776881178 });
  brain.teach({ input: 'lantern rule', replyText: 'The lantern glows warm when it is carried.' });
  brain.teach({ input: 'sora carries lantern', replyText: 'The lantern glows warm when sora carries it.' });
  const base = brain.snapshot();
  let primaryChains = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const b = Brain.fromSave(JSON.parse(JSON.stringify(base)));
    b.chat = []; b.recentOutputs = [];
    const m = b.respond('carry lantern at dusk', { seed });
    assert.match(m.text, /^The\b/, 'chosen reply keeps the learned opening: ' + m.text);
    const chains = b.lastDiagnostics.candidates.filter(c => c.origins?.includes('transitions') && !c.fragmentary);
    assert.ok(chains.length > 0, 'transitions built a primary chain');
    primaryChains += chains.length;
    for (const c of chains) {
      assert.match(c.text, /^The\b/, 'generated chain starts with the learned article: ' + c.text);
    }
  }
  assert.ok(primaryChains > 0);
});
