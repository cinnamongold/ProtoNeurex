// Matched-state neural ablation study.
// All modes start from the same snapshot, receive the same teaching exposure
// and use the same seeds. Only the neural intervention differs:
//   on       readout trains during exposure and scores candidates at inference
//   off      network and readout are not used at all
//   frozen   network runs forward during exposure, weights and readout stay fixed
//   shuffled readout trains like 'on', but activity is permuted at inference
// Fixture data lives here; production code contains none of it.

import { Brain } from '../src/brain.js';

const clone = x => JSON.parse(JSON.stringify(x));

export const BASE_EXAMPLES = [
  ['bren miro', 'miro waits at the gate'],
  ['bren tavi', 'tavi waits at the gate'],
  ['bren nela', 'nela waits at the gate'],
  ['vosh lora', 'lora tends the amber lamp'],
  ['vosh niko', 'niko tends the amber lamp'],
  ['glen sora', 'sora carries a blue pail'],
  ['glen pax', 'pax carries a blue pail'],
  ['dune rilo', 'rilo follows the narrow trail'],
  ['dune fenn', 'fenn follows the narrow trail']
];

export const NEW_EXAMPLES = [
  ['bren juno', 'juno opens the bright door'],
  ['bren kelo', 'kelo opens the bright door'],
  ['bren fira', 'fira opens the bright door']
];

export const HELDOUT = [
  ['bren vemi', 'vemi opens the bright door', 'vemi waits at the gate'],
  ['bren talu', 'talu opens the bright door', 'talu waits at the gate'],
  ['bren nora', 'nora opens the bright door', 'nora waits at the gate'],
  ['bren siba', 'siba opens the bright door', 'siba waits at the gate'],
  ['bren wren', 'wren opens the bright door', 'wren waits at the gate'],
  ['bren gilo', 'gilo opens the bright door', 'gilo waits at the gate']
];

export const MODES = ['on', 'off', 'frozen', 'shuffled'];

export function runNeuralAblation({ seeds = 20, baseSeed = 2026 } = {}) {
  const base = new Brain({ seed: baseSeed });
  for (const [input, replyText] of BASE_EXAMPLES) base.teach({ input, replyText });
  const baseSnap = base.snapshot();

  const modes = {};
  for (const mode of MODES) {
    const brain = Brain.fromSave(clone(baseSnap));
    brain.setNeuralMode(mode);
    brain.chat = [];
    brain.recentOutputs = [];
    const teachReports = NEW_EXAMPLES.map(([input, replyText]) => brain.teach({ input, replyText }).neural);
    let perTurn = 0, hits = 0, mrrSum = 0, rankSum = 0;
    let expectedAlign = 0, competingAlign = 0, expectedFinal = 0, competingFinal = 0, alignPairs = 0;
    let candidatePresence = 0, expectedWinScore = 0, turns = 0, statusTurns = 0;
    const perInput = [];
    for (const [input, expected, competing] of HELDOUT) {
      const row = { input, expected, chosenHit: 0, mrr: 0, expectedAlignment: 0, competingAlignment: 0, n: 0 };
      for (let seed = 1; seed <= seeds; seed++) {
        const b = Brain.fromSave(clone(brain.snapshot()));
        b.setNeuralMode(mode);
        b.chat = [];
        b.recentOutputs = [];
        // Spread seeds across the PRNG space: sequential seeds can share the
        // same first draw and would correlate selection across turns.
        const turnSeed = ((Math.imul(seed, 2654435761) ^ 0x9e3779b9) >>> 0) || 1;
        const msg = b.respond(input, { seed: turnSeed });
        const diag = b.lastDiagnostics || {};
        const cands = diag.candidates || [];
        turns++;
        if (msg.kind === 'status') { statusTurns++; continue; }
        const idx = cands.findIndex(c => c.text === expected);
        const cidx = cands.findIndex(c => c.text === competing);
        if (idx >= 0) { candidatePresence++; rankSum += idx + 1; mrrSum += 1 / (idx + 1); row.mrr += 1 / (idx + 1); }
        const chosenText = diag.selection?.chosenText || msg.text;
        if (chosenText === expected) { hits++; row.chosenHit++; }
        if (idx >= 0 && cidx >= 0) {
          alignPairs++;
          expectedAlign += cands[idx].neural;
          competingAlign += cands[cidx].neural;
          expectedFinal += cands[idx].final;
          competingFinal += cands[cidx].final;
          row.expectedAlignment += cands[idx].neural;
          row.competingAlignment += cands[cidx].neural;
          if (cands[idx].final > cands[cidx].final) expectedWinScore++;
        }
        row.n++;
      }
      row.chosenHit = row.n ? +(row.chosenHit / row.n).toFixed(4) : 0;
      row.mrr = row.n ? +(row.mrr / row.n).toFixed(4) : 0;
      row.expectedAlignment = row.n ? +(row.expectedAlignment / row.n).toFixed(4) : 0;
      row.competingAlignment = row.n ? +(row.competingAlignment / row.n).toFixed(4) : 0;
      perInput.push(row);
      perTurn = row.n;
    }
    // Readout weights learned for the new reply words, to show the learning
    // effect directly (frozen and off do not update them).
    const tok = brain.tokenizer.byText.get('opens');
    const readoutRow = tok ? brain.neural.readout.get(tok.id) : null;
    const readoutNorm = readoutRow ? Array.from(readoutRow).reduce((n, x) => n + Math.abs(x), 0) : 0;
    const weightsChangedAfterNewExposure = JSON.stringify(brain.neural.snapshot().weights) !== JSON.stringify(baseSnap.neural.weights);
    modes[mode] = {
      turns, statusTurns,
      expectedCandidateRate: +(candidatePresence / Math.max(1, turns)).toFixed(4),
      chosenHitRate: +(hits / Math.max(1, turns)).toFixed(4),
      mrr: +(mrrSum / Math.max(1, turns)).toFixed(4),
      meanRank: +(rankSum / Math.max(1, candidatePresence || 1)).toFixed(4),
      expectedBeatsCompetingRate: +(expectedWinScore / Math.max(1, alignPairs)).toFixed(4),
      meanExpectedAlignment: +(expectedAlign / Math.max(1, alignPairs)).toFixed(4),
      meanCompetingAlignment: +(competingAlign / Math.max(1, alignPairs)).toFixed(4),
      meanExpectedFinal: +(expectedFinal / Math.max(1, alignPairs)).toFixed(4),
      meanCompetingFinal: +(competingFinal / Math.max(1, alignPairs)).toFixed(4),
      readoutAbsSumForNewWord: +readoutNorm.toFixed(4),
      synapseWeightsChanged: weightsChangedAfterNewExposure,
      teachReports: teachReports.map(r => ({ mode: r.mode, trained: r.trained, skipped: !!r.skipped, association: r.association || null })),
      perInput
    };
  }
  return { baseSeed, seeds, heldOutCount: HELDOUT.length, turnsPerMode: HELDOUT.length * seeds, modes };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = runNeuralAblation();
  const summary = {};
  for (const m of MODES) {
    const { perInput, teachReports, ...rest } = result.modes[m];
    summary[m] = rest;
  }
  console.log(JSON.stringify(summary, null, 2));
}
