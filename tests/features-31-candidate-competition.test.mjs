import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { runCandidateCompetition } from '../src/generator.js';
import { buildDiagnosticsReport } from '../src/ui-helpers.js';

const clone = x => JSON.parse(JSON.stringify(x));
const T0 = '2026-01-01T00:00:00.000Z';
// Same content words in a non-exact order: exact/near-exact taught inputs now
// take priority over majority guidance, so reordering isolates competition.
const PROBE_QUERY = 'tova wick carries';

// Invented symbols. Four actors support cobalt shine; a single example says
// amber glow with a misleading guidance line that prefers amber. The scalar
// score favors amber glow, while cobalt shines wins learned evidence
// dimensions (constraint compatibility, document support, association).
function fixture() {
  const b = new Brain({ seed: 31 });
  // Isolate competition from feature 38 self-supervised key prediction.
  b.setFeature('selfSupervisedLearning', false);
  for (const actor of ['kavo', 'milo', 'sora', 'pico']) {
    b.teach({ input: actor + ' carries wick', replyText: 'cobalt shine', now: T0 });
  }
  b.teach({
    input: 'tova carries wick',
    replyText: 'amber glow\n# prefer amber glow bright light',
    now: T0
  });
  return b;
}

test('candidate competition compares supported candidates with learned evidence and provenance', () => {
  const b = fixture();
  const m = b.respond(PROBE_QUERY, { seed: 1, now: T0 });
  assert.equal(m.text, 'cobalt shine');
  const comp = b.lastDiagnostics.selection.competition;
  assert.equal(comp.mode, 'competition');
  assert.equal(comp.active, true);
  assert.equal(comp.decisive, true);
  assert.equal(comp.applied, true);
  assert.equal(comp.reason, 'condorcet-consensus-override');
  assert.equal(comp.entrants, 4);
  assert.equal(comp.pairs, 6);
  assert.equal(comp.winner, 'cobalt shine');
  assert.equal(comp.top, 'amber glow');
  assert.equal(comp.votesForWinner, 3);
  assert.equal(comp.votesForTop, 1);
  assert.deepEqual(comp.evidenceDimensions, ['constraint', 'support', 'association']);
  assert.ok(comp.marginRatio > 1 && comp.marginRatio <= 1.12);
  assert.equal(comp.factor, 1.12);
  assert.ok(comp.provenance.length >= 2 && comp.provenance.every(id => /^exp_/.test(id)));
  const winner = b.lastDiagnostics.candidates.find(c => c.text === 'cobalt shine');
  const top = b.lastDiagnostics.candidates.find(c => c.text === 'amber glow');
  assert.equal(winner.competitionFactor, 1.12);
  assert.equal(top.competitionFactor, 1);
  assert.ok(winner.final > top.final);
  // Raw guidance stays separate: its words never enter the dialogue reply.
  for (const word of ['prefer', 'bright', 'light']) assert.equal(m.text.includes(word), false);
});

test('competition improves held-out selection under misleading guidance; feature-off keeps the scalar top', () => {
  const on = fixture();
  const off = fixture();
  off.setFeature('candidateCompetition', false);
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
  assert.equal(offCounts['amber glow'], 8);
  assert.equal(offCounts['cobalt shine'] || 0, 0);
  const a = Brain.fromSave(clone(on.snapshot())); a.chat = []; a.recentOutputs = [];
  a.respond(PROBE_QUERY, { seed: 2, now: T0 });
  assert.equal(a.lastDiagnostics.selection.competition.applied, true);
  assert.ok(a.lastDiagnostics.candidates.find(x => x.text === 'cobalt shine').competitionFactor > 1);
  const c = Brain.fromSave(clone(off.snapshot())); c.chat = []; c.recentOutputs = [];
  c.respond(PROBE_QUERY, { seed: 2, now: T0 });
  assert.equal(c.lastDiagnostics.selection.competition.mode, 'off');
  assert.equal(c.lastDiagnostics.selection.competition.applied, false);
  assert.ok(c.lastDiagnostics.candidates.every(x => x.competitionFactor === 1));
});

test('regression: wide scalar margin preserves guidance choice; competition refuses to override', () => {
  const b = new Brain({ seed: 31 });
  b.setFeature('selfSupervisedLearning', false);
  for (const actor of ['kavo', 'milo', 'sora', 'pico']) {
    b.teach({ input: actor + ' carries wick', replyText: 'cobalt shine', now: T0 });
  }
  b.teach({ input: 'tova carries wick', replyText: 'amber glow bright\n# prefer amber glow bright', now: T0 });
  b.setFeature('iterativeRefinement', false);
  const m = b.respond(PROBE_QUERY, { seed: 1, now: T0 });
  assert.equal(m.text, 'amber glow bright');
  const comp = b.lastDiagnostics.selection.competition;
  assert.equal(comp.winner, 'cobalt shine');
  assert.equal(comp.top, 'amber glow bright');
  assert.equal(comp.applied, false);
  assert.equal(comp.reason, 'top-margin-too-wide');
  assert.equal(comp.factor, 1);
  assert.ok(comp.marginRatio > 1.12);
  assert.ok(b.lastDiagnostics.candidates.every(x => x.competitionFactor === 1));
});

test('negative controls: single candidates, consensus top and no Condorcet winner stay neutral', () => {
  const singleComp = runCandidateCompetition([{ text: 'only', final: 2, constraintFactor: 1, guidance: 0, correction: 0, assoc: 0, experienceIds: ['e1'] }]);
  assert.equal(singleComp.active, true);
  assert.equal(singleComp.decisive, false);
  assert.equal(singleComp.applied, false);
  assert.equal(singleComp.reason, 'single-supported-candidate');
  assert.equal(singleComp.factor, 1);
  const single = new Brain({ seed: 31 });
  single.teach({ input: 'zumi waits', replyText: 'zumi glows', now: T0 });
  single.respond('zumi waits', { seed: 1, now: T0 });
  assert.equal(single.lastDiagnostics.selection.competition.applied, false);
  assert.equal(single.lastDiagnostics.selection.competition.factor, 1);

  // When the scalar top already wins the pairwise consensus, report it and do
  // not apply an extra factor (no self-reinforcing consensus boost).
  const plain = new Brain({ seed: 31 });
  for (const actor of ['kavo', 'milo', 'sora', 'pico']) plain.teach({ input: actor + ' carries wick', replyText: 'cobalt shine', now: T0 });
  plain.respond('kavo carries wick', { seed: 1, now: T0 });
  const pc = plain.lastDiagnostics.selection.competition;
  assert.ok(pc.active);
  assert.equal(pc.reason, 'existing-top-consensus');
  assert.equal(pc.applied, false);
  assert.equal(pc.factor, 1);

  // Direct helper controls: tie (cycle or equal votes), empty evidence,
  // insufficient independent dimensions and wide margin all produce factor 1.
  const none = runCandidateCompetition([]);
  assert.equal(none.active, true);
  assert.equal(none.reason, 'no-supported-candidates');
  assert.equal(none.factor, 1);
  const tied = runCandidateCompetition([
    { text: 'a', final: 1, constraintFactor: 1, guidance: 0, correction: 0, assoc: 0, experienceIds: ['e1'] },
    { text: 'b', final: 1, constraintFactor: 1, guidance: 0, correction: 0, assoc: 0, experienceIds: ['e1'] }
  ]);
  assert.equal(tied.decisive, true, 'tie breaks deterministically, and is already top');
  assert.equal(tied.reason, 'existing-top-consensus');
  assert.equal(tied.applied, false);
  // Regression: unresolved contradictions in the pool must block the override
  // (the old spaced-replay ablation baseline must keep its rival choice).
  const conflict = new Brain({ seed: 27 });
  conflict.teach({ input: 'tavi route', replyText: 'tavi north ridge', now: T0 });
  conflict.teach({ input: 'milo path', replyText: 'silver chime', now: T0 });
  conflict.teach({ input: 'tavi route', replyText: 'tavi south', now: T0 });
  conflict.setFeature('spacedReplay', false);
  conflict.respond('tavi route', { seed: 1, now: T0 });
  assert.equal(conflict.lastDiagnostics.selection.competition.reason, 'unresolved-contradiction');
  assert.equal(conflict.lastDiagnostics.selection.competition.applied, false);
  assert.equal(conflict.lastDiagnostics.selection.competition.factor, 1);
  assert.equal(conflict.lastDiagnostics.selection.chosenText, 'tavi south');
  const wide = runCandidateCompetition([
    { text: 'top', final: 10, constraintFactor: 1, guidance: 0, correction: 0, assoc: 0, experienceIds: ['e1'] },
    { text: 'alt', final: 3, constraintFactor: 1.5, guidance: 0, correction: 0.5, assoc: 1, experienceIds: ['e1', 'e2', 'e3'] }
  ]);
  assert.equal(wide.decisive, true);
  assert.equal(wide.winner, 'alt');
  assert.equal(wide.reason, 'top-margin-too-wide');
  assert.equal(wide.applied, false);
  assert.equal(wide.factor, 1);
  const thin = runCandidateCompetition([
    { text: 'top', final: 10, constraintFactor: 1, guidance: 0, correction: 0, assoc: 0, experienceIds: ['e1'] },
    { text: 'alt', final: 9.5, constraintFactor: 1, guidance: 0, correction: 0, assoc: 0, experienceIds: ['e1', 'e2', 'e3'] }
  ]);
  assert.equal(thin.reason, 'insufficient-independent-evidence');
  assert.equal(thin.applied, false);
  assert.equal(thin.factor, 1);
});

test('competition is bounded and its derived evidence round-trips through snapshots and flags', () => {
  const b = fixture();
  const snap = clone(b.snapshot());
  const a = Brain.fromSave(clone(snap));
  const c = Brain.fromSave(clone(snap));
  c.setFeature('candidateCompetition', false);
  c.setFeature('iterativeRefinement', false);
  a.chat = []; a.recentOutputs = []; c.chat = []; c.recentOutputs = [];
  a.respond(PROBE_QUERY, { seed: 3, now: T0 });
  c.respond(PROBE_QUERY, { seed: 3, now: T0 });
  assert.equal(a.lastDiagnostics.selection.chosenText, 'cobalt shine');
  assert.equal(c.lastDiagnostics.selection.chosenText, 'amber glow');
  assert.equal(a.stats().features.candidateCompetition, true);
  assert.equal(c.stats().features.candidateCompetition, false);
  const restored = Brain.fromSave(clone(a.snapshot()));
  restored.chat = []; restored.recentOutputs = [];
  restored.respond(PROBE_QUERY, { seed: 3, now: T0 });
  assert.deepEqual(restored.lastDiagnostics.selection.competition.evidenceDimensions,
    ['constraint', 'support', 'association']);
  assert.equal(restored.lastDiagnostics.selection.competition.reason, 'condorcet-consensus-override');
  // Eight synthetic candidates still produce at most five entrants / ten pairs.
  const many = Array.from({ length: 8 }, (_, i) => ({
    text: 'c' + i, final: 1 + i * 0.001, constraintFactor: 1, guidance: 0, correction: 0,
    assoc: 0, experienceIds: ['e1']
  }));
  const comp = runCandidateCompetition(many, { gain: 0.12 });
  assert.ok(comp.entrants <= 5);
  assert.ok(comp.pairs <= 10);
  assert.ok(comp.factor <= 1.12);
});

test('real reply path exposes competition and raw guidance cannot leak into dialogue', () => {
  const b = fixture();
  const m = b.respond(PROBE_QUERY, { seed: 4, now: T0 });
  assert.equal(m.kind, 'generated');
  assert.equal(m.text, 'cobalt shine');
  assert.equal(m.guidance > 0, true, 'guidance evidence still contributes to scoring');
  assert.equal(b.lastDiagnostics.selection.competition.applied, true);
  const off = fixture();
  off.setFeature('candidateCompetition', false);
  off.setFeature('iterativeRefinement', false);
  off.respond(PROBE_QUERY, { seed: 4, now: T0 });
  assert.equal(off.lastDiagnostics.selection.chosenText, 'amber glow');
  assert.equal(off.lastDiagnostics.selection.competition.mode, 'off');
  assert.equal(off.lastDiagnostics.selection.competition.reason, 'feature-off');
});

test('diagnostic exports redact competition candidate text and preserve evidence counts', () => {
  const b = fixture();
  b.respond(PROBE_QUERY, { seed: 1, now: T0 });
  const report = buildDiagnosticsReport({
    stats: b.stats(), lastDiagnostics: b.lastDiagnostics, settings: b.settings, chat: b.chat, includeChat: false
  });
  const comp = report.lastTurn.selection.competition;
  const json = JSON.stringify(comp);
  for (const word of ['cobalt', 'shine', 'amber', 'glow', 'wick']) {
    assert.equal(json.includes(word), false, 'competition redaction must not include ' + word);
  }
  assert.equal(comp.applied, true);
  assert.equal(comp.reason, 'condorcet-consensus-override');
  assert.equal(comp.winner.redacted, true);
  assert.equal(comp.top.redacted, true);
  assert.equal(comp.provenance.every(x => x === 'redacted'), true);
  assert.equal(comp.votesForWinner, 3);
  assert.equal(comp.factor, 1.12);
  assert.deepEqual(comp.evidenceDimensions, ['constraint', 'support', 'association']);
});

test('competition factors stay bounded, normalized and neutral under missing evidence', () => {
  const neutral = Array.from({ length: 6 }, (_, i) => ({
    text: 'n' + i, final: 5 - i * 0.2, constraintFactor: 1, guidance: 0, correction: 0,
    assoc: 0, experienceIds: ['e1']
  }));
  for (const c of neutral) c.competitionFactor = 1;
  const comp = runCandidateCompetition(neutral, { gain: 0.12 });
  assert.equal(comp.applied, false);
  assert.equal(comp.factor, 1);
  assert.ok(neutral.every(c => c.competitionFactor === 1));
  const noCands = runCandidateCompetition([], { gain: 0.12 });
  assert.equal(noCands.active, true);
  assert.equal(noCands.winner, null);
  assert.equal(noCands.factor, 1);
});
