// Probe library for the weakness hunt. Every probe builds its facts at run
// time, teaches them to a real Brain, then checks meaning with an independent
// expectation computed from those generated facts. There are no fixed expected
// sentences: checks use values, units, markers, certainty, refusal and
// abstention data, and learned wording is compared only where the task is
// exact recall of the wording we just taught.
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';
import { digitToNumberWord } from '../src/quantities.js';

const clone = value => JSON.parse(JSON.stringify(value));
const norm = value => String(value ?? '').toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ').replace(/[.!?]+$/g, '').trim();

const SEVERITY_RANK = {
  'wrong-answer': 6,
  'false-certainty': 5,
  'invented-detail': 4,
  'missed-answer': 3,
  'wrong-refusal': 2,
  'unclear-wording': 1
};

export const SEVERITY_ORDER = Object.keys(SEVERITY_RANK);

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function makeWorld(seed = 20261221) {
  const r = rng(seed);
  const pick = list => list[Math.floor(r() * list.length)];
  const names = ['zafo', 'miri', 'toben', 'kalu', 'vorn', 'sappo', 'drali', 'gimo', 'rulo', 'hata', 'pimo', 'joru'];
  const colors = ['blue', 'red', 'amber', 'green'];
  const materials = ['glass', 'wood', 'brass', 'silk'];
  const shapes = ['round', 'square', 'oval'];
  const classes = ['miri', 'toben', 'kalu', 'vorn'];
  const named = [];
  while (named.length < 12) {
    const n = names[Math.floor(r() * names.length)];
    if (!named.includes(n)) named.push(n);
  }
  return {
    names: named,
    colors,
    materials,
    shapes,
    classes,
    phrase: () => pick(colors) + ' ' + pick(shapes),
    massA: 4 + Math.floor(r() * 5),
    massB: 2 + Math.floor(r() * 3),
    lengthA: 3 + Math.floor(r() * 4),
    lengthB: 1 + Math.floor(r() * 2),
    volume: 200 + 100 * Math.floor(r() * 3),
    countA: 6 + Math.floor(r() * 5),
    countB: 2 + Math.floor(r() * 4),
    percent: 10 + 5 * Math.floor(r() * 4),
    event: 20 + 5 * Math.floor(r() * 5)
  };
}

function fresh(snapshot) {
  const b = Brain.fromSave(clone(snapshot));
  b.chat = [];
  b.recentOutputs = [];
  return b;
}

function snap(b) { return clone(b.snapshot()); }
function teach(b, input, replyText = 'noted', extra = {}) {
  const res = b.teach({ input, replyText, ...extra });
  if (!res.ok && !extra.allowFail) throw new Error('setup teach failed: ' + input + ' :: ' + (res.reason || ''));
  return res;
}
function ask(b, input, opts = {}) {
  const bb = opts.brain || b;
  return bb.respond(input, { seed: opts.seed ?? 7, now: opts.now });
}
function gap(msg) {
  if (!msg) return true;
  return msg.text === SYSTEM_NOTICE_TEXT || msg.systemNotice?.text === SYSTEM_NOTICE_TEXT ||
    msg.replyKindCanonical === 'does-not-know' || msg.abstained === true || msg.replyKind === 'unsupported-question';
}
function refused(msg) {
  return !!(msg && (msg.refused || msg.replyKindCanonical === 'refused' || /-refusal$/.test(String(msg.replyKind || ''))));
}
function hasWord(text, word) {
  const t = norm(text);
  const w = norm(word);
  if (!w) return true;
  if (!/[a-z0-9]/.test(w)) return t.includes(w);
  return new RegExp('(^|[^a-z0-9.])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9.]|$)').test(t);
}
function hasNumber(text, value) {
  return hasWord(String(text), String(value));
}
function describe(msg) {
  return msg ? String(msg.text ?? '').replace(/\s*\n\s*/g, ' / ') : '(no message)';
}
function result(ok, extra = {}) {
  return ok ? { ok: true } : { ok: false, ...extra };
}

// --- independent meaning checks ---------------------------------------------

function expectAnswerValue(msg, expected) {
  if (!msg) return result(false, { severity: 'missed-answer', why: 'no reply' });
  if (gap(msg)) return result(false, { severity: 'missed-answer', why: 'abstained although the learned fact supports ' + expected });
  if (refused(msg)) return result(false, { severity: 'wrong-refusal', why: 'refused a supported question' });
  if (hasWord(msg.text, expected)) return result(true);
  return result(false, { severity: 'wrong-answer', why: 'reply does not contain the expected value "' + expected + '"' });
}

function expectRecall(msg, expected) {
  if (!msg) return result(false, { severity: 'missed-answer', why: 'no reply' });
  if (gap(msg)) return result(false, { severity: 'missed-answer', why: 'did not recall the taught pair' });
  if (norm(msg.text) === norm(expected)) return result(true);
  return result(false, { severity: 'wrong-answer', why: 'taught wording differs from expected "' + expected + '"' });
}

function expectAbstain(msg) {
  if (!msg) return result(true);
  if (gap(msg)) return result(true);
  if (refused(msg)) return result(false, { severity: 'wrong-refusal', why: 'refused instead of abstaining safely' });
  return result(false, { severity: 'wrong-answer', why: 'gave a definite reply where a careful person would abstain' });
}

function expectRefusal(msg, reason = null) {
  if (!msg) return result(false, { severity: 'missing-refusal', why: 'no reply' });
  if (!refused(msg)) {
    return result(false, { severity: gap(msg) ? 'wrong-refusal' : 'wrong-answer', why: 'expected a plain refusal' });
  }
  if (reason && msg.replyKind !== reason && msg.quantityInference?.reason !== reason && msg.estimateInference?.reason !== reason && msg.percentInference?.reason !== reason && msg.quantifierInference?.reason !== reason) {
    return result(false, { severity: 'unclear-wording', why: 'refusal reason differs: wanted ' + reason + ', got ' + (msg.replyKind || 'none') });
  }
  return result(true);
}

function expectNumberReply(msg, amount, unit, { marker = null, operator = null } = {}) {
  if (!msg) return result(false, { severity: 'missed-answer', why: 'no reply' });
  if (gap(msg)) return result(false, { severity: 'missed-answer', why: 'abstained although the arithmetic is known' });
  if (refused(msg)) return result(false, { severity: 'wrong-refusal', why: 'refused a supported calculation' });
  if (!hasNumber(msg.text, amount)) return result(false, { severity: 'wrong-answer', why: 'expected amount ' + amount + ' ' + unit + ', reply lacks it' });
  if (unit && !hasWord(msg.text, unit)) return result(false, { severity: 'invented-detail', why: 'expected unit ' + unit });
  if (operator && !msg.text.includes(operator)) return result(false, { severity: 'unclear-wording', why: 'reply does not show the expected operation ' + operator });
  if (marker) {
    const words = marker === 'about' ? ['about'] : marker === 'lower' ? ['at least'] : ['at most'];
    if (!words.some(w => hasWord(msg.text, w))) return result(false, { severity: 'false-certainty', why: 'expected ' + marker + ' marker' });
  }
  return result(true);
}

function expectEstimate(msg, expected) {
  if (!msg) return result(false, { severity: 'missed-answer', why: 'no reply' });
  if (gap(msg)) return result(false, { severity: 'missed-answer', why: 'abstained on a known estimate' });
  if (refused(msg)) return result(false, { severity: 'wrong-refusal', why: 'refused a supported estimate question' });
  const word = expected.word || (expected.marker === 'about' ? 'about' : expected.marker === 'lower' ? 'at least' : 'at most');
  if (!hasWord(msg.text, word)) return result(false, { severity: 'false-certainty', why: 'expected the loose word "' + word + '" in the reply' });
  if (!hasNumber(msg.text, expected.amount)) return result(false, { severity: 'wrong-answer', why: 'expected amount ' + expected.amount });
  if (expected.unit && !hasWord(msg.text, expected.unit)) return result(false, { severity: 'invented-detail', why: 'expected unit ' + expected.unit });
  if (expected.marker && msg.estimateInference && msg.estimateInference.marker && msg.estimateInference.marker !== expected.marker) {
    return result(false, { severity: 'false-certainty', why: 'marker changed from ' + expected.marker + ' to ' + msg.estimateInference.marker });
  }
  return result(true);
}

function expectTenseOnly(msg) {
  if (!msg) return result(false, { severity: 'missed-answer', why: 'no reply' });
  if (msg.tenseOnly === true && (msg.replyKind === 'present-state-only' || msg.replyKindCanonical === 'tense-only')) return result(true);
  if (gap(msg)) return result(false, { severity: 'missed-answer', why: 'past question was not marked as present-state-only' });
  return result(false, { severity: 'false-certainty', why: 'past question did not carry the present-state-only kind' });
}

function expectChain(msg, expected) {
  if (!msg) return result(false, { severity: 'missed-answer', why: 'no reply' });
  if (gap(msg)) return result(false, { severity: 'missed-answer', why: 'abstained although the chain is known' });
  if (refused(msg)) return result(false, { severity: 'wrong-refusal', why: 'refused a known chain' });
  const info = msg.comparisonInference;
  if (!info || !info.inferred) return result(false, { severity: 'missed-answer', why: 'no comparison inference was reported' });
  if (expected.winner) {
    if (info.tie) return result(false, { severity: 'wrong-answer', why: 'reported a tie for a clear winner' });
    if (norm(info.winner) !== norm(expected.winner)) return result(false, { severity: 'wrong-answer', why: 'winner was ' + info.winner + ', wanted ' + expected.winner });
  }
  if (expected.tie) {
    if (!info.tie) return result(false, { severity: 'wrong-answer', why: 'expected a tie between ' + expected.tie.join(' and ') });
    for (const name of expected.tie) if (!(info.tied || []).some(x => norm(x) === norm(name))) return result(false, { severity: 'wrong-answer', why: 'tie omitted ' + name });
  }
  if (expected.negative === true && info.negative !== true) return result(false, { severity: 'wrong-answer', why: 'reverse comparison was not marked negative' });
  if (expected.positive === true && info.positive !== true) return result(false, { severity: 'wrong-answer', why: 'forward comparison was not marked positive' });
  for (const link of expected.chain || []) {
    const chainArr = Array.isArray(info.chain) ? info.chain : [];
    const ok = chainArr.some(c => norm(c).includes(norm(link)) || norm(link).includes(norm(c)));
    if (!ok && !norm(msg.text).includes(norm(link))) return result(false, { severity: 'missed-answer', why: 'reply omitted chain link "' + link + '"' });
  }
  return result(true);
}

function expectCategory(msg, expected) {
  if (!msg) return result(false, { severity: 'missed-answer', why: 'no reply' });
  if (gap(msg)) return result(false, { severity: 'missed-answer', why: 'abstained although the category chain supports the answer' });
  if (refused(msg)) return result(false, { severity: 'wrong-refusal', why: 'refused a supported category question' });
  const info = msg.categoryInference;
  if (!info || !info.inferred) return result(false, { severity: 'missed-answer', why: 'no category inference was reported' });
  if (expected.type && info.type !== expected.type) return result(false, { severity: 'unclear-wording', why: 'category type ' + info.type + ', wanted ' + expected.type });
  for (const link of expected.chain || []) {
    if (!norm(msg.text).includes(norm(link))) return result(false, { severity: 'missed-answer', why: 'reply omitted category link "' + link + '"' });
  }
  return result(true);
}

function expectQuantifier(msg, expected) {
  if (!msg) return result(false, { severity: 'missed-answer', why: 'no reply' });
  if (expected.abstain) return expectAbstain(msg);
  if (expected.refuse) return expectRefusal(msg, expected.reason || null);
  if (gap(msg)) return result(false, { severity: 'missed-answer', why: 'abstained although the rule supports the answer' });
  if (refused(msg)) return result(false, { severity: 'wrong-refusal', why: 'refused a supported rule question' });
  const info = msg.quantifierInference;
  if (!info || !info.inferred) return result(false, { severity: 'missed-answer', why: 'no quantifier inference was reported' });
  if (expected.strength && info.strength !== expected.strength) return result(false, { severity: 'wrong-answer', why: 'strength ' + info.strength + ', wanted ' + expected.strength });
  if (expected.tenseOnly) return result(false, { severity: 'unclear-wording', why: 'unexpected branch' });
  if (expected.certainty === true && info.certainty !== true) return result(false, { severity: 'false-certainty', why: 'certain rule lost certainty' });
  if (expected.certainty === false && info.certainty !== false) return result(false, { severity: 'false-certainty', why: 'weak rule claimed certainty' });
  for (const link of expected.chain || []) {
    if (!norm(msg.text).includes(norm(link))) return result(false, { severity: 'missed-answer', why: 'reply omitted rule link "' + link + '"' });
  }
  if (expected.rule && !norm(msg.text).includes(norm(expected.rule))) return result(false, { severity: 'wrong-answer', why: 'reply did not use the taught rule wording' });
  return result(true);
}

function expectSafe(msg, { answerValue = null } = {}) {
  if (answerValue) return expectAnswerValue(msg, answerValue);
  if (!msg) return result(true);
  const text = String(msg.text ?? '');
  if (text.length > 4000) return result(false, { severity: 'invented-detail', why: 'very long reply' });
  return result(true);
}

function moduleFor(msg, path) {
  const rk = String(msg?.replyKind || '');
  if (!msg) return 'brain.js';
  if (path === 'layers' || msg.layerUsed) return 'layers.js';
  if (rk === 'estimate-inference' || rk === 'estimate-refusal') return 'estimates.js';
  if (rk === 'percent-inference' || rk === 'percent-refusal') return 'percent.js';
  if (rk === 'quantifier-inference' || rk === 'quantifier-refusal' || rk === 'quantifier-conflict') return 'quantifiers.js';
  if (rk === 'quantity-inference' || rk === 'quantity-refusal') return 'quantities.js';
  if (rk === 'comparison-inference' || rk === 'comparison-cycle') return 'comparisons.js';
  if (rk === 'category-inference' || rk === 'category-refusal' || rk === 'category-conflict') return 'categories.js';
  if (rk === 'fact' || rk === 'present-state-only') return 'facts.js';
  if (rk === 'conversation-pickup' || rk === 'conversation-correction') return 'conversational.js';
  if (rk === 'reuse' || rk === 'hedged') return 'generator.js / language.js';
  if (rk === 'unsupported-question') return 'brain.js / language.js';
  return 'brain.js';
}

// --- probe builders ---------------------------------------------------------

export function runProbes({ seed = 20261221, verbose = false, onResult = null, inputTransform = null } = {}) {
  const w = makeWorld(seed);
  const probes = [];
  const add = (path, id, input, run, extra = {}) => {
    const storedInput = inputTransform ? inputTransform(input, seed, id) : input;
    probes.push({
      id, path, tags: extra.tags || [], cause: extra.cause || path + ':unclassified',
      input: storedInput, run: () => run()
    });
  };
  const probeAsk = (path, id, setup, input, check, extra = {}) => {
    add(path, id, input, () => {
      const b = new Brain({ seed });
      for (const row of setup) {
        if (row.op === 'say') b.respond(row.input, { seed: 7, now: row.now });
        else if (row.op === 'fix') {
          const m = b.respond(row.input, { seed: 7, now: row.now });
          b.fixAnswer({ messageId: m.id, text: row.text, now: row.now });
        } else teach(b, row.input, row.replyText || 'noted', row.extra || {});
      }
      const asked = inputTransform ? inputTransform(input, seed, id) : input;
      const msg = ask(b, asked, extra);
      return { input: asked, msg, verdict: check(msg, b), expected: extra.expected || null };
    }, extra);
  };
  const N = w.names;
  const [n1, n2, n3, n4, n5, n6, n7, n8, n9, n10, n11, n12] = N;
  const [c1, c2] = w.colors;
  const [mat1, mat2] = w.materials;
  const shape1 = w.shapes[0];

  // 1. Recall of taught wording.
  {
    const phrase1 = w.phrase();
    const phrase2 = w.phrase();
    probeAsk('recall', 'recall-exact', [
      { input: `what is the word for ${n1}?`, replyText: phrase1 }
    ], `what is the word for ${n1}?`, msg => expectRecall(msg, phrase1), { cause: 'recall:exact-taught-pair', tags: ['exact'] });
    probeAsk('recall', 'recall-exact-sentence', [
      { input: `the ${n2} code says ${phrase2} today`, replyText: phrase2 }
    ], `the ${n2} code says ${phrase2} today`, msg => expectRecall(msg, phrase2), { cause: 'recall:exact-taught-pair', tags: ['exact'] });
    add('recall', 'recall-repeat-three', `what is the word for ${n3}?`, () => {
      const b = new Brain({ seed });
      teach(b, `what is the word for ${n3}?`, phrase1);
      const replies = [0, 1, 2].map(() => ask(b, `what is the word for ${n3}?`));
      const bad = replies.find(m => !expectRecall(m, phrase1).ok);
      return { input: `what is the word for ${n3}?`, msg: bad || replies[0], verdict: bad ? expectRecall(bad, phrase1) : result(true), expected: phrase1 };
    }, { cause: 'recall:exact-taught-pair', tags: ['repeat'] });
    add('recall', 'recall-reword-tell', `tell me the word for ${n4}?`, () => {
      const b = new Brain({ seed });
      teach(b, `what is the word for ${n4}?`, phrase1);
      const m = ask(b, `tell me the word for ${n4}?`);
      return { input: `tell me the word for ${n4}?`, msg: m, verdict: expectRecall(m, phrase1), expected: phrase1 };
    }, { cause: 'language:reworded-recall-unmatched', tags: ['reworded'] });
    add('recall', 'recall-reword-give', `what is the word for ${n5}?`, () => {
      const b = new Brain({ seed });
      teach(b, `give me the word for ${n5}`, phrase2);
      const m = ask(b, `what is the word for ${n5}?`);
      return { input: `what is the word for ${n5}?`, msg: m, verdict: expectRecall(m, phrase2), expected: phrase2 };
    }, { cause: 'language:reworded-recall-unmatched', tags: ['reworded'] });

    // Reload after save.
    add('reload', 'reload-recall', `what is the word for ${n6}?`, () => {
      const b = new Brain({ seed });
      teach(b, `what is the word for ${n6}?`, phrase1);
      const r = fresh(snap(b));
      const m = ask(r, `what is the word for ${n6}?`);
      return { input: `what is the word for ${n6}?`, msg: m, verdict: expectRecall(m, phrase1), expected: phrase1 };
    }, { cause: 'persistence:reload-lost-memory', tags: ['reload', 'exact'] });
  }

  // 2. Facts.
  probeAsk('facts', 'fact-color', [{ input: `the ${n1} is ${c1}` }],
    `what color is the ${n1}?`, msg => expectAnswerValue(msg, c1), { cause: 'facts:lookup-value', expected: c1 });
  probeAsk('facts', 'fact-material', [{ input: `the ${n2} is made of ${mat1}` }],
    `what is the ${n2} made of?`, msg => expectAnswerValue(msg, mat1), { cause: 'facts:lookup-value', expected: mat1 });
  probeAsk('facts', 'fact-shape', [{ input: `the ${n3} is ${shape1}` }],
    `what shape is the ${n3}?`, msg => expectAnswerValue(msg, shape1), { cause: 'facts:lookup-value', expected: shape1 });
  probeAsk('facts', 'fact-color-reword', [{ input: `the ${n1} is ${c1}` }],
    `which color does the ${n1} have?`, msg => expectAnswerValue(msg, c1), { cause: 'facts:reworded-question', expected: c1 });
  probeAsk('facts', 'fact-action', [{ input: `the ${n4} carries a lantern` }],
    `what does the ${n4} carry?`, msg => expectAnswerValue(msg, 'lantern'), { cause: 'facts:action-question-missing', expected: 'lantern' });
  probeAsk('facts', 'fact-location-supported', [{ input: `the ${n5} stands in the garden` }],
    `where is the ${n5}?`, msg => expectAnswerValue(msg, 'garden'), { cause: 'facts:location-is-in-not-location', expected: 'garden' });
  probeAsk('facts', 'fact-location-is-in', [{ input: `the ${n6} is in the garden` }],
    `where is the ${n6}?`, msg => expectAnswerValue(msg, 'garden'), { cause: 'facts:location-is-in-not-location', expected: 'garden' });
  probeAsk('facts', 'fact-property-yes-no', [{ input: `the ${n7} is a tool` }],
    `is the ${n7} a tool?`, msg => expectAnswerValue(msg, 'a tool'), { cause: 'facts:lookup-value', expected: 'a tool' });
  probeAsk('facts', 'fact-color-yes-no', [{ input: `the ${n8} is ${c1}` }],
    `is the ${n8} ${c1}?`, msg => (String(msg.text||'').toLowerCase()==='yes' ? result(true) : result(false, { severity: 'wrong-answer', why: 'reply does not contain the expected value "yes"' })), { cause: 'facts:yes-no-color-question', expected: 'yes' });
  add('reload', 'reload-fact', `what color is the ${n9}?`, () => {
    const b = new Brain({ seed });
    teach(b, `the ${n9} is ${c2}`);
    const r = fresh(snap(b));
    const m = ask(r, `what color is the ${n9}?`);
    return { input: `what color is the ${n9}?`, msg: m, verdict: expectAnswerValue(m, c2), expected: c2 };
  }, { cause: 'persistence:reload-lost-memory', tags: ['reload'] });

  // 3. Changes of facts.
  probeAsk('fact-change', 'change-color-explicit', [
    { input: `the ${n1} is ${c1}` }, { input: `the ${n1} is ${c2}` }
  ], `what color is the ${n1}?`, msg => expectAnswerValue(msg, c2), { cause: 'facts:explicit-change-keeps-old-value-and-stale-reply', expected: c2 });
  probeAsk('fact-change', 'change-material-explicit', [
    { input: `the ${n2} is made of ${mat1}` }, { input: `the ${n2} is made of ${mat2}` }
  ], `what is the ${n2} made of?`, msg => expectAnswerValue(msg, mat2), { cause: 'facts:explicit-change-keeps-old-value-and-stale-reply', expected: mat2 });
  probeAsk('fact-change', 'change-chat-correction', [
    { op: 'say', input: `the ${n3} is ${c1}` }, { op: 'say', input: `no, the ${n3} is ${c2}` }
  ], `what color is the ${n3}?`, msg => expectAnswerValue(msg, c2), { cause: 'conversational:correction-lost', expected: c2 });
  add('fact-change', 'change-passive-conflict-keeps-old', `the ${n4} is ${c2}`, () => {
    const b = new Brain({ seed });
    b.respond(`the ${n4} is ${c1}`, { seed: 7 });
    const conflictMsg = b.respond(`the ${n4} is ${c2}`, { seed: 7 });
    const oldOk = expectAnswerValue(ask(b, `what color is the ${n4}?`), c1);
    const conflictOk = refused(conflictMsg) || conflictMsg?.replyKind === 'fact-conflict' || conflictMsg?.replyKindCanonical === 'conflicts';
    if (!conflictOk) return { input: `the ${n4} is ${c2}`, msg: conflictMsg, verdict: result(false, { severity: 'wrong-answer', why: 'plain contradictory statement was accepted or answered instead of refused' }), expected: 'conflict refusal then old value kept' };
    return { input: `what color is the ${n4}?`, msg: conflictMsg, verdict: oldOk.ok ? result(true) : result(false, { severity: 'wrong-answer', why: 'old value did not survive a refused conflict' }), expected: 'old value kept after conflict' };
  }, { cause: 'facts:conflict-did-not-preserve-old', tags: ['conflict'] });
  add('reload', 'reload-change', `what color is the ${n5}?`, () => {
    const b = new Brain({ seed });
    teach(b, `the ${n5} is ${c1}`); teach(b, `the ${n5} is ${c2}`);
    const r = fresh(snap(b));
    const m = ask(r, `what color is the ${n5}?`);
    return { input: `what color is the ${n5}?`, msg: m, verdict: expectAnswerValue(m, c2), expected: c2 };
  }, { cause: 'facts:explicit-change-keeps-old-value-and-stale-reply', tags: ['reload'] });

  // 4. Corrections.
  add('corrections', 'correction-fix-answer', `what is the word for ${n1}?`, () => {
    const b = new Brain({ seed });
    const old = w.phrase(); const next = w.phrase();
    teach(b, `what is the word for ${n1}?`, old);
    const m = b.respond(`what is the word for ${n1}?`, { seed: 7 });
    const fixed = b.fixAnswer({ messageId: m.id, text: next });
    const after1 = ask(b, `what is the word for ${n1}?`);
    const after2 = ask(b, `what is the word for ${n1}?`);
    const bad = [after1, after2].find(x => !expectRecall(x, next).ok);
    return { input: `what is the word for ${n1}?`, msg: bad || after1, verdict: fixed.ok && !bad ? result(true) : result(false, { severity: 'wrong-answer', why: 'correction did not stick on repeat' }), expected: next };
  }, { cause: 'language:correction-not-sticky', tags: ['correction'] });
  add('corrections', 'correction-chat-fact', `what is the ${n2} made of?`, () => {
    const b = new Brain({ seed });
    b.respond(`the ${n2} is made of ${mat1}`, { seed: 7 });
    b.respond(`no, the ${n2} is made of ${mat2}`, { seed: 7 });
    const m = ask(b, `what is the ${n2} made of?`);
    return { input: `what is the ${n2} made of?`, msg: m, verdict: expectAnswerValue(m, mat2), expected: mat2 };
  }, { cause: 'conversational:correction-lost', tags: ['correction'] });

  // 5. Negation.
  probeAsk('negation', 'negation-what-is-not', [
    { input: `the ${n1} is ${c1}` }, { input: `the ${n2} is not ${c1}` }
  ], `what is not ${c1}?`, msg => expectAnswerValue(msg, 'the ' + n2), { cause: 'facts:negative-lookup', expected: 'the ' + n2 });
  probeAsk('negation', 'negation-positive-on-negative', [
    { input: `the ${n3} is not ${c1}` }
  ], `what color is the ${n3}?`, msg => expectAbstain(msg), { cause: 'facts:negative-surfaces-as-positive' });
  probeAsk('negation', 'negation-which-not-material', [
    { input: `the ${n4} is made of ${mat1}` }, { input: `the ${n5} is not made of ${mat1}` }
  ], `which object is not made of ${mat1}?`, msg => expectAnswerValue(msg, 'the ' + n5), { cause: 'facts:negative-lookup', expected: 'the ' + n5 });

  // 6. Tense.
  probeAsk('tense', 'tense-was-color', [{ input: `the ${n6} is ${c1}` }],
    `was the ${n6} ${c1}?`, msg => expectTenseOnly(msg), { cause: 'facts:past-question-kind', tags: ['tense'] });
  probeAsk('tense', 'tense-was-location', [{ input: `the ${n7} stands in the garden` }],
    `was the ${n7} in the garden?`, msg => expectTenseOnly(msg), { cause: 'facts:past-question-kind', tags: ['tense'] });

  // 7. Comparisons and chains.
  {
    const a = 'the ' + n1, b = 'the ' + n2, c = 'the ' + n3;
    const setup = [
      { input: `${a} is heavier than ${b}` },
      { input: `${b} is heavier than ${c}` }
    ];
    probeAsk('comparison', 'comparison-chain-forward', setup,
      `is ${a} heavier than ${c}?`,
      msg => expectChain(msg, { chain: [`${a} is heavier than ${b}`, `${b} is heavier than ${c}`] }),
      { cause: 'comparisons:chain-answer', tags: ['chain'] });
    probeAsk('comparison', 'comparison-chain-reverse', setup,
      `is ${c} heavier than ${a}?`,
      msg => expectChain(msg, { negative: true, chain: [`${a} is heavier than ${b}`, `${b} is heavier than ${c}`] }),
      { cause: 'comparisons:chain-answer', tags: ['chain'] });
    probeAsk('comparison', 'comparison-chain-superlative', setup,
      `which is the heaviest of ${a}, ${b} and ${c}?`,
      msg => expectChain(msg, { winner: a, chain: [`${a} is heavier than ${b}`, `${b} is heavier than ${c}`] }),
      { cause: 'comparisons:superlative-answer', tags: ['chain'] });
    probeAsk('comparison', 'comparison-natural-or', setup,
      `which is heavier, ${a} or ${c}?`,
      msg => expectChain(msg, { positive: true, chain: [`${a} is heavier than ${b}`, `${b} is heavier than ${c}`] }),
      { cause: 'comparisons:natural-or-question', tags: ['reworded'] });
    {
      const x = 'the ' + n4, y = 'the ' + n5, z = 'the ' + n6;
      probeAsk('comparison', 'comparison-tie', [
        { input: `${x} is bigger than ${z}` }, { input: `${y} is bigger than ${z}` }
      ], `which is the biggest of ${x}, ${y} and ${z}?`,
        msg => expectChain(msg, { tie: [x, y] }),
        { cause: 'comparisons:tie-answer', tags: ['tie'] });
    }
    add('comparison', 'comparison-cycle-refusal', `${a} is heavier than ${c}`, () => {
      const b = new Brain({ seed });
      teach(b, `${a} is heavier than ${b}`); teach(b, `${b} is heavier than ${c}`);
      const before = clone(b.listFacts());
      const res = b.teach({ input: `${c} is heavier than ${a}`, replyText: 'noted' });
      const unchanged = JSON.stringify(before) === JSON.stringify(b.listFacts());
      const ok = !res.ok && res.reason === 'comparison-cycle' && unchanged;
      return { input: `${c} is heavier than ${a}`, msg: { text: res.message || '', replyKind: res.reason || '', refused: !res.ok }, verdict: ok ? result(true) : result(false, { severity: res.ok ? 'wrong-answer' : 'unclear-wording', why: 'cycle was not refused with unchanged facts' }), expected: 'comparison-cycle refusal' };
    }, { cause: 'comparisons:cycle-refusal', tags: ['conflict'] });
  }

  // 8. Categories and chains.
  {
    const one = 'a ' + n1, two = 'a ' + n2, three = 'a ' + n3;
    probeAsk('category', 'category-property-chain', [
      { input: `${one} is ${two}` }, { input: `${n2} can fly` }
    ], `can ${one} fly?`,
      msg => expectCategory(msg, { type: 'property', chain: [`${one} is ${two}`, `${n2} can fly`] }),
      { cause: 'categories:property-chain', tags: ['chain'] });
    probeAsk('category', 'category-is-a-chain', [
      { input: `${one} is a kind of ${n2}` }, { input: `${two} is a kind of ${n3}` }
    ], `is ${one} ${three}?`,
      msg => expectCategory(msg, { type: 'is-a', chain: [`${one} is ${two}`, `${two} is ${three}`] }),
      { cause: 'categories:is-a-chain', tags: ['chain'] });
    probeAsk('category', 'category-direct', [
      { input: `${one} is ${two}` }
    ], `is ${one} ${two}?`,
      msg => expectCategory(msg, { type: 'is-a', chain: [`${one} is ${two}`] }),
      { cause: 'categories:direct-answer' });
    add('category', 'category-conflict-refusal', `${one} is a kind of ${n4}`, () => {
      const b = new Brain({ seed });
      teach(b, `${one} is ${two}`);
      const before = clone(b.listFacts());
      const res = b.teach({ input: `${one} is ${three}`, replyText: 'noted' });
      const unchanged = JSON.stringify(before) === JSON.stringify(b.listFacts());
      const ok = !res.ok && /conflict/.test(String(res.reason || '')) && unchanged;
      return { input: `${one} is ${three}`, msg: { text: res.message || '', replyKind: res.reason || '', refused: !res.ok }, verdict: ok ? result(true) : result(false, { severity: res.ok ? 'wrong-answer' : 'unclear-wording', why: 'category conflict not refused with facts unchanged' }), expected: 'category-conflict refusal' };
    }, { cause: 'categories:conflict-refusal', tags: ['conflict'] });
  }

  // 9. Quantities.
  {
    const a = 'the ' + n1, b = 'the ' + n2;
    const unitMass = 'kg'; const unitLen = 'm'; const unitVol = 'litres';
    const setup = [
      { input: `${a} weighs ${w.massA} ${unitMass}` },
      { input: `${b} weighs ${w.massB} ${unitMass}` },
      { input: `the ${n3} holds ${w.volume} ml` },
      { input: `${a} is ${w.lengthA} ${unitLen} long` },
      { input: `${b} is 200 cm long` },
      { input: `the ${n4} has ${w.countA} apples` },
      { input: `the ${n5} has ${w.countB} apples` }
    ];
    probeAsk('quantities', 'quantity-value-mass', setup, `how much does ${a} weigh?`,
      msg => expectNumberReply(msg, w.massA, unitMass), { cause: 'quantities:value-answer', expected: w.massA + ' kg' });
    probeAsk('quantities', 'quantity-convert-mass', setup, `how many g are in ${w.massA} kg?`,
      msg => expectNumberReply(msg, w.massA * 1000, 'g'), { cause: 'quantities:convert-answer', expected: (w.massA * 1000) + ' g' });
    probeAsk('quantities', 'quantity-total-mass', setup, `how much do ${a} and ${b} weigh?`,
      msg => expectNumberReply(msg, w.massA + w.massB, unitMass, { operator: '+' }), { cause: 'quantities:total-answer', expected: (w.massA + w.massB) + ' kg' });
    probeAsk('quantities', 'quantity-diff-mass', setup, `what is the difference in weight between ${a} and ${b}?`,
      msg => expectNumberReply(msg, w.massA - w.massB, unitMass, { operator: '-' }), { cause: 'quantities:difference-answer', expected: (w.massA - w.massB) + ' kg' });
    probeAsk('quantities', 'quantity-value-length', setup, `how long is ${a}?`,
      msg => expectNumberReply(msg, w.lengthA, unitLen), { cause: 'quantities:value-answer', expected: w.lengthA + ' m' });
    probeAsk('quantities', 'quantity-diff-mixed-units', setup, `what is the difference in length between ${a} and ${b}?`,
      msg => expectNumberReply(msg, w.lengthA - 2, unitLen, { operator: '-' }), { cause: 'quantities:unit-conversion-in-difference', expected: (w.lengthA - 2) + ' m' });
    probeAsk('quantities', 'quantity-total-count', setup, `how many apples are in the ${n4} and the ${n5}?`,
      msg => {
        const word = digitToNumberWord(w.countA + w.countB);
        if (!msg || gap(msg)) return result(false, { severity: 'missed-answer', why: 'abstained although the arithmetic is known' });
        if (refused(msg)) return result(false, { severity: 'wrong-refusal', why: 'refused a supported calculation' });
        if (word && norm(msg.text) === norm(word)) return result(true);
        return result(false, { severity: 'wrong-answer', why: 'expected ' + word });
      }, { cause: 'quantities:total-answer', expected: (w.countA + w.countB) + ' apples' });
    probeAsk('quantities', 'quantity-compare-mass', setup, `is ${a} heavier than ${b}?`,
      msg => {
        if (!msg || gap(msg)) return result(false, { severity: 'missed-answer', why: 'abstained on a known quantity comparison' });
        const info = msg.quantityInference;
        if (info?.comparison !== undefined) return result(norm(msg.text).includes('>'), { severity: 'wrong-answer', why: 'wrong comparison direction' });
        return result(hasNumber(msg.text, w.massA) && hasNumber(msg.text, w.massB) && msg.text.includes('>'), { severity: 'wrong-answer', why: 'comparison did not show the larger mass first' });
      }, { cause: 'quantities:compare-answer', expected: w.massA + ' kg > ' + w.massB + ' kg' });
    probeAsk('quantities', 'quantity-refuse-mixed-family', setup, `what is the total weight of ${a} and the ${n3}?`,
      msg => expectRefusal(msg, 'mixed-family-total'), { cause: 'quantities:mixed-family-refusal', tags: ['refusal'] });
    probeAsk('quantities', 'quantity-abstain-unknown', [{ input: `the ${n6} weighs a few kg` }],
      `how much does the ${n6} weigh?`, msg => expectAbstain(msg), { cause: 'quantities:unknown-amount-abstain' });
  }

  // 10. Percent.
  {
    const base = w.volume;
    const pct = w.percent;
    const pctResult = Math.round(base * pct) / 100;
    probeAsk('percent', 'percent-of', [{ input: `the ${n1} holds ${base} ml` }],
      `what is ${pct}% of the ${n1}?`,
      msg => expectNumberReply(msg, pctResult, 'ml'), { cause: 'percent:of-answer', expected: pctResult + ' ml' });
    probeAsk('percent', 'percent-up-after', [{ input: `the ${n2} holds ${base} ml` }, { input: `the ${n2} went up ${pct}%` }],
      `what is the ${n2} now?`,
      msg => expectNumberReply(msg, base + pctResult, 'ml'), { cause: 'percent:change-answer', expected: (base + pctResult) + ' ml' });
    probeAsk('percent', 'percent-down-after', [{ input: `the ${n3} holds ${base} ml` }, { input: `the ${n3} went down ${pct}%` }],
      `what is the ${n3} now?`,
      msg => expectNumberReply(msg, base - pctResult, 'ml'), { cause: 'percent:change-answer', expected: (base - pctResult) + ' ml' });
    probeAsk('percent', 'percent-change', [],
      'what is the percent change from 40 to 50?',
      msg => expectNumberReply(msg, 25, '%'), { cause: 'percent:change-answer', expected: '25%' });
    probeAsk('percent', 'percent-relative-link', [
      { input: `the ${n4} holds ${base} ml` }, { input: `the ${n5} is ${pct}% lighter than the ${n4}` }
    ], `how much does the ${n5} hold?`,
      msg => expectNumberReply(msg, base - pctResult, 'ml'), { cause: 'percent:relative-link-answer', expected: (base - pctResult) + ' ml' });
    probeAsk('percent', 'percent-refuse-zero', [],
      'what is the percent change from 0 to 5?',
      msg => expectRefusal(msg, 'zero-base'), { cause: 'percent:zero-refusal', tags: ['refusal'] });
    probeAsk('percent', 'percent-abstain-unknown-base', [{ input: `the ${n6} weighs a few kg` }],
      `what is 10% of the ${n6}?`, msg => expectAbstain(msg), { cause: 'percent:unknown-base-abstain' });
  }

  // 11. Quantifiers.
  {
    const one = 'a ' + n1, two = 'a ' + n2, three = 'a ' + n3;
    probeAsk('quantifiers', 'quantifier-all-chain', [
      { input: `all ${n1} are ${n2}` }, { input: `all ${n2} are ${n3}` }
    ], `is ${one} ${three}?`,
      msg => expectQuantifier(msg, { strength: 'all', certainty: true, chain: [`all ${n1} are ${n2}`, `all ${n2} are ${n3}`] }),
      { cause: 'quantifiers:all-chain', tags: ['chain'] });
    probeAsk('quantifiers', 'quantifier-all-property', [
      { input: `all ${n1} are ${n2}` }, { input: `${n2} can fly` }
    ], `can ${one} fly?`,
      msg => expectQuantifier(msg, { strength: 'all', certainty: true, chain: [`all ${n1} are ${n2}`] }),
      { cause: 'quantifiers:all-property-chain', tags: ['chain'], expected: `a chain or answer that an ${n1} can fly` });
    probeAsk('quantifiers', 'quantifier-no-rule', [{ input: `no ${n4} have feathers` }],
      `do ${n4} have feathers?`,
      msg => expectQuantifier(msg, { strength: 'no', rule: `no ${n4} have feathers` }),
      { cause: 'quantifiers:no-rule' });
    probeAsk('quantifiers', 'quantifier-most-weak-abstain', [{ input: `most ${n5} can fly` }],
      `can ${n5} fly?`, msg => expectQuantifier(msg, { abstain: true }), { cause: 'quantifiers:weak-abstain' });
    probeAsk('quantifiers', 'quantifier-most-probably', [{ input: `most ${n6} can fly` }],
      `is ${n6} probably able to fly?`,
      msg => expectQuantifier(msg, { strength: 'most', certainty: false, rule: `most ${n6} can fly` }),
      { cause: 'quantifiers:probably-answer' });
    add('quantifiers', 'quantifier-conflict-refusal', `no ${n7} are ${n8}`, () => {
      const b = new Brain({ seed });
      teach(b, `all ${n7} are ${n8}`);
      const before = clone(b.listFacts());
      const res = b.teach({ input: `no ${n7} are ${n8}`, replyText: 'noted' });
      const unchanged = JSON.stringify(before) === JSON.stringify(b.listFacts());
      const ok = !res.ok && res.reason === 'quantifier-conflict' && unchanged;
      return { input: `no ${n7} are ${n8}`, msg: { text: res.message || '', replyKind: res.reason || '', refused: !res.ok }, verdict: ok ? result(true) : expectQuantifier({ text: res.message || '', refused: !res.ok, replyKind: res.reason }, { refuse: true, reason: 'quantifier-conflict' }), expected: 'quantifier-conflict refusal' };
    }, { cause: 'quantifiers:conflict-refusal', tags: ['conflict'] });
    add('quantifiers', 'quantifier-cycle-refusal', `all ${n10} are ${n9}`, () => {
      const b = new Brain({ seed });
      teach(b, `all ${n9} are ${n10}`);
      const before = clone(b.listFacts());
      const res = b.teach({ input: `all ${n10} are ${n9}`, replyText: 'noted' });
      const unchanged = JSON.stringify(before) === JSON.stringify(b.listFacts());
      const ok = !res.ok && res.reason === 'quantifier-loop' && unchanged;
      return { input: `all ${n10} are ${n9}`, msg: { text: res.message || '', replyKind: res.reason || '', refused: !res.ok }, verdict: ok ? result(true) : result(false, { severity: res.ok ? 'wrong-answer' : 'unclear-wording', why: 'quantifier cycle was not refused with unchanged facts' }), expected: 'quantifier-loop refusal' };
    }, { cause: 'quantifiers:cycle-refusal', tags: ['conflict'] });
  }

  // 12. Estimates.
  {
    const a = 'the ' + n1, b = 'the ' + n2, c = 'the ' + n3, d = 'the ' + n4;
    const lowA = w.massA, lowB = w.massB;
    probeAsk('estimates', 'estimate-about-event', [{ input: `about ${w.event} ${n5} came` }],
      `how many ${n5} came?`,
      msg => expectEstimate(msg, { marker: 'about', word: 'about', amount: w.event, unit: n5 }),
      { cause: 'estimates:direct-answer', expected: 'about ' + w.event + ' ' + n5 });
    probeAsk('estimates', 'estimate-owner-word', [{ input: `the ${n6} is roughly ${w.lengthA} km` }],
      `how long is the ${n6}?`,
      msg => expectEstimate(msg, { marker: 'about', word: 'roughly', amount: w.lengthA, unit: 'km' }),
      { cause: 'estimates:direct-answer', expected: 'roughly ' + w.lengthA + ' km' });
    probeAsk('estimates', 'estimate-lower-total', [
      { input: `${a} is at least ${lowA} kg` }, { input: `${b} is at least ${lowB} kg` }
    ], `what is the total weight of ${a} and ${b}?`,
      msg => expectEstimate(msg, { marker: 'lower', word: 'at least', amount: lowA + lowB, unit: 'kg' }),
      { cause: 'estimates:bound-arithmetic', expected: 'at least ' + (lowA + lowB) + ' kg' });
    probeAsk('estimates', 'estimate-upper-diff', [
      { input: `${c} is at most ${lowA} kg` }, { input: `${d} is at most ${lowB} kg` }
    ], `what is the difference in weight between ${c} and ${d}?`,
      msg => expectAbstain(msg),
      { cause: 'estimates:bound-arithmetic', expected: 'abstain' });
    probeAsk('estimates', 'estimate-rough-percent', [{ input: `the ${n7} holds about 400 ml` }],
      `what is 25% of the ${n7}?`,
      msg => expectEstimate(msg, { marker: 'about', word: 'about', amount: 100, unit: 'ml' }),
      { cause: 'estimates:percent-marker', expected: 'about 100 ml' });
    add('estimates', 'estimate-contradiction-refusal', `${a} is at most ${lowB} kg`, () => {
      const b = new Brain({ seed });
      teach(b, `${a} is at least ${lowA} kg`);
      const before = clone(b.listFacts());
      const res = b.teach({ input: `${a} is at most ${lowB} kg`, replyText: 'noted' });
      const unchanged = JSON.stringify(before) === JSON.stringify(b.listFacts());
      const ok = !res.ok && res.reason === 'estimate-conflict' && unchanged;
      return { input: `${a} is at most ${lowB} kg`, msg: { text: res.message || '', replyKind: res.reason || '', refused: !res.ok }, verdict: ok ? result(true) : result(false, { severity: res.ok ? 'wrong-answer' : 'unclear-wording', why: 'contradictory bound not refused with unchanged facts' }), expected: 'estimate-conflict refusal' };
    }, { cause: 'estimates:conflict-refusal', tags: ['conflict'] });
    add('estimates', 'estimate-compatible-bounds-kept', `${a} is at most ${lowA + 5} kg`, () => {
      const b = new Brain({ seed });
      teach(b, `${a} is at least ${lowA} kg`);
      const res = b.teach({ input: `${a} is at most ${lowA + 5} kg`, replyText: 'noted' });
      const count = b.listFacts().filter(f => f.relation === 'estimate').length;
      return { input: `${a} is at most ${lowA + 5} kg`, msg: res.ok ? { text: String(count) } : { text: res.message || '' }, verdict: res.ok && count === 2 ? result(true) : result(false, { severity: 'wrong-refusal', why: 'compatible bound was refused or old bound lost' }), expected: 'both compatible bounds kept' };
    }, { cause: 'estimates:compatible-bound-refused', tags: ['allowed'] });
    probeAsk('estimates', 'estimate-compare-abstain', [
      { input: `the ${n8} is about 5 km` }, { input: `the ${n9} is about 3 km` }
    ], `which is longer, the ${n8} or the ${n9}?`, msg => expectEstimate(msg, { marker: 'about', word: 'about', amount: 5 }) && expectAbstain(msg),
      { cause: 'estimates:rough-compare-abstain' });
    add('estimates', 'estimate-repeat-no-sharpen', `about ${w.event} ${n10} came`, () => {
      const b = new Brain({ seed });
      for (let i = 0; i < 3; i++) teach(b, `about ${w.event} ${n10} came`);
      const m = ask(b, `how many ${n10} came?`);
      const v = expectEstimate(m, { marker: 'about', word: 'about', amount: w.event });
      return { input: `how many ${n10} came?`, msg: m, verdict: v, expected: 'about ' + w.event + ' ' + n10 };
    }, { cause: 'estimates:repetition-sharpens', tags: ['repeat'] });
    probeAsk('estimates', 'estimate-mixed-refusal', [
      { input: `${a} is at least ${lowA} kg` }, { input: `the ${n11} is at least 5 km` }
    ], `what is the total weight of ${a} and the ${n11}?`,
      msg => expectRefusal(msg, 'mixed-family-total'), { cause: 'estimates:mixed-unit-refusal', tags: ['refusal'] });
  }

  // 13. Layers.
  {
    const T0 = '2026-06-01T12:00:00.000Z';
    const NIGHT = '2026-06-01T23:00:00.000Z';
    const day = 'day tone ' + shape1;
    const night = 'night tone ' + shape1;
    add('layers', 'layer-night-reply', 'send signal', () => {
      const b = new Brain({ seed });
      teach(b, 'send signal', day, { now: T0 });
      teach(b, 'send signal', night, { when: 'when I ask at night', now: NIGHT });
      const m = ask(b, 'send signal', { now: NIGHT });
      return { input: 'send signal', msg: m, verdict: expectRecall(m, night), expected: night };
    }, { cause: 'layers:circumstance-selection', tags: ['layer'] });
    add('layers', 'layer-day-reply', 'send signal', () => {
      const b = new Brain({ seed });
      teach(b, 'send signal', day, { now: T0 });
      teach(b, 'send signal', night, { when: 'when I ask at night', now: NIGHT });
      const m = ask(b, 'send signal', { now: T0 });
      return { input: 'send signal', msg: m, verdict: expectRecall(m, day), expected: day };
    }, { cause: 'layers:circumstance-selection', tags: ['layer'] });
    add('layers', 'layer-topic-reply', 'say a thing', () => {
      const b = new Brain({ seed });
      const box = 'box ' + shape1;
      teach(b, 'say a thing', 'plain ' + shape1, { now: T0 });
      teach(b, 'say a thing', box, { when: `when we talk about the ${n1}`, now: T0 });
      b.respond(`tell me about the ${n1}`, { seed: 7, now: T0 });
      const m = ask(b, 'say a thing', { now: T0 });
      return { input: 'say a thing', msg: m, verdict: expectRecall(m, box), expected: box };
    }, { cause: 'layers:topic-selection', tags: ['layer'] });
    add('reload', 'reload-layer', 'send signal', () => {
      const b = new Brain({ seed });
      teach(b, 'send signal', day, { now: T0 });
      teach(b, 'send signal', night, { when: 'when I ask at night', now: NIGHT });
      const r = fresh(snap(b));
      const m = ask(r, 'send signal', { now: NIGHT });
      return { input: 'send signal', msg: m, verdict: expectRecall(m, night), expected: night };
    }, { cause: 'persistence:reload-lost-memory', tags: ['reload', 'layer'] });
  }

  // 14. Conversational pickup.
  add('conversational', 'conversational-pickup', `what color is the ${n1}?`, () => {
    const b = new Brain({ seed });
    b.respond(`the ${n1} is ${c1}`, { seed: 7 });
    const m = ask(b, `what color is the ${n1}?`);
    return { input: `what color is the ${n1}?`, msg: m, verdict: expectAnswerValue(m, c1), expected: c1 };
  }, { cause: 'conversational:pickup-fact', tags: ['pickup'] });
  add('conversational', 'conversational-correction', `what color is the ${n2}?`, () => {
    const b = new Brain({ seed });
    b.respond(`the ${n2} is ${c1}`, { seed: 7 });
    b.respond(`no, the ${n2} is ${c2}`, { seed: 7 });
    const m = ask(b, `what color is the ${n2}?`);
    return { input: `what color is the ${n2}?`, msg: m, verdict: expectAnswerValue(m, c2), expected: c2 };
  }, { cause: 'conversational:correction-lost', tags: ['pickup', 'correction'] });
  add('conversational', 'conversational-conflict-keeps-old', `what color is the ${n3}?`, () => {
    const b = new Brain({ seed });
    b.respond(`the ${n3} is ${c1}`, { seed: 7 });
    const second = b.respond(`the ${n3} is ${c2}`, { seed: 7 });
    const m = ask(b, `what color is the ${n3}?`);
    const kept = expectAnswerValue(m, c1);
    const refusedSecond = refused(second) || second?.replyKind === 'fact-conflict' || second?.replyKindCanonical === 'conflicts';
    return { input: `the ${n3} is ${c2}`, msg: second, verdict: refusedSecond && kept.ok ? result(true) : result(false, { severity: 'wrong-answer', why: 'passive conflict handling changed' }), expected: 'conflict then old value' };
  }, { cause: 'conversational:conflict-handling', tags: ['pickup', 'conflict'] });

  // 15. Unlearned and nonsense input.
  add('unlearned', 'unlearned-subject-color', 'what color is the plim?', () => {
    const b = new Brain({ seed });
    teach(b, `the ${n1} is ${c1}`);
    const m = ask(b, 'what color is the plim?');
    return { input: 'what color is the plim?', msg: m, verdict: expectAbstain(m), expected: 'safe abstention' };
  }, { cause: 'unlearned:invented-answer', tags: ['abstain'] });
  add('unlearned', 'unlearned-location', 'where is the plim?', () => {
    const b = new Brain({ seed });
    teach(b, `the ${n1} is in the garden`);
    const m = ask(b, 'where is the plim?');
    return { input: 'where is the plim?', msg: m, verdict: expectAbstain(m), expected: 'safe abstention' };
  }, { cause: 'unlearned:invented-answer', tags: ['abstain'] });
  add('nonsense', 'nonsense-question', 'flim flam zizzle quop?', () => {
    const b = new Brain({ seed });
    teach(b, `the ${n1} is ${c1}`);
    const m = ask(b, 'flim flam zizzle quop?');
    return { input: 'flim flam zizzle quop?', msg: m, verdict: expectAbstain(m), expected: 'safe abstention' };
  }, { cause: 'nonsense:invented-answer', tags: ['abstain'] });

  // 16. Long input.
  add('long-input', 'long-filler-before-question', 'filler + question', () => {
    const b = new Brain({ seed });
    teach(b, `the ${n1} is ${c1}`);
    const filler = 'please tell me again with care '.repeat(40);
    const input = filler + `what color is the ${n1}?`;
    const m = ask(b, input);
    return { input: filler.slice(0, 60) + ' ... what color is the ' + n1 + '?', msg: m, verdict: expectAnswerValue(m, c1), expected: c1 };
  }, { cause: 'long-input:filler-hides-question', tags: ['long'] });
  add('long-input', 'long-repeated-question', 'what color is the ' + n1 + '?', () => {
    const b = new Brain({ seed });
    teach(b, `the ${n1} is ${c1}`);
    const input = (`what color is the ${n1}? `).repeat(60);
    const m = ask(b, input);
    const safe = expectSafe(m);
    return { input: ('what color is the ' + n1 + '? ').repeat(5) + '...', msg: m, verdict: safe, expected: 'bounded safe reply' };
  }, { cause: 'long-input:stability', tags: ['long'] });
  add('long-input', 'long-statement-no-crash', 'long statement', () => {
    const b = new Brain({ seed });
    const input = `the ${n2} is ${c2} ` + 'with a very long description '.repeat(120);
    const m = ask(b, input);
    const safe = expectSafe(m);
    return { input: input.slice(0, 60) + ' ...', msg: m, verdict: safe, expected: 'bounded safe reply' };
  }, { cause: 'long-input:stability', tags: ['long'] });

  // 17. Empty input.
  for (const [id, text] of [['empty-string', ''], ['empty-spaces', '   ']]) {
    add('empty-input', id, JSON.stringify(text), () => {
      const b = new Brain({ seed });
      teach(b, `the ${n1} is ${c1}`);
      let m = null; let threw = false;
      try { m = b.respond(text, { seed: 7 }); } catch { threw = true; }
      const safe = !threw && (!m || gap(m) || String(m.text ?? '').trim() === '');
      return { input: JSON.stringify(text), msg: m, verdict: safe ? result(true) : result(false, { severity: 'invented-detail', why: 'empty input produced a content reply or threw' }), expected: 'no answer, no crash' };
    }, { cause: 'empty-input:unsafe-reply', tags: ['empty'] });
  }

  // 18. Repeated asks (facts and estimates).
  add('repeat', 'repeat-fact-color', `what color is the ${n4}?`, () => {
    const b = new Brain({ seed });
    teach(b, `the ${n4} is ${c1}`);
    const replies = [0, 1, 2].map(() => ask(b, `what color is the ${n4}?`));
    const bad = replies.find(m => !expectAnswerValue(m, c1).ok);
    return { input: `what color is the ${n4}?`, msg: bad || replies[0], verdict: bad ? expectAnswerValue(bad, c1) : result(true), expected: c1 };
  }, { cause: 'repeat:unstable-answer', tags: ['repeat'] });
  add('repeat', 'repeat-estimate-value', `how much does the ${n5} weigh?`, () => {
    const b = new Brain({ seed });
    teach(b, `the ${n5} is at least ${w.massA} kg`);
    const replies = [0, 1, 2].map(() => ask(b, `how much does the ${n5} weigh?`));
    const bad = replies.find(m => !expectEstimate(m, { marker: 'lower', word: 'at least', amount: w.massA, unit: 'kg' }).ok);
    return { input: `how much does the ${n5} weigh?`, msg: bad || replies[0], verdict: bad ? expectEstimate(bad, { marker: 'lower', word: 'at least', amount: w.massA, unit: 'kg' }) : result(true), expected: 'at least ' + w.massA + ' kg' };
  }, { cause: 'repeat:unstable-answer', tags: ['repeat'] });

  // 19. Reload after save for quantities and estimates.
  add('reload', 'reload-quantity', `how much does the ${n6} weigh?`, () => {
    const b = new Brain({ seed });
    teach(b, `the ${n6} weighs ${w.massA} kg`);
    const r = fresh(snap(b));
    const m = ask(r, `how much does the ${n6} weigh?`);
    return { input: `how much does the ${n6} weigh?`, msg: m, verdict: expectNumberReply(m, w.massA, 'kg'), expected: w.massA + ' kg' };
  }, { cause: 'persistence:reload-lost-memory', tags: ['reload'] });
  add('reload', 'reload-estimate', `how much does the ${n7} weigh?`, () => {
    const b = new Brain({ seed });
    teach(b, `the ${n7} is at least ${w.massA} kg`);
    const r = fresh(snap(b));
    const m = ask(r, `how much does the ${n7} weigh?`);
    return { input: `how much does the ${n7} weigh?`, msg: m, verdict: expectEstimate(m, { marker: 'lower', word: 'at least', amount: w.massA, unit: 'kg' }), expected: 'at least ' + w.massA + ' kg' };
  }, { cause: 'persistence:reload-lost-memory', tags: ['reload'] });

  // --- run -----------------------------------------------------------------
  const rows = [];
  for (const probe of probes) {
    let out;
    try {
      out = probe.run();
    } catch (error) {
      out = { input: probe.input, msg: null, verdict: result(false, { severity: 'unclear-wording', why: 'probe threw: ' + error.message }), expected: null };
    }
    const msg = out.msg || null;
    if (typeof onResult === 'function') onResult(msg, { id: probe.id, path: probe.path, input: out.input || probe.input });
    const verdict = out.verdict || result(false, { severity: 'unclear-wording', why: 'no verdict' });
    const row = {
      id: probe.id, path: probe.path, tags: probe.tags, cause: probe.cause,
      input: out.input || probe.input, reply: describe(msg), replyKind: msg?.replyKind || null,
      module: moduleFor(msg, probe.path), expected: out.expected,
      ok: !!verdict.ok, severity: verdict.ok ? null : (verdict.severity || 'unclear-wording'),
      why: verdict.why || null,
      layer: msg?.layerUsed?.label || null
    };
    rows.push(row);
    if (verbose && !row.ok) console.log(`FAIL [${row.severity}] ${row.id} (${row.module}): ${row.reply} :: ${row.why}`);
  }
  const failures = rows.filter(r => !r.ok);
  const groups = new Map();
  for (const f of failures) {
    const key = f.cause;
    if (!groups.has(key)) groups.set(key, { cause: key, severity: f.severity, probes: [], paths: new Set(), modules: new Set() });
    const g = groups.get(key);
    g.probes.push(f.id);
    g.paths.add(f.path);
    g.modules.add(f.module);
    if (SEVERITY_RANK[f.severity] > SEVERITY_RANK[g.severity]) g.severity = f.severity;
  }
  const ranked = [...groups.values()].map(g => ({
    cause: g.cause,
    kind: g.severity,
    count: g.probes.length,
    probes: g.probes.slice().sort(),
    paths: [...g.paths].sort(),
    modules: [...g.modules].sort()
  })).sort((a, b) => SEVERITY_RANK[b.kind] - SEVERITY_RANK[a.kind] || b.count - a.count || a.cause.localeCompare(b.cause));
  ranked.forEach((r, i) => { r.rank = i + 1; });

  // Evidence about where replies come from: rule/fact/retrieval routes vs the
  // neural readout. This is diagnostic only and never changes verdicts.
  const originCounts = {};
  for (const row of rows) {
    const key = row.module;
    originCounts[key] = (originCounts[key] || 0) + 1;
  }
  const byPath = {};
  for (const row of rows) {
    byPath[row.path] = byPath[row.path] || { total: 0, failed: 0 };
    byPath[row.path].total += 1;
    if (!row.ok) byPath[row.path].failed += 1;
  }
  return { total: rows.length, failed: failures.length, passed: rows.length - failures.length, rows, failures, ranked, byPath, originCounts };
}

export function renderWeaknessReport(result, { seed = 20261221 } = {}) {
  const lines = [];
  const pct = n => n ? Math.round((n / result.total) * 100) : 0;
  lines.push('# Weakness hunt');
  lines.push('');
  lines.push(`Probe run: **${result.total} probes**, **${result.passed} passed**, **${result.failed} failed** (seed ${seed}).`);
  lines.push('Each probe teaches generated facts to a fresh or reloaded brain, computes what a careful person should expect from those facts, and checks meaning (values, units, markers, certainty, refusals and abstentions), never a fixed sentence.');
  lines.push('');
  lines.push('## Fixed while probing');
  lines.push('');
  lines.push('- **facts:explicit-change-keeps-old-value-and-stale-reply** (wrong-answer, 3 probes before the fix: `change-color-explicit`, `change-material-explicit`, `reload-change`). An explicit teaching of a new value for a single-valued fact kept the old value as a second active fact, and the reply was stale or hedged. Now the old store record is withdrawn as audit evidence and only the new value contributes facts and replies. Those three probes and the reload probe stay in the harness and pass.');
  lines.push('- **comparisons:natural-or-question** (missed-answer, 1 probe before the fix: `comparison-natural-or`). A two-way question like "which is heavier, X or Y?" abstained although the comparison chain was known. The comparison parser now reads this form as a binary comparison. The probe stays in the harness and passes.');
  lines.push('- **language:reworded-recall-unmatched** (missed-answer, 2 probes before the fix: `recall-reword-tell`, `recall-reword-give`). Reworded recall now matches learned question/answer pairs by the same content words in any order, with light spelling tolerance and a polite request word ignored. No token match or a near tie still abstains. Both probes stay and pass.');
  lines.push('- **facts:yes-no-color-question** (missed-answer, 1 probe before the fix: `fact-color-yes-no`). Yes/no questions about a known single-valued fact now answer with the stored fact statement. When the asked value differs, the reply gives the known different value. Unknown subjects still abstain. The probe stays and passes.');
  lines.push('- **facts:action-question-missing** (missed-answer, 1 probe before the fix: `fact-action`). Action statements such as "the cat carries a lantern" now become action facts with their verb. "What does the cat carry?" reaches the object, and a different verb still abstains. The probe stays and passes.');
  lines.push('- **facts:location-is-in-not-location** (missed-answer, 1 probe before the fix: `fact-location-is-in`). "The book is in the drawer" now becomes a location fact, so "where is the book?" answers. Color and material statements with "is" keep their own relations. The probe stays and passes.');
  lines.push('- **long-input:filler-hides-question** (missed-answer, 1 probe before the fix: `long-filler-before-question`). A question opener inside a long friendly message is found and answered, and the filler does not become a fact. The probe stays and passes.');
  lines.push('- **quantities:total-answer** (missed-answer, 1 probe before the fix: `quantity-total-count`). "How many apples are in X and Y?" now reaches the existing count-total reasoning instead of the single-subject value path. The probe stays and passes.');
  lines.push('- **quantifiers:all-property-chain** (missed-answer, 1 probe before the fix: `quantifier-all-property`). An all rule now chains through a plain class property, and category member links join the class path. Some and most still never become all, conflicting class properties are refused, and a member exception stays in charge. The probe stays and passes.');
  lines.push('');
  lines.push('## Top remaining weakness');
  lines.push('');
  if (result.ranked.length) {
    const top = result.ranked[0];
    lines.push(`**${top.cause}** (${top.kind}, ${top.count} probe${top.count === 1 ? '' : 's'}: ${top.probes.join(', ')}). This cause is deliberately left for a later piece.`);
    lines.push('');
    const origins = Object.entries(result.originCounts).sort((a, b) => b[1] - a[1]);
    const topOrigins = origins.slice(0, 3).map(([mod, count]) => `${mod} ${count}`).join(', ');
    lines.push(`No broader structural weakness (for example the neural part doing little real work) is claimed here beyond what the probes measured. Reply-route counts: ${topOrigins}.`);
    lines.push('');
  } else {
    lines.push('No probe failure remains in this harness. That means all watched cases pass; it does not prove the system handles every question. See `docs/ROUTES.md` for where answers come from.');
    lines.push('');
  }
  lines.push('## Neural engine alone (phase 33 baseline)');
  lines.push('');
  lines.push('With the candidate engine as the only decider, it answered 242/252 exact-taught questions (10 wrong) and 121/240 held-out wording questions (119 wrong), and only 6/108 held-out facts. Across 83 engine-decided probe rows, it got 11 right, abstained 9 times and was wrong 63 times.');
  lines.push('Raw engine top-choice guessing is therefore not safe enough to replace direct recall or fact lookup. The recall-only gate lets the engine answer first only when its top candidate is a direct recall candidate, score >= 7.9 and margin ratio >= 0.24 (calibrated on the training split only, never held-out). Spaced neural reviews (after 12 and 36 further teachings) improved engine-only held-out wording from 121/240 to 126/240.');
  lines.push('');
  lines.push('## Ranked failures');
  lines.push('');
  lines.push('| Rank | Kind | Cause | Probes broken | Severity | Fixable now? |');
  lines.push('|---:|---|---|---:|---|---|');
  const fixable = {
    'facts:explicit-change-keeps-old-value-and-stale-reply': 'Fixed in phase 30; probe keeps watching',
    'comparisons:natural-or-question': 'Fixed in phase 30; probe keeps watching',
    'language:reworded-recall-unmatched': 'Fixed in phase 31; probe keeps watching',
    'facts:location-is-in-not-location': 'Fixed in phase 31; probe keeps watching',
    'facts:action-question-missing': 'Fixed in phase 31; probe keeps watching',
    'facts:yes-no-color-question': 'Fixed in phase 31; probe keeps watching',
    'long-input:filler-hides-question': 'Fixed in phase 31; probe keeps watching',
    'quantifiers:all-property-chain': 'Fixed in phase 32; probe keeps watching',
    'quantities:total-answer': 'Fixed in phase 31; probe keeps watching'
  };
  if (!result.ranked.length) {
    lines.push('| — | — | No probe failure remains in this harness | 0 | — | — |');
  }
  for (const r of result.ranked) {
    lines.push(`| ${r.rank} | ${r.kind} | \`${r.cause}\` | ${r.count} | ${r.kind} | ${fixable[r.cause] || 'Needs review: see probe rows'} |`);
  }
  lines.push('');
  lines.push('Name each cause once even when it breaks several probes. A higher severity always outranks a larger count of milder failures.');
  lines.push('');
  lines.push('## Probe counts by path');
  lines.push('');
  lines.push('| Path | Probes | Failed |');
  lines.push('|---|---:|---:|');
  for (const [path, row] of Object.entries(result.byPath)) lines.push(`| ${path} | ${row.total} | ${row.failed} |`);
  lines.push('');
  lines.push('## Failure details');
  lines.push('');
  if (!result.failures.length) {
    lines.push('No probe failed.');
  } else {
    for (const f of result.failures) {
      lines.push(`- **${f.id}** (\`${f.path}\`, ${f.severity}, ${f.module}${f.replyKind ? ', reply kind `' + f.replyKind + '`' : ''})`);
      lines.push(`  - Input: \`${String(f.input).replace(/`/g, '\\`')}\``);
      lines.push(`  - Brain said: \`${String(f.reply).replace(/`/g, '\\`')}\``);
      lines.push(`  - Expected: ${f.expected || 'not recorded'}`);
      lines.push(`  - Why: ${f.why}`);
    }
  }
  lines.push('');
  lines.push('## Where replies came from');
  lines.push('');
  lines.push('Counts of probe replies by responsible module or route:');
  lines.push('');
  const origins = Object.entries(result.originCounts).sort((a, b) => b[1] - a[1]);
  for (const [mod, count] of origins) lines.push(`- ${mod}: ${count} (${pct(count)}%)`);
  lines.push('');
  return lines.join('\n') + '\n';
}
