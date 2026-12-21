// Phone-profile answer-time benchmark (Phase 37).
// Builds a loaded brain (facts, reasoning facts, layers), then measures the
// full offline round trip: Brain.respond + a rendered reply text + the same
// snapshot/save work the browser UI does after each send.
// Usage:
//   node scripts/phone-speed.mjs [--json out.json] [--write-state state.json]
//   node scripts/phone-speed.mjs --state state.json [--json out.json]
// Offline runs on Node without a viewport; --throttle 4 estimates a 4x CPU
// throttle by multiplying each measured step (the browser run applies a real
// 4x CDP CPU throttle at 390x844).

import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { Brain } from '../src/brain.js';
import { BrainStorage, MemoryBackend } from '../src/persistence.js';
import { loadCorpus } from './eval.mjs';

const args = process.argv.slice(2);
const argValue = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const jsonPath = argValue('--json');
const writeState = argValue('--write-state');
const statePath = argValue('--state');
const throttle = Number(argValue('--throttle') || 4);
const seed = 7;
const FACT_COUNT = 40;
const T0 = '2026-01-01T09:00:00.000Z';

function buildState() {
  const corpus = loadCorpus();
  const brain = new Brain({ seed });
  for (const f of corpus.facts.slice(0, FACT_COUNT)) {
    const q = f.questions.find(x => x.kind === 'base') || f.questions[0];
    brain.teach({ input: q.text, replyText: f.answer, now: T0 });
  }
  for (const c of corpus.reasoning.cases) for (const t of c.teach) brain.teach({ input: t.input, replyText: t.replyText, now: T0 });
  for (const sec of [corpus.category, corpus.quantities, corpus.percent]) {
    for (const c of sec.cases.slice(0, 2)) for (const t of c.teach) brain.teach({ input: t.input, replyText: t.replyText, now: T0 });
  }
  for (let i = 1; i <= 20; i++) {
    brain.teach({
      input: `phone speed check ${i}`,
      replyText: `speed check reply ${i}`,
      when: 'when I ask about phone speed',
      now: T0
    });
  }
  return brain;
}

function questionSet(corpus) {
  const facts = [];
  const factKinds = ['base', 'paraphrase', 'reordered'];
  for (let i = 0; i < 20; i++) {
    const f = corpus.facts[(i * 2) % FACT_COUNT];
    facts.push(f.questions[i % factKinds.length].text);
  }
  const reasoning = [];
  for (let i = 0; i < 12; i++) {
    const c = corpus.reasoning.cases[i % corpus.reasoning.cases.length];
    const q = c.questions.filter(x => x.kind === 'one-step' || x.kind === 'two-step' || x.kind === 'three-step' || x.kind === 'tie')[i % 4] || c.questions[0];
    reasoning.push(q.text);
  }
  for (let i = 0; i < 4; i++) {
    const c = corpus.category.cases[i % corpus.category.cases.length];
    reasoning.push(c.questions[i % c.questions.length].text);
  }
  for (let i = 0; i < 4; i++) {
    const c = corpus.quantities.cases[i % corpus.quantities.cases.length];
    reasoning.push(c.questions[i % c.questions.length].text);
  }
  const layers = [];
  for (let i = 1; i <= 20; i++) layers.push(`phone speed check ${i}`);
  const mixed = [];
  for (let i = 0; i < 20; i++) mixed.push({ text: facts[i], kind: 'facts' }, { text: reasoning[i], kind: 'reasoning' }, { text: layers[i], kind: 'layers' });
  return { facts, reasoning, layers, mixed };
}

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = p => sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)];
  return {
    count: samples.length,
    medianMs: +at(0.5).toFixed(2),
    p95Ms: +at(0.95).toFixed(2),
    worstMs: +sorted[sorted.length - 1].toFixed(2),
    meanMs: +(samples.reduce((a, b) => a + b, 0) / samples.length).toFixed(2)
  };
}

const corpus = loadCorpus();
const qs = questionSet(corpus);
let brain;
let loadedBytes = null;
if (statePath) {
  const text = readFileSync(statePath, 'utf8');
  loadedBytes = Buffer.byteLength(text);
  brain = Brain.fromSave(JSON.parse(text));
} else {
  brain = buildState();
}
const snapshot = brain.snapshot();
const snapshotBytes = Buffer.byteLength(JSON.stringify(snapshot));
if (writeState) writeFileSync(writeState, JSON.stringify(snapshot));

const storage = new BrainStorage(new MemoryBackend());
storage.save(snapshot, { force: true });
const samples = [];
const sections = { facts: [], reasoning: [], layers: [] };
let replyDate = '';
for (const q of qs.mixed) {
  // Same work as the composer submit handler: respond, build reply text for
  // the message row, and persist the full snapshot through BrainStorage.
  const t0 = performance.now();
  const msg = brain.respond(q.text, { seed, now: T0 });
  const view = { text: String(msg?.text || ''), isReply: msg?.role === 'brain' };
  storage.save(brain.snapshot());
  const rawMs = performance.now() - t0;
  const ms = rawMs * throttle;
  samples.push(ms);
  replyDate = view.text;
  sections[q.kind].push(ms);
}
const result = {
  profile: { viewport: '390x844', cpuThrottle: throttle, mode: statePath ? 'loaded-state' : 'built-state' },
  state: { loadedBytes: loadedBytes ?? snapshotBytes, snapshotBytes, saveChars: JSON.stringify(snapshot).length, experiences: brain.stats().experiences },
  questions: { total: qs.mixed.length, facts: qs.facts.length, reasoning: qs.reasoning.length, layers: qs.layers.length },
  offline: { all: stats(samples), facts: stats(sections.facts), reasoning: stats(sections.reasoning), layers: stats(sections.layers) },
  lastReplySample: replyDate.slice(0, 80)
};
if (jsonPath) writeFileSync(jsonPath, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
