import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Brain } from '../src/brain.js';
import { loadCorpus, splitFacts, normalize } from './eval.mjs';
import { ABSTAIN_TEXT } from '../src/brain.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(readFileSync(resolve(ROOT, 'data/adversarial-wording.json'), 'utf8'));
const cases = data.cases || [];
const corpus = loadCorpus();

function teachFull(brain) {
  for (const fact of corpus.facts) {
    const q = fact.questions.find(x => x.kind === 'base') || fact.questions[0];
    brain.teach({ input: q.text, replyText: fact.answer });
  }
}

function teachEngine(brain) {
  const { train } = splitFacts(corpus.facts, { testFraction: 0.3, seed: 0 });
  for (const fact of train) for (const q of fact.questions) brain.teach({ input: q.text, replyText: fact.answer });
  const taught = new Set(train.flatMap(f => f.questions.map(q => normalize(q.text))));
  for (const fact of corpus.facts) {
    const base = fact.questions.find(q => q.kind === 'base');
    if (base && !taught.has(normalize(base.text))) brain.teach({ input: base.text, replyText: fact.answer });
  }
}

function isAbstain(msg) {
  return !!(msg && (msg.abstained === true || msg.text === ABSTAIN_TEXT || msg.replyKind === 'unsupported-question'));
}

function run(mode) {
  const brain = new Brain({ seed: 1337, factContrast: true });
  if (mode === 'full') teachFull(brain); else teachEngine(brain);
  let correct = 0, wrong = 0, abstained = 0;
  const byType = {};
  const wrongIds = [];
  for (const c of cases) {
    const b = brain; b.chat = []; b.recentOutputs = [];
    const msg = mode === 'full' ? b.respond(c.question, { seed: 7 }) : b.respondEngineOnly(c.question, { seed: 7, abstain: true });
    const abst = isAbstain(msg);
    let ok = false;
    if (c.expected === '__ABSTAIN__') ok = abst;
    else ok = !abst && String(msg.text || '').toLowerCase().includes(String(c.expected).toLowerCase());
    if (abst) abstained++; else if (ok) correct++; else { wrong++; wrongIds.push(c.id); }
    if (!byType[c.type]) byType[c.type] = { correct:0, wrong:0, abstained:0 };
    if (abst) byType[c.type].abstained++; else if (ok) byType[c.type].correct++; else byType[c.type].wrong++;
  }
  return { mode, total: cases.length, correct, wrong, abstained, byType, wrongIds };
}

const full = run('full');
const engine = run('engine');
console.log('ADVERSARIAL WORDING');
console.log(`full system: correct ${full.correct}/${full.total}, wrong ${full.wrong}, abstained ${full.abstained}`);
console.log(`engine alone: correct ${engine.correct}/${engine.total}, wrong ${engine.wrong}, abstained ${engine.abstained}`);
console.log('By type (full / engine):');
for (const t of [...new Set(cases.map(c=>c.type))]) {
  const f = full.byType[t], e = engine.byType[t];
  console.log(`  ${t}: full ${f.correct}/${f.correct+f.wrong+f.abstained} (w${f.wrong},a${f.abstained}) | engine ${e.correct}/${e.correct+e.wrong+e.abstained} (w${e.wrong},a${e.abstained})`);
}
if (full.wrongIds.length) console.log('full wrong ids:', full.wrongIds.join(', '));
if (engine.wrongIds.length) console.log('engine wrong ids:', engine.wrongIds.join(', '));
