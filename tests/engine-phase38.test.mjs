// Phase 38: time-aware facts, follow-up references, taught antonym pairing
// fixture, feature flags, and the full-system / engine-only guards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Brain } from '../src/brain.js';
import { featureReadout } from '../src/feature-catalog.js';
import { runChainReasoning, CHAIN_REASONING_GATES } from '../src/chain.js';
import { learnAntonymPairs } from '../src/signals.js';
import { ENGINE_LINEAGE_BYTE_CAP, hasEngineLineage } from '../src/lineage.js';
import { lastAnswerRoute, lastAnswerReadout } from '../src/ui-helpers.js';
import {
  loadCorpus, evaluateTime, evaluateFollowups, normalize, isCorrect
} from '../scripts/eval.mjs';
import { ABSTAIN_TEXT } from '../src/brain.js';

const corpus = loadCorpus();
const norm = s => normalize(s || '');
const T0 = '2026-06-01T12:00:00.000Z';

function teachMany(brain, rows) {
  for (const row of rows) {
    const res = brain.teach({ input: row, replyText: 'noted', now: T0 });
    assert.equal(res.ok, true, 'teach failed for ' + row + ': ' + (res.reason || ''));
  }
}

function seedChat(brain, turns) {
  brain.chat = turns.map((m, i) => ({ id: 'c' + i, role: m.role, text: m.text, at: T0, kind: 'generated' }));
}

function isGap(msg) {
  return !!msg && (msg.abstained === true || msg.replyKind === 'unsupported-question') &&
    (msg.text === ABSTAIN_TEXT || msg.systemNotice?.text === ABSTAIN_TEXT);
}

test('time facts answer past, now and anchored questions only from matching stated times and name the time in lineage', () => {
  const b = new Brain();
  teachMany(b, ['the car used to be red', 'the car is blue now', 'since Tuesday the box is in the garage']);
  let msg = b.respond('what color was the car?', { seed: 7, now: T0 });
  assert.equal(msg.text, 'the car used to be red');
  assert.equal(msg.engineDecided, true);
  assert.ok(hasEngineLineage(msg));
  assert.equal(msg.engineLineage.text.includes('\n'), false);
  assert.ok(msg.engineLineage.text.includes('used to'));
  assert.equal(msg.timeFact.time.label, 'used to');
  assert.equal(lastAnswerRoute(msg, b.lastDiagnostics), 'engine');
  assert.match(lastAnswerReadout(msg, b.lastDiagnostics), /^Last route: engine · /);

  msg = b.respond('what color is the car now?', { seed: 7, now: T0 });
  assert.equal(msg.text, 'the car is blue now');
  assert.ok(msg.engineLineage.text.includes('now'));

  msg = b.respond('where is the box now?', { seed: 7, now: T0 });
  assert.equal(msg.text, 'since Tuesday the box is in the garage');
  assert.ok(msg.engineLineage.text.includes('since Tuesday'));
  assert.equal(msg.timeFact.time.anchor, 'tuesday');

  const c = new Brain();
  teachMany(c, ['the gate is green now']);
  msg = c.respond('what color was the gate?', { seed: 7, now: T0 });
  assert.ok(isGap(msg), 'past question with only a current time fact must abstain');
  assert.equal(msg.timeFact.answered, false);
  assert.equal(msg.timeFact.reason, 'no-time-match');
  msg = c.respond('what color will the gate be?', { seed: 7, now: T0 });
  assert.ok(isGap(msg), 'future question with only a current time fact must abstain');
  msg = c.respond('what color is the gate now?', { seed: 7, now: T0 });
  assert.equal(msg.text, 'the gate is green now');
});

test('time facts keep a different-time value beside the old one, replace the same time, and refuse same-time conflicts atomically', () => {
  const b = new Brain();
  teachMany(b, ['the car is red now', 'the car is blue now']);
  let car = b.listFacts().filter(f => f.subject === 'the car');
  assert.equal(car.length, 1, 'newer same-time statement replaces the old value');
  assert.equal(car[0].object, 'blue');
  assert.equal(car[0].time.label, 'now');

  teachMany(b, ['the car used to be green']);
  car = b.listFacts().filter(f => f.subject === 'the car');
  assert.equal(car.length, 2, 'a different time is kept beside the current value');
  assert.deepEqual(car.map(f => f.object + ':' + f.time.label).sort(), ['blue:now', 'green:used to']);
  assert.equal(b.respond('what color was the car?', { seed: 7, now: T0 }).text, 'the car used to be green');
  assert.equal(b.respond('what color is the car now?', { seed: 7, now: T0 }).text, 'the car is blue now');

  const c = new Brain();
  assert.equal(c.teach({ input: 'the lamp is red now', replyText: 'noted', now: T0 }).ok, true);
  const conflict = c.teach({ input: 'the lamp is not red now', replyText: 'noted', now: T0 });
  assert.equal(conflict.ok, false, 'opposite polarity at the same stated time is refused');
  assert.equal(conflict.reason, 'fact-conflict');
  assert.equal(c.listFacts().filter(f => f.subject === 'the lamp' && f.relation === 'color').length, 1);
  const otherTime = c.teach({ input: 'the lamp used to be not red', replyText: 'noted', now: T0 });
  assert.equal(otherTime.ok, true, 'the same opposite polarity at another stated time is kept beside it');
  assert.equal(c.listFacts().filter(f => f.subject === 'the lamp' && f.relation === 'color').length, 2);

  const d = new Brain();
  const before = d.listFacts().length;
  const clash = d.teach({ input: 'the jar was empty on Monday and full on Monday', replyText: 'noted', now: T0 });
  assert.equal(clash.ok, false, 'same-time clauses in one statement conflict');
  assert.equal(clash.reason, 'fact-conflict');
  assert.equal(d.listFacts().length, before, 'a refused multi-clause statement teaches nothing');
  assert.equal(d.timeFactsSummary().timeFacts, 0);
});

test('multi-clause changes keep the earlier value, answer ordered questions from stated order only, and use no calendar', () => {
  const b = new Brain();
  teachMany(b, ['the jar was empty on Monday and full on Wednesday', 'the jar is full now']);
  const jarFacts = b.listFacts().filter(f => f.subject === 'the jar');
  assert.equal(jarFacts.length, 3, 'three separate time facts exist');
  assert.equal(b.respond('what was the jar like on Monday?', { seed: 7, now: T0 }).text, 'the jar was empty on Monday');
  assert.equal(b.respond('what was the jar like on Wednesday?', { seed: 7, now: T0 }).text, 'the jar was full on Wednesday');
  assert.equal(b.respond('what is the jar like now?', { seed: 7, now: T0 }).text, 'the jar is full now');
  assert.equal(b.respond('what happened first, the jar being empty on Monday or being full on Wednesday?', { seed: 7, now: T0 }).text, 'the jar was empty on Monday');
  assert.equal(b.respond('what happened before the jar was full on Wednesday?', { seed: 7, now: T0 }).text, 'the jar was empty on Monday');
  assert.equal(b.respond('what happened after the jar was empty on Monday?', { seed: 7, now: T0 }).text, 'the jar was full on Wednesday');
  const cmp = b.respond('was the jar empty on Monday before it was full on Wednesday?', { seed: 7, now: T0 });
  assert.equal(cmp.text, 'the jar was empty on Monday\nthe jar was full on Wednesday');
  assert.equal(cmp.engineLineage.text.includes('\n'), false, 'lineage stays one line even for two ordered facts');
  assert.equal(cmp.engineLineage.factIds.length, 2);
  assert.ok(cmp.engineLineage.text.includes('[on Monday]') && cmp.engineLineage.text.includes('[on Wednesday]'));
  const missing = b.respond('what was the jar like on Tuesday?', { seed: 7, now: T0 });
  assert.ok(isGap(missing), 'an unstated anchor abstains');

  const order = new Brain();
  teachMany(order, ['the parcel was at the shop on Monday', 'the parcel was at the depot on Friday', 'Friday is before Monday']);
  assert.equal(order.respond('what happened first, the parcel being at the depot on Friday or being at the shop on Monday?', { seed: 7, now: T0 }).text,
    'the parcel was at the depot on Friday', 'explicit owner order overrides teaching order');

  const invented = new Brain();
  teachMany(invented, ['the lantern was bright on DayOne', 'the lantern was dim on DayTwo']);
  assert.equal(invented.respond('what happened after the lantern was bright on DayOne?', { seed: 7, now: T0 }).text,
    'the lantern was dim on DayTwo', 'invented anchors use clause/teaching order, not a calendar');

  const source = readFileSync(new URL('../src/timefacts.js', import.meta.url), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  // 'may' is excluded because it is an ordinary modal auxiliary in the parser.
  const calendarWords = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
    'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  assert.equal(/\bnew Date\b|\bDate\.(?:now|parse|UTC)\b|\bIntl\b/.test(source), false, 'time layer has no built-in clock or calendar APIs');
  for (const word of calendarWords) {
    assert.equal(new RegExp('\\b' + word + '\\b', 'i').test(source), false, 'time layer code has no built-in calendar word: ' + word);
  }
});

test('follow-ups carry subject or property, resolve a single pronoun candidate, and abstain on zero/two/unknown references', () => {
  const b = new Brain();
  teachMany(b, ['the box is red', 'the jar is blue', 'the ball is round', 'the box is square', 'the box weighs 5 kg', 'the jar weighs 3 kg']);
  seedChat(b, [{ role: 'user', text: 'what color is the box?' }, { role: 'brain', text: 'red' }]);
  let msg = b.respond('what about the jar?', { seed: 7, now: T0 });
  assert.equal(msg.text, 'blue');
  assert.equal(msg.engineDecided, true);
  assert.equal(msg.followupContext.turn, 1);
  assert.equal(msg.followupContext.reference.subjectCarry, true);
  assert.ok(msg.engineLineage.text.includes('turn 1'));
  assert.equal(msg.engineLineage.text.includes('\n'), false);
  assert.ok(Buffer.byteLength(msg.engineLineage.text) <= ENGINE_LINEAGE_BYTE_CAP);
  assert.equal(lastAnswerRoute(msg, b.lastDiagnostics), 'engine');
  assert.equal(b.respond('and the jar?', { seed: 7, now: T0 }).text, 'blue');

  seedChat(b, [{ role: 'user', text: 'what is the shape of the ball?' }, { role: 'brain', text: 'round' }]);
  msg = b.respond('and the shape of the box?', { seed: 7, now: T0 });
  assert.equal(msg.text, 'square', 'property carry-over with a named new subject');
  seedChat(b, [{ role: 'user', text: 'what color is the box?' }, { role: 'brain', text: 'red' }]);
  msg = b.respond('what about the shape?', { seed: 7, now: T0 });
  assert.equal(msg.text, 'square');
  assert.equal(msg.followupContext.reference.propertyCarry, true);

  seedChat(b, [{ role: 'user', text: 'what color is the box?' }, { role: 'brain', text: 'red' }]);
  msg = b.respond('how heavy is it?', { seed: 7, now: T0 });
  assert.equal(msg.text, '5 kg');
  assert.equal(msg.followupContext.reference.pronoun, 'it');
  assert.equal(msg.followupContext.turn, 1);
  assert.ok(msg.engineLineage.text.includes('turn 1'));

  seedChat(b, [{ role: 'user', text: 'what color is the box?' }, { role: 'brain', text: 'red' },
    { role: 'user', text: 'what color is the jar?' }, { role: 'brain', text: 'blue' }]);
  msg = b.respond('what color is it?', { seed: 7, now: T0 });
  assert.ok(isGap(msg), 'two recent candidates must abstain');
  assert.equal(msg.abstained, true);
  assert.equal(msg.followupContext.reason, 'pronoun-ambiguous');
  assert.notEqual(norm(msg.text), 'red');
  assert.notEqual(norm(msg.text), 'blue');

  seedChat(b, [{ role: 'user', text: 'tell me a story' }, { role: 'brain', text: 'once upon a time' }]);
  msg = b.respond('what color is it?', { seed: 7, now: T0 });
  assert.ok(isGap(msg), 'zero recent candidates must abstain');
  assert.equal(msg.followupContext.reason, 'pronoun-no-candidate');

  seedChat(b, [{ role: 'user', text: 'what color is the box?' }, { role: 'brain', text: 'red' }]);
  msg = b.respond('what about the river?', { seed: 7, now: T0 });
  assert.ok(isGap(msg), 'unknown follow-up target abstains instead of answering the old subject');
  assert.equal(msg.followupContext.reason, 'unknown-followup-target');

  seedChat(b, [{ role: 'user', text: 'what color is the box?' }, { role: 'brain', text: 'red' }]);
  msg = b.respond('what color is the jar?', { seed: 7, now: T0 });
  assert.equal(msg.text, 'blue', 'topic switch with a new subject never answers the old subject');
  assert.equal(msg.followupContext, undefined);

  b.chat = [];
  msg = b.respond('what color is it?', { seed: 7, now: T0 });
  assert.ok(isGap(msg), 'a pronoun with no prior chat does not resolve');
  assert.equal(msg.followupContext, undefined);
});

test('lineage stays one line and capped for long time and follow-up evidence', () => {
  const b = new Brain();
  const long = 'the very long ' + 'word '.repeat(60) + 'thing';
  teachMany(b, [long + ' used to be red', long + ' is blue now']);
  let msg = b.respond('what color was ' + long + '?', { seed: 7, now: T0 });
  assert.equal(msg.engineDecided, true);
  assert.ok(hasEngineLineage(msg));
  assert.equal(msg.engineLineage.text.includes('\n'), false);
  assert.ok(Buffer.byteLength(msg.engineLineage.text) <= ENGINE_LINEAGE_BYTE_CAP);
  assert.ok(msg.engineLineage.text.includes('used to'));

  const f = new Brain();
  teachMany(f, [long + ' is red', 'the jar is blue']);
  seedChat(f, [{ role: 'user', text: 'what color is ' + long + '?' }, { role: 'brain', text: 'red' }]);
  msg = f.respond('what about the jar?', { seed: 7, now: T0 });
  assert.equal(msg.text, 'blue');
  assert.ok(hasEngineLineage(msg));
  assert.equal(msg.engineLineage.text.includes('\n'), false);
  assert.ok(Buffer.byteLength(msg.engineLineage.text) <= ENGINE_LINEAGE_BYTE_CAP);
  assert.ok(msg.engineLineage.text.includes('turn 1'));
});

test('part C fixture: comparisons.js answers the untaught reverse comparative, and a taught antonym pairing also closes it', () => {
  const b = new Brain({ seed: 1 });
  teachMany(b, ['the boulder is taller than the pillar', 'the pillar is taller than the bench']);
  const before = runChainReasoning('is the bench shorter than the boulder?', { facts: b.factEntries });
  assert.equal(before, null, 'untaught reverse comparative abstains');
  const untaught = b.respondEngineOnly('is the bench shorter than the boulder?', { seed: 7, now: T0, abstain: true });
  assert.ok(!isGap(untaught), 'comparisons.js now answers the untaught reverse comparative without an antonym pairing');

  assert.deepEqual([...learnAntonymPairs(['shorter is the opposite of taller']).entries()].sort(),
    [['shorter', 'taller'], ['taller', 'shorter']]);
  const taught = b.teach({ input: 'shorter is the opposite of taller', replyText: 'noted', now: T0 });
  assert.equal(taught.ok, true);
  const reverse = runChainReasoning('is the bench shorter than the boulder?', { facts: b.factEntries });
  assert.ok(reverse && reverse.text.includes('taller than'), 'taught pairing closes the reverse comparative');
  assert.deepEqual(reverse.factIds, ['exp_2', 'exp_1']);
  const msg = b.respondEngineOnly('is the bench shorter than the boulder?', { seed: 7, now: T0, abstain: true });
  assert.equal(msg.text, reverse.text);
  assert.equal(msg.engineDecided, true);
  assert.ok(hasEngineLineage(msg));
  assert.ok(msg.engineLineage.text.includes('taller than'));
  const wrongDirection = runChainReasoning('is the boulder shorter than the bench?', { facts: b.factEntries });
  assert.ok(wrongDirection);
  assert.equal(wrongDirection.inference.negative, true);
});

test('feature flags timefacts and followupquestions have live readouts and flag off restores the pre-Phase-38 path', () => {
  const b = new Brain();
  assert.equal(featureReadout(b, 'timefacts'), 'on · 0 time facts');
  assert.equal(featureReadout(b, 'followupquestions'), 'on · 0 follow-up answers');
  teachMany(b, ['the car used to be red', 'the car is blue now', 'the box is red', 'the jar is blue']);
  assert.equal(featureReadout(b, 'timefacts'), 'on · 2 time facts');
  seedChat(b, [{ role: 'user', text: 'what color is the box?' }, { role: 'brain', text: 'red' }]);
  b.respond('what about the jar?', { seed: 7, now: T0 });
  assert.equal(featureReadout(b, 'followupquestions'), 'on · 1 follow-up answer');

  b.setFeature('timefacts', false);
  assert.equal(b.timeFactsSummary().active, false);
  assert.match(featureReadout(b, 'timefacts'), /^off · 0 time facts$/);
  let msg = b.respond('what color was the car?', { seed: 7, now: T0 });
  assert.equal(msg.timeFact, undefined, 'time layer is off');
  assert.notEqual(norm(msg.text), norm('the car used to be red'));
  msg = b.respond('what color is the car now?', { seed: 7, now: T0 });
  assert.equal(msg.timeFact, undefined);
  assert.notEqual(norm(msg.text), norm('the car is blue now'));

  b.setFeature('followupquestions', false);
  assert.equal(b.followUpSummary().active, false);
  assert.match(featureReadout(b, 'followupquestions'), /^off · 0 follow-up answers$/);
  seedChat(b, [{ role: 'user', text: 'what color is the box?' }, { role: 'brain', text: 'red' }]);
  msg = b.respond('what about the jar?', { seed: 7, now: T0 });
  assert.equal(msg.followupContext, undefined, 'follow-up layer is off');
  assert.notEqual(norm(msg.text), 'blue');

  b.setFeature('timefacts', true);
  b.setFeature('followupquestions', true);
  assert.equal(b.timeFactsSummary().timeFacts, 2, 'flag on rebuilds time facts from the store');
  assert.equal(b.respond('what color was the car?', { seed: 7, now: T0 }).text, 'the car used to be red');
});

test('eval corpus time and followups sections cover the required cases with zero wrong full-system answers', () => {
  assert.ok(corpus.time.cases.reduce((n, c) => n + c.questions.length, 0) >= 30, 'time section has at least 30 items');
  assert.ok(corpus.followups.cases.reduce((n, c) => n + c.questions.length, 0) >= 25, 'followups section has at least 25 items');
  const timeCats = new Set(corpus.time.cases.map(c => c.category));
  for (const cat of ['past-fact', 'past-only-current', 'now-after-change', 'ordering', 'change-keeps-old']) {
    assert.ok(timeCats.has(cat), 'time category present: ' + cat);
  }
  const fuCats = new Set(corpus.followups.cases.map(c => c.category));
  for (const cat of ['subject-carry-over', 'property-carry-over', 'pronoun-one-candidate', 'pronoun-two-candidates', 'topic-switch']) {
    assert.ok(fuCats.has(cat), 'followup category present: ' + cat);
  }
  const time = evaluateTime(corpus, { seed: 1337, brainSeed: 7 });
  assert.equal(time.setupFailures.length, 0);
  assert.equal(time.wrong, 0);
  assert.equal(time.correct, time.total, 'time section full-system all correct');
  const followups = evaluateFollowups(corpus, { seed: 1337, brainSeed: 7 });
  assert.equal(followups.setupFailures.length, 0);
  assert.equal(followups.wrong, 0);
  assert.equal(followups.correct, followups.total, 'followups section full-system all correct');
});

test('phase 38 guard: engine-alone meets both targets with zero wrong, every engine answer has capped lineage, and full-system meaning matches', () => {
  const original = Brain.prototype.respond;
  const captured = new Map();
  let brainRef = null;
  Brain.prototype.respond = function patched(text, opts = {}) {
    const msg = this.respondEngineOnly(text, { ...opts, abstain: true });
    if (!captured.has(text)) captured.set(text, []);
    captured.get(text).push({ msg, mode: 'engine' });
    return msg;
  };
  let engTime, engFu;
  try {
    engTime = evaluateTime(corpus, { seed: 1337, brainSeed: 7 });
    engFu = evaluateFollowups(corpus, { seed: 1337, brainSeed: 7 });
  } finally {
    Brain.prototype.respond = original;
  }
  assert.equal(engTime.wrong, 0, 'time engine-alone zero wrong');
  assert.ok(engTime.correct / engTime.total >= 24 / 30 - 1e-9, 'time engine-alone target >= 24/30 rate, got ' + engTime.correct + '/' + engTime.total);
  assert.equal(engFu.wrong, 0, 'followups engine-alone zero wrong');
  assert.ok(engFu.correct / engFu.total >= 20 / 25 - 1e-9, 'followups engine-alone target >= 20/25 rate, got ' + engFu.correct + '/' + engFu.total);

  const seenText = new Map();
  let compared = 0;
  const fullTime = evaluateTime(corpus, { seed: 1337, brainSeed: 7 });
  const fullFu = evaluateFollowups(corpus, { seed: 1337, brainSeed: 7 });
  for (const [engRows, fullRows] of [[engTime.rows, fullTime.rows], [engFu.rows, fullFu.rows]]) {
    for (let i = 0; i < engRows.length; i++) {
      const row = engRows[i], full = fullRows[i];
      const occ = seenText.get(row.text) || 0;
      seenText.set(row.text, occ + 1);
      const entry = captured.get(row.text)?.[occ];
      const msg = entry?.msg;
      if (!msg || msg.engineDecided !== true || msg.abstained) continue;
      assert.ok(hasEngineLineage(msg), 'engine time/followup answer has lineage: ' + row.id);
      assert.equal(msg.engineLineage.text.includes('\n'), false);
      assert.ok(Buffer.byteLength(msg.engineLineage.text) <= ENGINE_LINEAGE_BYTE_CAP);
      assert.ok(msg.engineLineage.factIds.length >= 1);
      if (row.timeFact) {
        if (row.timeFact.kind === 'order') {
          assert.ok(/\[[^\]]+\]/.test(msg.engineLineage.text), 'order lineage names its times: ' + row.id);
        } else {
          const label = row.timeFact.time?.label || row.timeFact.evidence?.time || '';
          if (label) assert.ok(msg.engineLineage.text.includes(String(label)), 'time lineage names the time label: ' + row.id + ' lineage=' + msg.engineLineage.text);
        }
      }
      if (row.followupContext) {
        assert.ok(Number.isInteger(row.followupContext.turn) && row.followupContext.turn >= 1);
        assert.ok(msg.engineLineage.text.includes('turn ' + row.followupContext.turn), 'followup lineage names the turn: ' + row.id);
      }
      assert.equal(norm(full.reply), norm(row.reply), 'full-system meaning agrees on ' + row.id);
      compared++;
    }
  }
  assert.ok(compared >= 45, 'compared engine time/followup answers, got ' + compared);

});

test('time and follow-up code contains no eval examples or fixed reply frames', () => {
  const strip = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const timeSrc = strip(readFileSync(new URL('../src/timefacts.js', import.meta.url), 'utf8'));
  const fuSrc = strip(readFileSync(new URL('../src/followups.js', import.meta.url), 'utf8'));
  for (const sample of ['the car used to be red', 'the jar was empty on Monday', 'Friday is before Monday', 'what about the jar', 'the box weighs 5 kg', 'DayOne']) {
    assert.equal(timeSrc.toLowerCase().includes(sample.toLowerCase()), false, 'timefacts.js has no corpus sample: ' + sample);
    assert.equal(fuSrc.toLowerCase().includes(sample.toLowerCase()), false, 'followups.js has no corpus sample: ' + sample);
  }
  for (const msg of ['I do not know that yet', 'That conflicts with what I know', 'Yes, ', 'No, ']) {
    assert.equal(timeSrc.includes(msg), false);
    assert.equal(fuSrc.includes(msg), false);
  }
});
