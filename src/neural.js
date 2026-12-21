// Spiking neural network (leaky integrate-and-fire, reward-modulated
// eligibility plasticity) plus a learned sparse readout over neuron activity.
// The readout is part of the language path: generation reads neural activity
// through it, and confirmed learning trains it and rewards synapses.

import { hashInts, makeRng } from './prng.js';

export const SNN = Object.freeze({
  CAP: 768,
  START: 160,
  SENSORY: 96,
  K: 12,
  CODE_CELLS: 8,
  VERSION: 1
});

export function codeCells(tokenId) {
  const out = [];
  const seen = new Set();
  for (let j = 0; j < SNN.CODE_CELLS; j++) {
    let cell = hashInts([tokenId, j], 0x5bd1e995) % SNN.SENSORY;
    let guard = 0;
    while (seen.has(cell) && guard++ < 64) cell = (cell + 1) % SNN.SENSORY;
    seen.add(cell);
    out.push(cell);
  }
  return out;
}

export class NeuralNetwork {
  constructor(seed = 1, cap = 512) {
    this.seed = (seed >>> 0) || 1;
    this.rng = makeRng(this.seed);
    this.cap = Math.max(SNN.START, Math.min(SNN.CAP, cap | 0));
    this.n = SNN.START;
    this.ticks = 0;
    this.spikes = 0;
    this.births = 0;
    this.pruned = 0;
    this.dopamine = 0;
    this.novelty = 0;
    this.v = new Float32Array(SNN.CAP);
    this.u = new Float32Array(SNN.CAP);
    this.trace = new Float32Array(SNN.CAP);
    this.rate = new Float32Array(SNN.CAP);
    this.drive = new Float32Array(SNN.CAP);
    this.kind = new Uint8Array(SNN.CAP); // 0 excitatory, 1 inhibitory
    this.targets = new Uint16Array(SNN.CAP * SNN.K);
    this.weights = new Float32Array(SNN.CAP * SNN.K);
    this.elig = new Float32Array(SNN.CAP * SNN.K);
    this.readout = new Map(); // tokenId -> Float32Array(SNN.CAP)
    this._wireInitial();
  }

  _rand() { return this.rng.next(); }

  _wire(i, j) {
    let target = this.rng.int(this.n);
    for (let tries = 0; tries < 16; tries++) {
      let clash = false;
      for (let k = 0; k < SNN.K; k++) {
        if (k !== j && this.targets[i * SNN.K + k] === target) { clash = true; break; }
      }
      if (target !== i && !clash) break;
      target = this.rng.int(this.n);
    }
    const slot = i * SNN.K + j;
    this.targets[slot] = target;
    this.weights[slot] = 0.6 + this._rand() * 2.2;
    this.elig[slot] = 0;
  }

  _birth(i) {
    this.kind[i] = i >= SNN.SENSORY && this._rand() < 0.2 ? 1 : 0;
    this.v[i] = 0; this.u[i] = 0; this.trace[i] = 0; this.rate[i] = 0; this.drive[i] = 0;
    for (let j = 0; j < SNN.K; j++) this._wire(i, j);
  }

  _wireInitial() {
    for (let i = 0; i < SNN.START; i++) this._birth(i);
  }

  grow() {
    if (this.n >= this.cap) return false;
    const id = this.n++;
    this._birth(id);
    for (let e = 0; e < 6; e++) {
      const from = this.rng.int(id);
      const slot = from * SNN.K + this.rng.int(SNN.K);
      this.targets[slot] = id;
      this.weights[slot] = 1.2 + this._rand();
      this.elig[slot] = 0;
    }
    this.births++;
    return true;
  }

  // Deterministic token -> sensory cell code. Depends only on the stable id.
  stimulateToken(tokenId, strength = 1) {
    const cells = codeCells(tokenId);
    const s = Math.max(0, Math.min(2, strength));
    for (const c of cells) this.drive[c] = Math.min(6, this.drive[c] + 1.6 * s);
    this.novelty = Math.min(1, this.novelty + 0.02 * s);
    return cells;
  }

  stimulateIds(ids, strength = 1) {
    let cells = 0;
    for (const id of ids) { if (id >= 0) cells += this.stimulateToken(id, strength).length; }
    return cells;
  }

  step(steps = 1, { plastic = true } = {}) {
    const count = Math.max(0, Math.min(512, steps | 0));
    let firedLast = 0;
    for (let s = 0; s < count; s++) {
      const n = this.n;
      const current = new Float32Array(n);
      const fired = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        if (this.v[i] >= 1) {
          const sign = this.kind[i] === 1 ? -1 : 1;
          for (let k = 0; k < SNN.K; k++) {
            const slot = i * SNN.K + k;
            const to = this.targets[slot];
            if (to < n) current[to] += sign * this.weights[slot] * 0.22;
          }
        }
      }
      firedLast = 0;
      for (let i = 0; i < n; i++) {
        // Background noise is seeded, so runs are reproducible.
        const noise = (this._rand() - 0.35) * 0.035;
        let v = this.v[i] * 0.9 + current[i] + this.drive[i] * 0.35 + noise;
        this.drive[i] *= 0.78;
        if (v >= 1) {
          v = 0;
          fired[i] = 1;
          firedLast++;
          this.spikes++;
        } else if (v < 0) v = 0;
        this.v[i] = v;
        this.trace[i] = this.trace[i] * 0.86 + fired[i];
        this.rate[i] = this.rate[i] * 0.995 + 0.005 * fired[i];
      }
      // Reward-modulated eligibility trace between recently active pairs.
      // Inference and frozen ablations run without plasticity.
      if (plastic) for (let i = 0; i < n; i++) {
        const preTrace = this.trace[i];
        for (let k = 0; k < SNN.K; k++) {
          const slot = i * SNN.K + k;
          const to = this.targets[slot];
          if (to >= n) continue;
          const delta = 0.02 * (fired[i] * this.trace[to] - 0.55 * preTrace * fired[to]);
          this.elig[slot] = Math.max(-2, Math.min(2, this.elig[slot] * 0.995 + delta));
          if (this.kind[i] === 0) {
            const dw = 0.0012 * delta + 0.004 * this.dopamine * this.elig[slot];
            this.weights[slot] = Math.max(0.08, Math.min(8, this.weights[slot] + dw));
          }
        }
      }
      this.ticks++;
      this.dopamine *= 0.995;
      this.novelty *= 0.998;
      if (this.ticks % 640 === 0 && this.novelty > 0.05 && this._rand() < 0.5) this.grow();
    }
    return firedLast;
  }

  // Reward feedback: dopamine scales the next weight updates.
  reward(r) {
    const value = Math.max(-1, Math.min(1, Number(r) || 0));
    this.dopamine = Math.max(-1, Math.min(1, this.dopamine * 0.8 + value * 0.8));
    for (let i = 0; i < this.n; i++) {
      if (this.kind[i] === 1) continue;
      for (let k = 0; k < SNN.K; k++) {
        const slot = i * SNN.K + k;
        if (this.targets[slot] >= this.n) continue;
        const w = this.weights[slot] + 0.05 * value * this.elig[slot];
        this.weights[slot] = Math.max(0.08, Math.min(8, w));
      }
    }
    return this.dopamine;
  }

  // Current activity vector (normalized firing traces) used by the readout.
  activity() {
    const a = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) a[i] = this.trace[i] * 0.7 + this.v[i] * 0.3;
    return a;
  }

  activityEnergy() {
    let sum = 0;
    for (let i = 0; i < this.n; i++) sum += this.trace[i];
    return sum;
  }

  _readoutWeights(tokenId) {
    let w = this.readout.get(tokenId);
    if (!w) { w = new Float32Array(SNN.CAP); this.readout.set(tokenId, w); }
    return w;
  }

  // Readout: learned linear projection from neuron activity to token score.
  readoutScore(tokenId, activity = this.activity()) {
    const w = this.readout.get(tokenId);
    if (!w) return 0;
    let sum = 0;
    const len = Math.min(activity.length, SNN.CAP);
    for (let i = 0; i < len; i++) sum += w[i] * activity[i];
    return Math.tanh(sum);
  }

  readoutScores(activity, tokenIds) {
    const out = new Map();
    for (const id of tokenIds) out.set(id, this.readoutScore(id, activity));
    return out;
  }

  // Delta-rule update of one token's readout weights from current activity.
  trainReadout(tokenId, activity, target = 1, lr = 0.08) {
    const w = this._readoutWeights(tokenId);
    let norm = 0;
    for (let i = 0; i < activity.length; i++) norm += activity[i] * activity[i];
    if (norm < 1e-8) return 0;
    const pred = this.readoutScore(tokenId, activity);
    const err = Math.max(-1, Math.min(1, target - pred));
    const scale = (lr * err) / Math.sqrt(norm);
    for (let i = 0; i < activity.length; i++) {
      w[i] = Math.max(-8, Math.min(8, w[i] + scale * activity[i]));
    }
    return Math.abs(err);
  }

  // Learn an association from prompt-context activity to the reply tokens a
  // confirmed example used. The generator reads the same readout weights, so
  // this is the causal interface between learning and inference.
  learnPromptReply(promptIds, replyIds, { lr = 0.12, negativesPerPositive = 2, negativePool = [], contrastIds = [], epochs = 2 } = {}) {
    const positives = [...new Set((replyIds || []).filter(id => id >= 0))];
    const prompts = (promptIds || []).filter(id => id >= 0);
    const report = { trained: [], positives: positives.length, negatives: 0, contrastNegatives: 0, error: 0 };
    if (!positives.length || !prompts.length) return report;
    const pool = (negativePool || []).filter(id => id >= 0 && !positives.includes(id));
    const contrast = [...new Set((contrastIds || []).filter(id => id >= 0 && !positives.includes(id)))];
    const trained = new Set();
    for (let epoch = 0; epoch < epochs; epoch++) {
      for (const id of prompts) this.stimulateToken(id, 1);
      this.step(4, { plastic: false });
      const act = this.activity();
      for (const pos of positives) {
        report.error += this.trainReadout(pos, act, 1, lr);
        trained.add(pos);
        for (let n = 0; n < negativesPerPositive && pool.length; n++) {
          const neg = pool[this.rng.int(pool.length)];
          if (!Number.isInteger(neg) || positives.includes(neg)) continue;
          this.trainReadout(neg, act, 0, lr * 0.45);
          trained.add(neg);
          report.negatives++;
        }
        // Fact-level competition: suppress the answer tokens of other known
        // facts on this prompt, so the same fact's answer is rewarded against
        // competing fact answers rather than only against random vocabulary.
        for (const neg of contrast) {
          report.error += this.trainReadout(neg, act, 0, lr * 0.45);
          trained.add(neg);
          report.contrastNegatives++;
        }
      }
    }
    report.trained = [...trained];
    return report;
  }

  // Send confirmed learning into the network and the readout.
  // Returns a report used by diagnostics and tests.
  learnSequence(promptIds, replyIds, { rewardValue = 0.8, trainReadout: doReadout = true, negativeIds = [], contrastIds = [] } = {}) {
    const beforeWeights = this.weights.slice(0, this.n * SNN.K);
    const beforeReadout = new Map();
    for (const [id, w] of this.readout) beforeReadout.set(id, w.slice(0, this.n));
    const trained = new Set();
    let readoutError = 0;
    // Phase A: prompt context -> reply tokens. This lets inference score a
    // candidate reply from neural activity after the input prompt alone.
    let association = { trained: [], positives: 0, negatives: 0, contrastNegatives: 0, error: 0 };
    if (doReadout) {
      association = this.learnPromptReply(promptIds, replyIds, { negativePool: negativeIds, contrastIds });
      for (const id of association.trained) trained.add(id);
      readoutError += association.error;
    }
    const sequence = [...promptIds.filter(id => id >= 0), ...replyIds.filter(id => id >= 0)];
    let lastNext = null;
    for (let step = 0; step < sequence.length; step++) {
      this.stimulateToken(sequence[step], 1);
      this.step(3);
      if (doReadout && step + 1 < sequence.length) {
        const nextId = sequence[step + 1];
        const act = this.activity();
        readoutError += this.trainReadout(nextId, act, 1, 0.1);
        trained.add(nextId);
        // Negative sampling keeps unrelated readouts from drifting up.
        const negatives = [sequence[(step + 5) % sequence.length], sequence[(step + 11) % sequence.length]]
          .filter(id => id >= 0 && id !== nextId).slice(0, 2);
        for (const negId of negatives) { this.trainReadout(negId, act, 0, 0.05); trained.add(negId); }
      }
      lastNext = sequence[step];
    }
    if (lastNext !== null) { this.stimulateToken(lastNext, 0.6); this.step(2); }
    const dopamine = this.reward(rewardValue);
    let synapseDelta = 0;
    for (let i = 0; i < this.n * SNN.K; i++) synapseDelta += Math.abs(this.weights[i] - beforeWeights[i]);
    let readoutDelta = 0;
    for (const [id, now] of this.readout) {
      const before = beforeReadout.get(id);
      for (let i = 0; i < this.n; i++) {
        const old = before ? before[i] : 0;
        readoutDelta += Math.abs(now[i] - old);
      }
    }
    return {
      stimulated: sequence.length,
      neurons: this.n,
      spikes: this.spikes,
      dopamine,
      synapseDelta,
      readoutDelta,
      readoutTokens: [...trained],
      readoutError,
      association: { positives: association.positives, negatives: association.negatives, contrastNegatives: association.contrastNegatives || 0, tokens: association.trained.length }
    };
  }

  // Activity statistics and top active cells for the inspector.
  summarize() {
    const act = this.activity();
    const top = Array.from(act, (v, i) => ({ id: i, activity: v }))
      .sort((a, b) => b.activity - a.activity).slice(0, 5);
    return {
      neurons: this.n, cap: this.cap, synapses: this.n * SNN.K, ticks: this.ticks,
      spikes: this.spikes, births: this.births, dopamine: this.dopamine, novelty: this.novelty,
      activityEnergy: this.activityEnergy(), topCells: top, readoutTokens: this.readout.size
    };
  }

  cellInfo(id) {
    if (!Number.isInteger(id) || id < 0 || id >= this.n) return null;
    const outgoing = [];
    for (let k = 0; k < SNN.K; k++) {
      const slot = id * SNN.K + k;
      outgoing.push({ to: this.targets[slot], weight: this.weights[slot], eligibility: this.elig[slot] });
    }
    const outgoingIds = new Set(outgoing.map(o => o.to));
    const incoming = [];
    for (let i = 0; i < this.n; i++) {
      for (let k = 0; k < SNN.K; k++) {
        const slot = i * SNN.K + k;
        if (this.targets[slot] === id) incoming.push({ from: i, weight: this.weights[slot], inhibitory: this.kind[i] === 1 });
      }
    }
    return {
      id, role: id < SNN.SENSORY ? 'input' : this.kind[id] === 1 ? 'inhibitory' : 'excitatory',
      voltage: this.v[id], trace: this.trace[id], rate: this.rate[id],
      outgoing, incoming,
      activity: this.trace[id] * 0.7 + this.v[id] * 0.3
    };
  }

  snapshot() {
    const num = (x, digits) => { const v = +x.toFixed(digits); return v === 0 ? 0 : v; };
    const readout = [];
    for (const [id, w] of this.readout) {
      const trimmed = Array.from(w.slice(0, this.n), x => num(x, 5));
      if (trimmed.some(x => x !== 0)) readout.push([id, trimmed]);
    }
    return {
      version: SNN.VERSION, seed: this.seed, n: this.n, cap: this.cap,
      ticks: this.ticks, spikes: this.spikes, births: this.births, pruned: this.pruned,
      dopamine: num(this.dopamine, 5), novelty: num(this.novelty, 5),
      v: Array.from(this.v.slice(0, this.n), x => num(x, 4)),
      u: Array.from(this.u.slice(0, this.n), x => num(x, 4)),
      trace: Array.from(this.trace.slice(0, this.n), x => num(x, 4)),
      rate: Array.from(this.rate.slice(0, this.n), x => num(x, 5)),
      kind: Array.from(this.kind.slice(0, this.n)),
      targets: Array.from(this.targets.slice(0, this.n * SNN.K)),
      weights: Array.from(this.weights.slice(0, this.n * SNN.K), x => num(x, 4)),
      elig: Array.from(this.elig.slice(0, this.n * SNN.K), x => num(x, 4)),
      readout
    };
  }

  static validate(raw) {
    if (!raw || raw.version !== SNN.VERSION) return false;
    if (!Number.isInteger(raw.n) || raw.n < SNN.START || raw.n > SNN.CAP) return false;
    if (!Number.isInteger(raw.cap) || raw.cap < raw.n || raw.cap > SNN.CAP) return false;
    for (const key of ['v', 'u', 'trace', 'rate', 'kind']) {
      if (!Array.isArray(raw[key]) || raw[key].length !== raw.n) return false;
    }
    if (!Array.isArray(raw.targets) || raw.targets.length !== raw.n * SNN.K) return false;
    if (!Array.isArray(raw.weights) || raw.weights.length !== raw.n * SNN.K) return false;
    if (!Array.isArray(raw.elig) || raw.elig.length !== raw.n * SNN.K) return false;
    if (raw.targets.some(t => !Number.isInteger(t) || t < 0 || t >= raw.n)) return false;
    if (raw.weights.some(w => !Number.isFinite(w) || w < 0.01 || w > 8.01)) return false;
    if (!Array.isArray(raw.readout)) return false;
    for (const row of raw.readout) {
      if (!Array.isArray(row) || !Number.isInteger(row[0]) || row[0] < 0 || !Array.isArray(row[1]) || row[1].length !== raw.n) return false;
      if (row[1].some(x => !Number.isFinite(x) || Math.abs(x) > 8.001)) return false;
    }
    return true;
  }

  static from(raw, seed = 1) {
    if (!NeuralNetwork.validate(raw)) throw new Error('Invalid neural state');
    const net = new NeuralNetwork(raw.seed || seed, raw.cap);
    net.n = raw.n; net.ticks = raw.ticks | 0; net.spikes = raw.spikes | 0;
    net.births = raw.births | 0; net.pruned = raw.pruned | 0;
    net.dopamine = Number(raw.dopamine) || 0; net.novelty = Number(raw.novelty) || 0;
    net.v.set(raw.v); net.u.set(raw.u); net.trace.set(raw.trace); net.rate.set(raw.rate); net.kind.set(raw.kind);
    net.targets.set(raw.targets); net.weights.set(raw.weights); net.elig.set(raw.elig);
    net.readout = new Map();
    for (const [id, w] of raw.readout) {
      const arr = new Float32Array(SNN.CAP);
      arr.set(w);
      net.readout.set(id, arr);
    }
    // Keep the RNG stream deterministic across restore.
    net.rng = makeRng(net.seed ^ 0x9e3779b9);
    return net;
  }
}
