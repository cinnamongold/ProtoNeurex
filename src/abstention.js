// Learned fact-evidence abstention signal for the engine-only baseline.
// The logistic model is fitted on the training split only (84 training facts
// taught in base wording; 168 other training wordings). It combines the top
// score and margin with fact-level evidence behind the top candidate:
// content overlap with facts that support the same answer, overlap with their
// subjects, wording agreement for the nearest taught fact, and the number of
// distinct supporting facts. Held-out facts, wording split test rows and
// probes are never used to fit weights or choose the threshold.

export const ABSTENTION_FEATURES = Object.freeze([
  'logScore', 'marginRatio', 'candOverlap', 'candSubject', 'agreement', 'logSupportFacts'
]);

export const LEARNED_ABSTENTION_MODEL = Object.freeze({
  kind: 'logistic-regression',
  threshold: 0.5,
  weights: Object.freeze([
    0.31560845092445333,
    0.177265876031263,
    0.8138915503816482,
    0.6731774667202913,
    1.1053497397135053,
    -0.12284989055537936
  ]),
  bias: 0.20561554195856155,
  mean: Object.freeze([
    1.53080588633551,
    0.39038347023809505,
    0.4887202380952376,
    0.4171845238095235,
    0.5476190476190468,
    1.1609559509911282
  ]),
  sd: Object.freeze([
    1.136160853864413,
    1.026250641056263,
    1.0816096356246707,
    1.0676829364824194,
    1.1170194386418928,
    1.102587664920752
  ]),
  training: Object.freeze({
    split: 'train split seed 0 only: 84 training facts taught in base wording; 168 other training wordings',
    positives: 91,
    correct: 89,
    wrong: 0,
    abstained: 79
  })
});

const STOP = new Set(['a', 'an', 'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'do', 'does', 'did', 'have', 'has', 'had', 'what', 'which', 'who', 'whom', 'whose', 'where', 'when', 'why', 'how', 'in', 'on', 'of', 'to', 'for', 'with', 'by', 'at', 'from', 'and', 'or', 'it', 'this', 'that', 'these', 'those', 'i', 'you', 'we', 'they', 'he', 'she', 'his', 'her', 'their', 'its', 'there', 'here']);
const GLUE = new Set(['color', 'colour', 'like', 'kind', 'type', 'made', 'make', 'called', 'name', 'known', 'condition', 'number', 'describe', 'place', 'time']);

export function evidenceRawTokens(text) {
  return String(text ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim().split(/\s+/).filter(Boolean);
}

function evidenceNorm(text) {
  return evidenceRawTokens(text).join(' ');
}

function tokensNoStop(text) {
  return evidenceRawTokens(text).filter(t => !STOP.has(t));
}

function evidenceContent(text) {
  return tokensNoStop(text).filter(t => !GLUE.has(t));
}

function evidenceSimToken(a, b) {
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4) {
    let n = 0;
    const lim = Math.min(a.length, b.length);
    while (n < lim && a[n] === b[n]) n++;
    if (n >= 4 && Math.abs(a.length - b.length) <= 2) return true;
  }
  return false;
}

function evidenceOverlap(queryTokens, vocabTokens) {
  if (!queryTokens.length) return 0;
  let hit = 0;
  for (const q of queryTokens) if (vocabTokens.some(t => evidenceSimToken(q, t))) hit++;
  return hit / queryTokens.length;
}

function evidenceFactKey(f) {
  return (f.subjectKey || evidenceNorm(f.subject)) + '|' + f.relation;
}

export function evidenceFeatures(facts, queryText, engine) {
  const list = Array.isArray(facts) ? facts : [];
  const e = engine || {};
  const candidate = e.text == null ? '' : String(e.text).trim();
  const candidateNorm = evidenceNorm(candidate);
  const queryContent = evidenceContent(queryText);
  let bestAll = { overlap: 0, fact: null, subject: 0 };
  let bestCand = { overlap: 0, fact: null, subject: 0 };
  let supportWordings = 0;
  const supportKeys = new Set();
  for (const f of list) {
    const v = [...tokensNoStop(f.wording || ''), ...tokensNoStop(f.subject || ''), ...tokensNoStop(f.subjectKey || ''), ...tokensNoStop(f.relation || ''), ...tokensNoStop(f.object || '')];
    const ov = evidenceOverlap(queryContent, v);
    const subjectTokens = [...tokensNoStop(f.subject || ''), ...tokensNoStop(f.subjectKey || '')];
    const subjectOverlap = evidenceOverlap(queryContent, subjectTokens);
    if (ov > bestAll.overlap || (ov === bestAll.overlap && subjectOverlap > bestAll.subject)) {
      bestAll = { overlap: ov, fact: f, subject: subjectOverlap };
    }
    if (evidenceNorm(f.object) === candidateNorm && subjectOverlap > 0) {
      supportWordings++;
      supportKeys.add(evidenceFactKey(f));
      if (ov > bestCand.overlap || (ov === bestCand.overlap && subjectOverlap > bestCand.subject)) {
        bestCand = { overlap: ov, fact: f, subject: subjectOverlap };
      }
    }
  }
  const supportFacts = supportKeys.size;
  let agreement = 0;
  if (bestAll.fact) {
    const key = evidenceFactKey(bestAll.fact);
    const group = list.filter(f => evidenceFactKey(f) === key);
    const same = group.filter(f => evidenceNorm(f.object) === candidateNorm).length;
    agreement = group.length ? same / group.length : 0;
  }
  const bestCandOverlap = +bestCand.overlap.toFixed(3);
  const bestCandSubject = +bestCand.subject.toFixed(3);
  const agreementRounded = +agreement.toFixed(3);
  return {
    candidate,
    supportFacts,
    supportWordings,
    bestCandOverlap,
    bestCandSubject,
    agreement: agreementRounded,
    features: [
      Math.log(Math.max(0.1, Number(e.final ?? 0))),
      Number(e.marginRatio ?? 0),
      bestCandOverlap,
      bestCandSubject,
      agreementRounded,
      Math.log1p(supportFacts)
    ]
  };
}

function abstentionSigmoid(z) {
  if (z >= 0) { const e = Math.exp(-z); return 1 / (1 + e); }
  const e = Math.exp(z);
  return e / (1 + e);
}

export function learnedAbstentionDecision(facts, queryText, engine) {
  const ev = evidenceFeatures(facts, queryText, engine);
  const model = LEARNED_ABSTENTION_MODEL;
  let z = model.bias;
  for (let i = 0; i < ev.features.length; i++) {
    const normalized = (ev.features[i] - model.mean[i]) / model.sd[i];
    z += model.weights[i] * normalized;
  }
  const probability = abstentionSigmoid(z);
  const evidenceOk = ev.supportFacts >= 1;
  const passed = evidenceOk && probability >= model.threshold;
  return {
    ...ev,
    probability: +probability.toFixed(6),
    threshold: model.threshold,
    evidenceOk,
    passed
  };
}
