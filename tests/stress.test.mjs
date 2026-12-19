// Phase 3 stress regressions. Fixture text lives here and in scripts/stress.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { signature } from '../src/generator.js';
import { runLearningCurve, runBreakAttempts } from '../scripts/stress.mjs';

const clone = x => JSON.parse(JSON.stringify(x));

test('learning curve improves on held-out prompts as taught examples grow', () => {
  const { curve } = runLearningCurve();
  assert.equal(curve.length, 5);
  const rates = curve.map(r => r.expectedChosenRate);
  for (let i = 1; i < rates.length; i++) {
    assert.ok(rates[i] >= rates[i - 1] - 0.02, `curve dropped at ${curve[i].taught}: ${rates.join(' -> ')}`);
  }
  assert.ok(rates[0] <= 0.7, `starting accuracy too high: ${rates[0]}`);
  assert.ok(rates.at(-1) >= 0.9, `final accuracy too low: ${rates.at(-1)}`);
  // Features 01-06 lift the low-data start to ~0.70, so the old +0.35 absolute
  // spread is arithmetically unreachable (maximum is +0.30). Require at least
  // +0.25 (final >= 0.95 at this start) and at least halve the remaining error.
  assert.ok(rates.at(-1) >= rates[0] + 0.25, `curve did not improve enough: ${rates.join(' -> ')}`);
  assert.ok(1 - rates.at(-1) <= 0.5 * (1 - rates[0]), `curve left too much error: ${rates.join(' -> ')}`);
  const last = curve.at(-1);
  assert.equal(last.expectedCandidateRate, 1);
  assert.equal(last.expectedTopRankRate, 1);
  assert.ok(last.groupAChosenRate >= 0.9 && last.groupBChosenRate >= 0.9, `${last.groupAChosenRate}/${last.groupBChosenRate}`);
});

test('all break-attempt scenarios stay usable and safe', () => {
  const breaks = runBreakAttempts();
  assert.equal(breaks.failed, 0, JSON.stringify(breaks.failures.slice(0, 3)));
  assert.equal(breaks.passed, breaks.scenarios);
});

test('empty and whitespace-only teaching inputs are rejected with a reason', () => {
  const b = new Brain({ seed: 1 });
  const empty = b.teach({ input: '', replyText: 'orphan reply' });
  assert.equal(empty.ok, false);
  assert.equal(empty.reason, 'empty-input');
  const blank = b.teach({ input: '   \t\n', replyText: 'orphan reply' });
  assert.equal(blank.ok, false);
  assert.equal(blank.reason, 'empty-input');
  assert.equal(b.store.all().length, 0);
});

test('emoji-only replies survive signature, construction and selection', () => {
  assert.equal(signature('🙂🚀✨'), '🙂🚀✨');
  assert.equal(signature('!!!'), '');
  const b = new Brain({ seed: 2 });
  b.teach({ input: '🙂🚀✨', replyText: '🌙🪐🌟' });
  b.teach({ input: 'こんにちは世界', replyText: '你好，世界！' });
  const msg = b.respond('🙂🚀✨', { seed: 3 });
  assert.ok(msg && msg.kind !== 'status', JSON.stringify(msg));
  const texts = (b.lastDiagnostics.candidates || []).map(c => c.text);
  assert.ok(texts.includes('🌙🪐🌟'), JSON.stringify(texts.slice(0, 5)));
  assert.ok(msg.text.length > 0);
});

test('conflicting guidance is flagged after the consistency threshold fix', () => {
  const b = new Brain({ seed: 43 });
  b.teach({ input: 'lamp west', replyText: 'the lamp glows\n# keep it short' });
  b.teach({ input: 'lamp east', replyText: 'the lamp is off and the long corridor stays completely dark tonight\n# keep it short' });
  const msg = b.respond('lamp west', { seed: 2 });
  assert.ok(msg && msg.kind !== 'status');
  const g = b.lastDiagnostics.guidance;
  assert.ok(g && g.keys.some(k => k.conflicted), JSON.stringify(g && g.keys));
  assert.ok(g.uncertainty > 0);
});

test('multi-concept prompt selects a novel composed reply', () => {
  const TRAIN = [
    ['welcome ivy', 'glad to see ivy!'], ['welcome zora', 'glad to see zora!'],
    ['fen qal', 'the fen holds qal'], ['fen mor', 'the fen holds mor'],
    ['dax sees luma', 'luma greets dax warmly'], ['dax sees brik', 'brik greets dax warmly'],
    ['tova brings kip', 'kip arrives with tova'], ['tova brings nesh', 'nesh arrives with tova'],
    ['lori at dusk', 'lori rests at dusk.'], ['lori at dawn', 'lori rests at dawn.']
  ];
  const b = new Brain({ seed: 2025 });
  for (const [input, reply] of TRAIN) b.teach({ input, replyText: reply });
  const stored = new Set(TRAIN.map(([, r]) => signature(r)));
  const fresh = Brain.fromSave(clone(b.snapshot()));
  fresh.chat = [];
  fresh.recentOutputs = [];
  const msg = fresh.respond('tova sees luma at dusk', { seed: 7 });
  assert.ok(msg && msg.kind !== 'status');
  assert.equal(stored.has(signature(msg.text)), false, msg.text);
  const novel = (fresh.lastDiagnostics.candidates || []).filter(c => !stored.has(signature(c.text)));
  assert.ok(novel.length > 0);
});

test('unfamiliar expected answers are chosen at useful rates', () => {
  const TRAIN = [
    ['welcome ivy', 'glad to see ivy!'], ['welcome zora', 'glad to see zora!'],
    ['fen qal', 'the fen holds qal'], ['fen mor', 'the fen holds mor'],
    ['dax sees luma', 'luma greets dax warmly'], ['dax sees brik', 'brik greets dax warmly'],
    ['tova brings kip', 'kip arrives with tova'], ['tova brings nesh', 'nesh arrives with tova'],
    ['lori at dusk', 'lori rests at dusk.'], ['lori at dawn', 'lori rests at dawn.']
  ];
  const b = new Brain({ seed: 2025 });
  // Isolate legacy unfamiliar-hit rates from adaptive exploration's budget
  // and features 37-39 scheduling/metacognition/prediction changes.
  b.setFeature('adaptiveExploration', false);
  b.setFeature('selfSupervisedLearning', false);
  b.setFeature('metacognitiveFailureDetection', false);
  b.setFeature('resourceAwareScheduling', false);
  for (const [input, reply] of TRAIN) b.teach({ input, replyText: reply });
  const hitRate = (input, expected) => {
    let hit = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const fresh = Brain.fromSave(clone(b.snapshot()));
      fresh.chat = [];
      fresh.recentOutputs = [];
      const msg = fresh.respond(input, { seed });
      if (msg && msg.text === expected) hit++;
    }
    return hit;
  };
  assert.equal(hitRate('fen quorvax', 'the fen holds quorvax'), 6);
  assert.ok(hitRate('welcome quorvax', 'glad to see quorvax!') >= 2);
  assert.ok(hitRate('wlecome ivy', 'glad to see ivy!') >= 4);
});

test('guidance pair keeps its score lift and paired choice change', () => {
  const build = withGuidance => {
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
  };
  const plain = build(false), guided = build(true);
  let changed = 0, deltaSum = 0, compared = 0, leaks = 0;
  for (const [input, prefer] of [['torch north', 'the torch is bright'], ['ember north', 'the ember is bright']]) {
    for (let seed = 1; seed <= 10; seed++) {
      const p = Brain.fromSave(clone(plain.snapshot()));
      const g = Brain.fromSave(clone(guided.snapshot()));
      for (const x of [p, g]) { x.chat = []; x.recentOutputs = []; x.setNeuralMode('off'); }
      const pm = p.respond(input, { seed });
      const gm = g.respond(input, { seed });
      if (pm.text !== gm.text) changed++;
      if (/#|prefer the word/.test(gm.text)) leaks++;
      if (/prefer the word/.test(gm.text) && gm.text !== prefer) leaks++;
      const pc = (p.lastDiagnostics.candidates || []).find(c => c.text === prefer);
      const gc = (g.lastDiagnostics.candidates || []).find(c => c.text === prefer);
      if (pc && gc) { deltaSum += gc.final - pc.final; compared++; }
    }
  }
  assert.equal(compared, 20);
  assert.ok(deltaSum / compared >= 1.5, `delta ${deltaSum / compared}`);
  assert.ok(changed >= 2, `paired choice change ${changed}/20`);
  assert.equal(leaks, 0);
});
