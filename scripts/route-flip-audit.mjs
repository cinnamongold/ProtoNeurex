// Audit item-level answer route flips between two route-report JSON files.
// Usage: node scripts/route-flip-audit.mjs --before /tmp/routes-final.json
//        --after /tmp/routes-phase35.json --eval /tmp/eval-phase35.json
//        --probes /tmp/probe-phase35.json [--json /tmp/flip-audit.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { loadCorpus, splitFacts, isCorrect } from './eval.mjs';

function arg(name, args) {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : null;
}
const args = process.argv.slice(2);
const beforePath = arg('before', args) || '/tmp/routes-final.json';
const afterPath = arg('after', args) || '/tmp/routes-phase35.json';
const evalPath = arg('eval', args) || '/tmp/eval-phase35.json';
const probePath = arg('probes', args) || '/tmp/probe-phase35.json';
const jsonPath = arg('json', args);

const before = JSON.parse(readFileSync(beforePath, 'utf8'));
const after = JSON.parse(readFileSync(afterPath, 'utf8'));
const evalJson = JSON.parse(readFileSync(evalPath, 'utf8'));
const probeJson = JSON.parse(readFileSync(probePath, 'utf8'));
const corpus = loadCorpus();
const { train, test } = splitFacts(corpus.facts, { testFraction: 0.3, seed: 0 });

function qRowsFromFacts(facts, filter = () => true) {
  const out = [];
  for (const fact of facts) for (const q of fact.questions) {
    if (!filter(q)) continue;
    out.push({ id: fact.id + ':' + q.kind, text: q.text, expected: fact.answer });
  }
  return out;
}

function evalRows(section) {
  if (section === 'exact taught') return qRowsFromFacts(train);
  if (section === 'held-out facts') return qRowsFromFacts(test);
  if (section === 'wording base') return qRowsFromFacts(corpus.facts, q => q.kind === 'base');
  if (section === 'wording split') return qRowsFromFacts(corpus.facts, q => q.kind !== 'base');
  if (section === 'negation') return (evalJson.polarity?.negation?.rows || []).map(r => ({ id: r.id, text: r.text, correct: r.correct, wrong: r.wrong }));
  if (section === 'tense') return (evalJson.polarity?.tense?.rows || []).map(r => ({ id: r.id, text: r.text, correct: r.correct, wrong: r.wrong }));
  const map = {
    comparison: 'reasoning', category: 'category', quantities: 'quantities', percent: 'percent',
    quantifier: 'quantifier', estimates: 'estimates', conversational: 'conversational', layers: 'layers',
    time: 'time', followups: 'followups', why: 'why', selfcheck: 'selfcheck', 'single reply': 'singleReply'
  };
  const key = map[section];
  const rows = key ? (evalJson[key]?.rows || []) : [];
  return rows.map((r, i) => ({ id: r.id || r.fixture || r.prompt || (section + '#' + i), text: r.text ?? r.prompt ?? '', correct: r.correct ?? r.ok, wrong: r.wrong ?? (r.ok === false ? true : undefined) }));
}

function probeRowsBySection(section) {
  return (probeJson.rows || []).filter(r => r.path === section).map(r => ({ id: r.id, text: r.input, correct: !!r.ok, wrong: !r.ok }));
}

function lookup(rows, text, occurrence) {
  const hits = rows.filter(r => r.text === text);
  if (hits.length) return hits[Math.min(occurrence, hits.length - 1)];
  return rows[occurrence] || null;
}

const flips = [];
const wrong = [];
const byTransition = {};
const perSection = {};
let compared = 0, answeredBoth = 0, missingEvalRow = 0, replyChanged = 0;

for (const kind of ['eval', 'probes']) {
  const beforeBuckets = before[kind] || {};
  const afterBuckets = after[kind] || {};
  for (const section of Object.keys(beforeBuckets).sort()) {
    const bItems = beforeBuckets[section]?.items || [];
    const aItems = afterBuckets[section]?.items || [];
    const rows = kind === 'probes' ? probeRowsBySection(section) : evalRows(section);
    const seen = new Map();
    let sectionFlips = 0;
    for (let i = 0; i < Math.max(bItems.length, aItems.length); i++) {
      const b = bItems[i] || null;
      const a = aItems[i] || null;
      if (!b || !a || b.input !== a.input) continue;
      compared++;
      const bRoute = b.answered ? b.route : 'none';
      const aRoute = a.answered ? a.route : 'none';
      if (b.answered && a.answered) answeredBoth++;
      if (bRoute === aRoute) continue;
      const occ = seen.get(b.input) || 0;
      seen.set(b.input, occ + 1);
      const row = lookup(rows, b.input, occ);
      const id = row?.id || section + ':' + b.input;
      if (!row) missingEvalRow++;
      const correct = row ? (row.correct !== undefined ? !!row.correct : (row.expected !== undefined ? isCorrect(a.reply || '', row.expected) : (row.wrong !== undefined ? !row.wrong : (row.ok !== undefined ? !!row.ok : null)))) : null;
      const replyDiff = (b.reply || '') !== (a.reply || '');
      if (replyDiff) replyChanged++;
      const transition = bRoute + '->' + aRoute;
      byTransition[transition] = (byTransition[transition] || 0) + 1;
      sectionFlips++;
      const flip = {
        kind, section, index: i, id, input: b.input, routeBefore: bRoute, routeAfter: aRoute,
        replyBefore: b.reply || '', replyAfter: a.reply || '', replyChanged: replyDiff,
        correct, wrong: correct === false
      };
      flips.push(flip);
      if (correct === false) wrong.push(flip);
    }
    perSection[kind + ':' + section] = { compared: bItems.length, flips: sectionFlips };
  }
}

const kept = flips.filter(f => f.correct === true).length;
const unknown = flips.filter(f => f.correct === null).length;
const summary = {
  generatedAt: new Date().toISOString(),
  inputs: { before: beforePath, after: afterPath, eval: evalPath, probes: probePath },
  compared,
  answeredBoth,
  flipCount: flips.length,
  flipsKept: kept,
  flipsReverted: 0,
  wrongFlipCount: wrong.length,
  unknownMeaningCount: unknown,
  missingEvalRow,
  replyChangedOnFlips: replyChanged,
  byTransition,
  perSection,
  wrongIds: wrong.map(w => w.id),
  wrong,
  flips
};
console.log(JSON.stringify({
  compared, flipCount: summary.flipCount, flipsKept: kept, flipsReverted: 0,
  wrongFlipCount: wrong.length, wrongIds: summary.wrongIds, replyChangedOnFlips: replyChanged,
  byTransition
}, null, 2));
if (jsonPath) writeFileSync(jsonPath, JSON.stringify(summary, null, 2));
