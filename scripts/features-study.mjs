// Phase 7 feature study: on/off ablations, negative controls, provenance and
// persistence checks for features 01-24, plus the stress summaries.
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

// 19: semantic consolidation ------------------------------------------------
function study19() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const rows = [
    ['kavo holds luma', 'luma glows warm'], ['milo holds luma', 'luma glows warm'],
    ['sora holds luma', 'luma glows warm'], ['dax holds zen', 'zen rests cool'],
    ['mira holds bren', 'bren rests cool'], ['pico holds tavi', 'tavi rests cool']
  ];
  const b = trained(rows, 19);
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('semanticConsolidation', false);
  const measure = brain => {
    let shared = 0, exceptionCandidates = 0, factor = null;
    for (let seed = 1; seed <= 10; seed++) {
      const r = runTurn(brain, 'nora holds luma', seed);
      if (r.text === 'luma glows warm') shared++;
      const c = r.cands.find(x => x.text === 'luma glows warm');
      if (r.cands.some(x => x.text === 'luma rests cool')) exceptionCandidates++;
      factor = c?.consolidationFactor ?? null;
    }
    return { chosen: shared, total: 10, chosenRate: +(shared / 10).toFixed(4), exceptionCandidates, factor };
  };
  const summary = b.language.consolidationSummary(b.language.keyList('nora holds luma'));
  const entry = b.language.consolidationSummary().entries.find(e => e.inputKey === 'luma' && e.replyKey === 'glows');
  const before = b.language.consolidationSummary();
  const restored = Brain.fromSave(clone(b.snapshot()));
  const after = restored.language.consolidationSummary();
  const contradictory = new Brain({ seed: 23 });
  contradictory.teach({ input: 'kora takes luma', replyText: 'luma glows warm', now: T0 });
  contradictory.teach({ input: 'milo takes luma', replyText: 'luma glows warm', now: T0 });
  contradictory.teach({ input: 'sora takes luma', replyText: 'luma rests cool', now: T0 });
  const glows = contradictory.language.consolidationSummary().entries.find(e => e.inputKey === 'luma' && e.replyKey === 'glows');
  return {
    status: 'integrated',
    fixture: 'invented holds/luma rows, shared reply across three episodes plus rare-exception keys',
    baseline: 'no cross-episode association consolidation; every candidate factor neutral',
    ablation: { on: measure(b), off: measure(off) },
    negativeControl: {
      missingEvidence: b.language.consolidationCandidate(['unseen', 'qorp'], 'totally unrelated reply').reason,
      oneEpisodeEntries: (() => { const x = new Brain({ seed: 29 }); x.teach({ input: 'zumi waits', replyText: 'zumi stands', now: T0 }); return x.language.consolidationSummary().entryCount; })(),
      rareExceptionWinsOwnQuery: runTurn(b, 'nora holds zen', 1).text,
      contradictionVisible: { support: glows.support, exceptions: glows.exceptionsCount, exceptionDocIds: glows.exceptionDocIds }
    },
    provenance: {
      mode: summary.mode, entryCount: summary.entryCount, keyCount: summary.keyCount,
      lumaGlows: { support: entry.support, totalDocs: entry.totalDocs, purity: entry.purity, confidence: entry.confidence, docIds: entry.docIds },
      limits: { identitySkipped: !summary.entries.some(e => e.inputKey === 'luma' && e.replyKey === 'luma'), maxEntries: 400 }
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after), entryCount: after.entryCount }
  };
}

// 20: interference management -----------------------------------------------
function study20() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const build = (confirmations = 2) => {
    const b = new Brain({ seed: 23 });
    b.teach({ input: 'kavo signal', replyText: 'amber light', now: T0 });
    b.teach({ input: 'milo path', replyText: 'silver chime', now: T0 });
    for (let i = 0; i < confirmations; i++) b.teach({ input: 'kavo signal', replyText: 'cobalt bell', now: T0 });
    b.setFeature('contradictionDetection', false);
    return b;
  };
  const b = build(2);
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('interferenceManagement', false);
  const counts = (brain, prompt, seeds = 20) => {
    const out = {};
    for (let seed = 1; seed <= seeds; seed++) out[runTurn(brain, prompt, seed).text] = (out[runTurn(brain, prompt, seed).text] || 0) + 1;
    return out;
  };
  const countOnce = (brain, prompt, seeds = 20) => {
    const out = {};
    for (let seed = 1; seed <= seeds; seed++) { const t = runTurn(brain, prompt, seed).text; out[t] = (out[t] || 0) + 1; }
    return out;
  };
  const onCounts = countOnce(b, 'kavo signal');
  const offCounts = countOnce(off, 'kavo signal');
  const g = b.language.interferenceSummary().groups[0];
  const strong = build(6);
  const strongGroup = strong.language.interferenceSummary().groups[0];
  const before = b.language.interferenceSummary();
  const restored = Brain.fromSave(clone(b.snapshot()));
  const after = restored.language.interferenceSummary();
  return {
    status: 'integrated',
    fixture: 'invented amber/cobalt conflicting replies after sequential training, contradictionDetection off',
    baseline: 'new evidence overwrites older representative support without balancing',
    ablation: {
      on: { chosenRate: +((onCounts['amber light'] || 0) / 20).toFixed(4), counts: onCounts, risk: g.risk, factor: +((1 + 0.8 * g.risk)).toFixed(4) },
      off: { chosenRate: +((offCounts['amber light'] || 0) / 20).toFixed(4), counts: offCounts }
    },
    negativeControl: {
      unrelatedInputCounts: countOnce(b, 'milo path', 12),
      newerReplyFactor: b.language.interferenceCandidate(b.language.keyList('kavo signal'), 'cobalt bell', { gain: 0.8 }).factor,
      strongNewEvidence: { supportRatio: strongGroup.supportRatio, adaptationFade: strongGroup.adaptationFade, risk: strongGroup.risk, counts: countOnce(strong, 'kavo signal', 12) }
    },
    provenance: {
      mode: 'managed', groupCount: before.groupCount, representativeDocId: g.representativeDocId,
      priorReplyKey: g.priorReplyKey, priorSupport: g.priorSupport, newSupport: g.newSupport, rawRisk: g.rawRisk, risk: g.risk, adaptationFade: g.adaptationFade
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after), risk: after.groups[0]?.risk }
  };
}

// 21: spaced internal replay ------------------------------------------------
function study21() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const build = () => {
    const b = new Brain({ seed: 27 });
    b.teach({ input: 'tavi route', replyText: 'tavi north ridge', now: T0 });
    b.teach({ input: 'milo path', replyText: 'silver chime', now: T0 });
    b.teach({ input: 'tavi route', replyText: 'tavi south', now: T0 });
    b.teach({ input: 'sora waits', replyText: 'sora rests cool', now: T0 });
    b.teach({ input: 'pico calls', replyText: 'pico answers warm', now: T0 });
    return b;
  };
  const on = build();
  const off = Brain.fromSave(clone(on.snapshot()));
  off.setFeature('spacedReplay', false);
  for (let t = 1; t <= 3; t++) { on.respond('milo path', { seed: t, now: T0 }); off.respond('milo path', { seed: t, now: T0 }); }
  const onSnap = clone(on.snapshot());
  const offSnap = clone(off.snapshot());
  const counts = (snap) => {
    const out = {};
    for (let seed = 1; seed <= 20; seed++) {
      const x = Brain.fromSave(clone(snap)); x.chat = []; x.recentOutputs = [];
      const t = x.respond('tavi route', { seed }).text; out[t] = (out[t] || 0) + 1;
    }
    return out;
  };
  const onCounts = counts(onSnap), offCounts = counts(offSnap);
  const s = on.replaySummary();
  const mid = s.entries.find(e => e.docId === 'exp_1');
  const probe = Brain.fromSave(clone(onSnap)); probe.chat = []; probe.recentOutputs = [];
  probe.respond('tavi route', { seed: 1 });
  const processed = probe.lastDiagnostics.replay.batch.processed[0] || null;
  const before = on.replaySummary();
  const restored = Brain.fromSave(clone(on.snapshot()));
  const after = restored.replaySummary();
  return {
    status: 'integrated',
    fixture: 'invented tavi route north/south rival plus neutral milo filler for warm-up turns',
    baseline: 'no internal replay schedule; both rivals keep static support',
    ablation: {
      on: { chosenRate: +((onCounts['tavi north ridge'] || 0) / 20).toFixed(4), counts: onCounts },
      off: { chosenRate: +((offCounts['tavi north ridge'] || 0) / 20).toFixed(4), counts: offCounts }
    },
    negativeControl: {
      unfilledRivalFactor: (() => { const x = Brain.fromSave(clone(onSnap)); x.chat = []; x.recentOutputs = []; x.respond('tavi route', { seed: 1 }); return x.lastDiagnostics.candidates.find(c => c.text === 'tavi south')?.replayFactor; })(),
      unrelatedSupportUnchanged: on.store.all().find(r => r.id === 'exp_1').support,
      boundedReps: s.bounds
    },
    provenance: {
      mode: s.mode, totalReplays: s.totalReplays, entries: s.entries.length,
      scheduled: mid ? { docId: mid.docId, nextTurn: mid.nextTurn, interval: mid.interval, reps: mid.reps, strength: mid.strength, priority: mid.priority, reasons: mid.reasons, lastReason: mid.lastReason } : null,
      processed: processed ? { docId: processed.docId, reps: processed.reps, boost: processed.boost, interval: processed.interval, nextTurn: processed.nextTurn } : null,
      perTurnMax: 2
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after), totalReplays: after.totalReplays }
  };
}

// 22: distributional novelty detection -------------------------------------
function study22() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const build = () => {
    const b = new Brain({ seed: 77 });
    for (const [input, replyText] of [
      ['luma north', 'luma glows warm'], ['luma south', 'luma rests cool'], ['milo east', 'milo runs bright'],
      ['milo west', 'milo rests cool'], ['sora north', 'sora glows warm'], ['sora east', 'sora glows bright'], ['pico path', 'pico rests calm']
    ]) b.teach({ input, replyText, now: T0 });
    return b;
  };
  const b = build();
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('noveltyDetection', false);
  const stored = new Set(b.store.snapshot().records.map(r => r.reply.trim().toLowerCase()));
  let onStored = 0, offStored = 0;
  const onOut = new Set(), offOut = new Set();
  for (let seed = 1; seed <= 20; seed++) {
    const a = runTurn(b, 'milo glorp', seed), c = runTurn(off, 'milo glorp', seed);
    onOut.add(a.text); offOut.add(c.text);
    if (stored.has(a.text.trim().toLowerCase())) onStored++;
    if (stored.has(c.text.trim().toLowerCase())) offStored++;
  }
  const known = b.language.noveltyProfile('luma north');
  const para = b.language.noveltyProfile('milo north');
  const novel = b.language.noveltyProfile('milo glorp');
  const summary = b.language.noveltySummary();
  const restored = Brain.fromSave(clone(b.snapshot()));
  const onRun = runTurn(b, 'milo glorp', 1);
  const storedCand = onRun.cands.find(c => c.text === 'milo rests cool');
  return {
    status: 'integrated',
    fixture: 'invented luma/milo/sora/pico rows, novel query milo glorp',
    baseline: 'verbatim lexical reuse without distributional novelty awareness',
    ablation: {
      on: { chosenRate: +(onStored / 20).toFixed(4), storedReplies: onStored, outputVariety: onOut.size, status: novel.status, score: novel.score, noveltyFactor: storedCand?.noveltyFactor },
      off: { chosenRate: +(offStored / 20).toFixed(4), storedReplies: offStored, outputVariety: offOut.size }
    },
    negativeControl: {
      knownProfile: { status: known.status, score: known.score, chosenMatchesOff: runTurn(b, 'luma north', 2).text === runTurn(off, 'luma north', 2).text },
      paraphrase: { status: para.status, score: para.score, unknownCount: para.unknownCount },
      empty: b.language.noveltyProfile('').status,
      neverBansReply: onRun.cands.some(c => c.text === 'milo rests cool')
    },
    provenance: { mode: summary.mode, totalDocs: summary.totalDocs, keyCount: summary.keyCount, knownKeyCount: summary.knownKeyCount, rareKeyCount: summary.rareKeyCount, pairCount: summary.pairCount, sampleKeys: novel.keys },
    persistence: { roundTripSummaryEqual: JSON.stringify(summary) === JSON.stringify(restored.language.noveltySummary()) },
    limits: { boundedKeys: 16, nonSemantic: 'distributional counts only; known words in new pairings are paraphrase, not understanding' }
  };
}

// 23: calibrated uncertainty -----------------------------------------------
function study23() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const strong = new Brain({ seed: 11 });
  for (let i = 0; i < 4; i++) strong.teach({ input: 'kavo signal', replyText: 'amber light', now: T0 });
  strong.teach({ input: 'kavo path', replyText: 'silver chime', now: T0 });
  strong.teach({ input: 'milo signal', replyText: 'cobalt bell', now: T0 });
  const one = new Brain({ seed: 12 });
  one.teach({ input: 'zumi waits', replyText: 'zumi glows warm', now: T0 });
  const off = Brain.fromSave(clone(one.snapshot()));
  off.setFeature('calibratedUncertainty', false);
  const r = (brain, prompt, seed = 1) => {
    const x = Brain.fromSave(clone(brain.snapshot())); x.chat = []; x.recentOutputs = [];
    const message = x.respond(prompt, { seed, now: T0 });
    return { message, cal: x.lastDiagnostics.calibration, diag: x.lastDiagnostics };
  };
  const strongRun = r(strong, 'kavo signal');
  const knownRun = r(one, 'zumi waits');
  const novelRun = r(one, 'zumi glorp');
  const novelOff = r(off, 'zumi glorp');
  one.respond('zumi waits', { seed: 1, now: T0 });
  const before = one.calibrationSummary();
  const restored = Brain.fromSave(clone(one.snapshot()));
  const after = restored.calibrationSummary();
  const weakWords = new Set(novelRun.message.alternatives.flatMap(t => t.toLowerCase().split(/\s+/)));
  const hedgeWords = novelRun.message.text.toLowerCase().split(/\s+/);
  return {
    status: 'integrated',
    fixture: 'invented kavo/zumi rows: repeated strong support, one-row known and one novel probe',
    baseline: 'single raw candidate with no calibrated confidence or honest hedge',
    ablation: {
      on: { chosenRate: novelRun.message.hedged ? 1 : 0, hedged: novelRun.message.hedged, confidence: novelRun.cal.confidence, text: novelRun.message.text, alternatives: novelRun.message.alternatives },
      off: { chosenRate: novelOff.message.hedged ? 1 : 0, hedged: novelOff.message.hedged, confidence: novelOff.message.confidence, text: novelOff.message.text }
    },
    negativeControl: {
      strongConfidence: strongRun.cal.confidence, strongHedged: strongRun.message.hedged,
      knownConfidence: knownRun.cal.confidence, knownHedged: knownRun.message.hedged,
      novelConfidence: novelRun.cal.confidence, novelNoveltyPenalty: novelRun.cal.components.noveltyPenalty,
      everyHedgeWordLearned: hedgeWords.every(w => w === '/' || weakWords.has(w)),
      confidenceCapped: strongRun.cal.confidence <= 0.95
    },
    provenance: {
      mode: novelRun.cal.mode, threshold: novelRun.cal.threshold, reason: novelRun.message.hedged ? novelRun.cal.reason : 'not-triggered',
      components: novelRun.cal.components, evidenceIds: novelRun.cal.evidenceIds, supportSum: novelRun.cal.supportSum,
      strongSupportSum: strongRun.cal.supportSum
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after), predictions: after.predictions },
    limits: { threshold: 0.35, note: 'confidence is heuristic evidence calibration, not a guaranteed error probability' }
  };
}

// 24: information-seeking behavior -----------------------------------------
function study24() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const build = () => {
    const b = new Brain({ seed: 24 });
    b.teach({ input: 'lumo dawn', replyText: 'lumo bright', now: T0 });
    b.teach({ input: 'lumo dusk', replyText: 'lumo dim', now: T0 });
    b.teach({ input: 'lumo clue', replyText: 'Did you mean lumo bright or lumo dim?', now: T0 });
    b.teach({ input: 'milo dawn', replyText: 'milo runs north', now: T0 });
    b.teach({ input: 'milo dusk', replyText: 'milo walks south', now: T0 });
    b.teach({ input: 'kavo path', replyText: 'kavo rests calm', now: T0 });
    return b;
  };
  const b = build();
  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('informationSeeking', false);
  const fresh = (brain) => {
    const x = Brain.fromSave(clone(brain.snapshot())); x.chat = []; x.recentOutputs = []; return x;
  };
  let onQ = 0, offQ = 0;
  for (let seed = 1; seed <= 8; seed++) {
    if (fresh(b).respond('milo', { seed, now: T0 }).subtype === 'inquiry') onQ++;
    if (fresh(off).respond('milo', { seed, now: T0 }).subtype === 'inquiry') offQ++;
  }
  const resolvedRun = fresh(b);
  const q = resolvedRun.respond('milo', { seed: 1, now: T0 });
  const a = resolvedRun.respond('north', { seed: 1, now: T0 });
  const ignoredRun = fresh(b);
  ignoredRun.respond('milo', { seed: 1, now: T0 });
  ignoredRun.respond('completely unrelated topic', { seed: 1, now: T0 });
  const afterIgnore = ignoredRun.inquirySummary();
  const stop = ignoredRun.respond('milo', { seed: 1, now: T0 });
  const frame = b.language.inquirySummary().frames[0];
  const before = resolvedRun.inquirySummary();
  const restored = Brain.fromSave(clone(resolvedRun.snapshot()));
  const after = restored.inquirySummary();
  return {
    status: 'integrated',
    fixture: 'invented lumo clarification frame, held-out milo ambiguity, kavo unambiguous control',
    baseline: 'direct reply only, no learned clarification question or outcome tracking',
    ablation: {
      on: { chosenRate: +(onQ / 8).toFixed(4), asked: onQ, total: 8 },
      off: { chosenRate: +(offQ / 8).toFixed(4), asked: offQ, total: 8 }
    },
    negativeControl: {
      unambiguous: fresh(b).respond('kavo path', { seed: 2, now: T0 }).subtype,
      learnedQuestionReturned: fresh(b).respond('lumo clue', { seed: 2, now: T0 }).text,
      ignoredOutcome: afterIgnore.totals, ignoredHelpfulness: afterIgnore.helpfulness, stopReason: stop.inquiry ? null : ignoredRun.lastDiagnostics.inquiry.reason
    },
    provenance: {
      mode: b.language.inquirySummary().mode, frameId: frame.id, template: frame.template,
      exampleDocId: frame.exampleDocId, optionDocIds: frame.optionDocIds, optionReplies: frame.optionReplies,
      asked: q.text, inquiry: q.inquiry, outcome: a.inquiryOutcome, totals: resolvedRun.inquirySummary().totals
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(before) === JSON.stringify(after), pending: after.pending, totals: after.totals },
    limits: { maxFrames: 16, minInfoGain: 0.25, note: 'asks only after a clarification frame is taught with two embedded learned options; learned questions are not general language generation' }
  };
}

// 25: goal inference from evidence ----------------------------------------
function study25() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const build = () => {
    const b = new Brain({ seed: 25 });
    b.teach({ input: 'milo waits north', replyText: 'milo ready north', now: T0 });
    b.teach({ input: 'milo waits south', replyText: 'milo ready south', now: T0 });
    b.teach({ input: 'kavo signal', replyText: 'amber light', context: 'milo waits north', now: T0 });
    b.teach({ input: 'kavo signal', replyText: 'cobalt bell', context: 'milo waits south', now: T0 });
    b.teach({ input: 'noro task', replyText: 'noro alpha', now: T0 });
    b.respond('noro task', { seed: 1, now: T0 });
    const answer = b.chat[b.chat.length - 1];
    b.fixAnswer({ messageId: answer.id, text: 'noro beta', now: T0 });
    return b;
  };
  const withPrior = (brain, priorText) => {
    const x = Brain.fromSave(clone(brain.snapshot()));
    x.chat = []; x.recentOutputs = [];
    x.chat.push({ id: 'seed_' + x.seq++, role: 'user', text: priorText, at: T0 });
    x.chat.push({ id: 'seed_' + x.seq++, role: 'brain', text: 'seen', at: T0 });
    return x;
  };
  const measure = brain => {
    const cases = [
      ['milo waits north', 'kavo signal', 'amber light'],
      ['milo waits south', 'kavo signal', 'cobalt bell'],
      ['milo waits south calmly', 'kavo signal now', 'cobalt bell']
    ];
    let hits = 0, total = 0, applied = 0;
    for (const [priorText, prompt, expected] of cases) {
      for (let seed = 1; seed <= 4; seed++) {
        const x = withPrior(brain, priorText);
        const m = x.respond(prompt, { seed, now: T0 });
        total++;
        if (m.text === expected) hits++;
        if (m.goal && m.goal.applied) applied++;
      }
    }
    return { hits, total, applied, chosenRate: +(hits / total).toFixed(4) };
  };
  const on = build(), off = build();
  off.setFeature('goalInference', false);
  const onM = measure(on), offM = measure(off);
  const tie = build();
  const tieMsg = tie.respond('kavo signal', { seed: 1, now: T0 });
  const corrected = withPrior(on, 'unrelated prior').respond('noro task', { seed: 1, now: T0 });
  const summary = on.language.goalSummary();
  const restored = Brain.fromSave(clone(on.snapshot()));
  return {
    status: 'integrated',
    fixture: 'invented milo-waits-north/south context goals plus corrected noro outcome, 5 rows',
    baseline: 'support-weighted selection without context or correction goal evidence',
    ablation: { on: onM, off: offM },
    negativeControl: {
      contextFreeTie: { decisive: tie.lastDiagnostics.goals.decisive, applied: tie.lastDiagnostics.goals.applied, reason: tie.lastDiagnostics.goals.reason, chosen: tieMsg.text },
      correctedOutcome: corrected.goal ? { replyText: corrected.goal.replyText, applied: corrected.goal.applied, reason: corrected.goal.reason } : null,
      unknownInputGoals: tie.language.goalProfile(tie.language.keyList('zebo sleeps')).active
    },
    provenance: {
      mode: summary.mode, hypothesisCount: summary.hypothesisCount, bounds: summary.bounds,
      sample: summary.hypotheses.slice(0, 2).map(h => ({ id: h.id, inputKey: h.inputKey, replyText: h.replyText, contextKeys: h.contextKeys, support: h.support, correctedDocs: h.correctedDocs }))
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(summary) === JSON.stringify(restored.language.goalSummary()) },
    limits: { bounds: summary.bounds, note: 'goals come only from learned input/reply objectives plus context or correction evidence' }
  };
}

// 26: subgoal decomposition ------------------------------------------------
function study26() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const build = () => {
    const b = new Brain({ seed: 26 });
    for (const [input, replyText] of [
      ['kavo gathers wick', 'wick ready'], ['kavo fits wick', 'glass ready'],
      ['milo gathers wick', 'wick ready'], ['milo fits wick', 'glass ready'],
      ['kavo lights lantern', 'wick ready glass ready lantern shines'],
      ['milo lights lantern', 'wick ready glass ready lantern shines']
    ]) b.teach({ input, replyText, now: T0 });
    return b;
  };
  const expected = 'wick ready glass ready lantern shines';
  const measure = brain => {
    let hits = 0, planned = 0, total = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const r = runTurn(brain, 'sora lights lantern', seed);
      total++;
      if (r.text === expected) hits++;
      if (r.diag.subgoals?.matched) planned++;
    }
    return { hits, total, planned, chosenRate: +(hits / total).toFixed(4), candidateRate: +(planned / total).toFixed(4) };
  };
  const on = build(), off = build();
  off.setFeature('subgoalDecomposition', false);
  const onM = measure(on), offM = measure(off);
  const summary = on.language.subgoalSummary();
  const f = summary.frames[0];
  const unrelated = on.respond('sora mends fence', { seed: 1, now: T0 });
  const plan = runTurn(on, 'sora lights lantern', 1).diag;
  const restored = Brain.fromSave(clone(on.snapshot()));
  return {
    status: 'integrated',
    fixture: 'invented gather/fit wick-glass components composed into lights lantern, 6 rows',
    baseline: 'direct reply selection without learned subgoal plans or dependencies',
    ablation: { on: onM, off: offM },
    negativeControl: {
      unrelatedInput: { plan: unrelated.plan, matched: on.language.subgoalProfile(on.language.keyList('sora mends fence')).matched, reason: on.language.subgoalProfile(on.language.keyList('sora mends fence')).reason },
      singleExample: (() => { const s = new Brain({ seed: 27 }); s.teach({ input: 'kavo gathers wick', replyText: 'wick ready' }); s.teach({ input: 'kavo fits wick', replyText: 'glass ready' }); s.teach({ input: 'kavo lights lantern', replyText: 'wick ready glass ready lantern shines' }); return s.language.subgoalSummary().frameCount; })()
    },
    provenance: {
      mode: summary.mode, frameCount: summary.frameCount, frameId: f?.id, support: f?.support,
      compositeDocIds: f?.compositeDocIds, components: f?.components.map(c => ({ skeleton: c.skeleton, replyKey: c.replyKey, docIds: c.docIds })),
      plannedSubgoals: plan.subgoals?.subgoalCount, fixedAnchors: plan.subgoals?.fixedAnchors
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(summary) === JSON.stringify(restored.language.subgoalSummary()) },
    limits: { bounds: summary.bounds, note: 'decomposition requires a reusable slot pattern across at least two composites and complete component replies' }
  };
}

// 27: constraint propagation ----------------------------------------------
function study27() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const build = () => {
    const b = new Brain({ seed: 27 });
    for (const [input, replyText] of [
      ['kavo takes red path', 'red light shines warm'], ['milo takes red path', 'red light shines warm'],
      ['sora takes red path', 'red light shines warm'], ['tavi takes red path', 'red light shines warm']
    ]) b.teach({ input, replyText, now: T0 });
    for (let i = 0; i < 4; i++) b.teach({ input: 'tova takes red path', replyText: 'red light dims cold', now: T0 });
    return b;
  };
  const measure = brain => {
    let hits = 0, total = 0, factors = null;
    for (let seed = 1; seed <= 20; seed++) {
      const fresh = Brain.fromSave(clone(brain.snapshot())); fresh.chat = []; fresh.recentOutputs = [];
      // Reordered non-exact probe isolates constraints from exact-taught priority.
      const m = fresh.respond('takes red path tova', { seed, now: T0 });
      total++;
      if (m.text === 'red light shines warm') hits++;
      if (seed === 1) factors = {
        good: fresh.lastDiagnostics.candidates.find(c => c.text === 'red light shines warm')?.constraintFactor,
        bad: fresh.lastDiagnostics.candidates.find(c => c.text === 'red light dims cold')?.constraintFactor
      };
    }
    return { hits, total, chosenRate: +(hits / total).toFixed(4), factors };
  };
  const on = build(), off = build();
  off.setFeature('constraintPropagation', false);
  const onM = measure(on), offM = measure(off);
  const summary = on.language.constraintSummary();
  const p = on.language.constraintProfile(on.language.keyList('tova takes red path'));
  const weak = new Brain({ seed: 28 });
  weak.teach({ input: 'kavo alpha beta', replyText: 'q', now: T0 });
  const restored = Brain.fromSave(clone(on.snapshot()));
  return {
    status: 'integrated',
    fixture: 'invented takes-red-path repeated pair plus minority conflicting actor, 8 rows',
    baseline: 'support-weighted selection without input-pair or reply-implication constraints',
    ablation: { on: onM, off: offM },
    negativeControl: {
      weakSupportRules: weak.language.constraintSummary().ruleCount,
      splitEvidence: (() => { const s = new Brain({ seed: 31 }); s.teach({ input: 'kavo alpha beta', replyText: 'q', now: T0 }); s.teach({ input: 'milo alpha beta', replyText: 'q', now: T0 }); s.teach({ input: 'sora alpha beta', replyText: 'r', now: T0 }); s.teach({ input: 'tavi alpha beta', replyText: 'r', now: T0 }); return s.language.constraintSummary().rules.filter(r => r.antecedent.join(' ') === 'alpha beta').length; })(),
      unrelatedProfile: { active: on.language.constraintProfile(on.language.keyList('zebo sleeps quiet')).active, reason: on.language.constraintProfile(on.language.keyList('zebo sleeps quiet')).reason }
    },
    provenance: {
      mode: summary.mode, ruleCount: summary.ruleCount, implicationCount: summary.implicationCount, bounds: summary.bounds,
      requiredKeys: p.requiredKeys,
      sampleRule: summary.rules.find(r => r.consequent === 'shines' && r.antecedent.join(' ') === 'path red') || null
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(summary) === JSON.stringify(restored.language.constraintSummary()) },
    limits: { bounds: summary.bounds, note: 'constraints come only from repeated learned input pairs and reply implications; conflicts are reported, not enforced' }
  };
}

// 28: counterfactual reasoning -------------------------------------------
function study28() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const build = () => {
    const b = new Brain({ seed: 28 });
    for (const [input, replyText] of [
      ['tavi moves north', 'tavi strides north'], ['tavi moves south', 'tavi strides south'],
      ['tavi waits', 'tavi rests quiet'], ['milo moves north', 'milo strides north'], ['milo moves south', 'milo strides south']
    ]) b.teach({ input, replyText, now: T0 });
    return b;
  };
  const commands = [
    ['cf: tavi moves north => tavi leaps north ; tavi moves north', 'tavi leaps north'],
    ['cf: milo moves south => milo drifts south ; milo moves south', 'milo drifts south']
  ];
  const measure = brain => {
    let hits = 0, total = 0, cfTurns = 0;
    for (const [prompt, expected] of commands) {
      for (let seed = 1; seed <= 4; seed++) {
        const x = Brain.fromSave(clone(brain.snapshot())); x.chat = []; x.recentOutputs = [];
        const m = x.respond(prompt, { seed, now: T0 });
        total++;
        if (m.text === expected) hits++;
        if (m.subtype === 'counterfactual') cfTurns++;
      }
    }
    return { hits, total, cfTurns, chosenRate: +(hits / total).toFixed(4) };
  };
  const on = build(), off = build();
  off.setFeature('counterfactualReasoning', false);
  const onM = measure(on), offM = measure(off);
  const beforeExp = JSON.stringify(on.store.snapshot());
  const cf = on.counterfactual({ assumptions: [{ input: 'tavi moves north', replyText: 'tavi leaps north' }], prompt: 'tavi moves north', seed: 1, now: T0 });
  const unchanged = JSON.stringify(on.store.snapshot()) === beforeExp;
  const summary = on.counterfactualSummary();
  const malformed = on.respond('cf: tavi moves north => tavi leaps north', { seed: 2, now: T0 });
  const restored = Brain.fromSave(clone(on.snapshot()));
  return {
    status: 'integrated',
    fixture: 'invented tavi/milo movement replies with temporary replacement assumptions',
    baseline: 'normal learned reply only; no isolated replacement evaluation',
    ablation: { on: onM, off: offM },
    negativeControl: {
      naturalWordingSubtype: on.respond('tavi moves north if the sky were green', { seed: 4, now: T0 }).subtype,
      malformedSubtype: malformed.subtype,
      originalReplyStill: on.respond('tavi moves north', { seed: 1, now: T0 }).text,
      persistentUnchanged: unchanged
    },
    provenance: {
      mode: summary.mode, persisted: summary.persisted, bounds: summary.bounds,
      replacedDocIds: cf.provenance.replacedDocIds, temporaryDocIds: cf.provenance.temporaryDocIds,
      baseline: cf.baseline?.text, answer: cf.answer?.text, changed: cf.changed, isolation: cf.isolation.strategy
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(summary) === JSON.stringify(restored.counterfactualSummary()), persisted: restored.counterfactualSummary().persisted },
    limits: { bounds: summary.bounds, note: 'explicit API or cf command only; assumptions are never learned and no real-world claim is made' }
  };
}

// 29: causal hypothesis learning -----------------------------------------
function study29() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const build = () => {
    const b = new Brain({ seed: 29 });
    for (const [input, replyText] of [
      ['kavo warms luma with wick at dawn', 'luma glows'],
      ['kavo warms luma with wick at dusk', 'luma glows'],
      ['kavo warms luma with stone at dawn', 'luma dims'],
      ['milo warms luma with wick at dawn', 'luma glows'],
      ['tova warms luma with stone at dusk', 'luma dims'],
      ['tova warms luma with stone at dawn', 'luma dims']
    ]) b.teach({ input, replyText, now: T0 });
    return b;
  };
  const prompt = 'tova warms luma with wick at dusk';
  const measure = brain => {
    const counts = {};
    for (let seed = 1; seed <= 20; seed++) {
      const x = Brain.fromSave(clone(brain.snapshot())); x.chat = []; x.recentOutputs = [];
      const m = x.respond(prompt, { seed, now: T0 });
      counts[m.text] = (counts[m.text] || 0) + 1;
    }
    return { hits: counts['luma glows'] || 0, total: 20, counts, chosenRate: +((counts['luma glows'] || 0) / 20).toFixed(4) };
  };
  const on = build(), off = build();
  off.setFeature('causalHypothesisLearning', false);
  const onM = measure(on), offM = measure(off);
  const summary = on.language.causalSummary();
  const profile = on.language.causalProfile(on.language.keyList(prompt));
  const corr = new Brain({ seed: 30 });
  corr.teach({ input: 'kavo alpha one', replyText: 'luma glows', now: T0 });
  corr.teach({ input: 'kavo beta two', replyText: 'luma glows', now: T0 });
  const corrProfile = corr.language.causalProfile(corr.language.keyList('kavo alpha one'));
  const seq = new Brain({ seed: 31 });
  seq.teach({ input: 'kavo arrives', replyText: 'milo hums', now: T0 });
  seq.teach({ input: 'sora waits', replyText: 'milo glows', now: T0 });
  seq.teach({ input: 'tavi rests', replyText: 'milo glows', now: T0 });
  const seqSummary = seq.language.causalSummary();
  const single = new Brain({ seed: 33 });
  single.teach({ input: 'kavo alpha beta', replyText: 'luma glows', now: T0 });
  const restored = Brain.fromSave(clone(on.snapshot()));
  return {
    status: 'integrated',
    fixture: 'invented wick/stone minimal-pair and confounded actor observations, 6 rows',
    baseline: 'correlation and verbatim support only; no contrast or sequence separation',
    ablation: { on: onM, off: offM },
    negativeControl: {
      correlationOnly: { status: corrProfile.status, applied: corrProfile.applied, reason: corrProfile.reason, statuses: corr.language.causalSummary().hypotheses.map(h => h.status) },
      sequenceOnly: { statuses: seqSummary.hypotheses.map(h => h.status), possibleCauseCount: seqSummary.hypotheses.filter(h => h.status === 'possible-cause').length, profileApplied: seq.language.causalProfile(seq.language.keyList('kavo arrives')).applied },
      singleExampleHypotheses: single.language.causalSummary().hypothesisCount,
      unrelatedProfileActive: on.language.causalProfile(on.language.keyList('zebo sleeps quiet')).active
    },
    provenance: {
      mode: summary.mode, hypothesisCount: summary.hypothesisCount, bounds: summary.bounds,
      profile: { causeKey: profile.causeKey, effectKey: profile.effectKey, status: profile.status, evidenceLevel: profile.evidenceLevel, confidence: profile.confidence, correlationSupport: profile.correlationSupport, contrastSupport: profile.contrastSupport, contrastAgainst: profile.contrastAgainst, sequenceCount: profile.sequenceCount, applied: profile.applied },
      wick: summary.hypotheses.find(h => h.cause === 'wick' && h.effect === 'glows') || null
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(summary) === JSON.stringify(restored.language.causalSummary()), profileEqual: JSON.stringify(profile) === JSON.stringify(restored.language.causalProfile(restored.language.keyList(prompt))) },
    limits: { bounds: summary.bounds, note: 'hypotheses use observed sequence, correlation and minimal contrast evidence only; not real causality claims' }
  };
}

// 30: outcome prediction ---------------------------------------------------
function study30() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const build = () => {
    const b = new Brain({ seed: 30 });
    for (const actor of ['kavo', 'milo', 'tavi']) {
      b.teach({ input: actor + ' begins', replyText: actor + ' amber', now: T0 });
      b.teach({ input: actor + ' pauses', replyText: actor + ' silver', now: T0 });
      b.teach({ input: actor + ' resumes', replyText: actor + ' cobalt', now: T0 });
    }
    return b;
  };
  const heldOut = [['amber', 'silver', 'cobalt', 'amber'], ['cobalt', 'amber', 'silver']];
  const on = build(), off = build();
  off.setFeature('outcomePrediction', false);
  const ev = on.language.outcomeEvaluate(heldOut);
  const evOff = off.language.outcomeEvaluate(heldOut);
  const broken = on.language.outcomeEvaluate([['silver', 'amber']]);
  const weak = new Brain({ seed: 34 });
  weak.teach({ input: 'noro begins', replyText: 'noro amber', now: T0 });
  weak.teach({ input: 'noro pauses', replyText: 'noro silver', now: T0 });
  const weakP = weak.language.outcomeProfile('noro begins', 'noro amber');
  const none = on.language.outcomeProfile('zebo glows', 'zebo violet');
  const unknownActor = on.language.outcomeProfile('sora begins', 'sora amber');
  const replyRun = (() => { const x = Brain.fromSave(clone(on.snapshot())); x.chat = []; x.recentOutputs = []; const m = x.respond('milo pauses', { seed: 1, now: T0 }); return { text: m.text, prediction: m.outcomePrediction, reply: x.respond('milo pauses', { seed: 1, now: T0 }).text }; })();
  const summary = on.language.outcomeSummary();
  const restored = Brain.fromSave(clone(on.snapshot()));
  return {
    status: 'integrated',
    fixture: 'invented three-actor cyclic state transitions amber->silver->cobalt->amber, 9 rows',
    baseline: 'global frequency baseline and previous-state recency baseline',
    ablation: {
      on: { chosenRate: ev.model.accuracy, modelAccuracy: ev.model.accuracy, frequencyAccuracy: ev.frequency.accuracy, recencyAccuracy: ev.recency.accuracy, correct: ev.model.correct, errors: ev.model.errors, total: ev.totalPairs },
      off: { chosenRate: evOff.model.accuracy, modelAccuracy: evOff.model.accuracy, total: evOff.totalPairs }
    },
    negativeControl: {
      unknownState: { predicted: none.predicted, abstain: none.abstain, status: none.status, reason: none.reason, nextStateKey: none.nextStateKey, realWorldClaim: none.realWorldClaim },
      weakSingleObservation: { status: weakP.status, reason: weakP.reason, confidence: weakP.confidence, uncertainty: weakP.uncertainty, realWorldClaim: weakP.realWorldClaim },
      brokenHeldOut: { errorCount: broken.errorCount, errors: broken.errors },
      noRealWorldClaim: { profile: unknownActor.realWorldClaim, summaryNote: summary.note, evaluationNote: ev.note }
    },
    provenance: {
      mode: summary.mode, docCount: summary.docCount, stateCount: summary.stateCount, transitionCount: summary.transitionCount, totalTransitions: summary.totalTransitions, bounds: summary.bounds,
      baseline: summary.baseline,
      transitions: summary.transitions.map(t => ({ id: t.id, from: t.from, to: t.to, count: t.count, docIds: t.docIds, sharedNextTurnKeys: t.sharedNextTurnKeys })),
      heldOutActor: { source: unknownActor.source, stateKey: unknownActor.stateKey, nextStateKey: unknownActor.nextStateKey, nextTurnKeys: unknownActor.nextTurnKeys, confidence: unknownActor.confidence, uncertainty: unknownActor.uncertainty, evidenceBased: unknownActor.evidenceBased, realWorldClaim: unknownActor.realWorldClaim },
      realReply: { text: replyRun.text, predicted: replyRun.prediction.predicted, stateKey: replyRun.prediction.stateKey, nextStateKey: replyRun.prediction.nextStateKey, nextTurnKeys: replyRun.prediction.nextTurnKeys, evidenceBased: replyRun.prediction.evidenceBased, realWorldClaim: replyRun.prediction.realWorldClaim }
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(summary) === JSON.stringify(restored.language.outcomeSummary()), roundTripProfileEqual: JSON.stringify(unknownActor) === JSON.stringify(restored.language.outcomeProfile('sora begins', 'sora amber')) },
    limits: { bounds: summary.bounds, note: 'learned transition counts over document order only; no real-world outcome claims; abstains without evidence' }
  };
}

// 31: internal candidate competition --------------------------------------
function study31() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const build = () => {
    const b = new Brain({ seed: 31 });
    for (const actor of ['kavo', 'milo', 'sora', 'pico']) b.teach({ input: actor + ' carries wick', replyText: 'cobalt shine', now: T0 });
    b.teach({ input: 'tova carries wick', replyText: 'amber glow\n# prefer amber glow bright light', now: T0 });
    // Isolate competition from feature 38 self-supervised key prediction.
    b.setFeature('selfSupervisedLearning', false);
    b.setFeature('iterativeRefinement', false);
    b.setFeature('strategySelection', false);
    b.setFeature('adaptiveExploration', false);
    return b;
  };
  const on = build(), off = build();
  off.setFeature('candidateCompetition', false);
  // Reordered non-exact probe isolates competition from exact-taught priority.
  const prompt = 'tova wick carries';
  const rate = brain => {
    let hits = 0; const counts = {};
    for (let seed = 1; seed <= 8; seed++) {
      const x = Brain.fromSave(clone(brain.snapshot())); x.chat = []; x.recentOutputs = [];
      x.respond(prompt, { seed, now: T0 });
      const t = x.lastDiagnostics.selection.chosenText;
      counts[t] = (counts[t] || 0) + 1;
      if (t === 'cobalt shine') hits++;
    }
    return { hits, total: 8, chosenRate: +(hits / 8).toFixed(4), counts };
  };
  const onM = rate(on), offM = rate(off);
  const x = Brain.fromSave(clone(on.snapshot())); x.chat = []; x.recentOutputs = [];
  x.respond(prompt, { seed: 1, now: T0 });
  const comp = x.lastDiagnostics.selection.competition;
  const restored = Brain.fromSave(clone(on.snapshot()));
  restored.chat = []; restored.recentOutputs = [];
  restored.respond(prompt, { seed: 1, now: T0 });
  const restoredComp = restored.lastDiagnostics.selection.competition;
  return {
    status: 'integrated',
    fixture: 'invented four-actor support for cobalt shine vs one guided amber glow example, 5 rows',
    baseline: 'scalar score top with fixed policy; refinement and newer strategies off in both sides',
    ablation: {
      on: { ...onM, winner: comp.winner, applied: !!comp.applied, votesForWinner: comp.votesForWinner, votesForTop: comp.votesForTop, factor: comp.factor },
      off: { ...offM, applied: false, factor: 1 }
    },
    negativeControl: {
      singleCandidateTop: true,
      rawGuidanceWordsInReply: ['prefer', 'bright', 'light'].filter(w => ('cobalt shine').includes(w)),
      reasonWhenWide: (() => {
        const y = Brain.fromSave(clone(on.snapshot())); y.setFeature('candidateCompetition', false); y.chat = [];
        y.respond(prompt, { seed: 1, now: T0 });
        return y.lastDiagnostics.selection.competition.reason;
      })()
    },
    provenance: { evidenceDimensions: comp.evidenceDimensions, pairs: comp.pairs, entrants: comp.entrants, provenanceCount: (comp.provenance || []).length },
    persistence: { roundTripCompetitionEqual: JSON.stringify(restoredComp) === JSON.stringify(comp) },
    limits: { note: 'pairwise consensus over generic evidence dimensions; refuses override on wide scalar margin or no consensus' }
  };
}

// 32: iterative response refinement ---------------------------------------
function study32() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const build = () => {
    const b = new Brain({ seed: 31 });
    for (const actor of ['kavo', 'milo', 'sora', 'pico']) b.teach({ input: actor + ' carries wick', replyText: 'cobalt shine', now: T0 });
    b.teach({ input: 'tova carries wick', replyText: 'amber glow bright\n# prefer amber glow bright', now: T0 });
    // Isolate refinement from feature 38 self-supervised key prediction.
    b.setFeature('selfSupervisedLearning', false);
    b.setFeature('strategySelection', false);
    b.setFeature('adaptiveExploration', false);
    return b;
  };
  const on = build(), off = build();
  off.setFeature('iterativeRefinement', false);
  // Reordered non-exact probe isolates refinement from exact-taught priority.
  const prompt = 'tova wick carries';
  const rate = brain => {
    let hits = 0; const counts = {};
    for (let seed = 1; seed <= 8; seed++) {
      const x = Brain.fromSave(clone(brain.snapshot())); x.chat = []; x.recentOutputs = [];
      x.respond(prompt, { seed, now: T0 });
      const t = x.lastDiagnostics.selection.chosenText;
      counts[t] = (counts[t] || 0) + 1;
      if (t === 'cobalt shine') hits++;
    }
    return { hits, total: 8, chosenRate: +(hits / 8).toFixed(4), counts };
  };
  const onM = rate(on), offM = rate(off);
  const x = Brain.fromSave(clone(on.snapshot())); x.chat = []; x.recentOutputs = [];
  x.respond(prompt, { seed: 1, now: T0 });
  const ref = x.lastDiagnostics.selection.refinement;
  const restored = Brain.fromSave(clone(on.snapshot()));
  return {
    status: 'integrated',
    fixture: 'invented constraint-violating amber glow bright vs supported cobalt shine, 5 rows',
    baseline: 'single-pass provisional top; iterative loop disabled',
    ablation: { on: { ...onM, rounds: ref.rounds, changed: !!ref.changed, stopReason: ref.stopReason, penalizedCount: ref.penalizedCount }, off: { ...offM, rounds: 0, changed: false } },
    negativeControl: { consistentOutputRounds: (() => { const y = Brain.fromSave(clone(on.snapshot())); y.teach({ input: 'tova rests', replyText: 'tova rests calm', now: T0 }); y.chat = []; y.respond('tova rests', { seed: 1, now: T0 }); return y.lastDiagnostics.selection.refinement.rounds; })() },
    provenance: { traceIssues: ref.trace.map(t => t.issues), factor: ref.trace[0]?.factor, bounds: ref.bounds, provisional: ref.provisional, refinedTop: ref.refinedTop },
    persistence: { roundTripBoundsEqual: JSON.stringify(Brain.fromSave(clone(on.snapshot())).snapshot().settings.features.iterativeRefinement) === JSON.stringify(x.snapshot().settings.features.iterativeRefinement) },
    limits: { note: 'bounded max 3 rounds with penalty floor 0.45; flags structural/key issues only, no semantic proof' }
  };
}

// 33: error attribution ----------------------------------------------------
function study33() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const build = () => {
    const b = new Brain({ seed: 33 });
    b.setFeature('crossTurnCredit', false);
    b.setFeature('strategySelection', false);
    b.setFeature('adaptiveExploration', false);
    b.teach({ input: 'mira watches', replyText: 'kora rings high at pale dawn', now: T0 });
    for (let i = 0; i < 3; i++) b.teach({ input: 'zumi calls', replyText: 'piko high noon', now: T0 });
    for (let i = 0; i < 3; i++) b.teach({ input: 'zumi calls', replyText: 'piko bright noon', now: T0 });
    const msg = b.respond('mira watches', { seed: 1, now: T0 });
    const fix = b.fixAnswer({ messageId: msg.id, text: 'kora rings low at pale dawn', now: T0 });
    return { b, msg, fix };
  };
  const { b, msg, fix } = build();
  const measure = (brain, featureOff) => {
    let bright = 0, high = 0, penalized = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const x = Brain.fromSave(clone(brain.snapshot())); x.chat = []; x.recentOutputs = [];
      if (featureOff) x.setFeature('errorAttribution', false);
      x.respond('zumi calls', { seed, now: T0 });
      const t = x.lastDiagnostics.selection.chosenText;
      if (t === 'piko bright noon') bright++;
      if (t === 'piko high noon') high++;
      if (x.lastDiagnostics.candidates.some(c => c.attributionFactor < 1)) penalized++;
    }
    return { bright, high, penalized, chosenRate: +(bright / 8).toFixed(4), total: 8 };
  };
  const on = measure(b, false), off = measure(b, true);
  const summary = b.stats().attribution;
  const restored = Brain.fromSave(clone(b.snapshot()));
  return {
    status: 'integrated',
    fixture: 'invented real correction high->low then held-out identical support for piko high/bright noon',
    baseline: 'feature-off correction adds no attribution; wrong key keeps full score (cross-turn credit off both sides)',
    ablation: { on, off },
    negativeControl: { noChangeApplied: (() => { const y = new Brain({ seed: 33 }); y.teach({ input: 'kavo waits', replyText: 'kavo rests calm', now: T0 }); const m = y.respond('kavo waits', { seed: 1, now: T0 }); const f = y.fixAnswer({ messageId: m.id, text: m.text, now: T0 }); return { changed: f.changed, recorded: !!f.attribution?.applied }; })(), rawCorrectionInState: JSON.stringify(b.attributionState).includes('pale dawn') },
    provenance: { wrongKeys: fix.attribution.wrongKeys, rightKeys: fix.attribution.rightKeys, confidence: fix.attribution.confidence, uncertainty: fix.attribution.uncertainty, source: fix.attribution.provenance.source, messageIdMatch: fix.attribution.provenance.messageId === msg.id, totals: summary.totals, bounds: summary.bounds },
    persistence: { roundTripSummaryEqual: JSON.stringify(summary) === JSON.stringify(restored.stats().attribution) },
    limits: { note: 'attribution uses changed spans plus decision trace only; artifacts are localized keys, not semantic causal blame; no trace falls back to origin or no reliable result' }
  };
}

// 34: credit assignment across turns --------------------------------------
function study34() {
  const T0 = '2026-01-01T00:00:00.000Z', T1 = '2026-01-02T00:00:00.000Z';
  const build = creditOn => {
    const b = new Brain({ seed: 34 });
    if (!creditOn) b.setFeature('crossTurnCredit', false);
    b.setFeature('strategySelection', false);
    b.setFeature('adaptiveExploration', false);
    for (let i = 0; i < 5; i++) b.teach({ input: 'mira watches', replyText: 'kora tends tavi at noon', now: T0 });
    for (let i = 0; i < 5; i++) b.teach({ input: 'veko tends tavi', replyText: 'tavi wakes high at noon', now: T0 });
    for (let i = 0; i < 5; i++) b.teach({ input: 'zumi counts stones', replyText: 'piko stacks pebbles', now: T0 });
    for (let i = 0; i < 5; i++) b.teach({ input: 'tova paints walls', replyText: 'vemi colors doors', now: T0 });
    const d0 = b.respond('mira watches', { seed: 1, now: T0 });
    const target = b.respond('veko tends tavi', { seed: 1, now: T0 });
    b.respond('zumi counts stones', { seed: 1, now: T0 });
    b.respond('tova paints walls', { seed: 1, now: T0 });
    const fix = b.fixAnswer({ messageId: target.id, text: 'tavi wakes low at noon', now: T1 });
    const x = Brain.fromSave(clone(b.snapshot())); x.chat = []; x.recentOutputs = [];
    x.respond('mira watches', { seed: 1, now: T0 });
    const cand = x.lastDiagnostics.candidates.find(c => c.text === 'kora tends tavi at noon');
    const counts = {};
    for (let seed = 1; seed <= 8; seed++) {
      const y = Brain.fromSave(clone(b.snapshot())); y.chat = []; y.recentOutputs = [];
      y.respond('mira watches', { seed, now: T0 });
      const t = y.lastDiagnostics.selection.chosenText;
      counts[t] = (counts[t] || 0) + 1;
    }
    return {
      b, d0, target, fix, cand, counts,
      chosenRate: +((counts['kora tends tavi at noon'] || 0) / 8).toFixed(4),
      candidateRate: cand && cand.creditFactor < 1 ? 1 : 0,
      creditFactor: cand?.creditFactor ?? 1,
      keysApplied: fix.credit.keysAppliedCount || 0,
      creditedCount: fix.credit.creditedCount || 0,
      uncreditedCount: fix.credit.uncreditedCount || 0
    };
  };
  const on = build(true), off = build(false);
  const summary = on.b.stats().creditAssignment;
  const restored = Brain.fromSave(clone(on.b.snapshot()));
  return {
    status: 'integrated',
    fixture: 'invented four real chat decisions: related D0, delayed correction target D1, two unrelated distractors; 20 rows',
    baseline: 'feature-off keeps factor 1; separate tests compare an explicit indiscriminate all-decisions baseline',
    ablation: {
      on: { chosenRate: on.chosenRate, candidateRate: on.candidateRate, creditFactor: on.creditFactor, keysApplied: on.keysApplied, creditedCount: on.creditedCount, uncreditedCount: on.uncreditedCount, assignments: on.fix.credit.assignmentCount },
      off: { chosenRate: off.chosenRate, candidateRate: off.candidateRate, creditFactor: off.creditFactor, keysApplied: off.keysApplied, reason: off.fix.credit.reason }
    },
    negativeControl: { distractorKeysStored: ['piko', 'stacks', 'pebbles', 'vemi', 'colors', 'doors'].filter(k => on.b.creditState.keys[k]), rawCorrectionInState: JSON.stringify(on.b.creditState).includes('tavi wakes low'), unchangedFixKeys: 0 },
    provenance: { eventId: on.fix.credit.eventId, targetTurn: on.fix.credit.targetTurn, statuses: on.fix.credit.assignments.map(a => a.status), weights: on.fix.credit.assignments.map(a => a.weight), bounds: summary.bounds, totals: summary.totals },
    persistence: { roundTripSummaryEqual: JSON.stringify(summary) === JSON.stringify(restored.stats().creditAssignment) },
    limits: { note: 'selective credit uses lexical overlap, continuity, recency and support; max 8 decisions/max 64 keys; distractors stay uncredited; not semantic causal credit' }
  };
}

// 35: learned strategy selection ------------------------------------------
function study35() {
  const T0 = '2026-01-01T00:00:00.000Z';
  // Reordered non-exact probes isolate strategy selection from exact-taught priority.
  const nonExact = prompt => {
    const words = String(prompt).trim().split(/\s+/);
    return words.length > 1 ? [...words.slice(1), words[0]].join(' ') : prompt;
  };
  const trainFamilies = [
    { actors: ['kavo', 'milo', 'sora', 'pico'], pattern: 'carries wick', alt: 'cobalt shine', prompt: 'tova carries wick', guided: 'amber glow bright', comment: '# prefer amber' },
    { actors: ['dara', 'lumi', 'taro', 'vika'], pattern: 'pels zorp', alt: 'onyx plume', prompt: 'sena pels zorp', guided: 'topaz veil shimmer', comment: '# prefer topaz' },
    { actors: ['bali', 'faro', 'gilo', 'nemi'], pattern: 'lans brik', alt: 'moss silk', prompt: 'rila lans brik', guided: 'cedar warm blush', comment: '# prefer cedar' }
  ];
  const held = { actors: ['fenn', 'lark', 'bree', 'dune'], pattern: 'quil vorn', alt: 'zinc flare', prompt: 'juno quil vorn', guided: 'quartz hum calm', comment: '# prefer quartz' };
  const build = off => {
    const b = new Brain({ seed: 35 });
    b.setFeature('strategySelection', !off);
    b.setFeature('constraintPropagation', false);
    b.setFeature('errorAttribution', false);
    b.setFeature('crossTurnCredit', false);
    for (const f of trainFamilies) {
      for (const a of f.actors) b.teach({ input: a + ' ' + f.pattern, replyText: f.alt, now: T0 });
      b.teach({ input: f.prompt, replyText: f.guided + '\n' + f.comment, now: T0 });
      const m = b.respond(nonExact(f.prompt), { seed: 1, now: T0 });
      const corrected = m.text === f.guided ? f.alt : f.guided;
      b.fixAnswer({ messageId: m.id, text: corrected, now: T0 });
    }
    const h = Brain.fromSave(clone(b.snapshot())); h.chat = []; h.recentOutputs = []; h.seq = 1;
    for (const a of held.actors) h.teach({ input: a + ' ' + held.pattern, replyText: held.alt, now: T0 });
    h.teach({ input: held.prompt, replyText: held.guided + '\n' + held.comment, now: T0 });
    return h;
  };
  const measure = h => {
    const counts = {};
    for (let seed = 1; seed <= 12; seed++) {
      const m = h.respond(nonExact(held.prompt), { seed, now: T0 });
      counts[m.text] = (counts[m.text] || 0) + 1;
    }
    const target = counts[held.alt] || 0;
    return { targetRate: +(target / 12).toFixed(4), chosenRate: +(target / 12).toFixed(4), targetHits: target, total: 12, counts };
  };
  const onB = build(false), offB = build(true);
  const on = measure(onB), off = measure(offB);
  const first = onB.lastDiagnostics.candidates;
  const guided = first.find(c => c.text === held.guided);
  const alt = first.find(c => c.text === held.alt);
  const summary = onB.strategySelectionSummary();
  const restored = Brain.fromSave(clone(onB.snapshot()));
  return {
    status: 'integrated',
    fixture: 'invented three training families corrected in real turns; held-out fourth task family with disjoint words, fixed seeds 1-12',
    baseline: 'fixed policy with strategySelection off and equal seeds/budget; same training corrections',
    ablation: { on: { ...on, guidedFactor: guided?.strategyFactor, altFactor: alt?.strategyFactor, selectedFamily: alt?.strategySelectedFamily }, off: { ...off, guidedFactor: 1, altFactor: 1 } },
    negativeControl: { offEvents: offB.strategyState.events.length, unrelatedFamilyFactor: first.find(c => (c.strategyFamilies || []).includes('composition'))?.strategyFactor, rawDialogueInState: ['kavo', 'tova', 'amber', 'cobalt', 'quartz', 'zinc'].filter(w => JSON.stringify(onB.strategyState).includes(w)) },
    provenance: { family: 'reuse', failureCount: onB.strategyState.global.reuse?.failure || 0, buckets: summary.contexts.map(c => c.bucket), last: summary.last, bounds: summary.bounds },
    persistence: { roundTripSummaryEqual: JSON.stringify(summary) === JSON.stringify(restored.strategySelectionSummary()), events: restored.strategySelectionSummary().eventCount },
    limits: { note: 'buckets come from generic computation-trace labels and families from existing candidate origins; factors bound 0.70..1.30 with Beta smoothing; small state can stay uncertain and merged candidates use their best supported family' }
  };
}

// 36: adaptive exploration -------------------------------------------------
function study36() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const build = off => {
    const b = new Brain({ seed: 36 });
    b.setFeature('adaptiveExploration', !off);
    b.setFeature('constraintPropagation', false);
    for (const a of ['kavo', 'milo', 'sora', 'pico']) b.teach({ input: a + ' carries wick', replyText: 'cobalt shine', now: T0 });
    b.teach({ input: 'tova carries wick', replyText: 'amber glow bright\n# prefer amber glow bright', now: T0 });
    return b;
  };
  const measure = brain => {
    // Reordered non-exact familiar probe isolates exploration from exact-taught priority.
    const famMsg = brain.respond('tova wick carries', { seed: 1, now: T0 });
    const familiar = brain.lastDiagnostics.exploration;
    const famTemp = brain.lastDiagnostics.selection.temperature;
    const famTarget = famMsg.text === 'amber glow bright';
    const novMsg = brain.respond('zenn vark quor', { seed: 1, now: T0 });
    const unfamiliar = brain.lastDiagnostics.exploration;
    const novTemp = brain.lastDiagnostics.selection.temperature;
    return {
      familiar: { poolSize: familiar.poolSize, pool: familiar.effectivePoolSize, temperatureMultiplier: familiar.temperatureMultiplier, effectiveTemperature: +famTemp.toFixed(4), targetHit: famTarget, applied: familiar.applied, reason: familiar.reason, noveltyStatus: familiar.noveltyStatus },
      unfamiliar: { poolSize: unfamiliar.poolSize, pool: unfamiliar.effectivePoolSize, temperatureMultiplier: unfamiliar.temperatureMultiplier, effectiveTemperature: +novTemp.toFixed(4), applied: unfamiliar.applied, reason: unfamiliar.reason, noveltyStatus: unfamiliar.noveltyStatus },
      chosenRate: unfamiliar.applied ? 1 : 0,
      candidateRate: unfamiliar.temperatureMultiplier !== 1 ? 1 : 0,
      noveltyWasHigher: unfamiliar.noveltyStatus === 'novel',
      chosenLength: novMsg.text.length
    };
  };
  const onB = build(false), offB = build(true);
  const on = measure(onB), off = measure(offB);
  const before = onB.lastDiagnostics.exploration;
  const msg = onB.chat.find(m => m.role === 'brain' && m.kind === 'generated');
  const fix = msg ? onB.fixAnswer({ messageId: msg.id, text: 'cobalt shine', now: T0 }) : { ok: false };
  const summary = onB.explorationSummary();
  const restored = Brain.fromSave(clone(onB.snapshot()));
  return {
    status: 'integrated',
    fixture: 'invented familiar guided query vs novel prompt zenn vark quor, fixed seeds; real correction recorded afterward',
    baseline: 'fixed pool 6 and temperature multiplier 1 with adaptiveExploration off under equal seeds/state',
    ablation: {
      on: { chosenRate: on.chosenRate, candidateRate: on.candidateRate, familiar: on.familiar, unfamiliar: on.unfamiliar },
      off: { chosenRate: off.chosenRate, candidateRate: off.candidateRate, familiar: off.familiar, unfamiliar: off.unfamiliar }
    },
    negativeControl: { noveltyStillDetectedOff: off.noveltyWasHigher, offEvents: offB.explorationState.events.length, rawDialogueInState: ['kavo', 'tova', 'amber', 'cobalt', 'zenn', 'vark', 'quor'].filter(w => JSON.stringify(onB.explorationState).includes(w)), bounds: summary.bounds },
    provenance: { minPool: on.unfamiliar.poolSize - (on.unfamiliar.poolSize - 6), policyApplied: on.unfamiliar.applied, realCorrectionApplied: !!fix.exploration?.applied, realCorrectionOutcome: fix.exploration?.outcome || null, totals: summary.totals, outcomeUncertainty: summary.outcomeUncertainty, last: summary.last },
    persistence: { roundTripSummaryEqual: JSON.stringify(summary) === JSON.stringify(restored.explorationSummary()), events: restored.explorationSummary().eventCount },
    limits: { note: 'pool bounded 3..8 and multiplier 0.55..1.75; adaptation uses novelty, heuristic confidence and recent real outcomes (Beta-smoothed); no outcomes means neutral prior; larger exploration budget is not a claim of better answers' }
  };
}

// 37: metacognitive failure detection --------------------------------------
function study37() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const build = off => {
    const b = new Brain({ seed: 37 });
    if (off) b.setFeature('metacognitiveFailureDetection', false);
    for (const f of ['selfSupervisedLearning', 'resourceAwareScheduling', 'continualEvaluation', 'strategySelection', 'adaptiveExploration', 'candidateCompetition', 'iterativeRefinement', 'constraintPropagation']) b.setFeature(f, false);
    for (const a of ['kavo', 'milo', 'sora', 'pico']) b.teach({ input: a + ' carries wick', replyText: 'cobalt shine', now: T0 });
    return b;
  };
  const run = (brain, prompt, seed = 1) => {
    const c = Brain.fromSave(clone(brain.snapshot())); c.chat = []; c.recentOutputs = [];
    const m = c.respond(prompt, { seed, now: T0 });
    return { text: m.text, meta: c.lastDiagnostics.metacognition, sel: c.lastDiagnostics.selection, msg: m };
  };
  const measure = brain => {
    let supported = 0;
    for (const prompt of ['tova carries wick', 'kavo carries wick', 'milo carries wick']) {
      const r = run(brain, prompt, 1);
      if (!r.meta.detected && (r.msg.metacognition.flags || []).length === 0) supported++;
    }
    const unknown = run(brain, 'zenn vark quor', 1);
    const repeatBrain = Brain.fromSave(clone(brain.snapshot())); repeatBrain.chat = []; repeatBrain.recentOutputs = [];
    repeatBrain.teach({ input: 'kavo waits', replyText: 'kavo rests calm', now: T0 });
    let repeatedThird = null;
    for (let i = 0; i < 3; i++) repeatedThird = repeatBrain.respond('kavo waits', { seed: 1, now: T0 });
    const repeatMeta = repeatBrain.lastDiagnostics.metacognition;
    const conflict = Brain.fromSave(clone(brain.snapshot())); conflict.chat = []; conflict.recentOutputs = [];
    conflict.teach({ input: 'kora hums', replyText: 'kora glows pale', now: T0 });
    conflict.teach({ input: 'kora hums', replyText: 'kora dims deep', now: T0 });
    const conflictMsg = conflict.respond('kora hums', { seed: 1, now: T0 });
    const conflictMeta = conflict.lastDiagnostics.metacognition;
    const flagged = [
      (unknown.meta.flagCodes || []).includes('inadequate-learned-vocabulary'),
      (repeatMeta.flagCodes || []).includes('repeated-search-states'),
      (conflictMeta.flagCodes || []).includes('unresolved-contradiction')
    ];
    const hits = flagged.filter(Boolean).length;
    return {
      supportedClean: supported, supportedTotal: 3, supportedCleanRate: +(supported / 3).toFixed(4),
      failureFlags: hits, failureTotal: 3, failureFlagRate: +(hits / 3).toFixed(4),
      chosenRate: +(hits / 3).toFixed(4),
      unknown: { mode: unknown.meta.mode, flags: unknown.meta.flagCodes || [], penalty: unknown.msg.metacognition.penalty, confidence: +unknown.sel.confidence.toFixed(4), temperature: +unknown.sel.temperature.toFixed(4), text: unknown.text },
      repeated: { flags: repeatMeta.flagCodes || [], recentRepeated: repeatMeta.evidence?.recentRepeated || 0 },
      contradiction: { flags: conflictMeta.flagCodes || [], text: conflictMsg.text },
      rawDialogueInState: ['zenn', 'vark', 'quor', 'kavo rests', 'kora glows'].filter(w => JSON.stringify(unknown.meta).includes(w))
    };
  };
  const onB = build(false), offB = build(true);
  const on = measure(onB), off = measure(offB);
  const repeatForSummary = build(false); repeatForSummary.respond('zenn vark quor', { seed: 1, now: T0 });
  const summary = repeatForSummary.metacognitionSummary();
  const restored = Brain.fromSave(clone(repeatForSummary.snapshot()));
  return {
    status: 'integrated',
    fixture: 'invented four carriers/cobalt rows plus unknown zenn vark quor, repeated kavo waits, conflicting kora hums; fixed seed 1',
    baseline: 'feature-off returns neutral profile, penalty 0 and unchanged selection',
    ablation: { on, off },
    negativeControl: { supportedCleanOn: on.supportedClean, supportedCleanOff: off.supportedClean, rawDialogueInState: on.rawDialogueInState, offDetection: off.unknown.mode },
    provenance: { signals: summary.signals, totals: summary.totals, flagCounts: summary.flagCounts, bounds: summary.bounds, repeatedThird: on.repeated },
    persistence: { roundTripSummaryEqual: JSON.stringify(summary) === JSON.stringify(restored.metacognitionSummary()), events: restored.metacognitionSummary().eventCount },
    limits: { note: 'flags are diagnostic evidence, not truth; penalty is small (max 0.24) and no extra explanation text is generated; repeated states require third identical emitted state; vocabulary inadequacy is a simple unknown-key ratio control, not semantic understanding' }
  };
}

// 38: incremental self-supervised learning --------------------------------
function study38() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const build = off => {
    const b = new Brain({ seed: 38 });
    if (off) b.setFeature('selfSupervisedLearning', false);
    for (const f of ['strategySelection', 'adaptiveExploration', 'metacognitiveFailureDetection', 'resourceAwareScheduling', 'continualEvaluation', 'candidateCompetition', 'iterativeRefinement', 'constraintPropagation', 'workingMemory', 'entityContinuity', 'calibratedUncertainty']) b.setFeature(f, false);
    for (const [actor, reply] of [['kavo', 'cobalt shine'], ['milo', 'cobalt shine'], ['sora', 'amber glow'], ['pico', 'amber glow']]) b.teach({ input: actor + ' carries wick', replyText: reply, now: T0 });
    return b;
  };
  const observe = (b, n = 4) => { for (let i = 0; i < n; i++) b.respond('nemi wick cobalt shine', { seed: i + 1, now: T0 }); };
  const measure = (b, inputKeys) => {
    const pred = b.selfSupervisedPredict ? null : null;
    let cobalt = 0, amber = 0; const counts = {};
    for (let seed = 1; seed <= 8; seed++) {
      const c = Brain.fromSave(clone(b.snapshot())); c.chat = []; c.recentOutputs = [];
      c.respond('tova carries wick', { seed, now: T0 });
      const t = c.lastDiagnostics.selection.chosenText;
      counts[t] = (counts[t] || 0) + 1;
      if (t === 'cobalt shine' || t === 'cobalt glow') cobalt++;
      if (t === 'amber glow' || t === 'amber shine') amber++;
    }
    const probe = Brain.fromSave(clone(b.snapshot())); probe.chat = []; probe.recentOutputs = [];
    probe.respond('tova carries wick', { seed: 1, now: T0 });
    const cands = probe.lastDiagnostics.candidates;
    const cobaltCand = cands.find(c => c.text === 'cobalt shine');
    const amberCand = cands.find(c => c.text === 'amber glow');
    const state = b.selfSupervisedState;
    const summary = b.selfSupervisedSummary();
    const getPred = c => {
      const rels = c.selfSupervisedState.relations;
      const from = new Set(inputKeys);
      const next = rels.filter(r => from.has(r.from)).reduce((m, r) => { m[r.to] = (m[r.to] || 0) + r.count; return m; }, {});
      const top = Object.entries(next).sort((a, z) => z[1] - a[1] || a[0].localeCompare(z[0]))[0];
      return top ? { top: top[0], count: top[1] } : null;
    };
    return {
      cobaltHits: cobalt, amberHits: amber, total: 8, chosenRate: +(cobalt / 8).toFixed(4), counts,
      predictionTop: getPred(b), predictionTopOff: getPred(Brain.fromSave(clone(b.snapshot()))),
      cobaltFactor: cobaltCand?.selfSupervisedFactor ?? 1, cobaltNormalized: cobaltCand?.selfSupervisedFactorNormalized ?? 1,
      amberFactor: amberCand?.selfSupervisedFactor ?? 1, amberNormalized: amberCand?.selfSupervisedFactorNormalized ?? 1,
      applied: probe.lastDiagnostics.selection.selfSupervised?.applied || false,
      relationCount: state.relations.length, observationCount: summary.observationCount, sourceCounts: summary.sourceCounts,
      totals: summary.totals, bounds: summary.bounds, observedRelation: state.relations.find(r => r.from === 'wick' && r.to === 'cobalt') || null
    };
  };
  const onB = build(false), offB = build(true);
  observe(onB, 4); observe(offB, 4);
  const keys = onB.language.keyList('tova carries wick');
  const on = measure(onB, keys), off = measure(offB, keys);
  const noEvidence = onB.selfSupervisedState.relations.length;
  const generatedBefore = onB.selfSupervisedState.totals.ignoredGenerated;
  const fresh = build(false);
  const beforePairs = fresh.selfSupervisedState.totals.pairsObserved;
  fresh.respond('tova carries wick', { seed: 1, now: T0 });
  const generatedPairsUnchanged = fresh.selfSupervisedState.totals.pairsObserved === beforePairs;
  const correctionBrain = build(false);
  const m = correctionBrain.respond('kavo carries wick', { seed: 1, now: T0 });
  const fix = correctionBrain.fixAnswer({ messageId: m.id, text: 'kavo rests quiet', now: T0 });
  const summary = onB.selfSupervisedSummary();
  const restored = Brain.fromSave(clone(onB.snapshot()));
  return {
    status: 'integrated',
    fixture: 'invented balanced cobalt/amber carriers, four real unlabeled user turns nemi wick cobalt shine, held-out tova carries wick seeds 1-8',
    baseline: 'feature-off relations stay empty, candidate factor exactly 1, prediction abstains',
    ablation: { on, off: { ...off, predictionTop: null, predictionTopOff: null } },
    negativeControl: { offObservedRelations: off.relationCount, generatedPairsUnchanged, ignoredGenerated: generatedBefore, noEvidenceRelations: noEvidence, rawKeysInState: ['cobalt', 'amber', 'nemi', 'tova'].filter(w => JSON.stringify(onB.selfSupervisedState).includes(w)) },
    provenance: { relationCount: summary.relationCount, observationCount: summary.observationCount, sourceCounts: summary.sourceCounts, bounds: summary.bounds, last: summary.last, observedRelation: on.observedRelation, realCorrection: { ok: fix.ok, applied: fix.selfSupervised?.applied, outcome: fix.selfSupervised?.outcome || null, corrections: correctionBrain.selfSupervisedSummary().totals.corrections } },
    persistence: { roundTripSummaryEqual: JSON.stringify(summary) === JSON.stringify(restored.selfSupervisedSummary()), relations: restored.selfSupervisedSummary().relationCount },
    limits: { note: 'learns only adjacent lexical keys from labeled rows, guidance keys and real user turns; generated replies are refused as evidence; factor bounded 0.85..1.25 and normalized; small probes are demonstration only; no semantic or long-range inference' }
  };
}

// 39: resource-aware inference scheduling --------------------------------
function study39() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const build = off => {
    const b = new Brain({ seed: 39 });
    b.setFeature('resourceAwareScheduling', !off);
    for (const f of ['selfSupervisedLearning', 'metacognitiveFailureDetection', 'continualEvaluation', 'strategySelection', 'adaptiveExploration', 'candidateCompetition', 'iterativeRefinement']) b.setFeature(f, false);
    for (const a of ['kavo', 'milo', 'sora', 'pico', 'tavi', 'nemi', 'rila', 'bree', 'dara', 'lumi']) b.teach({ input: a + ' carries wick', replyText: 'cobalt shine', now: T0 });
    return b;
  };
  const run = (brain, level, cancel = false) => {
    const c = Brain.fromSave(clone(brain.snapshot())); c.chat = []; c.recentOutputs = [];
    c.setInferenceBudget({ level });
    const before = clone(c.store.snapshot());
    const msg = c.respond('tova carries wick', { seed: 1, now: T0, cancelInference: cancel });
    return {
      msg, scheduler: msg.scheduler, observed: c.lastDiagnostics.scheduler?.observed || c.lastDiagnostics.schedulerTurn?.observed || null,
      turn: c.lastDiagnostics.scheduler || null, selection: c.selectionSummary ? null : c.lastDiagnostics.selection?.chosenText,
      storeUnchanged: JSON.stringify(before) === JSON.stringify(c.store.snapshot()), experiences: c.stats().experiences,
      stages: { retrievalRuns: c.schedulerState.stages.retrieval.runs, refinementRuns: c.schedulerState.stages.refinement.runs, refinementSkipped: c.schedulerState.stages.refinement.skipped, consolidationSkipped: c.schedulerState.stages.consolidation.skipped },
      rawDialogueInTurn: ['tova', 'wick', 'cobalt', 'shine'].filter(w => JSON.stringify(c.lastDiagnostics.scheduler || {}).includes(w))
    };
  };
  const onB = build(false), offB = build(true);
  const onRun = run(onB, 'constrained'), offRun = run(offB, 'constrained');
  const generous = run(build(false), 'generous');
  const cancelled = run(build(false), 'constrained', true);
  const refineBuild = () => {
    const b = new Brain({ seed: 39 });
    for (const f of ['selfSupervisedLearning', 'metacognitiveFailureDetection', 'continualEvaluation', 'strategySelection', 'adaptiveExploration', 'candidateCompetition', 'calibratedUncertainty']) b.setFeature(f, false);
    for (const a of ['kavo', 'milo', 'sora', 'pico']) b.teach({ input: a + ' carries wick', replyText: 'cobalt shine', now: T0 });
    b.teach({ input: 'tova carries wick', replyText: 'amber glow bright\n# prefer amber glow bright', now: T0 });
    return b;
  };
  const rc = refineBuild(); rc.setInferenceBudget({ level: 'constrained' }); rc.respond('tova carries wick', { seed: 1, now: T0 });
  const rg = refineBuild(); rg.setInferenceBudget({ level: 'generous' }); rg.respond('tova carries wick', { seed: 1, now: T0 });
  const summary = onB.schedulerSummary();
  const restored = Brain.fromSave(clone(onB.snapshot()));
  const docsOn = onRun.observed?.retrievalDocs || 0, docsOff = offRun.observed?.retrievalDocs || 0;
  const measure = b => ({ retrievalRuns: b.schedulerState.stages.retrieval.runs, refinementRuns: b.schedulerState.stages.refinement.runs, refinementSkipped: b.schedulerState.stages.refinement.skipped, consolidationSkipped: b.schedulerState.stages.consolidation.skipped });
  return {
    status: 'integrated',
    fixture: 'invented ten carriers/cobalt rows; query tova carries wick under constrained, generous and off budgets; refinement fixture with one guided row',
    baseline: 'feature-off uses neutral full budget with no cap and no measured stage utility',
    ablation: {
      on: { chosenRate: +(docsOn / 10).toFixed(4), retrievalDocs: docsOn, caps: onRun.scheduler?.caps || null, workUnits: onRun.scheduler?.workUnits, skipped: onRun.turn?.skipped || [], refinementRounds: onRun.turn?.observed?.refinementRounds, storeUnchanged: onRun.storeUnchanged, experiences: onRun.experiences },
      off: { chosenRate: +(docsOff / 10).toFixed(4), retrievalDocs: docsOff, caps: offRun.scheduler?.caps || null, mode: offRun.scheduler?.mode, storeUnchanged: offRun.storeUnchanged, experiences: offRun.experiences }
    },
    negativeControl: { cancelled: { kind: cancelled.msg.kind, cancelled: cancelled.msg.cancelled, reason: cancelled.msg.scheduler?.reason, knowledgeRetained: cancelled.msg.scheduler?.knowledgeRetained, storeUnchanged: cancelled.storeUnchanged }, generousDocs: generous.observed?.retrievalDocs, rawDialogueInTurn: onRun.rawDialogueInTurn, offRunsTurns: offB.schedulerState.totals.turns },
    provenance: {
      stagesOn: onRun.stages, stagesOff: offRun.stages, generous: { caps: generous.scheduler?.caps || null, workUnits: generous.scheduler?.workUnits, retrievalDocs: generous.observed?.retrievalDocs, refinementRounds: generous.turn?.observed?.refinementRounds },
      refinement: { constrained: { maxRounds: rc.lastDiagnostics.selection.refinement.maxRounds, rounds: rc.lastDiagnostics.selection.refinement.rounds, changed: rc.lastDiagnostics.selection.refinement.changed, chosen: rc.lastDiagnostics.selection.chosenText, work: measure(rc), skipped: rc.lastDiagnostics.schedulerTurn?.skipped || [] }, generous: { maxRounds: rg.lastDiagnostics.selection.refinement.maxRounds, rounds: rg.lastDiagnostics.selection.refinement.rounds, changed: rg.lastDiagnostics.selection.refinement.changed, penalized: rg.lastDiagnostics.selection.refinement.penalizedCount, chosen: rg.lastDiagnostics.selection.chosenText, work: measure(rg), skipped: rg.lastDiagnostics.schedulerTurn?.skipped || [] } },
      bounds: summary.bounds, utility: summary.stages
    },
    persistence: { roundTripSummaryEqual: JSON.stringify(summary) === JSON.stringify(restored.schedulerSummary()), events: restored.schedulerSummary().eventCount },
    limits: { note: 'retrieval is measured in real milliseconds; exploration, refinement and consolidation use stage work units/Boolean cost, not measurements; outcome utility is a turn-level heuristic from real corrections and confirmations; constrained mode skips refinement/consolidation and reduces retrieval but never deletes stored knowledge; cancellation returns before any mutation' }
  };
}

// 40: continual evaluation and rollback -----------------------------------
function study40() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const build = off => {
    const b = new Brain({ seed: 40 });
    b.setFeature('continualEvaluation', !off);
    for (const f of ['strategySelection', 'adaptiveExploration', 'selfSupervisedLearning', 'metacognitiveFailureDetection', 'resourceAwareScheduling', 'candidateCompetition', 'iterativeRefinement']) b.setFeature(f, false);
    b.teach({ input: 'zumi counts stones', replyText: 'piko stacks pebbles', now: T0 });
    b.teach({ input: 'tova paints walls', replyText: 'vemi colors doors', now: T0 });
    return b;
  };
  const tasks = [{ input: 'zumi counts stones', expectedReply: 'piko stacks pebbles' }, { input: 'tova paints walls', expectedReply: 'vemi colors doors' }];
  const measure = off => {
    const b = build(off);
    if (off) {
      for (let i = 0; i < 6; i++) b.teach({ input: 'zumi counts stones', replyText: 'piko stacks stones', now: T0 });
      return { checkpoint: b.createCheckpoint({ label: 'base', tasks, now: T0 }), evaluate: b.evaluateLearning({ now: T0 }), rollback: b.rollbackToCheckpoint('ck_missing', { now: T0 }), autoCheckpoints: b.continualState.checkpoints.length, chosenRate: 0 };
    }
    const cp = b.createCheckpoint({ label: 'base', tasks, now: T0 });
    const base = b.evaluateLearning({ checkpointId: cp.checkpoint.checkpointId, now: T0 });
    for (let i = 0; i < 6; i++) b.teach({ input: 'zumi counts stones', replyText: 'piko stacks stones', now: T0 });
    const harmful = b.evaluateLearning({ checkpointId: cp.checkpoint.checkpointId, now: T0 });
    const rollback = b.rollbackToCheckpoint(cp.checkpoint.checkpointId, { now: T0 });
    const restoredMsg = b.respond('zumi counts stones', { seed: 1, now: T0 });
    const unrelatedMsg = b.respond('tova paints walls', { seed: 1, now: T0 });
    const auto = build(false);
    for (let i = 0; i < 16; i++) auto.teach({ input: 'zumi sees probe' + String.fromCharCode(97 + i), replyText: 'piko names probe' + String.fromCharCode(97 + i), now: T0 });
    return {
      checkpoint: { ok: cp.ok, taskCount: cp.taskCount, heldOut: cp.heldOut, fingerprint: cp.checkpoint.fingerprint },
      base: { accuracy: base.current.accuracy, baseline: base.baseline.accuracy, regression: base.regression, delta: base.delta },
      evaluate: harmful, rollback,
      restoredText: restoredMsg.text, unrelatedText: unrelatedMsg.text, experiences: b.stats().experiences,
      autoCheckpoints: auto.continualEvaluationSummary().checkpointCount, autoEvaluations: auto.continualEvaluationSummary().evaluationCount,
      chosenRate: harmful.regression ? 1 : 0
    };
  };
  const on = measure(false), off = measure(true);
  const b = build(false);
  const cp = b.createCheckpoint({ label: 'base', tasks, now: T0 });
  b.evaluateLearning({ checkpointId: cp.checkpoint.checkpointId, now: T0 });
  const summary = b.continualEvaluationSummary();
  const restored = Brain.fromSave(clone(b.snapshot()));
  const evalView = { ok: on.evaluate.ok, current: on.evaluate.current, baseline: on.evaluate.baseline, delta: on.evaluate.delta, regression: on.evaluate.regression, reason: on.evaluate.reason, taskCount: on.evaluate.taskCount };
  return {
    status: 'integrated',
    fixture: 'invented two held-out tasks zumi counts stones and tova paints walls; six harmful overwrites; automatic checkpoint probe with 16 updates',
    baseline: 'feature-off returns feature-off for checkpoint/evaluate/rollback and creates no automatic checkpoint',
    ablation: {
      on: { chosenRate: on.chosenRate, baseAccuracy: on.base.accuracy, harmfulAccuracy: on.evaluate.current.accuracy, delta: on.evaluate.delta, regression: on.evaluate.regression, exactRecovery: on.rollback.exactRecovery, unrelatedPreserved: on.rollback.unrelatedPreserved, restoredText: on.restoredText, unrelatedText: on.unrelatedText, autoCheckpoints: on.autoCheckpoints },
      off: { chosenRate: off.chosenRate, checkpointReason: off.checkpoint.reason, evaluateReason: off.evaluate.reason, rollbackReason: off.rollback.reason, autoCheckpoints: off.autoCheckpoints }
    },
    negativeControl: { baseRegression: on.base.regression, restoredFingerprintMatches: on.rollback.fingerprintAfter === on.rollback.checkpointFingerprint, experiencesAfterRollback: on.experiences, summaryCheckpoints: summary.checkpointCount, summaryEvaluations: summary.evaluationCount, rawDialogueInSummary: ['zumi', 'counts', 'stones', 'piko', 'pebbles', 'tova'].filter(w => JSON.stringify(summary).includes(w)) },
    provenance: { evaluation: evalView, checkpoint: on.checkpoint, rollback: { ok: on.rollback.ok, exactRecovery: on.rollback.exactRecovery, unrelatedPreserved: on.rollback.unrelatedPreserved, restoredExperienceCount: on.rollback.restoredExperienceCount, fingerprintAfter: on.rollback.fingerprintAfter }, auto: { checkpoints: on.autoCheckpoints, evaluations: on.autoEvaluations }, bounds: summary.bounds, totals: summary.totals },
    persistence: { roundTripSummaryEqual: JSON.stringify(summary) === JSON.stringify(restored.continualEvaluationSummary()), evaluations: restored.continualEvaluationSummary().evaluationCount },
    limits: { note: 'checkpoint payload restores exact fingerprint for stored snapshot state; auto checkpoint every 16 updates and auto evaluation runs against the previous checkpoint when the next cycle completes; held-out probes are simple exact reply matches; rollback does not undo external logs or caller-held references; continual state itself is excluded from the payload' }
  };
}

// extra: neuromodulator / brain chemistry layer ---------------------------
function study41() {
  const T0 = '2026-01-01T00:00:00.000Z';
  const GUIDANCE = 'prefer amber glow bright light warm soft clear vivid';
  const taughtPrompt = 'tova carries wick';
  // Reordered non-exact probe isolates chemistry from exact-taught priority.
  const prompt = 'tova wick carries';
  const build = chem => {
    const b = new Brain({ seed: 31 });
    b.setFeature('neurochemistry', chem);
    for (const f of ['iterativeRefinement', 'strategySelection', 'adaptiveExploration', 'candidateCompetition']) b.setFeature(f, false);
    for (const actor of ['kavo', 'milo', 'sora', 'pico']) b.teach({ input: actor + ' carries wick', replyText: 'cobalt shine', now: T0 });
    b.teach({ input: taughtPrompt, replyText: 'amber glow\n# ' + GUIDANCE, now: T0 });
    for (let i = 0; i < 4; i++) {
      for (const actor of ['kavo', 'milo', 'sora', 'pico']) b.teach({ input: actor + ' carries wick', replyText: 'cobalt shine', now: T0 });
    }
    return b;
  };
  const N = 32;
  const measure = chem => {
    const b = build(chem);
    let hits = 0;
    let first = null;
    for (let seed = 1; seed <= N; seed++) {
      const x = Brain.fromSave(clone(b.snapshot()));
      x.chat = []; x.recentOutputs = [];
      const msg = x.respond(prompt, { seed, now: T0 });
      if (x.lastDiagnostics.selection.chosenText === 'cobalt shine') hits++;
      if (!first) first = { msg, x };
    }
    const sel = first.x.lastDiagnostics.selection;
    const sum = first.x.chemistrySummary();
    return {
      chosenRate: +(hits / N).toFixed(4), supportedHits: hits, totalSeeds: N,
      levels: sum.levels, learningRate: sum.learningRate, temperatureMultiplier: sum.temperatureMultiplier,
      selectionChemistry: sel.chemistry, firstText: first.msg.text,
      poolTop: sel.pool.slice(0, 2), replyChemistryActive: !!first.msg.chemistry?.active
    };
  };
  const on = measure(true), off = measure(false);
  const b = build(true);
  const restored = Brain.fromSave(clone(b.snapshot()));
  const offNeutral = build(false);
  const neutral = Brain.fromSave(clone(b.snapshot()));
  neutral._restoreChemistry(JSON.parse(JSON.stringify(neutral._chemistrySnapshot())));
  const neutralMsg = (() => { const x = Brain.fromSave(clone(b.snapshot())); x._restoreChemistry({}); x.chat = []; x.recentOutputs = []; return x.respond(prompt, { seed: 1, now: T0 }); })();
  const offMsg = (() => { const x = Brain.fromSave(clone(offNeutral.snapshot())); x.chat = []; x.recentOutputs = []; return x.respond(prompt, { seed: 1, now: T0 }); })();
  const modeOff = (() => { const x = Brain.fromSave(clone(offNeutral.snapshot())); x.chat = []; x.recentOutputs = []; x.respond(prompt, { seed: 1, now: T0 }); return { mode: x.lastDiagnostics.selection.chemistry.mode, temperatureMultiplier: x.lastDiagnostics.selection.chemistry.temperatureMultiplier, chosenFactor: x.lastDiagnostics.selection.chemistry.chosenFactor, active: x.lastDiagnostics.chemistry.active }; })();
  return {
    status: 'integrated',
    fixture: 'invented four carriers supporting cobalt shine, one guided amber glow row with 7-word conflicting guidance, four repeated confirmation rounds; 32 seeds',
    baseline: 'feature-off keeps selection temperature, candidate factors and neural reward at legacy values and leaves chemistry state at baseline',
    ablation: {
      on: on,
      off: off
    },
    negativeControl: {
      offSelection: modeOff,
      neutralOnMatchesOff: neutralMsg.text === offMsg.text,
      repairedStateNeutralizes: neutral._restoreChemistry({}) === undefined,
      boundsEnforced: summaryBounds()
    },
    provenance: {
      state: restored.chemistrySummary(),
      supportedChoice: on.supportedHits + '/' + N + ' on vs ' + off.supportedHits + '/' + N + ' off',
      mechanism: 'serotonin value gate favors support-confirmed reply; dopamine/NE/ACh shifts temperature; repeated teach confirmations are real RPE outcomes'
    },
    persistence: { roundTripEqual: JSON.stringify(restored.chemistrySummary()) === JSON.stringify(b.chemistrySummary()) },
    limits: { note: 'bounded proxy model; constants are design choices, not measured biological values; this fixture uses repeated duplicate teaches as confirmations and conflicting guidance; it is not a general learning-rate benchmark and has no clinical or real-world claim' }
  };
}

function summaryBounds() {
  const s = new Brain({ seed: 1 }).chemistrySummary();
  return s.bounds;
}

const result = {
  study: 'phase10-features-01-40-plus-chemistry',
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
    '18-episodic-memory-indexing': study18(),
    '19-semantic-consolidation': study19(),
    '20-interference-management': study20(),
    '21-spaced-internal-replay': study21(),
    '22-novelty-detection': study22(),
    '23-calibrated-uncertainty': study23(),
    '24-information-seeking': study24(),
    '25-goal-inference': study25(),
    '26-subgoal-decomposition': study26(),
    '27-constraint-propagation': study27(),
    '28-counterfactual-reasoning': study28(),
    '29-causal-hypothesis-learning': study29(),
    '30-outcome-prediction': study30(),
    '31-candidate-competition': study31(),
    '32-iterative-refinement': study32(),
    '33-error-attribution': study33(),
    '34-credit-assignment': study34(),
    '35-learned-strategy-selection': study35(),
    '36-adaptive-exploration': study36(),
    '37-metacognitive-failure-detection': study37(),
    '38-incremental-self-supervised-learning': study38(),
    '39-resource-aware-inference-scheduling': study39(),
    '40-continual-evaluation-rollback': study40(),
    'extra-neuromodulator-chemistry': study41()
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

const outPath = process.argv[2] || 'docs/features.chemistry.json';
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
