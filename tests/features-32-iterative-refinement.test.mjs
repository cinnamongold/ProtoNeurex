import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { assessRefinementCandidate, refineCandidatePool } from '../src/generator.js';
import { buildDiagnosticsReport } from '../src/ui-helpers.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';
// Same content words in a non-exact order: exact/near-exact taught inputs now
// take priority over majority guidance, so reordering isolates refinement.
const PROBE_QUERY = 'tova wick carries';

// Invented symbols. Four actors support cobalt shine (constraint-compatible).
// One example offers amber glow bright with a guidance comment that prefers
// it. The provisional scalar top violates the learned constraint and is
// caught by iterative refinement before final selection.
function fixture() {
  const b = new Brain({ seed: 31 });
  // Isolate refinement from feature 38 self-supervised key prediction.
  b.setFeature('selfSupervisedLearning', false);
  for (const actor of ['kavo', 'milo', 'sora', 'pico']) {
    b.teach({ input: actor + ' carries wick', replyText: 'cobalt shine', now: T0 });
  }
  b.teach({
    input: 'tova carries wick',
    replyText: 'amber glow bright\n# prefer amber glow bright',
    now: T0
  });
  return b;
}

test('iterative refinement flags provisional inconsistencies with bounded trace and provenance', () => {
  const b = fixture();
  const m = b.respond(PROBE_QUERY, { seed: 1, now: T0 });
  assert.equal(m.text, 'cobalt shine');
  const ref = b.lastDiagnostics.selection.refinement;
  assert.equal(ref.mode, 'iterative');
  assert.equal(ref.active, true);
  assert.equal(ref.rounds, 2);
  assert.equal(ref.maxRounds, 3);
  assert.equal(ref.stopReason, 'refined-output-consistent');
  assert.equal(ref.changed, true);
  assert.equal(ref.penalizedCount, 1);
  assert.equal(ref.provisional, 'amber glow bright');
  assert.equal(ref.refinedTop, 'cobalt shine');
  assert.deepEqual(ref.bounds, { maxRounds: 3, penaltyPerIssue: 0.18, minFactor: 0.45 });
  assert.equal(ref.trace.length, 1);
  assert.equal(ref.trace[0].round, 1);
  assert.equal(ref.trace[0].candidate, 'amber glow bright');
  assert.deepEqual(ref.trace[0].issues, ['constraint-violation']);
  assert.equal(ref.trace[0].unsupportedCount, 0);
  assert.equal(ref.trace[0].factor, 0.82);
  assert.ok(ref.trace[0].before > ref.trace[0].after);
  const bad = b.lastDiagnostics.candidates.find(c => c.text === 'amber glow bright');
  const good = b.lastDiagnostics.candidates.find(c => c.text === 'cobalt shine');
  assert.equal(bad.refinementFactor, 0.82);
  assert.deepEqual(bad.refinementIssues, ['constraint-violation']);
  assert.equal(good.refinementFactor, 1);
  assert.deepEqual(good.refinementIssues, []);
  assert.ok(good.final > bad.final);
  assert.equal(bad.constraintFactor < 1, true, 'constraint evidence itself is preserved');
  assert.equal(good.constraintFactor > 1, true);
  assert.deepEqual(m.refinement, {
    rounds: 2, changed: true, stopReason: 'refined-output-consistent', penalizedCount: 1
  });
  // Competition stayed neutral on the wide margin, isolating refinement.
  assert.equal(b.lastDiagnostics.selection.competition.applied, false);
  assert.equal(b.lastDiagnostics.selection.competition.reason, 'top-margin-too-wide');
  // Guidance comment text never becomes dialogue.
  for (const word of ['prefer']) assert.equal(m.text.includes(word), false);
});

test('real path improves held-out selection under misleading guidance; feature-off keeps provisional top', () => {
  const on = fixture();
  const off = fixture();
  off.setFeature('iterativeRefinement', false);
  const onCounts = {}, offCounts = {};
  for (let seed = 1; seed <= 8; seed++) {
    const a = Brain.fromSave(clone(on.snapshot())); a.chat = []; a.recentOutputs = [];
    const c = Brain.fromSave(clone(off.snapshot())); c.chat = []; c.recentOutputs = [];
    a.respond(PROBE_QUERY, { seed, now: T0 });
    c.respond(PROBE_QUERY, { seed, now: T0 });
    const ta = a.lastDiagnostics.selection.chosenText;
    const tc = c.lastDiagnostics.selection.chosenText;
    onCounts[ta] = (onCounts[ta] || 0) + 1;
    offCounts[tc] = (offCounts[tc] || 0) + 1;
  }
  assert.equal(onCounts['cobalt shine'], 8);
  assert.equal(offCounts['amber glow bright'], 8);
  assert.equal(offCounts['cobalt shine'] || 0, 0);
  const b = Brain.fromSave(clone(off.snapshot())); b.chat = []; b.recentOutputs = [];
  b.respond(PROBE_QUERY, { seed: 3, now: T0 });
  assert.equal(b.lastDiagnostics.selection.refinement.mode, 'off');
  assert.equal(b.lastDiagnostics.selection.refinement.reason, 'feature-off');
  assert.ok(b.lastDiagnostics.candidates.every(c => c.refinementFactor === 1 && c.refinementIssues.length === 0));
  assert.equal(b.lastDiagnostics.selection.chosenText, 'amber glow bright');
});

test('refinement assessment separates structural, unsupported-claim and context issues', () => {
  const support = new Set(['red', 'light', 'shines', 'warm']);
  const clean = { text: 'red light shines warm', context: 0.4, constraint: { compatible: true, conflict: false }, correction: 0, beliefFactor: 1, temporalFactor: 1, subgoals: null };
  assert.deepEqual(assessRefinementCandidate(clean, { supportKeys: support, replyContentKeys: ['red', 'light', 'shines', 'warm'], prevKeys: ['dawn'], bestContext: 0.4 }).issues, []);
  const unsupported = assessRefinementCandidate(
    { ...clean, text: 'red light shines purple' },
    { supportKeys: support, replyContentKeys: ['red', 'light', 'shines', 'purple'], prevKeys: ['dawn'], bestContext: 0.4 }
  );
  assert.deepEqual(unsupported.issues, ['unsupported-claims']);
  assert.deepEqual(unsupported.unsupportedKeys, ['purple']);
  const missingContext = assessRefinementCandidate({ ...clean, context: 0 }, { supportKeys: support, replyContentKeys: ['red', 'light', 'shines', 'warm'], prevKeys: ['dawn'], bestContext: 0.5 });
  assert.deepEqual(missingContext.issues, ['context-mismatch']);
  assert.deepEqual(assessRefinementCandidate({ ...clean, context: 0 }, { supportKeys: support, replyContentKeys: ['red', 'light', 'shines', 'warm'], prevKeys: [], bestContext: 0 }).issues, []);
  const multiple = assessRefinementCandidate({
    text: 'x', context: 0,
    constraint: { compatible: false, conflict: false },
    correction: -0.2, correctionEvidence: { mistakes: [{ id: 'cr_1' }] },
    beliefFactor: 0.35, belief: { status: 'superseded' },
    temporalFactor: 0.25,
    subgoals: { active: true, matched: true, coverage: 0.5, matchedSubgoals: 1, subgoalCount: 2 },
    entityContinuity: { matched: false }
  }, { supportKeys: support, replyContentKeys: ['x'], prevKeys: ['dawn'], bestContext: 0.5, entityResolved: true });
  assert.deepEqual(multiple.issues, [
    'constraint-violation', 'correction-mistake', 'stale-belief', 'stale-temporal',
    'incomplete-subgoals', 'context-mismatch', 'entity-mismatch', 'unsupported-claims'
  ]);
  // Conflicting learned constraints are ambiguous evidence, not candidate errors.
  const conflicted = assessRefinementCandidate({ ...clean, constraint: { compatible: null, conflict: true } }, { supportKeys: support, replyContentKeys: ['red'], prevKeys: [], bestContext: 0 });
  assert.deepEqual(conflicted.issues, []);
  // Unresolved contradiction state alone is not treated as structural inconsistency.
  const contested = assessRefinementCandidate({ ...clean, contradiction: { status: 'unresolved' } }, { supportKeys: support, replyContentKeys: ['red'], prevKeys: [], bestContext: 0 });
  assert.deepEqual(contested.issues, []);
});

test('negative controls: consistent outputs stop early, empty/off states stay neutral', () => {
  const b = new Brain({ seed: 32 });
  b.teach({ input: 'zumi waits', replyText: 'zumi glows', now: T0 });
  b.respond('zumi waits', { seed: 1, now: T0 });
  const ref = b.lastDiagnostics.selection.refinement;
  assert.equal(ref.active, true);
  assert.equal(ref.rounds, 1);
  assert.equal(ref.stopReason, 'consistent-provisional-output');
  assert.equal(ref.changed, false);
  assert.equal(ref.penalizedCount, 0);
  assert.deepEqual(ref.trace, []);
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('iterativeRefinement', false);
  off.chat = []; off.recentOutputs = [];
  off.respond('zumi waits', { seed: 1, now: T0 });
  assert.equal(off.lastDiagnostics.selection.refinement.mode, 'off');
  assert.equal(off.lastDiagnostics.selection.refinement.changed, false);
  // Direct helper controls with a minimal pure language surface.
  const fake = {
    features: { iterativeRefinement: true }, docs: [],
    contentKeys: a => a.slice(), keyList: s => String(s).split(/\s+/).filter(Boolean)
  };
  const empty = refineCandidatePool([], { language: fake, options: { refinementMaxRounds: 3, refinementPenalty: 0.18, refinementMinFactor: 0.45 } });
  assert.equal(empty.stopReason, 'no-supported-candidates');
  assert.equal(empty.changed, false);
  const c1 = { text: 'a', final: 2, context: 0, constraint: null, correction: 0, beliefFactor: 1, temporalFactor: 1 };
  const good = refineCandidatePool([c1], { language: fake, inputKeys: ['a'], options: { refinementMaxRounds: 3, refinementPenalty: 0.18, refinementMinFactor: 0.45 } });
  assert.equal(good.rounds, 1);
  assert.equal(good.changed, false);
  assert.equal(c1.final, 2);
  const offHelp = refineCandidatePool([{ ...c1 }], { language: { ...fake, features: { iterativeRefinement: false } } });
  assert.equal(offHelp.mode, 'off');
  assert.equal(offHelp.factor, undefined);
});

test('iterative loop is bounded by maxRounds and floor factor on repeated issues', () => {
  const fake = {
    features: { iterativeRefinement: true }, docs: [],
    contentKeys: a => a.slice(), keyList: s => String(s).split(/\s+/).filter(Boolean)
  };
  const badTop = {
    text: 'bad top', final: 100, context: 0, constraint: null, temporalFactor: 0.25,
    correction: -0.2, correctionEvidence: { mistakes: [{}] }
  };
  const good = { text: 'good rival', final: 1, context: 0, constraint: null, correction: 0, beliefFactor: 1, temporalFactor: 1 };
  const res = refineCandidatePool([badTop, good], {
    language: fake, inputKeys: ['bad', 'top', 'good', 'rival'], options: { refinementMaxRounds: 3, refinementPenalty: 0.18, refinementMinFactor: 0.45 }
  });
  assert.ok(res.rounds <= 3);
  assert.equal(res.penalizedCount, 1);
  assert.equal(res.trace.length, 1);
  assert.deepEqual(res.trace[0].issues, ['correction-mistake', 'stale-temporal']);
  assert.equal(res.trace[0].factor, 0.64);
  assert.ok(res.trace[0].factor >= 0.45);
  assert.equal(badTop.refinementFactor, 0.64);
  assert.equal(res.stopReason, 'best-available-with-issues');
  assert.equal(res.changed, true);
  assert.ok(res.refinedTop === 'bad top');
  const maxed = refineCandidatePool([{ ...badTop, final: 100 }], {
    language: fake, inputKeys: ['bad', 'top'], options: { refinementMaxRounds: 3, refinementPenalty: 0.18, refinementMinFactor: 0.45 }
  });
  assert.ok(maxed.rounds <= 3);
  assert.ok(maxed.bounds.minFactor === 0.45);
});

test('refinement diagnostics survive snapshot round trip and keep feature flags', () => {
  const b = fixture();
  const snap = clone(b.snapshot());
  const a = Brain.fromSave(clone(snap));
  const c = Brain.fromSave(clone(snap));
  c.setFeature('iterativeRefinement', false);
  a.chat = []; a.recentOutputs = []; c.chat = []; c.recentOutputs = [];
  a.respond(PROBE_QUERY, { seed: 3, now: T0 });
  c.respond(PROBE_QUERY, { seed: 3, now: T0 });
  assert.equal(a.lastDiagnostics.selection.chosenText, 'cobalt shine');
  assert.equal(c.lastDiagnostics.selection.chosenText, 'amber glow bright');
  assert.equal(a.stats().features.iterativeRefinement, true);
  assert.equal(c.stats().features.iterativeRefinement, false);
  const restored = Brain.fromSave(clone(a.snapshot()));
  restored.chat = []; restored.recentOutputs = [];
  restored.respond(PROBE_QUERY, { seed: 3, now: T0 });
  assert.equal(restored.lastDiagnostics.selection.refinement.stopReason, 'refined-output-consistent');
  assert.deepEqual(restored.lastDiagnostics.selection.refinement.trace[0].issues, ['constraint-violation']);
  assert.equal(restored.lastDiagnostics.refinement.stopReason, 'refined-output-consistent');
  assert.equal(restored.lastDiagnostics.selection.chosenText, 'cobalt shine');
});

test('diagnostic exports redact refinement candidate text while keeping issues and factors', () => {
  const b = fixture();
  b.respond(PROBE_QUERY, { seed: 1, now: T0 });
  const report = buildDiagnosticsReport({
    stats: b.stats(), lastDiagnostics: b.lastDiagnostics, settings: b.settings, chat: b.chat, includeChat: false
  });
  const section = JSON.stringify({ ref: report.lastTurn.refinement, sel: report.lastTurn.selection.refinement });
  for (const word of ['amber', 'glow', 'bright', 'cobalt', 'shine', 'wick', 'prefer']) {
    assert.equal(section.includes(word), false, 'refinement redaction must not include ' + word);
  }
  const r = report.lastTurn.refinement;
  assert.equal(r.mode, 'iterative');
  assert.equal(r.active, true);
  assert.equal(r.rounds, 2);
  assert.equal(r.stopReason, 'refined-output-consistent');
  assert.equal(r.changed, true);
  assert.equal(r.provisional.redacted, true);
  assert.equal(r.refinedTop.redacted, true);
  assert.equal(r.trace[0].candidate.redacted, true);
  assert.deepEqual(r.trace[0].issues, ['constraint-violation']);
  assert.equal(r.trace[0].factor, 0.82);
  assert.equal(report.lastTurn.selection.refinement.changed, true);
  assert.equal(report.lastTurn.selection.chosenText.redacted, true);
});

test('feature-off ablation leaves candidate scores unchanged and consistent output has no effect', () => {
  const on = fixture();
  const off = fixture();
  off.setFeature('iterativeRefinement', false);
  const mo = on.respond(PROBE_QUERY, { seed: 5, now: T0 });
  const mf = off.respond(PROBE_QUERY, { seed: 5, now: T0 });
  assert.equal(mo.text, 'cobalt shine');
  assert.equal(mf.text, 'amber glow bright');
  assert.equal(on.lastDiagnostics.selection.refinement.changed, true);
  assert.equal(off.lastDiagnostics.selection.refinement.changed, false);
  assert.equal(off.lastDiagnostics.refinement.mode, 'off');
  const badOn = on.lastDiagnostics.candidates.find(c => c.text === 'amber glow bright').final;
  const badOff = off.lastDiagnostics.candidates.find(c => c.text === 'amber glow bright').final;
  assert.ok(badOn < badOff, 'refinement lowers the flagged provisional candidate final score');
  assert.equal(on.lastDiagnostics.selection.competition.applied, false);
  assert.equal(off.lastDiagnostics.selection.competition.applied, false);
});
