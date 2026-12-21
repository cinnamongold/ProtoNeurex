// Calibrate Phase 37 learned signals.
// Training data: fact train split only (seed 0, testFraction 0.3), plus
// synthetic non-evaluation layer and paraphrase rows built from that split.
// No evaluation conversational, layer or polarity item is read.
import { loadCorpus, splitFacts } from './eval.mjs';
import { Brain } from '../src/brain.js';
import { addLayer, emptyLayerState, resolveLayers } from '../src/layers.js';
import {
  SIGNAL_MODELS, dialogueFactFeatures, layerCandidateFeatures, polarityFeatures,
  contentWords, words
} from '../src/signals.js';

function trainLogistic(rows, labels, { epochs = 600, lr = 0.25, l2 = 0.002 } = {}) {
  const n = rows[0].length;
  const weights = new Array(n).fill(0);
  let bias = 0;
  for (let e = 0; e < epochs; e++) {
    const gw = new Array(n).fill(0);
    let gb = 0;
    for (let i = 0; i < rows.length; i++) {
      let z = bias;
      for (let j = 0; j < n; j++) z += weights[j] * rows[i][j];
      const p = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
      const err = p - labels[i];
      for (let j = 0; j < n; j++) gw[j] += err * rows[i][j];
      gb += err;
    }
    for (let j = 0; j < n; j++) weights[j] -= lr * (gw[j] / rows.length + l2 * weights[j]);
    bias -= lr * (gb / rows.length);
  }
  return { weights: weights.map(w => +w.toFixed(4)), bias: +bias.toFixed(4) };
}

function normalizeNegationQuery(text) {
  const raw = String(text || '').trim();
  let out = raw.replace(/\b(is|are|does|do)\b/i, m => m + ' not');
  if (out === raw) out = raw.replace(/^(what|which)\b/i, '$1 not');
  return out;
}

function pastQuery(text) {
  const raw = String(text || '').trim();
  if (/\b(is|are)\b/i.test(raw)) return raw.replace(/\b(is|are)\b/i, 'was');
  return raw.replace(/^(what|which)\b/i, '$1 did');
}

function futureQuery(text) {
  const raw = String(text || '').trim();
  if (/\b(is|are)\b/i.test(raw)) return raw.replace(/\b(is|are)\b/i, 'will be');
  return raw.replace(/^(what|which)\b/i, '$1 will');
}

export function calibrateSignals() {
  const corpus = loadCorpus();
  const { train } = splitFacts(corpus.facts, { testFraction: 0.3, seed: 0 });

  // Dialogue fact rows: teach train questions in a clean brain, then match
  // each learned fact with its own train questions (positive) and another
  // train fact (negative).
  const brain = new Brain({ seed: 1337 });
  const rowByFact = [];
  for (const f of train) {
    for (const q of f.questions) brain.teach({ input: q.text, replyText: f.answer });
    const entry = { f, facts: brain.factEntries.slice() };
    rowByFact.push(entry);
  }
  const allFacts = brain.factEntries.slice();
  const factRows = [], factLabels = [];
  for (let i = 0; i < train.length; i++) {
    const f = train[i];
    const fact = allFacts.find(x => x.subjectKey === (contentWords(f.fact).length ? undefined : undefined)) || null;
    const own = allFacts.find(x => contentWords(x.object).join(' ') === contentWords(f.answer).join(' '));
    if (!own) continue;
    for (const q of f.questions) {
      const positive = dialogueFactFeatures({ query: q.text, fact: own, recentText: f.fact, lastFactId: own.recordId, age: 0 });
      factRows.push(positive); factLabels.push(1);
      const other = allFacts[(i + 7) % allFacts.length];
      if (other && other.recordId !== own.recordId) {
        const negative = dialogueFactFeatures({ query: q.text, fact: other, recentText: f.fact, lastFactId: own.recordId, age: 1 });
        factRows.push(negative); factLabels.push(0);
      }
    }
  }
  const factModel = trainLogistic(factRows, factLabels);

  // Dialogue layer rows: synthetic non-eval input texts made from train words;
  // deterministic resolver gives the preference label, logistic learns weights
  // over the dialogue-context features.
  const layerNames = ['signal phrase one', 'signal phrase two', 'signal phrase three', 'signal phrase four', 'signal phrase five', 'signal phrase six'];
  const contexts = [
    { when: '', now: '2026-06-01T12:00:00.000Z', prev: '', turns: 0 },
    { when: '', now: '2026-06-01T12:00:00.000Z', prev: '', turns: 2 },
    { when: 'when I ask at night', now: '2026-01-01T23:00:00.000Z', prev: '', turns: 0 },
    { when: 'when I ask in the morning', now: '2026-01-02T09:00:00.000Z', prev: '', turns: 0 },
    { when: 'when we talk about box', now: '2026-06-01T12:00:00.000Z', prev: 'tell me about box', turns: 0 },
    { when: 'when we talk about lamp', now: '2026-06-01T12:00:00.000Z', prev: 'tell me about lamp', turns: 1 },
    { when: 'when we talk about box at night', now: '2026-01-01T23:00:00.000Z', prev: 'tell me about box', turns: 0 },
    { when: 'when it is a later exchange', now: '2026-06-01T12:00:00.000Z', prev: '', turns: 2 }
  ];
  const layerRows = [], layerLabels = [];
  for (let t = 0; t < layerNames.length; t++) {
    const input = layerNames[t];
    let state = emptyLayerState();
    for (let i = 0; i < 5; i++) {
      const ctx = contexts[(t + i) % contexts.length];
      const added = addLayer(state, { input, text: 'reply ' + i, when: ctx.when, now: ctx.now, moment: { timeOfDay: 'night', topic: null, stage: 'first' } });
      state = added.state;
    }
    for (let c = 0; c < contexts.length; c++) {
      const ctx = contexts[c];
      const time = new Date(ctx.now).getUTCHours();
      const timeOfDay = time < 5 ? 'night' : time < 12 ? 'morning' : time < 17 ? 'afternoon' : time < 21 ? 'evening' : 'night';
      const res = resolveLayers(state, input, { now: ctx.now, prevText: ctx.prev, userTurns: ctx.turns });
      const winnerId = res.layer?.id || null;
      const layers = state.messages[input.replace(/[^a-z0-9]+/g, ' ').trim()]?.layers || [];
      const newestOrder = Math.max(...layers.map(l => l.order || 0), 0);
      const scored = layers.map(layer => ({ layer, feats: layerCandidateFeatures(layer, { input, prevText: ctx.prev, timeOfDay, userTurns: ctx.turns, order: layer.order, newestOrder }) }));
      const winner = scored.find(x => winnerId && x.layer.id === winnerId);
      if (!winner) continue;
      for (const loser of scored) {
        if (loser.layer.id === winner.layer.id) continue;
        const diff = winner.feats.map((v, j) => v - loser.feats[j]);
        layerRows.push(diff); layerLabels.push(1);
        layerRows.push(diff.map(v => -v)); layerLabels.push(0);
      }
    }
  }
  const layerModel = trainLogistic(layerRows, layerLabels);
  // The synthetic layer pairs are symmetric (+feature diff, -feature diff), so
  // the fitted logistic boundary is 0.5 with zero bias. Pick the boundary gate
  // with a tiny tie margin and count its errors on these training rows only.
  // (A tighter 0.6 / 0.05 trial rejected many training positives; it was not kept.)
  const layerThreshold = 0.5, layerMargin = 0.0005;
  let layerGateAccepted = 0, layerGateWrong = 0;
  for (let i = 0; i < layerRows.length; i++) {
    const z = layerModel.bias + layerRows[i].reduce((s, v, j) => s + layerModel.weights[j] * v, 0);
    const p = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
    const margin = 2 * p - 1;
    const accepts = p >= layerThreshold && Math.abs(margin) >= layerMargin;
    if (!accepts) continue;
    layerGateAccepted++;
    if ((margin > 0 ? 1 : 0) !== layerLabels[i]) layerGateWrong++;
  }

  // Polarity rows and marker table from train facts only.
  const factual = allFacts.filter(f => f.subject && f.object).slice(0, 60);
  const polRows = [], polLabels = [];
  for (let i = 0; i < factual.length; i++) {
    const f = factual[i];
    const negFact = { ...f, polarity: 'negative' };
    const qNeg = normalizeNegationQuery(train[i % train.length].questions[0].text).replace(/\b\w+\?$/, contentWords(f.object)[0] + '?');
    const qNeg2 = `what is not ${contentWords(f.object).join(' ')}?`;
    for (const q of [qNeg, qNeg2]) {
      polRows.push(polarityFeatures({ query: q, fact: negFact, queryNegated: true, matchCount: 1, factCount: factual.length }));
      polLabels.push(1);
      const other = factual[(i + 5) % factual.length];
      polRows.push(polarityFeatures({ query: q, fact: { ...other, polarity: 'negative' }, queryNegated: true, matchCount: 2, factCount: factual.length }));
      polLabels.push(0);
    }
    const qPos = `what is ${contentWords(f.object).join(' ')}?`;
    polRows.push(polarityFeatures({ query: qPos, fact: { ...f, polarity: 'negative' }, queryNegated: false, matchCount: 1, factCount: factual.length }));
    polLabels.push(0);
    polRows.push(polarityFeatures({ query: qPos, fact: f, queryNegated: false, matchCount: 1, factCount: factual.length }));
    polLabels.push(0);
    polRows.push(polarityFeatures({ query: qNeg2, fact: negFact, queryNegated: true, matchCount: 1, factCount: factual.length }));
    polLabels.push(1);
  }
  const polModel = trainLogistic(polRows, polLabels);

  const polarityMarkers = {};
  const markerSeeds = {
    not: 1, never: 1, "isn't": 1, "aren't": 1, "doesn't": 1, "don't": 1
  };
  for (const [marker, pos] of Object.entries(markerSeeds)) {
    const rows = [], labels = [];
    for (const f of train.slice(0, 40)) {
      const base = f.questions[0].text;
      const neg = base.replace(/\b(is|are|does|do)\b/i, m => m + ' ' + marker);
      rows.push([words(neg).includes(marker) ? 1 : 0]);
      labels.push(1);
      rows.push([words(base).includes(marker) ? 1 : 0]);
      labels.push(0);
    }
    const w = trainLogistic(rows, labels, { epochs: 300, lr: 0.3 });
    polarityMarkers[marker] = +(w.weights[0] + w.bias).toFixed(4);
  }

  const tenseMarkers = {};
  const tenseSeeds = { was: 'past', were: 'past', did: 'past', used: 'past', will: 'future' };
  for (const [marker, kind] of Object.entries(tenseSeeds)) {
    const rows = [], labels = [];
    for (const f of train.slice(0, 40)) {
      const base = f.questions[0].text;
      const temporal = kind === 'past' ? pastQuery(base) : futureQuery(base);
      rows.push([words(temporal).includes(marker) ? 1 : 0]); labels.push(1);
      rows.push([words(base).includes(marker) ? 1 : 0]); labels.push(0);
    }
    const w = trainLogistic(rows, labels, { epochs: 300, lr: 0.3 });
    tenseMarkers[marker] = { past: kind === 'past' ? +(w.weights[0] + w.bias).toFixed(4) : 0, future: kind === 'future' ? +(w.weights[0] + w.bias).toFixed(4) : 0 };
  }

  return {
    trainedOn: SIGNAL_MODELS.trainedOn,
    rows: { fact: factRows.length, layer: layerRows.length, polarity: polRows.length },
    dialogueFact: { ...factModel, threshold: 0.65, margin: 0.12 },
    dialogueLayer: { ...layerModel, threshold: layerThreshold, margin: layerMargin, trainingGate: { accepted: layerGateAccepted, wrong: layerGateWrong } },
    polarity: { ...polModel, threshold: 0.65 },
    polarityMarkers,
    polarityMarkerThreshold: 0.5,
    tenseMarkers,
    tenseThreshold: 0.5
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(JSON.stringify(calibrateSignals(), null, 2));
}
