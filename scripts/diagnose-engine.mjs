import { Brain } from '../src/brain.js';
import { loadCorpus, splitFacts, normalize, isCorrect } from './eval.mjs';

const corpus = loadCorpus();
const { train, test } = splitFacts(corpus.facts, { testFraction: 0.3, seed: 0 });
const brain = new Brain({ seed: 1337, factContrast: true });
for (const fact of train) for (const q of fact.questions) brain.teach({ input: q.text, replyText: fact.answer });
const taughtInputs = new Set(train.flatMap(f => f.questions.map(q => normalize(q.text))));
for (const fact of corpus.facts) {
  const base = fact.questions.find(q => q.kind === 'base');
  if (base && !taughtInputs.has(normalize(base.text))) brain.teach({ input: base.text, replyText: fact.answer });
}
const snapshot = JSON.parse(JSON.stringify(brain.snapshot()));
const testQuestions = test.flatMap(fact => fact.questions.map(q => ({ fact, ...q })));

const ask = (text, expected) => {
  const b = Brain.fromSave(JSON.parse(JSON.stringify(snapshot)));
  b.chat = []; b.recentOutputs = [];
  const msg = b.respondEngineOnly(text, { seed: 7, abstain: true });
  const sel = b.lastDiagnostics?.selection || {};
  const cands = b.lastDiagnostics?.candidates || [];
  const candidateTexts = cands.map(c => (c.text || '').toLowerCase().trim());
  const factCandidate = candidateTexts.some(t => t === String(expected).toLowerCase().trim());
  const abstained = !!(msg.kind === 'status' && (msg.abstained || msg.replyKind === 'unsupported-question' || msg.replyKind === 'engine-abstained'));
  const correct = !abstained && isCorrect(msg.text, expected);
  const reason = b.lastDiagnostics?.selection?.engineAbstention?.reason;
  return { reply: msg.text, abstained, correct, factCandidate, reason, confidence: sel.calibratedConfidence };
};

const rows = [];
for (const row of testQuestions) {
  const a = ask(row.text, row.fact.answer);
  rows.push({ id: row.fact.id, kind: row.kind, text: row.text, expected: row.fact.answer, ...a });
}

const misses = rows.filter(r => !r.correct);
const counts = { a: 0, b: 0, c: 0 };
for (const r of misses) {
  if (r.abstained) {
    if (r.factCandidate) counts.c++; else counts.a++;
  } else {
    if (r.factCandidate) counts.b++; else counts.a++;
  }
}
console.log('total', rows.length, 'correct', rows.filter(r=>r.correct).length, 'misses', misses.length);
console.log('counts a (never candidate):', counts.a);
console.log('counts b (scored below):', counts.b);
console.log('counts c (abstains):', counts.c);
const reasonCounts = {};
for (const r of misses) reasonCounts[r.reason] = (reasonCounts[r.reason]||0)+1;
console.log('abstention reasons:', JSON.stringify(reasonCounts));
