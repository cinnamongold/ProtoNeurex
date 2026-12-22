import { readFileSync, writeFileSync } from 'node:fs';
import { splitFacts } from './eval.mjs';

const corpus = JSON.parse(readFileSync('data/eval-corpus.json', 'utf8'));
const { train } = splitFacts(corpus.facts, { testFraction: 0.3, seed: 0 });

function tokens(text) {
  return String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
}

const vocab = new Set();
for (const f of train) for (const q of f.questions) for (const w of tokens(q.text)) vocab.add(w);
for (const f of train) for (const w of tokens(f.fact || '')) vocab.add(w);
const words = [...vocab];
const idx = new Map(words.map((w, i) => [w, i]));
const D = 8;
const V = words.length;
const vec = new Float64Array(V * D);
for (let i = 0; i < vec.length; i++) vec[i] = (Math.random() - 0.5) * 0.1;

function avgVec(ws) {
  const out = new Array(D).fill(0);
  let n = 0;
  for (const w of ws) {
    const i = idx.get(w);
    if (i == null) continue;
    for (let d = 0; d < D; d++) out[d] += vec[i * D + d];
    n++;
  }
  if (n) for (let d = 0; d < D; d++) out[d] /= n;
  return out;
}

function dot(a, b) { let s = 0; for (let d = 0; d < D; d++) s += a[d] * b[d]; return s; }
function sigmoid(x) { return 1 / (1 + Math.exp(-x)); }

const lr = 0.05;
const epochs = 5;
for (let ep = 0; ep < epochs; ep++) {
  for (const f of train) {
    const factWords = tokens(f.questions[0]?.text || f.fact || '');
    const fAvg = avgVec(factWords);
    for (const q of f.questions) {
      const qWords = tokens(q.text);
      const qAvg = avgVec(qWords);
      const sim = dot(qAvg, fAvg);
      const grad = sigmoid(sim) - 1; // want 1
      // update word vectors for q and fact
      for (const w of qWords) {
        const i = idx.get(w); if (i == null) continue;
        for (let d = 0; d < D; d++) vec[i * D + d] -= lr * grad * fAvg[d];
      }
      for (const w of factWords) {
        const i = idx.get(w); if (i == null) continue;
        for (let d = 0; d < D; d++) vec[i * D + d] -= lr * grad * qAvg[d];
      }
      // negatives
      for (let k = 0; k < 4; k++) {
        const nf = train[Math.floor(Math.random() * train.length)];
        if (nf.id === f.id) continue;
        const nWords = tokens(nf.questions[0]?.text || nf.fact || '');
        const nAvg = avgVec(nWords);
        const nsim = dot(qAvg, nAvg);
        const ngrad = sigmoid(nsim) - 0; // want 0
        for (const w of qWords) {
          const i = idx.get(w); if (i == null) continue;
          for (let d = 0; d < D; d++) vec[i * D + d] -= lr * ngrad * nAvg[d];
        }
        for (const w of nWords) {
          const i = idx.get(w); if (i == null) continue;
          for (let d = 0; d < D; d++) vec[i * D + d] -= lr * ngrad * qAvg[d];
        }
      }
    }
  }
  console.error('epoch', ep + 1, 'done');
}

// Build output object
const out = {};
for (let i = 0; i < words.length; i++) {
  out[words[i]] = Array.from(vec.slice(i * D, i * D + D)).map(v => +v.toFixed(6));
}
writeFileSync('src/qfact-vectors.js', 'export const QFACT_VECTORS = ' + JSON.stringify(out) + ';\nexport const QFACT_DIM = ' + D + ';\n');
console.log('wrote', words.length, 'words');
