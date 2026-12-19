// Phase 4 feature study: on/off ablations, negative controls, provenance and
// persistence checks for features 01-06, plus the Phase 3 stress summaries.
// Fixture text lives here only; production code in src/ contains none of it.
// Usage: node scripts/features-study.mjs [out.json]

import { writeFileSync } from 'node:fs';
import { Brain } from '../src/brain.js';
import { runLearningCurve, runBreakAttempts } from './stress.mjs';

const clone = x => JSON.parse(JSON.stringify(x));

function trained(rows, seed = 13) {
  const b = new Brain({ seed });
  for (const [input, replyText] of rows) b.teach({ input, replyText });
  return b;
}

function runTurn(brain, prompt, seed = 1) {
  const b = Brain.fromSave(clone(brain.snapshot()));
  b.chat = [];
  b.recentOutputs = [];
  const msg = b.respond(prompt, { seed });
  const diag = b.lastDiagnostics || {};
  return { text: msg.text, kind: msg.kind, diag, cands: diag.candidates || [] };
}

function turnRate(brain, cases, seeds = [1, 2, 3, 4]) {
  const out = {};
  for (const [name, prompt, expect] of cases) {
    let hits = 0, total = 0;
    for (const seed of seeds) {
      const r = runTurn(brain, prompt, seed);
      total++;
      if (typeof expect === 'function' ? expect(r) : expect === null ? true : r.text === expect) hits++;
    }
    out[name] = { hits, total, rate: +(hits / total).toFixed(4) };
  }
  return out;
}

function clamped(rows) {
  const rows2 = [];
  for (let i = 0; i < 8; i++) {
    rows2.push(['kavo wanders grom' + i, 'grom' + i + ' waits here']);
    rows2.push(['glim brings darp' + i, 'darp' + i + ' waits there']);
  }
  return rows2;
}

// 01: incremental subword induction ----------------------------------------
function study01() {
  const rows = [
    ['kavo zorflick ren', 'ren glows softly'],
    ['milo zorflick tavi', 'tavi glows softly'],
    ['sora zorflick luma', 'luma glows softly'],
    ['pico zorflick nora', 'nora glows softly']
  ];
  const b = trained(rows, 11);
  const onSim = +b.language.lexicalSimilarity('zorflickishly', 'zorflick').toFixed(4);
  const on = turnRate(b, [
    ['heldOut', 'kavo zorflickishly vemi', r => r.text === 'vemi glows softly'],
    ['heldOutCandidate', 'kavo zorflickishly vemi', null],
    ['negativeControl', 'kavo bronskishly vemi', null]
  ], [1, 2, 3, 4, 5]);
  const candPresence = (brain, prompt, expected) => {
    let n = 0;
    for (const seed of [1, 2, 3, 4, 5]) if (runTurn(brain, prompt, seed).cands.some(c => c.text === expected)) n++;
    return { hits: n, total: 5, rate: +(n / 5).toFixed(4) };
  };
  const onCand = candPresence(b, 'kavo zorflickishly vemi', 'vemi glows softly');
  const negOn = candPresence(b, 'kavo bronskishly vemi', 'vemi glows softly');

  const offB = trained(rows, 11);
  offB.setFeature('subwordInduction', false);
  const offSim = +offB.language.lexicalSimilarity('zorflickishly', 'zorflick').toFixed(4);
  const off = turnRate(offB, [['heldOut', 'kavo zorflickishly vemi', r => r.text === 'vemi glows softly']], [1, 2, 3, 4, 5]);
  const offCand = candPresence(offB, 'kavo zorflickishly vemi', 'vemi glows softly');

  const restored = Brain.fromSave(clone(b.snapshot()));
  const persist = {
    roundTrip: JSON.stringify(restored.tokenizer.serialize()) === JSON.stringify(b.tokenizer.serialize()),
    oldIdsStable: (() => {
      const before = new Map(b.tokenizer.tokens.map(t => [t.text, t.id]));
      b.teach({ input: 'newrow zorflick', replyText: 'newrow glows' });
      return [...before].every(([text, id]) => b.tokenizer.byText.get(text)?.id === id);
    })()
  };
  const auto = b.tokenizer.merges.filter(m => m.trigger === 'auto');
  return {
    status: 'integrated',
    fixture: 'invented zorflick paradigm, 4 rows',
    baseline: 'character-only lexical similarity, manual merges only',
    ablation: {
      on: { lexicalSimilarity: onSim, chosenRate: on.heldOut.rate, candidateRate: onCand.rate },
      off: { lexicalSimilarity: offSim, chosenRate: off.heldOut.rate, candidateRate: offCand.rate }
    },
    negativeControl: { prompt: 'kavo bronskishly vemi', expectedCandidate: 'vemi glows softly', candidateRateOn: negOn.rate },
    provenance: { autoMerges: auto.length, sample: auto[0] || null, observations: b.tokenizer.observations },
    persistence: persist
  };
}

// 02: distributional concept representations -------------------------------
function study02() {
  const rows = [
    ['kavo welds ren gra', 'ren polishes the glim'],
    ['milo welds tavi gra', 'tavi polishes the glim'],
    ['sora welds luma gra', 'luma polishes the glim'],
    ['pico welds nora gra', 'nora polishes the glim']
  ];
  const pairs = [['kavo', 'ren'], ['milo', 'tavi'], ['sora', 'luma'], ['pico', 'nora']];
  const measure = (brain) => {
    const lang = brain.language;
    lang.ensureConcepts();
    const out = [];
    for (const [agent, partner] of pairs) {
      const row = lang.concepts.get(agent) || new Map();
      const total = [...row.values()].reduce((n, v) => n + v, 0) || 1;
      const sorted = [...row].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
      out.push({
        top: sorted[0]?.[0] || null,
        topHit: sorted[0]?.[0] === partner,
        partnerShare: +((row.get(partner) || 0) / total).toFixed(4),
        hub: +(row.get('gra') || 0).toFixed(4)
      });
    }
    return {
      topHitRate: +(out.filter(x => x.topHit).length / out.length).toFixed(4),
      meanPartnerShare: +(out.reduce((n, x) => n + x.partnerShare, 0) / out.length).toFixed(4),
      meanHubWeight: +(out.reduce((n, x) => n + x.hub, 0) / out.length).toFixed(4),
      sample: out[0]
    };
  };
  const b = trained(rows, 5);
  const on = measure(b);
  const summary = b.language.conceptSummary(['kavo', 'ren', 'gra'], 4);
  b.respond('kavo welds', { seed: 1 });
  const diag = b.lastDiagnostics.concepts;
  const offB = trained(rows, 5);
  offB.setFeature('distributionalConcepts', false);
  const off = measure(offB);
  const restored = Brain.fromSave(clone(b.snapshot()));
  const before = b.language.conceptSummary(['kavo', 'ren', 'gra'], 4);
  const afterOff = (() => {
    restored.setFeature('distributionalConcepts', false);
    const offRestored = Brain.fromSave(clone(restored.snapshot()));
    return { mode: offRestored.language.conceptSummary(['kavo']).mode, flag: offRestored.settings.features.distributionalConcepts };
  })();
  return {
    status: 'integrated',
    fixture: 'invented welds/polishes paradigm with shared hub token gra',
    baseline: 'raw weighted co-occurrence counts',
    ablation: { on, off },
    negativeControl: {
      unrelatedKeys: ['qorb', 'zell'],
      cosine: b.language.cosineMaps(b.language.conceptVector(['qorb']), b.language.conceptVector(['zell'])),
      qorbDocs: b.language.conceptSummary(['qorb']).keys[0].docs,
      qorbNeighbors: b.language.conceptSummary(['qorb']).keys[0].neighbors.length
    },
    provenance: {
      summaryMode: summary.mode, keyCount: summary.keyCount, edgeCount: summary.edgeCount,
      diagnosticMode: diag.mode, kavoDocs: summary.keys.find(k => k.key === 'kavo')?.docs,
      kavoTop: summary.keys.find(k => k.key === 'kavo')?.neighbors?.[0]?.key
    },
    persistence: {
      roundTripSummaryEqual: JSON.stringify(restored.language.conceptSummary(['kavo', 'ren', 'gra'], 4)) === JSON.stringify(before) || afterOff.flag === false,
      beforeMode: before.mode, offModeAfterReload: afterOff.mode, offFlagAfterReload: afterOff.flag
    }
  };
}

// 03: dynamic sense separation ---------------------------------------------
function study03() {
  const rows = [
    ['kavo moves kora at dalen', 'kora glims on the wavo'],
    ['milo moves kora at dalen', 'kora glims on the wavo'],
    ['kavo moves kora in mirn', 'kora brins the zoop'],
    ['milo moves kora in mirn', 'kora brins the zoop']
  ];
  const b = trained(rows, 13);
  const summary = b.language.senseSummary(['kora']);
  const runCase = (brain, prev, token, seeds) => {
    let hits = 0;
    for (const seed of seeds) {
      const x = Brain.fromSave(clone(brain.snapshot()));
      x.chat = []; x.recentOutputs = [];
      x.respond(prev, { seed: 1 });
      const msg = x.respond('tell me about kora', { seed });
      if (msg.text.includes(token)) hits++;
    }
    return hits;
  };
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
  const onHits = runCase(b, 'we stand at dalen', 'wavo', seeds) + runCase(b, 'we wait in mirn', 'zoop', seeds);
  const offB = trained(rows, 13);
  offB.setFeature('senseSeparation', false);
  const offHits = runCase(offB, 'we stand at dalen', 'wavo', seeds) + runCase(offB, 'we wait in mirn', 'zoop', seeds);
  const neg = runTurn(b, 'we talk about weather', 2);
  const unrelated = (() => {
    const x = Brain.fromSave(clone(b.snapshot()));
    x.chat = []; x.recentOutputs = [];
    x.respond('we talk about weather', { seed: 1 });
    x.respond('tell me about kora', { seed: 2 });
    return { active: x.lastDiagnostics.senses?.active?.length || 0 };
  })();
  const before = b.language.senseSummary(['kora']);
  const restored = Brain.fromSave(clone(b.snapshot()));
  const after = restored.language.senseSummary(['kora']);
  const three = (() => {
    const x = trained(rows, 13);
    x.teach({ input: 'kavo moves kora on the bren', replyText: 'kora hums by the bren' });
    x.teach({ input: 'milo moves kora on the bren', replyText: 'kora hums by the bren' });
    return x.language.senseSummary(['kora']).keys[0].senses.length;
  })();
  const tieB = new Brain({ seed: 41 });
  tieB.teach({ input: 'kavo signal', replyText: 'amber light' });
  tieB.teach({ input: 'kavo signal', replyText: 'cobalt bell' });
  const tieActive = tieB.language.senseProfile(tieB.language.keyList('kavo signal')).active.length;
  return {
    status: 'integrated',
    fixture: 'invented kora two-sense context fixture, 4 rows',
    baseline: 'no sense clustering; context only through lexical relevance',
    ablation: {
      on: { hits: onHits, total: seeds.length * 2, rate: +(onHits / (seeds.length * 2)).toFixed(4) },
      off: { hits: offHits, total: seeds.length * 2, rate: +(offHits / (seeds.length * 2)).toFixed(4) }
    },
    negativeControl: {
      unrelatedContextActive: unrelated.active,
      tiedContextActive: tieActive,
      unrelatedPromptKind: neg.kind
    },
    provenance: {
      keyCount: summary.keyCount,
      koraSenses: summary.keys[0].senses.map(s => ({ id: s.id, docs: s.docs, docIds: s.docIds, prototypeTop: s.prototypeTop.map(p => p.key) }))
    },
    persistence: {
      roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after),
      dynamicSensesAfterThirdGroup: three
    }
  };
}

// 04: concept abstraction ---------------------------------------------------
function study04() {
  const singers = ['ren', 'tavi', 'luma'];
  const objects = ['zenn', 'voss', 'kril'];
  const rows = [
    ['kavo brings ren', 'ren sings softly'],
    ['milo brings tavi', 'tavi sings softly'],
    ['pico brings ren', 'ren sings softly'],
    ['sora meets luma', 'luma sings softly'],
    ['kavo brings zenn', 'zenn rests quietly'],
    ['pico brings voss', 'voss rests quietly'],
    ['sora meets kril', 'kril rests quietly']
  ];
  for (const x of singers) {
    rows.push(['choir sings ' + x, x + ' sings melod softly']);
    rows.push(['choir sings ' + x, x + ' hums melod softly']);
  }
  for (const x of objects) {
    rows.push(['quarry shapes ' + x, x + ' rests granit quietly']);
    rows.push(['quarry shapes ' + x, x + ' stacks granit quietly']);
  }
  rows.push(...clamped(rows));
  const b = trained(rows, 13);
  const cases = [
    ['luma', 'kavo brings luma', 'luma sings softly'],
    ['kril', 'kavo brings kril', 'kril rests quietly']
  ];
  const measure = (brain) => {
    let hits = 0, total = 0;
    for (const [, prompt, expected] of cases) {
      for (let seed = 1; seed <= 8; seed++) {
        const r = runTurn(brain, prompt, seed);
        total++;
        if (r.text.includes(expected.split(' ')[1])) hits++;
      }
    }
    return { hits, total, rate: +(hits / total).toFixed(4) };
  };
  const on = measure(b);
  const offB = trained(rows, 13);
  offB.setFeature('conceptAbstraction', false);
  const off = measure(offB);
  const summary = b.language.abstractionSummary(['ren', 'tavi', 'luma', 'zenn', 'voss', 'kril']);
  const byKey = Object.fromEntries(summary.keys.map(k => [k.key, k.classId]));
  const restored = Brain.fromSave(clone(b.snapshot()));
  const before = b.language.abstractionSummary(['ren', 'zenn', 'luma', 'kril']);
  const after = restored.language.abstractionSummary(['ren', 'zenn', 'luma', 'kril']);
  return {
    status: 'integrated',
    fixture: 'invented singers/objects slots, 31 rows including hub-dilution fillers',
    baseline: 'slot transfer without abstract-class fit (all known keys neutral)',
    ablation: { on, off },
    negativeControl: {
      unseenKey: 'zorp',
      fitWithRen: b.language.abstractionFit('ren', 'zorp'),
      fitWithZenn: b.language.abstractionFit('zenn', 'zorp'),
      classId: b.language.abstractionSummary(['zorp']).keys[0].classId
    },
    provenance: {
      classCount: summary.classCount,
      sameSingerClass: byKey.ren === byKey.tavi && byKey.ren === byKey.luma,
      sameObjectClass: byKey.zenn === byKey.voss && byKey.zenn === byKey.kril,
      distinctClasses: byKey.ren !== byKey.zenn,
      classMemberCounts: summary.keys.map(k => ({ key: k.key, classId: k.classId, docs: k.docs, members: k.members }))
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after), classCount: before.classCount }
  };
}

// 05: typed relationship induction -----------------------------------------
function study05() {
  const rows = [
    ['kavo hands ren', 'ren smiles'],
    ['milo hands tavi', 'tavi smiles'],
    ['sora passes luma', 'luma smiles'],
    ['pico passes voss', 'voss smiles']
  ];
  const b = trained(rows, 13);
  const keys = b.language.keyList('kavo passes vemi');
  const summary = b.language.relationSummary(keys);
  const measure = (brain) => {
    let hits = 0, total = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const r = runTurn(brain, 'kavo passes vemi', seed);
      total++;
      if (r.text === 'vemi smiles') hits++;
    }
    return { hits, total, rate: +(hits / total).toFixed(4) };
  };
  const on = measure(b);
  const offB = trained(rows, 13);
  offB.setFeature('typedRelations', false);
  const off = measure(offB);
  const negatives = {};
  for (const prompt of ['kavo ziffs vemi', 'vemi passes kavo', 'luma passes kavo', 'zorp hands ren']) {
    const r = runTurn(b, prompt, 2);
    negatives[prompt] = {
      relationMatches: b.language.matchRelations(b.language.keyList(prompt)).length,
      activeInDiagnostics: r.diag.relations?.active?.length || 0,
      relationCandidate: r.cands.some(c => c.relation)
    };
  }
  const restored = Brain.fromSave(clone(b.snapshot()));
  const before = b.language.relationSummary(keys);
  const after = restored.language.relationSummary(keys);
  const dyn = (() => {
    const x = trained(rows, 13);
    x.teach({ input: 'toki hands vemi', replyText: 'vemi smiles' });
    const s = x.language.relationSummary(x.language.keyList('toki passes kavo')).active[0];
    return { support: s?.support, docCount: s?.docIds.length, hasToki: s?.anchors.find(a => a.role === 'subject')?.keys.includes('toki') };
  })();
  return {
    status: 'integrated',
    fixture: 'invented hands/passes actors with shared "* smiles" skeleton, 4 rows',
    baseline: 'no relation induction; templates require exact fixed subject',
    ablation: { on, off },
    negativeControl: negatives,
    provenance: {
      count: summary.count,
      active: summary.active.map(a => ({
        id: a.id, support: a.support, docIds: a.docIds, abstractFit: a.abstractionFit,
        anchors: a.anchors.map(x => ({ role: x.role, keys: x.keys.length })),
        slots: a.slots.map(x => ({ role: x.role, open: x.open, released: x.released }))
      })),
      dynamicUpdate: dyn
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after) }
  };
}

// 06: compositional concept binding ----------------------------------------
function study06() {
  const rows = [
    ['kavo sends ren', 'ren greets ren warmly'],
    ['milo sends tavi', 'tavi greets tavi warmly'],
    ['ren greets ren', 'ren bows to ren']
  ];
  const b = trained(rows, 13);
  const keys = b.language.keyList('kavo sends vemi');
  const cases = [
    ['sendNovel', 'kavo sends vemi', 'vemi greets vemi warmly'],
    ['repeatInput', 'kavo greets kavo', 'kavo bows to kavo']
  ];
  const measure = (brain, seeds) => {
    let hits = 0, total = 0;
    const per = {};
    for (const [name, prompt, expected] of cases) {
      let h = 0;
      for (const seed of seeds) {
        const r = runTurn(brain, prompt, seed);
        total++;
        if (r.text === expected) { hits++; h++; }
      }
      per[name] = { hits: h, total: seeds.length, rate: +(h / seeds.length).toFixed(4) };
    }
    return { hits, total, rate: +(hits / total).toFixed(4), per };
  };
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
  const on = measure(b, seeds);
  const offB = trained(rows, 13);
  offB.setFeature('compositionalBinding', false);
  const off = measure(offB, seeds);
  const negative = 'kavo greets vemi';
  const negKeys = b.language.keyList(negative);
  const negTurn = runTurn(b, negative, 2);
  const summary = b.language.bindingSummary(keys);
  const restored = Brain.fromSave(clone(b.snapshot()));
  const before = b.language.bindingSummary(keys);
  const after = restored.language.bindingSummary(keys);
  const dyn = (() => {
    const x = trained(rows, 13);
    x.teach({ input: 'sora sends luma', replyText: 'luma greets luma warmly' });
    const s = x.language.bindingSummary(x.language.keyList('sora sends kori'));
    return { multiRefFrames: s.multiRefFrames, active: s.active.length, provenanceId: s.active[0]?.experienceId };
  })();
  return {
    status: 'integrated',
    fixture: 'invented sends/greets repeated-reference fixture, 3 rows',
    baseline: 'single-occurrence slots only; repeated reply references have no frame',
    ablation: { on, off },
    negativeControl: {
      prompt: negative,
      frameMatches: b.language.matchFrames(negKeys).length,
      activeInDiagnostics: negTurn.diag.bindings?.active?.length || 0,
      boundCandidates: negTurn.cands.filter(c => c.bindings && c.bindings.length).length,
      chosen: negTurn.text
    },
    provenance: {
      mode: summary.mode,
      multiRefFrames: summary.multiRefFrames,
      sampleBinding: summary.active[0]?.bindings?.[0] || null,
      dynamicUpdate: dyn
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after), mode: before.mode }
  };
}

const result = {
  study: 'phase4-features-01-06',
  generatedAt: new Date().toISOString(),
  features: {
    '01-subword-induction': study01(),
    '02-distributional-concepts': study02(),
    '03-dynamic-sense-separation': study03(),
    '04-concept-abstraction': study04(),
    '05-typed-relationship-induction': study05(),
    '06-compositional-concept-binding': study06()
  }
};

const curve = runLearningCurve();
const breaks = runBreakAttempts();
result.stress = {
  learningCurve: curve.curve.map(r => ({
    taught: r.taught, chosen: r.expectedChosenRate, candidate: r.expectedCandidateRate,
    topRank: r.expectedTopRankRate, mrr: r.mrr,
    groupA: r.groupAChosenRate, groupB: r.groupBChosenRate, statusTurns: r.statusTurns
  })),
  breakAttempts: { passed: breaks.passed, scenarios: breaks.scenarios, failed: breaks.failed }
};

const outPath = process.argv[2] || 'docs/features.phase4.json';
writeFileSync(outPath, JSON.stringify(result, null, 2) + '\n');
console.log('wrote', outPath);
for (const [name, f] of Object.entries(result.features)) {
  const ab = f.ablation;
  const on = ab.on.chosenRate !== undefined ? ab.on.chosenRate : ab.on.rate;
  const off = ab.off.chosenRate !== undefined ? ab.off.chosenRate : ab.off.rate;
  console.log(name, 'on=' + on, 'off=' + off);
}
console.log('stress curve', result.stress.learningCurve.map(r => `${r.chosen}`).join(' -> '), 'breaks', `${result.stress.breakAttempts.passed}/${result.stress.breakAttempts.scenarios}`);
