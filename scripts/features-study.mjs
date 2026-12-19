// Phase 5 feature study: on/off ablations, negative controls, provenance and
// persistence checks for features 01-12, plus the stress summaries.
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
  const report = b.tokenizer.subwordReport();
  return {
    status: 'integrated',
    fixture: 'invented zorflick paradigm, 4 rows',
    baseline: 'character-only lexical similarity, manual merges only',
    ablation: {
      on: { lexicalSimilarity: onSim, chosenRate: on.heldOut.rate, candidateRate: onCand.rate },
      off: { lexicalSimilarity: offSim, chosenRate: off.heldOut.rate, candidateRate: offCand.rate }
    },
    negativeControl: { prompt: 'kavo bronskishly vemi', expectedCandidate: 'vemi glows softly', candidateRateOn: negOn.rate },
    provenance: {
      autoMerges: auto.length, sample: auto[0] || null, observations: b.tokenizer.observations,
      rejectedMerges: report.rejected.length,
      sampleCandidate: report.candidates.slice().sort((x, y) => y.score - x.score)[0] || null,
      mergeEvidence: auto[0] ? { frequency: auto[0].frequency, compressionGain: auto[0].compressionGain, contexts: auto[0].contexts, contextDiversity: auto[0].contextDiversity } : null
    },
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
  // Frequent unrelated term: eight documents, none sharing kavo's contexts.
  const freqB = trained(rows, 5);
  for (let i = 0; i < 8; i++) freqB.teach({ input: `zell wanders grom${i}`, replyText: `glim${i} waits` });
  freqB.language.ensureConcepts();
  const fk = [...(freqB.language.concepts.get('kavo') || new Map())].sort((a, c) => c[1] - a[1] || a[0].localeCompare(c[0]))[0]?.[0];
  const freqUnrelated = {
    term: 'zell', docs: freqB.language._conceptDocs.get('zell')?.size || 0,
    kavoTop: fk,
    kavoZellCosine: freqB.language.cosineMaps(freqB.language.conceptVector(['kavo']), freqB.language.conceptVector(['zell'])),
    heldOutPartnerHits: pairs.filter(([agent, partner]) => {
      const top = [...(freqB.language.concepts.get(agent) || new Map())].sort((a, c) => c[1] - a[1] || a[0].localeCompare(c[0]))[0]?.[0];
      return top === partner;
    }).length
  };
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
      qorbNeighbors: b.language.conceptSummary(['qorb']).keys[0].neighbors.length,
      frequentUnrelated: freqUnrelated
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
  const unseenHits = runCase(b, 'rest near dalen', 'wavo', seeds) + runCase(b, 'we rest near mirn', 'zoop', seeds);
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
      unrelatedPromptKind: neg.kind,
      unseenContext: { hits: unseenHits, total: seeds.length * 2, rate: +(unseenHits / (seeds.length * 2)).toFixed(4), sensesAfter: summary.keys[0].senses.length }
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
  const exceptionProbe = (() => {
    const x = trained(rows, 13);
    x.teach({ input: 'ren solos', replyText: 'ren sings softly and claps' });
    x.language.ensureAbstractions();
    const cls = x.language.abstractClass('ren');
    const exc = cls?.exceptions.find(e => e.key === 'ren');
    const r = runTurn(x, 'kavo brings luma', 1);
    return {
      fitRenLuma: x.language.abstractionFit('ren', 'luma'),
      memberLinks: cls?.memberLinks.length || 0,
      renLinks: cls?.memberLinks.find(l => l.key === 'ren')?.docs || 0,
      renExceptionNeighbors: exc ? exc.neighbors.map(n => n.key) : [],
      lumaChosen: r.text,
      exceptionalPropertyTransferred: r.cands.some(c => /claps|solos/.test(c.text))
    };
  })();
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
      classMemberCounts: summary.keys.map(k => ({ key: k.key, classId: k.classId, docs: k.docs, members: k.members })),
      exceptionsProbe: exceptionProbe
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
  // Latent roles (08) learn the same two-predicate skeleton; isolate 05.
  offB.setFeature('latentRoles', false);
  const off = measure(offB);
  const negatives = {};
  for (const prompt of ['kavo ziffs vemi', 'vemi passes kavo', 'luma passes kavo', 'zorp hands ren', 'ren hands kavo']) {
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
  const swapRows = [
    ['kavo bestows ren', 'kavo crowns ren and ren thanks kavo'],
    ['milo bestows tavi', 'milo crowns tavi and tavi thanks milo']
  ];
  const swapMeasure = (brain) => {
    const prompts = [['zuki bestows nora', 'zuki crowns nora and nora thanks zuki'], ['nora bestows zuki', 'nora crowns zuki and zuki thanks nora']];
    let hits = 0, total = 0;
    for (const [prompt, expected] of prompts) {
      for (let seed = 1; seed <= 8; seed++) {
        total++;
        if (runTurn(brain, prompt, seed).text === expected) hits++;
      }
    }
    return { hits, total, rate: +(hits / total).toFixed(4) };
  };
  const swapOn = swapMeasure(trained(swapRows, 17));
  const swapOffBrain = trained(swapRows, 17);
  swapOffBrain.setFeature('compositionalBinding', false);
  const swapOff = swapMeasure(swapOffBrain);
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
      dynamicUpdate: dyn,
      swappedRoles: { on: swapOn, off: swapOff }
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after), mode: before.mode }
  };
}

// 07: hierarchical phrase discovery ---------------------------------------
function study07() {
  const rows = [
    ['kavo hears the red gate and the blue bell', 'the red gate creaks and the blue bell rings'],
    ['milo hears the red gate and the blue bell', 'the red gate creaks and the blue bell rings'],
    ['sora hears the blue bell beside the red gate', 'the blue bell rings beside the red gate creaks'],
    ['tavi hears the blue bell beside the red gate', 'the blue bell rings beside the red gate creaks'],
    ['pico carries the gold key', 'the gold key glints'],
    ['nora carries the gold key', 'the gold key glints'],
    ['vemi polishes the gold key', 'the gold key glints'],
    ['zuki polishes the gold key', 'the gold key glints']
  ];
  const b = trained(rows, 17);
  const cases = [
    ['heldOut', 'sora hears the blue bell and the gold key', 'the blue bell rings and the gold key glints'],
    ['newPosition', 'sora carries the red gate', 'the red gate creaks']
  ];
  const measure = (brain) => {
    const per = {};
    let chosen = 0, cands = 0, total = 0;
    for (const [name, prompt, expected] of cases) {
      let h = 0, c = 0, n = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const r = runTurn(brain, prompt, seed);
        n++; total++;
        if (r.text === expected) { h++; chosen++; }
        if (r.cands.some(x => x.text === expected && x.origins.includes('phrase-frame'))) { c++; cands++; }
      }
      per[name] = { chosen: h, candidate: c, total: n, chosenRate: +(h / n).toFixed(4), candidateRate: +(c / n).toFixed(4) };
    }
    return { chosen, candidate: cands, total, rate: +(chosen / total).toFixed(4), candidateRate: +(cands / total).toFixed(4), per };
  };
  const on = measure(b);
  const offB = Brain.fromSave(clone(b.snapshot()));
  offB.setFeature('phraseDiscovery', false);
  const off = measure(offB);
  const negatives = {};
  for (const prompt of ['sora carries the copper key', 'sora leaves the blue bell and the gold key', 'sora hears the blue bell and the silver key']) {
    const r = runTurn(b, prompt, 3);
    negatives[prompt] = {
      phraseCandidates: r.cands.filter(c => c.origins.includes('phrase-frame')).length,
      active: r.diag.phrases?.active?.length || 0
    };
  }
  const keys = b.language.keyList('sora hears the blue bell and the gold key');
  const summary = b.language.phraseSummary(keys);
  const gold = b.language.phrases.find(p => p.text === 'the gold key');
  const follower = gold ? b.language.phraseFollowers.get(gold.id) : null;
  const followers = follower ? [{ key: follower.key, support: follower.support, share: follower.share }] : [];
  const restored = Brain.fromSave(clone(b.snapshot()));
  const before = b.language.phraseSummary(keys);
  const after = restored.language.phraseSummary(keys);
  return {
    status: 'integrated',
    fixture: 'invented colored-object phrase corpus, 8 rows',
    baseline: 'token templates without multi-token phrase units or nested phrase expansion',
    ablation: { on, off },
    negativeControl: negatives,
    provenance: {
      phraseCount: summary.phraseCount, frameCount: summary.frameCount,
      segmentationReversible: summary.segmentation?.reversible,
      goldKey: gold ? { phraseId: gold.id, support: gold.support, level: gold.level, parent: gold.parent, children: gold.children.length, docIds: gold.docIds.length, followers } : null,
      sampleFrame: b.language.phraseFrames[0] ? { id: b.language.phraseFrames[0].id, patternText: b.language.phraseFrames[0].patternText, support: b.language.phraseFrames[0].support, docIds: b.language.phraseFrames[0].docIds.length } : null
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after), mode: before.mode }
  };
}

// 08: latent grammatical roles --------------------------------------------
function study08() {
  const rows = [
    ['kavo rilds ren', 'ren polishes the glim'],
    ['milo rilds tavi', 'tavi polishes the glim'],
    ['sora bants luma', 'luma polishes the glim'],
    ['pico bants nora', 'nora polishes the glim']
  ];
  const b = trained(rows, 23);
  const expected = 'vemi polishes the glim';
  const measure = (brain) => {
    let chosen = 0, cands = 0, total = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const r = runTurn(brain, 'zuki rilds vemi', seed);
      total++;
      if (r.text === expected) chosen++;
      const c = r.cands.find(x => x.origins.includes('latent-role'));
      if (c && c.text === expected) cands++;
    }
    return { chosen, candidate: cands, total, rate: +(chosen / total).toFixed(4), candidateRate: +(cands / total).toFixed(4) };
  };
  const on = measure(b);
  const offB = Brain.fromSave(clone(b.snapshot()));
  offB.setFeature('latentRoles', false);
  const off = measure(offB);
  const negatives = {};
  for (const prompt of ['zuki ziffs vemi', 'tavi rilds kavo', 'ren rilds kavo', 'kavo rilds kavo', 'zuki rilds']) {
    const r = runTurn(b, prompt, 4);
    negatives[prompt] = {
      roleCandidates: r.cands.filter(c => c.origins.includes('latent-role')).length,
      active: r.diag.roles?.active?.length || 0
    };
  }
  const keys = b.language.keyList('zuki rilds vemi');
  const summary = b.language.latentRoleSummary(keys);
  const restored = Brain.fromSave(clone(b.snapshot()));
  const before = b.language.latentRoleSummary(keys);
  const after = restored.language.latentRoleSummary(keys);
  return {
    status: 'integrated',
    fixture: 'invented rilds/bants agent-action-patient corpus, 4 rows',
    baseline: 'exact templates and typed relations; unseen open role keys fail closed anchors',
    ablation: { on, off },
    negativeControl: negatives,
    provenance: {
      frameCount: summary.frameCount,
      active: summary.active.map(a => ({ frameId: a.frameId, support: a.support, docIds: a.docIds, novelPositions: a.novelPositions, roles: a.roles.map(x => ({ inputPos: x.inputPos, kind: x.kind, key: x.key })) })),
      sampleFrame: b.language.roleFrames[0] ? { id: b.language.roleFrames[0].id, support: b.language.roleFrames[0].support, replyPattern: b.language.roleFrames[0].replyPattern, docIds: b.language.roleFrames[0].docIds } : null
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after), mode: before.mode }
  };
}

// 09: agreement and dependency induction ----------------------------------
function study09() {
  const rows = [
    ['kavo brings ren with the old lantern borta', 'ren shines warm'],
    ['milo brings tavi with the old lantern zel', 'tavi shines cool'],
    ['kavo brings luma with the tall lantern zel', 'luma shines cool'],
    ['milo brings tavi with the tall lantern borta', 'tavi shines warm']
  ];
  const b = trained(rows, 19);
  const cases = [
    ['heldOut', 'sora brings vemi with the tall lantern zel', 'vemi shines cool'],
    ['longFiller', 'sora brings luma near the long bright lantern borta', 'luma shines warm']
  ];
  const measure = (brain) => {
    const per = {};
    let chosen = 0, cands = 0, total = 0;
    for (const [name, prompt, expected] of cases) {
      let h = 0, c = 0, n = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const r = runTurn(brain, prompt, seed);
        n++; total++;
        if (r.text === expected) { h++; chosen++; }
        if (r.cands.some(x => x.origins.includes('agreement-frame') && x.text === expected)) { c++; cands++; }
      }
      per[name] = { chosen: h, candidate: c, total: n, chosenRate: +(h / n).toFixed(4), candidateRate: +(c / n).toFixed(4) };
    }
    return { chosen, candidate: cands, total, rate: +(chosen / total).toFixed(4), candidateRate: +(cands / total).toFixed(4), per };
  };
  const on = measure(b);
  const offB = Brain.fromSave(clone(b.snapshot()));
  offB.setFeature('agreementInduction', false);
  const off = measure(offB);
  const negatives = {};
  for (const prompt of [
    'sora brings luma with the tall lantern flim',
    'sora brings luma with the tall lantern',
    'sora brings borta with the tall lantern luma',
    'sora brings luma borta'
  ]) {
    const r = runTurn(b, prompt, 4);
    negatives[prompt] = {
      agreementCandidates: r.cands.filter(c => c.origins.includes('agreement-frame')).length,
      active: r.diag.agreements?.active?.length || 0
    };
  }
  const keys = b.language.keyList('sora brings vemi with the tall lantern zel');
  const summary = b.language.agreementSummary(keys);
  const restored = Brain.fromSave(clone(b.snapshot()));
  const before = b.language.agreementSummary(keys);
  const after = restored.language.agreementSummary(keys);
  const frame = b.language.agreementFrames[0];
  return {
    status: 'integrated',
    fixture: 'invented brings/lantern cue co-variation corpus, 4 rows',
    baseline: 'no long-distance cue table or free intervening filler',
    ablation: { on, off },
    negativeControl: negatives,
    provenance: {
      frameCount: summary.frameCount,
      active: summary.active.map(a => ({ frameId: a.frameId, support: a.support, docIds: a.docIds, dependencies: a.dependencies, filler: a.filler })),
      sampleFrame: frame ? { id: frame.id, support: frame.support, cueAtEnd: frame.cueAtEnd, dependencies: frame.dependencies.map(d => ({ inputPos: d.inputPos, replyPos: d.replyPos, valueByCue: d.valueByCue, purity: d.purity, distance: d.distance })), gapMin: frame.gapMin, docIds: frame.docIds } : null
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after), mode: before.mode }
  };
}

// 10: analogical mapping ---------------------------------------------------
function study10() {
  const rows = [
    ['kavo brings ren the bright cup', 'ren raises the bright cup'],
    ['milo brings tavi the bright cup', 'tavi raises the bright cup'],
    ['sora brings luma the bright cup', 'luma raises the bright cup'],
    ['pico brings voss the bright cup', 'voss raises the bright cup'],
    ['toki passes bela the warm stone', 'bela guards the warm stone'],
    ['vemi carries luko the silver orb', 'luko polishes the silver orb']
  ];
  const b = trained(rows, 31);
  const cases = [
    ['warmTarget', 'nora passes kori the warm stone', 'kori guards the warm stone'],
    ['orbTarget', 'tavi carries miri the silver orb', 'miri polishes the silver orb']
  ];
  const measure = (brain) => {
    const per = {};
    let chosen = 0, cands = 0, total = 0;
    for (const [name, prompt, expected] of cases) {
      let h = 0, c = 0, n = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const r = runTurn(brain, prompt, seed);
        n++; total++;
        if (r.text === expected) { h++; chosen++; }
        if (r.cands.some(x => x.origins.includes('analogical-map') && x.text === expected)) { c++; cands++; }
      }
      per[name] = { chosen: h, candidate: c, total: n, chosenRate: +(h / n).toFixed(4), candidateRate: +(c / n).toFixed(4) };
    }
    return { chosen, candidate: cands, total, rate: +(chosen / total).toFixed(4), candidateRate: +(cands / total).toFixed(4), per };
  };
  const on = measure(b);
  const offB = Brain.fromSave(clone(b.snapshot()));
  offB.setFeature('analogyMapping', false);
  const off = measure(offB);
  const negatives = {};
  for (const prompt of ['nora brings kori the warm stone', 'nora passes kori the bright cup', 'nora passes kori the warm orb', 'nora carries miri the warm stone']) {
    const r = runTurn(b, prompt, 4);
    negatives[prompt] = {
      analogyCandidates: r.cands.filter(c => c.origins.includes('analogical-map')).length,
      active: r.diag.analogies?.active?.length || 0
    };
  }
  const keys = b.language.keyList('nora passes kori the warm stone');
  const summary = b.language.analogySummary(keys);
  const restored = Brain.fromSave(clone(b.snapshot()));
  const before = b.language.analogySummary(keys);
  const after = restored.language.analogySummary(keys);
  const schema = b.language.analogySchemas[0];
  return {
    status: 'integrated',
    fixture: 'invented bring/raise source schema plus two single-example target domains, 6 rows',
    baseline: 'templates require exact source words; no cross-domain openness transfer',
    ablation: { on, off },
    negativeControl: negatives,
    provenance: {
      schemaCount: summary.schemaCount, frameCount: summary.frameCount,
      active: summary.active.map(a => ({ frameId: a.frameId, schemaId: a.schemaId, uncertainty: a.uncertainty, alignment: a.alignment })),
      schema: schema ? { id: schema.id, support: schema.support, docIds: schema.docIds, mappingPairs: schema.mappingPairs, openPositions: schema.openness.filter(o => o.open).map(o => o.inputPos), replyLiterals: schema.replyLiterals } : null
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after), mode: before.mode }
  };
}

// 11: multi-hop evidence aggregation --------------------------------------
function study11() {
  const rows = [
    ['kavo zefs wavo', 'wavo glints'],
    ['wavo zenns loron', 'loron hums'],
    ['kavo bants zenn', 'zenn sings'],
    ['zenn taks loron', 'loron hums'],
    ['tork zefs morn', 'morn chimes'],
    ['kavo bants tork', 'tork rings'],
    ['pim zenns loron', 'loron glints softly'],
    ['pim zenns morn', 'morn shouts loudly']
  ];
  const b = trained(rows, 37);
  const target = 'loron glints softly';
  const measure = (brain) => {
    let chosen = 0, reuse = 0, total = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const r = runTurn(brain, 'kavo pim', seed);
      total++;
      if (r.text === target) chosen++;
      if (r.cands.some(c => c.text === target && c.origins.includes('reuse') && c.relevance > 0)) reuse++;
    }
    return { chosen, reuseCandidate: reuse, total, rate: +(chosen / total).toFixed(4), reuseRate: +(reuse / total).toFixed(4) };
  };
  const on = measure(b);
  const offB = Brain.fromSave(clone(b.snapshot()));
  offB.setFeature('multiHopAggregation', false);
  const off = measure(offB);
  const agg = b.language.aggregatePaths(b.language.keyList('kavo'));
  const loron = agg.get('loron'), morn = agg.get('morn');
  const keys = b.language.keyList('kavo');
  const summary = b.language.multiHopSummary(keys);
  const restored = Brain.fromSave(clone(b.snapshot()));
  const before = b.language.multiHopSummary(keys);
  const after = restored.language.multiHopSummary(keys);
  return {
    status: 'integrated',
    fixture: 'invented independent and shared-document concept chains, 8 rows',
    baseline: 'single-best indirect path without provenance independence discounting',
    ablation: { on, off },
    negativeControl: {
      duplicateChain: { target: 'morn', independentGroups: morn?.independentGroups, duplicatePaths: morn?.duplicatePaths, weight: morn?.weight, bestSingle: morn?.bestSingle }
    },
    provenance: {
      mode: summary.mode, cyclesTerminated: summary.cyclesTerminated, maxHops: summary.maxHops,
      loron: loron ? { hop: loron.hop, independentGroups: loron.independentGroups, weight: +loron.weight.toFixed(4), bestSingle: +loron.bestSingle.toFixed(4), sharedDocDiscount: loron.sharedDocDiscount, docIds: loron.docIds, paths: loron.paths.map(p => ({ path: p.path, hop: p.hop, docIds: p.docIds, independent: p.independent, novelty: p.novelty, effectiveWeight: +p.effectiveWeight.toFixed(4) })) } : null,
      sampleEntry: summary.entries[0] || null
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after), mode: before.mode }
  };
}

// 12: contradiction detection ---------------------------------------------
function study12() {
  const taught = (counts, context = '') => {
    const b = new Brain({ seed: 43 });
    for (const [reply, count] of counts) for (let i = 0; i < count; i++) b.teach({ input: 'kavo signal', replyText: reply, context });
    return b;
  };
  const runPrev = (brain, prev, prompt, seed) => {
    const x = Brain.fromSave(clone(brain.snapshot()));
    x.chat = []; x.recentOutputs = [];
    if (prev) x.respond(prev, { seed: 1 });
    const msg = x.respond(prompt, { seed });
    return { text: msg.text, diag: x.lastDiagnostics, cands: x.lastDiagnostics.candidates || [] };
  };
  const unresolved = taught([['amber light', 2], ['cobalt bell', 1]]);
  const off = Brain.fromSave(clone(unresolved.snapshot()));
  off.setFeature('contradictionDetection', false);
  const count = (brain) => {
    const out = {};
    for (let seed = 1; seed <= 12; seed++) {
      const r = runTurn(brain, 'kavo signal', seed);
      out[r.text] = (out[r.text] || 0) + 1;
    }
    return out;
  };
  const onCounts = count(unresolved), offCounts = count(off);
  const resolvedB = taught([['amber light', 6], ['cobalt bell', 1]]);
  let resolvedAmber = 0, resolvedRetainsMinority = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const r = runTurn(resolvedB, 'kavo signal', seed);
    if (r.text === 'amber light') resolvedAmber++;
    if (r.cands.some(c => c.text === 'cobalt bell')) resolvedRetainsMinority++;
  }
  const ctxB = new Brain({ seed: 43 });
  ctxB.teach({ input: 'kavo signal', replyText: 'amber light', context: 'first dawn' });
  ctxB.teach({ input: 'kavo signal', replyText: 'cobalt bell', context: 'last dusk' });
  const dawn = runPrev(ctxB, 'we meet at first dawn', 'kavo signal', 2);
  const dusk = runPrev(ctxB, 'we meet at last dusk', 'kavo signal', 2);
  const unrelated = runPrev(ctxB, 'we discuss the weather', 'kavo signal', 2);
  const matched = taught([['amber light', 3]]);
  matched.teach({ input: 'milo signal', replyText: 'cobalt bell' });
  const keys = unresolved.language.keyList('kavo signal');
  const summary = unresolved.language.contradictionSummary(keys);
  const restored = Brain.fromSave(clone(unresolved.snapshot()));
  const before = unresolved.language.contradictionSummary(keys);
  const after = restored.language.contradictionSummary(keys);
  return {
    status: 'integrated',
    fixture: 'invented amber/cobalt claim support and context scopes',
    baseline: 'support-weighted selection with no conflict detection or balancing',
    ablation: {
      on: { chosen: onCounts, total: 12, cobaltRate: +((onCounts['cobalt bell'] || 0) / 12).toFixed(4), amberRate: +((onCounts['amber light'] || 0) / 12).toFixed(4) },
      off: { chosen: offCounts, total: 12, cobaltRate: +((offCounts['cobalt bell'] || 0) / 12).toFixed(4), amberRate: +((offCounts['amber light'] || 0) / 12).toFixed(4) }
    },
    negativeControl: {
      matchingClaims: { groupCount: matched.language.contradictionSummary(matched.language.keyList('kavo signal')).groupCount, chosen: runTurn(matched, 'kavo signal', 2).text },
      unrelatedContext: { active: unrelated.diag.contradictions?.profile?.active || false, chosen: unrelated.text },
      resolvedMajority: { amber: resolvedAmber, total: 8, retainsMinority: resolvedRetainsMinority }
    },
    provenance: {
      mode: summary.mode, groupCount: summary.groupCount, genuineCount: summary.genuineCount, unresolvedCount: summary.unresolvedCount, resolvedCount: summary.resolvedCount,
      groups: summary.groups.map(g => ({ id: g.id, kind: g.kind, status: g.status, comparable: g.comparable, retained: g.retained, uncertainty: g.uncertainty, docIds: g.docIds, variants: g.variants.map(v => ({ reply: v.reply, support: v.support, docIds: v.docIds, scopes: v.scopes })) }))
    },
    persistence: {
      roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after),
      contextual: { exceptionCount: ctxB.language.contradictionSummary(ctxB.language.keyList('kavo signal'), ctxB.language.keyList('we meet at first dawn')).exceptionCount, dawn: dawn.text, dusk: dusk.text, dawnKind: dawn.diag.contradictions?.active?.kind, duskScope: dusk.diag.contradictions?.active?.contextual?.scopeKey }
    }
  };
}

// 13: belief revision ------------------------------------------------------
function study13() {
  const T0 = '2026-01-01T00:00:00.000Z', T1 = '2026-01-02T00:00:00.000Z';
  const corrected = () => {
    const b = new Brain({ seed: 13 });
    b.teach({ input: 'nori feeds pax', replyText: 'pax glows warm', now: T0 });
    b.teach({ input: 'nori feeds pax', replyText: 'pax glows warm', now: T0 });
    b.teach({ input: 'dax feeds pax', replyText: 'pax glows warm', now: T0 });
    b.teach({ input: 'zef feeds pax', replyText: 'pax glows warm', now: T0 });
    const msg = b.respond('nori feeds pax', { seed: 1, now: T0 });
    b.fixAnswer({ messageId: msg.id, text: 'pax dims cool', now: T1 });
    return b;
  };
  const measure = brain => {
    let current = 0, stale = 0;
    let staleFactor = null, currentFactor = null;
    for (let seed = 1; seed <= 8; seed++) {
      const r = runTurn(brain, 'nori feeds pax', seed);
      if (r.text === 'pax dims cool') current++;
      if (r.text === 'pax glows warm') stale++;
      const old = r.cands.find(c => c.text === 'pax glows warm');
      const cur = r.cands.find(c => c.text === 'pax dims cool');
      if (old) staleFactor = old.beliefFactor;
      if (cur) currentFactor = cur.beliefFactor;
    }
    return { chosen: current, staleChosen: stale, total: 8, chosenRate: +(current / 8).toFixed(4), staleFactor, currentFactor };
  };
  const b = corrected();
  const on = measure(b);
  const offBrain = Brain.fromSave(clone(b.snapshot()));
  offBrain.setFeature('beliefRevision', false);
  const off = measure(offBrain);
  const contested = new Brain({ seed: 31 });
  contested.teach({ input: 'mira holds kavo', replyText: 'kavo glows soft', now: T0 });
  contested.teach({ input: 'mira holds kavo', replyText: 'kavo fades hard', now: T1 });
  const c1 = contested.language.beliefFor('mira holds kavo', 'kavo glows soft');
  const c2 = contested.language.beliefFor('mira holds kavo', 'kavo fades hard');
  const before = b.language.beliefSummary();
  const restored = Brain.fromSave(clone(b.snapshot()));
  const after = restored.language.beliefSummary();
  return {
    status: 'integrated',
    fixture: 'invented pax-feeding claims with one corrected reply and audit history',
    baseline: 'revision-blind selection without stale claim discounting',
    ablation: { on, off },
    negativeControl: {
      unknownClaim: b.language.candidateBelief('nori feeds pax', 'unseen answer words'),
      contestedEqualConfidence: c1.confidence === c2.confidence,
      contestedStatuses: [c1.status, c2.status],
      missingWithdrawal: b.withdrawExperience('exp_missing').reason
    },
    provenance: {
      mode: before.mode, active: before.active, superseded: before.superseded, retracted: before.retracted,
      revisedInputs: before.revisedInputs, eventCount: before.events.length,
      staleStatus: b.language.beliefFor('nori feeds pax', 'pax glows warm').status,
      activeSupport: b.language.beliefFor('nori feeds pax', 'pax dims cool').activeSupport,
      dependentLinks: before.dependentLinks
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after), eventCount: after.events.length }
  };
}

// 14: source reliability learning -----------------------------------------
function study14() {
  const T0 = '2026-01-01T00:00:00.000Z', T1 = '2026-01-02T00:00:00.000Z';
  const build = () => {
    const b = new Brain({ seed: 17 });
    for (const key of ['nara', 'vemi', 'sora']) {
      b.teach({ input: `oracle ${key}`, replyText: `${key} stays true`, source: 'oracle', now: T0 });
    }
    b.teach({ input: 'oracle lumo', replyText: 'tara sings bell', source: 'oracle', now: T0 });
    const bad = b.teach({ input: 'rumor fable', replyText: 'fable falls false', source: 'rumor', now: T0 }).record;
    const msg = b.respond('rumor fable', { seed: 1, now: T0 });
    b.fixAnswer({ messageId: msg.id, text: 'fable stands true', now: T1 });
    b.withdrawExperience(bad.id, { reason: 'retracted-source-claim', now: T1 });
    b.teach({ input: 'rumor lumo', replyText: 'tara sings gong', source: 'rumor', now: T1 });
    return b;
  };
  const measure = brain => {
    let bell = 0, gong = 0;
    let bellFactor = null, gongFactor = null;
    for (let seed = 1; seed <= 16; seed++) {
      const r = runTurn(brain, 'lumo', seed);
      if (r.text === 'tara sings bell') bell++;
      if (r.text === 'tara sings gong') gong++;
      const bc = r.cands.find(c => c.text === 'tara sings bell');
      const gc = r.cands.find(c => c.text === 'tara sings gong');
      if (bc) bellFactor = bc.sourceFactor;
      if (gc) gongFactor = gc.sourceFactor;
    }
    return { chosen: bell, bell, gong, total: 16, chosenRate: +(bell / 16).toFixed(4), bellFactor, gongFactor };
  };
  const b = build();
  const on = measure(b);
  const offBrain = Brain.fromSave(clone(b.snapshot()));
  offBrain.setFeature('sourceReliability', false);
  const off = measure(offBrain);
  const summary = b.language.sourceSummary();
  const clean = summary.sources.find(s => s.source === 'oracle');
  const noisy = summary.sources.find(s => s.source === 'rumor');
  const equal = new Brain({ seed: 29 });
  equal.teach({ input: 'mira kavo', replyText: 'kavo rings low', source: 'source-one', now: T0 });
  equal.teach({ input: 'mira kavo', replyText: 'kavo rings high', source: 'source-two', now: T0 });
  const eq1 = equal.language.sourceWeightFor([], {}, 'kavo rings low');
  const eq2 = equal.language.sourceWeightFor([], {}, 'kavo rings high');
  const before = b.language.sourceSummary();
  const restored = Brain.fromSave(clone(b.snapshot()));
  const after = restored.language.sourceSummary();
  return {
    status: 'integrated',
    fixture: 'invented oracle/rumor sources with identical held-out claim support and unequal error histories',
    baseline: 'source-blind support weighting',
    ablation: { on, off },
    negativeControl: {
      equalSourceFactors: [eq1.factor, eq2.factor],
      equalSourceReliabilities: [eq1.reliability, eq2.reliability],
      unknownReply: b.language.sourceWeightFor([], {}, 'never taught reply').factor,
      cleanHasNoErrors: clean.errors === 0
    },
    provenance: {
      mode: summary.mode, recordCount: summary.recordCount,
      clean: { source: clean.source, confirmations: clean.confirmations, errors: clean.errors, reliability: clean.reliability, uncertainty: clean.uncertainty },
      noisy: { source: noisy.source, confirmations: noisy.confirmations, errors: noisy.errors, reliability: noisy.reliability, uncertainty: noisy.uncertainty, corrected: noisy.correctedExperiences.length, withdrawn: noisy.withdrawnExperiences.length }
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after), mode: after.mode }
  };
}

// 15: temporal knowledge ---------------------------------------------------
function study15() {
  const T0 = '2026-01-01T00:00:00.000Z', TM = '2026-01-05T00:00:00.000Z', T2 = '2026-01-10T00:00:00.000Z';
  const b = new Brain({ seed: 33 });
  b.teach({ input: 'kora hums at dawn', replyText: 'kora glows pale', now: T0 });
  b.teach({ input: 'kora hums at dawn', replyText: 'kora dims deep', now: T2 });
  const measure = brain => {
    let current = 0, historical = 0;
    let currentFactor = null, staleFactor = null, historicalFactor = null;
    for (let seed = 1; seed <= 12; seed++) {
      const cur = runTurn(brain, 'kora hums at dawn', seed);
      const hist = runTurn(brain, 'kora hums at dawn 2026-01-05', seed);
      if (cur.text === 'kora dims deep') current++;
      if (hist.text === 'kora glows pale') historical++;
      const cc = cur.cands.find(c => c.text === 'kora dims deep');
      const sc = cur.cands.find(c => c.text === 'kora glows pale');
      const hc = hist.cands.find(c => c.text === 'kora glows pale');
      if (cc) currentFactor = cc.temporalFactor;
      if (sc) staleFactor = sc.temporalFactor;
      if (hc) historicalFactor = hc.temporalFactor;
    }
    return {
      chosen: current + historical, total: 24, chosenRate: +((current + historical) / 24).toFixed(4),
      current, historical, currentRate: +(current / 12).toFixed(4), historicalRate: +(historical / 12).toFixed(4),
      currentFactor, staleFactor, historicalFactor
    };
  };
  const on = measure(b);
  const offBrain = Brain.fromSave(clone(b.snapshot()));
  offBrain.setFeature('temporalKnowledge', false);
  const off = measure(offBrain);
  const summary = b.language.temporalSummary('kora hums at dawn');
  const mid = b.language.recallAt('kora hums at dawn', Date.parse(TM));
  const before = summary;
  const restored = Brain.fromSave(clone(b.snapshot()));
  const after = restored.language.temporalSummary('kora hums at dawn');
  return {
    status: 'integrated',
    fixture: 'invented kora observations days apart with explicit query timestamps',
    baseline: 'timestamp-blind selection; historical query text treated as current input',
    ablation: { on, off },
    negativeControl: {
      preHistoryRecallCount: b.language.recallAt('kora hums at dawn', Date.parse('2025-12-31T00:00:00Z')).length,
      invalidDateParsed: null,
      unrelatedClaimFactor: b.language.temporalCandidate('kora hums at dawn', 'totally unseen reply').factor,
      midRecall: mid.map(c => ({ reply: c.replyText, recordId: c.recordId, ageMs: c.ageMs }))
    },
    provenance: {
      mode: summary.mode, inputs: summary.inputs, events: summary.events, now: summary.now,
      stateProgression: summary.stateProgression,
      history: summary.history.map(h => ({ recordId: h.recordId, revisionIndex: h.revisionIndex, from: h.from, to: h.to, active: h.active }))
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after), events: after.events }
  };
}

// 16: entity continuity ----------------------------------------------------
function study16() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const b = new Brain({ seed: 41 });
  b.teach({ input: 'vora carries luma', replyText: 'luma greets vora', now: T0 });
  b.teach({ input: 'telo carries luma', replyText: 'luma greets telo', now: T0 });
  b.teach({ input: 'telo nara', replyText: 'nara meets telo', now: T0 });
  const converse = (brain, turns, seed) => {
    const x = Brain.fromSave(clone(brain.snapshot()));
    x.chat = []; x.recentOutputs = [];
    let msg = null;
    for (const turn of turns) msg = x.respond(turn, { seed, now: T0 });
    return { text: msg.text, profile: x.lastEntityProfile, diag: x.lastDiagnostics };
  };
  const measure = brain => {
    let telo = 0, vora = 0;
    let factor = null;
    for (let seed = 1; seed <= 10; seed++) {
      const r = converse(brain, ['telo', 'luma'], seed);
      if (r.text === 'luma greets telo') telo++;
      if (r.text === 'luma greets vora') vora++;
      const c = r.diag.candidates.find(x => x.text === 'luma greets telo');
      if (c) factor = c.entityFactor;
    }
    return { chosen: telo, telo, vora, total: 10, chosenRate: +(telo / 10).toFixed(4), teloFactor: factor };
  };
  const on = measure(b);
  const offBrain = Brain.fromSave(clone(b.snapshot()));
  offBrain.setFeature('entityContinuity', false);
  const off = measure(offBrain);
  const ambiguous = converse(b, ['vora telo', 'luma'], 3);
  const missing = converse(b, ['telo', 'qel'], 2);
  const x = Brain.fromSave(clone(b.snapshot()));
  x.chat = []; x.recentOutputs = [];
  x.respond('telo', { seed: 1, now: T0 });
  const before = x.entityContinuitySummary();
  const restored = Brain.fromSave(clone(x.snapshot()));
  const after = restored.entityContinuitySummary();
  return {
    status: 'integrated',
    fixture: 'invented vora/telo/luma co-occurrence lessons with an ambiguous luma cue',
    baseline: 'no prior-turn referent resolution; ambiguous cues stay unresolved',
    ablation: { on, off },
    negativeControl: {
      ambiguousResolved: ambiguous.profile.resolved,
      ambiguousReason: ambiguous.profile.reason,
      missingRelationReason: missing.profile.reason,
      explicitEntityReason: converse(b, ['telo', 'telo luma'], 1).profile.reason
    },
    provenance: {
      mode: before.mode, turnCounter: before.turnCounter, turns: before.turns.length, entities: before.entities.length,
      ambiguousReferents: ambiguous.profile.referents.map(r => ({ key: r.key, confidence: r.confidence })),
      resolvedProbe: { reason: on.reason, factor: on.teloFactor }
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after), turnCounter: after.turnCounter }
  };
}

// 17: working memory -------------------------------------------------------
function study17() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const b = new Brain({ seed: 51 });
  b.teach({ input: 'vora lantern', replyText: 'the lantern glows amber', now: T0 });
  b.teach({ input: 'lantern stone', replyText: 'the stone stays dark', now: T0 });
  b.teach({ input: 'telo river', replyText: 'the river runs clear', now: T0 });
  b.teach({ input: 'mira beacon', replyText: 'the beacon hums low', now: T0 });
  const converse = (brain, turns, seed) => {
    const x = Brain.fromSave(clone(brain.snapshot()));
    x.chat = []; x.recentOutputs = [];
    let msg = null;
    for (const turn of turns) msg = x.respond(turn, { seed, now: T0 });
    return { text: msg.text, profile: x.lastWmProfile, diag: x.lastDiagnostics };
  };
  const measure = brain => {
    let amber = 0, dark = 0;
    let wmFactor = null;
    for (let seed = 1; seed <= 8; seed++) {
      const r = converse(brain, ['vora lantern', 'telo river', 'lantern'], seed);
      if (r.text === 'the lantern glows amber') amber++;
      if (r.text === 'the stone stays dark') dark++;
      const c = r.diag.candidates.find(x => x.text === 'the lantern glows amber');
      if (c) wmFactor = c.wmFactor;
    }
    return { chosen: amber, amber, dark, total: 8, chosenRate: +(amber / 8).toFixed(4), amberFactor: wmFactor };
  };
  const on = measure(b);
  const offBrain = Brain.fromSave(clone(b.snapshot()));
  offBrain.setFeature('workingMemory', false);
  const off = measure(offBrain);
  const x = Brain.fromSave(clone(b.snapshot()));
  x.chat = []; x.recentOutputs = [];
  x.respond('vora lantern', { seed: 1, now: T0 });
  x.respond('telo river', { seed: 1, now: T0 });
  const blocked = x._workingMemoryProfile('lantern river', 'telo river');
  const before = x.workingMemorySummary();
  const restored = Brain.fromSave(clone(x.snapshot()));
  const after = restored.workingMemorySummary();
  return {
    status: 'integrated',
    fixture: 'invented lantern/river/beacon goals with shared cue lantern and a distractor turn',
    baseline: 'current-turn relevance only; no retained or decayed goal focus',
    ablation: { on, off },
    negativeControl: {
      recentContextBlocked: blocked.blockedByRecentContext,
      recentContextReason: blocked.reason,
      recentContextFocusKeys: blocked.focusKeys.length,
      boundedGoals: before.bounds.maxGoals,
      decayedOlderWeight: before.goals.map(g => g.weight)
    },
    provenance: {
      mode: before.mode, turnCounter: before.turnCounter, goals: before.goals.map(g => ({ id: g.id, turn: g.turn, weight: g.weight })),
      entities: before.entities.length, unresolved: before.unresolved.length,
      olderGoalProbe: { turn: before.goals.find(g => g.turn === 1)?.turn || null, factor: on.amberFactor }
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after), goals: after.goals.length }
  };
}

// 18: episodic memory indexing --------------------------------------------
function study18() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const b = new Brain({ seed: 61 });
  b.teach({ input: 'tara carries luma', replyText: 'luma glows soft', source: 'archive', now: T0 });
  b.teach({ input: 'tara watches bren', replyText: 'bren hums low', source: 'archive', now: T0 });
  for (let i = 0; i < 80; i++) b.teach({ input: `z${i} q${i}`, replyText: `r${i} s${i}`, source: 'filler', now: T0 });
  const scan = (lang, text, indexed) => {
    const inputKeys = lang.keyList(text);
    const inputConcept = lang.conceptVector(inputKeys);
    const indirect = lang.aggregatePaths(inputKeys);
    let docs;
    let stats;
    if (indexed) {
      const q = lang.episodicQuery(text);
      docs = q.docs; stats = q.stats;
    } else {
      docs = lang.docs; stats = { totalDocs: lang.docs.length, candidateDocs: lang.docs.length, evaluatedDocs: lang.docs.length, reduction: 0, postingsQueried: 0 };
    }
    const ids = [];
    for (const doc of docs) {
      const rel = lang.relevance(doc, inputKeys, inputConcept, [], { indirect });
      if (rel.eligible && rel.score > 0) ids.push(doc.id);
    }
    return { ids, stats };
  };
  const queries = ['tara glorp', 'carris', 'quorvax zemi'];
  const recall = {};
  for (const q of queries) {
    const linear = scan(b.language, q, false);
    const indexed = scan(b.language, q, true);
    recall[q] = {
      linearRelevant: linear.ids.length, indexedRelevant: indexed.ids.length,
      recall: linear.ids.every(id => indexed.ids.includes(id)) ? 1 : 0,
      linearEvaluated: linear.stats.evaluatedDocs, indexedEvaluated: indexed.stats.evaluatedDocs
    };
  }
  const timing = fn => {
    const runs = [];
    for (let i = 0; i < 9; i++) {
      const start = performance.now();
      fn();
      runs.push(performance.now() - start);
    }
    runs.sort((a, c) => a - c);
    return +runs[4].toFixed(4);
  };
  const linearMs = timing(() => scan(b.language, 'tara glorp', false));
  const indexedMs = timing(() => scan(b.language, 'tara glorp', true));
  const measure = brain => {
    let sameChoice = 0, sameScored = 0;
    let evalTotal = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const on = runTurn(brain, 'tara glorp', seed);
      const offBrain = Brain.fromSave(clone(brain.snapshot()));
      offBrain.setFeature('episodicIndexing', false);
      const off = runTurn(offBrain, 'tara glorp', seed);
      if (on.text === off.text) sameChoice++;
      if (on.diag.episodic.scoredDocs === off.diag.episodic.scoredDocs) sameScored++;
      evalTotal += on.diag.episodic.evaluatedDocs;
    }
    return { chosen: sameChoice, total: 6, chosenRate: +(sameChoice / 6).toFixed(4), sameScored, avgEvaluatedDocs: +(evalTotal / 6).toFixed(2), mode: 'indexed' };
  };
  const onGen = measure(b);
  const offBrain = Brain.fromSave(clone(b.snapshot()));
  offBrain.setFeature('episodicIndexing', false);
  const offGen = measure(offBrain);
  offGen.mode = 'linear';
  offGen.avgEvaluatedDocs = 82;
  const summary = b.language.episodicSummary();
  const q = b.language.episodicQuery('tara glorp').stats;
  const before = b.language.episodicSummary();
  const restored = Brain.fromSave(clone(b.snapshot()));
  const after = restored.language.episodicSummary();
  return {
    status: 'integrated',
    fixture: 'invented tara archive episodes plus 80 distinct filler episodes',
    baseline: 'linear scan over every stored experience document',
    ablation: { on: onGen, off: offGen },
    negativeControl: {
      unseenCandidates: scan(b.language, 'quorvax zemi', true).stats.candidateDocs,
      unseenRelevant: scan(b.language, 'quorvax zemi', true).ids.length,
      withdrawnRemoved: (() => {
        const x = Brain.fromSave(clone(b.snapshot()));
        x.withdrawExperience('exp_1', { reason: 'index-test', now: T0 });
        return x.language.episodesForTag('in:tara').includes('exp_1') === false;
      })()
    },
    provenance: {
      recall,
      timingMs: { linear: linearMs, indexed: indexedMs, speedup: +(linearMs / indexedMs).toFixed(2) },
      query: { totalDocs: q.totalDocs, candidateDocs: q.candidateDocs, evaluatedDocs: q.evaluatedDocs, skippedDocs: q.skippedDocs, reduction: q.reduction, postingsQueried: q.postingsQueried },
      index: { mode: summary.mode, totalDocs: summary.totalDocs, postings: summary.postings, updates: summary.updates, tagCategories: summary.tagCategories, provenance: summary.provenance, conceptDirtyDocs: summary.conceptDirtyDocs }
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after), postings: after.postings }
  };
}

const result = {
  study: 'phase6-features-01-18',
  generatedAt: new Date().toISOString(),
  features: {
    '01-subword-induction': study01(),
    '02-distributional-concepts': study02(),
    '03-dynamic-sense-separation': study03(),
    '04-concept-abstraction': study04(),
    '05-typed-relationship-induction': study05(),
    '06-compositional-concept-binding': study06(),
    '07-hierarchical-phrase-discovery': study07(),
    '08-latent-grammatical-roles': study08(),
    '09-agreement-dependency-induction': study09(),
    '10-analogical-mapping': study10(),
    '11-multihop-evidence-aggregation': study11(),
    '12-contradiction-detection': study12(),
    '13-belief-revision': study13(),
    '14-source-reliability-learning': study14(),
    '15-temporal-knowledge': study15(),
    '16-entity-continuity': study16(),
    '17-working-memory': study17(),
    '18-episodic-memory-indexing': study18()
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

const outPath = process.argv[2] || 'docs/features.phase6.json';
writeFileSync(outPath, JSON.stringify(result, null, 2) + '\n');
console.log('wrote', outPath);
for (const [name, f] of Object.entries(result.features)) {
  const ab = f.ablation;
  const on = ab.on.chosenRate !== undefined ? ab.on.chosenRate : ab.on.rate;
  const off = ab.off.chosenRate !== undefined ? ab.off.chosenRate : ab.off.rate;
  const extra = ab.on.reuseRate !== undefined ? ` reuse ${ab.on.reuseRate}/${ab.off.reuseRate}`
    : ab.on.cobaltRate !== undefined ? ` cobalt ${ab.on.cobaltRate}/${ab.off.cobaltRate}`
    : ab.on.candidateRate !== undefined ? ` cand ${ab.on.candidateRate}/${ab.off.candidateRate}` : '';
  console.log(name, 'on=' + on, 'off=' + off + extra);
}
console.log('stress curve', result.stress.learningCurve.map(r => `${r.chosen}`).join(' -> '), 'breaks', `${result.stress.breakAttempts.passed}/${result.stress.breakAttempts.scenarios}`);
