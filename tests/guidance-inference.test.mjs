// Guidance must change actual inference (Spec 01 item 4).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { buildCandidates } from '../src/generator.js';

function pairBrain(withGuidance) {
  const b = new Brain({ seed: 303 });
  const rows = [
    ['lantern north', 'the lantern is bright', '# prefer the word bright'],
    ['lantern south', 'the lantern is dim', ''],
    ['candle north', 'the candle is bright', '# prefer the word bright'],
    ['candle south', 'the candle is dim', '']
  ];
  for (const [input, reply, guide] of rows) {
    b.teach({ input, replyText: withGuidance && guide ? reply + '\n' + guide : reply });
  }
  return b;
}

function run(brain, input, seed, opts = {}) {
  const snap = JSON.parse(JSON.stringify(brain.snapshot()));
  const b = Brain.fromSave(snap);
  b.chat = [];
  b.recentOutputs = [];
  if (opts.mode) b.setNeuralMode(opts.mode);
  const msg = b.respond(input, { seed });
  return { msg, brain: b, diag: b.lastDiagnostics };
}

test('paired brains that differ only in guidance change candidate scores and choices on novel inputs', () => {
  const plain = pairBrain(false), guided = pairBrain(true);
  const target = 'the torch is bright';
  let compared = 0, deltaSum = 0, choicesDiffer = 0, total = 0;
  for (const input of ['torch north', 'ember north']) {
    for (let seed = 1; seed <= 8; seed++) {
      const p = run(plain, input, seed, { mode: 'off' });
      const g = run(guided, input, seed, { mode: 'off' });
      total++;
      const pc = p.diag.candidates.find(c => c.text === target);
      const gc = g.diag.candidates.find(c => c.text === target);
      if (pc && gc) { compared++; deltaSum += gc.final - pc.final; }
      if (p.msg.text !== g.msg.text) choicesDiffer++;
      for (const c of [...p.diag.candidates, ...g.diag.candidates]) {
        assert.ok(!c.text.includes('#') && !/prefer the word/.test(c.text), 'no raw comment leaks into candidates');
      }
    }
  }
  assert.ok(compared > 0);
  assert.ok(deltaSum / compared > 0.1, 'guidance raises the informed candidate score: ' + (deltaSum / compared));
  assert.ok(choicesDiffer > 0, 'guidance changes selected replies on some seeds');
  assert.equal(plain.language.guidanceProfile(plain.language.docs.map(d => ({ doc: d, score: 1 })), ['torch', 'north']).keys.length, 0);
  const gp = run(guided, 'torch north', 1, { mode: 'off' }).diag.guidance;
  assert.ok(gp && gp.keys.length > 0, 'diagnostics report the active guidance keys');
  assert.ok(gp.sources.length > 0 && gp.targetLength !== null, 'diagnostics report sources and learned targets');
});

test('guidance length preference changes inference without any shared content words', () => {
  const make = withGuidance => {
    const b = new Brain({ seed: 88 });
    b.teach({ input: 'stone alpha', replyText: 'small alpha' + (withGuidance ? '\n# keep replies very short' : '') });
    b.teach({ input: 'stone beta', replyText: 'small beta' + (withGuidance ? '\n# keep replies very short' : '') });
    b.teach({ input: 'stone gamma', replyText: 'gamma glows near the old stone wall' });
    b.teach({ input: 'stone delta', replyText: 'delta glows near the old stone wall' });
    return b;
  };
  const plain = make(false), guided = make(true);
  const short = 'small zeta';
  const long = 'zeta glows near the old stone wall';
  const p = run(plain, 'stone zeta', 3, { mode: 'off' });
  const g = run(guided, 'stone zeta', 3, { mode: 'off' });
  const ps = p.diag.candidates.find(c => c.text === short), pl = p.diag.candidates.find(c => c.text === long);
  const gs = g.diag.candidates.find(c => c.text === short), gl = g.diag.candidates.find(c => c.text === long);
  assert.ok(ps && pl && gs && gl, 'both short and long candidates are built for the novel input');
  // Guidance words ("keep", "replies", "very", "short") never occur in either
  // reply. Their evidence comes from learned associations and outcome shape.
  for (const g of ['keep', 'replies', 'very', 'short']) {
    const id = guided.tokenizer.byText.get(g).id;
    assert.ok(!brainReplyIds(guided, 'stone zeta').includes(id), 'guidance word is not reply vocabulary: ' + g);
  }
  assert.ok(gs.guidance > ps.guidance + 0.05, 'short candidate gains guidance evidence: ' + gs.guidance + ' vs ' + ps.guidance);
  assert.ok((gs.final - gl.final) > (ps.final - pl.final) + 0.05, 'guidance shifts the short candidate ahead on a novel input');
  const profile = run(guided, 'stone zeta', 3, { mode: 'off' }).diag.guidance;
  assert.ok(profile.targetLength <= 2.5, 'learned length target is short: ' + profile.targetLength);
  assert.ok(gl.guidance < gs.guidance, 'the long candidate does not get the short-reply bonus');
  // The feature component alone prefers the short candidate.
  const language = guided.language;
  const fullProfile = language.guidanceProfile(
    language.docs.map(d => ({ doc: d, score: 1 })), language.keyList('stone zeta'));
  const fShort = language._guidanceFeatureScore(language.keyList(short), fullProfile);
  const fLong = language._guidanceFeatureScore(language.keyList(long), fullProfile);
  assert.ok(fShort > fLong + 0.1, 'learned length feature prefers the short shape: ' + fShort + ' vs ' + fLong);
});

function brainReplyIds(brain, input) {
  // Reply tokens that occur in this brain's stored replies for the given input.
  const doc = brain.language.docs.find(d => d.inputKeys.join(' ').includes('stone'));
  return doc ? doc.replyIds : [];
}

test('repeated guidance across diverse examples increases its reliability and generalization', () => {
  const one = new Brain({ seed: 5 });
  one.teach({ input: 'lamp a', replyText: 'amber lamp glows\n# use amber tone' });
  one.teach({ input: 'lamp b', replyText: 'amber lamp shines' });
  one.teach({ input: 'lamp c', replyText: 'amber lamp rests' });
  const many = new Brain({ seed: 5 });
  many.teach({ input: 'lamp a', replyText: 'amber lamp glows\n# use amber tone' });
  many.teach({ input: 'chair a', replyText: 'amber chair glows\n# use amber tone' });
  many.teach({ input: 'table a', replyText: 'amber table glows\n# use amber tone' });
  const oneProfile = one.language.guidanceProfile(
    one.language.docs.map(d => ({ doc: d, score: 1 })), one.language.keyList('lamp'));
  const manyProfile = many.language.guidanceProfile(
    many.language.docs.map(d => ({ doc: d, score: 1 })), many.language.keyList('lamp'));
  const keyOne = oneProfile.keys.find(k => k.key === 'amber');
  const keyMany = manyProfile.keys.find(k => k.key === 'amber');
  assert.ok(keyOne && keyMany);
  assert.ok(keyMany.docs > keyOne.docs, 'distinct examples count separately');
  assert.ok(keyMany.reliability > keyOne.reliability, 'repeated guidance across diverse inputs is more reliable');
  assert.ok(keyMany.idf <= keyOne.idf + 1e-9, 'frequent guidance is weighted less like a rare specific hint');
});

test('conflicting guidance keeps both outcomes and reports uncertainty', () => {
  const brain = new Brain({ seed: 12 });
  brain.teach({ input: 'gate signal', replyText: 'run fast now!\n# set the tone strong' });
  brain.teach({ input: 'gate signal', replyText: 'slow quiet gentle pause rest?\n# set the tone strong' });
  brain.teach({ input: 'gate lantern', replyText: 'run fast now!\n# set the tone strong' });
  const snap = JSON.parse(JSON.stringify(brain.snapshot()));
  const out = run(brain, 'gate lantern', 4, { mode: 'off' });
  const profile = out.diag.guidance;
  assert.ok(profile, 'guidance profile is reported');
  assert.ok(profile.conflict.length > 0, 'conflict detected from opposed outcomes');
  assert.ok(profile.uncertainty > 0.1, 'uncertainty reflects disagreement: ' + profile.uncertainty);
  assert.equal(profile.keys.find(k => k.key === 'strong').conflicted, true);
  assert.equal(brain.store.all().length, 3, 'contradictory observations are preserved');
  assert.ok(out.msg.text.length > 0);
  void snap;
  // Confidence lowers guidance influence but does not erase it.
  assert.ok(profile.strength < 1);
});

test('guidance scope follows input relevance: unrelated inputs do not inherit another topic’s guidance', () => {
  const brain = new Brain({ seed: 14 });
  brain.teach({ input: 'harbor alpha', replyText: 'red beacon spins\n# tone steady' });
  brain.teach({ input: 'harbor beta', replyText: 'red beacon turns\n# tone steady' });
  brain.teach({ input: 'meadow gamma', replyText: 'soft grass sways' });
  brain.teach({ input: 'meadow delta', replyText: 'green hills rest' });
  const harbor = run(brain, 'harbor quorvax', 2, { mode: 'off' });
  const meadow = run(brain, 'meadow quorvax', 2, { mode: 'off' });
  assert.ok(harbor.diag.guidance.keys.length > 0, 'harbor-like input activates its guidance');
  assert.ok(meadow.diag.guidance.keys.length === 0, 'unrelated input has no active guidance, got: ' + meadow.diag.guidance.keys.map(k => k.key));
});

test('guidance-only submission and raw comment leakage stay separated through generation', () => {
  const brain = new Brain({ seed: 20 });
  const only = brain.teach({ input: 'note', replyText: '  # this is only a comment' });
  assert.equal(only.ok, false);
  assert.equal(only.reason, 'guidance-only');
  brain.teach({ input: 'tower bell', replyText: 'ring the bell twice\n# never show this secret marker' });
  for (let seed = 1; seed <= 15; seed++) {
    const { diag, msg } = run(brain, 'tower bell', seed, { mode: 'off' });
    assert.notEqual(msg.kind, 'status');
    assert.ok(!msg.text.includes('#') && !msg.text.includes('secret') && !msg.text.includes('marker'));
    for (const c of diag.candidates) assert.ok(!c.text.includes('secret') && !c.text.includes('marker'));
  }
});
