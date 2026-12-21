// Pure UI helpers, importable from Node tests.
import { lineageReadout, hasEngineLineage } from './lineage.js';
import { parseGuidance } from './guidance.js';

// Hard byte cap for every diagnostic block the app shows or saves.
export const DIAGNOSTICS_BYTE_CAP = 6144;
const utf8Encoder = new TextEncoder();
const byteLength = text => utf8Encoder.encode(String(text)).length;

// Keep a text block under the cap and show a short marker with the real size.
export function capDiagnosticText(text, cap = DIAGNOSTICS_BYTE_CAP) {
  const raw = String(text ?? '');
  const total = byteLength(raw);
  if (total <= cap) return raw;
  const chars = Array.from(raw);
  const marker = shown => '\n[truncated: shown ' + shown + ' of ' + total + ' bytes, cap ' + cap + ']';
  let lo = 0, hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const prefix = chars.slice(0, mid).join('');
    const shown = byteLength(prefix);
    if (shown + byteLength(marker(shown)) <= cap) lo = mid; else hi = mid - 1;
  }
  const prefix = chars.slice(0, lo).join('');
  const shown = byteLength(prefix);
  return prefix + marker(shown);
}

// Serialize a diagnostics report as valid JSON under the cap. When the full
// report is too large, keep the longest prefix that fits and label it visibly.
export function serializeDiagnosticsReport(report, cap = DIAGNOSTICS_BYTE_CAP) {
  const full = JSON.stringify(report, null, 1);
  const originalBytes = byteLength(full);
  if (originalBytes <= cap) return full;
  const chars = Array.from(full);
  const build = excerpt => {
    const shown = byteLength(excerpt);
    return JSON.stringify({
      format: report?.format || 'PNZNextDiagnostics',
      schema: report?.schema ?? 1,
      created: report?.created || '',
      truncated: { marker: '[truncated: shown ' + shown + ' of ' + originalBytes + ' bytes, cap ' + cap + ']', shownBytes: shown, originalBytes, capBytes: cap },
      excerpt
    }, null, 1);
  };
  let lo = 0, hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (byteLength(build(chars.slice(0, mid).join(''))) <= cap) lo = mid; else hi = mid - 1;
  }
  const json = build(chars.slice(0, lo).join(''));
  return byteLength(json) <= cap ? json : JSON.stringify({ format: report?.format || 'PNZNextDiagnostics', schema: report?.schema ?? 1, truncated: { marker: '[truncated: report exceeds ' + cap + ' bytes]', originalBytes, capBytes: cap } });
}

// Set both the visible state and the accessibility state of the + menu.
export function setLearningMenuOpen(menu, button, open) {
  const next = !!open;
  if (menu) menu.hidden = !next;
  if (button && typeof button.setAttribute === 'function') button.setAttribute('aria-expanded', String(next));
  return next;
}

// Validate the chat input before a turn. Empty input needs a visible reply.
export function composerSubmission(raw) {
  const text = String(raw ?? '').trim();
  return text ? { text, error: '' } : { text: '', error: 'Type a message first.' };
}

// Return the message the owner should see after a load attempt.
export function loadNotice(loaded) {
  if (!loaded) return '';
  if (!loaded.ok) return loaded.reason === 'corrupt' ? 'Saved brain was unreadable; starting fresh.' : '';
  if (loaded.fromBackup) return loaded.warning || 'Previous save restored.';
  if (loaded.migrated) return 'Save migrated: ' + (loaded.steps || []).join(', ');
  return '';
}

// Parse the Response seeds editor. Blocks are separated by blank lines.
// Each line is "message → reply" (or "=>"). Reply lines starting with '#'
// are guidance and attach to the preceding exchange's reply. Subsequent
// exchanges in a block use the previous message as context.
export function parseSeeds(text) {
  const blocks = String(text ?? '').split(/\n\s*\n/);
  const rows = [];
  const errors = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    let previousMessage = '';
    let index = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) continue;
      const trimmed = line.trim();
      if (/^\s*#/.test(line)) {
        if (rows.length && rows[rows.length - 1].blockIndex === index) {
          rows[rows.length - 1].replyText += '\n' + line;
        } else {
          errors.push('Line ' + (i + 1) + ': guidance needs a reply line before it.');
        }
        continue;
      }
      const m = line.match(/^(.*?)\s*(?:→|=>)\s*(.*)$/u);
      if (!m) { errors.push('Skipped a line without →: ' + trimmed.slice(0, 40)); continue; }
      const input = m[1].trim();
      const replyText = m[2].trim();
      if (!input || !replyText) { errors.push('A line has an empty message or reply.'); continue; }
      rows.push({ input, replyText, context: previousMessage, blockIndex: index });
      // Follow-up lines within the same block use the previous message.
      previousMessage = input;
    }
    index++;
  }
  return { rows, errors };
}

export function messageLabel(msg) {
  if (msg.role === 'user') return '';
  if (msg.kind === 'status') return 'status';
  if (msg.kind === 'teaching') return 'learned';
  if (msg.kind === 'tool') return 'computed';
  if (msg.kind === 'corrected') return 'corrected' + (msg.revisionCount > 1 ? ' · rev ' + msg.revisionCount : '');
  const sub = msg.replyKind || msg.subtype;
  const names = { analogy: 'from learned structure', reuse: 'from a learned example', composed: 'composed from examples', generated: 'generated from learned language', transitions: 'generated from learned language', edited: 'rewritten by a learned correction' };
  const label = names[sub] || 'generated';
  const bits = [label];
  if (typeof msg.seed === 'number') bits.push('seed ' + msg.seed);
  if (msg.neural && msg.neural.mode && msg.neural.mode !== 'on') bits.push('neural ' + msg.neural.mode);
  return bits.join(' · ');
}

export function isCorrectable(msg) {
  if (!msg || msg.role !== 'brain') return false;
  if (msg.kind === 'status' && (msg.systemNotice || msg.replyKindCanonical)) return true;
  return !['status', 'tool', 'teaching'].includes(msg.kind);
}

export function buildDiagnosticsReport({ stats, lastDiagnostics, settings, chat = [], includeChat = false, tokenizer = null, experiences = [] }) {
  // Redaction removes every text-bearing field from the turn, including new
  // diagnostic evidence (rewrite surfaces, approximations, guidance keys,
  // paths, selection pool), so an export without conversation keeps counts
  // and numbers only.
  const redactGoalHyp = h => ({
    id: h.id, support: h.support, confirmations: h.confirmations, correctedDocs: h.correctedDocs,
    revisions: h.revisions, score: h.score, share: h.share, baseScore: h.baseScore,
    docCount: (h.docIds || []).length, contextKeyCount: (h.contextKeys || []).length,
    matchedContextKeyCount: (h.matchedContextKeys || []).length, evidence: h.evidence || null
  });
  const redactGoalProfile = g => ({
    mode: g.mode, active: !!g.active, reason: g.reason, hypothesisCount: g.hypothesisCount || 0,
    confidence: g.confidence, decisive: !!g.decisive, applied: !!g.applied, contextMatched: !!g.contextMatched,
    competing: g.competing || 0, uncertainty: g.uncertainty,
    matchedContextKeyCount: (g.matchedContextKeys || []).length,
    top: g.top ? redactGoalHyp(g.top) : null,
    hypotheses: (g.hypotheses || []).map(redactGoalHyp)
  });
  const redactGoalState = gs => ({
    mode: gs.mode, active: !!gs.active, hypothesisCount: gs.hypothesisCount || 0, bounds: gs.bounds,
    hypotheses: (gs.hypotheses || []).map(h => ({
      id: h.id, support: h.support, confirmations: h.confirmations, correctedDocs: h.correctedDocs,
      revisions: h.revisions, baseScore: h.baseScore, docCount: (h.docIds || []).length, contextKeyCount: (h.contextKeys || []).length
    }))
  });
  const redactSubgoalProfile = p => ({
    mode: p.mode, active: !!p.active, matched: !!p.matched, reason: p.reason, frameCount: p.frameCount || 0,
    patternLength: (p.patternKeys || p.goalPattern || []).length,
    fixedAnchors: p.fixedAnchors || 0, slotPos: p.slotPos ?? null, support: p.support || 0,
    subgoalCount: p.subgoalCount || 0, confidence: p.confidence, uncertainty: p.uncertainty,
    dependencyCount: (p.dependencies || []).length, compositeDocCount: (p.compositeDocIds || []).length,
    subgoals: (p.subgoals || []).map(s => ({
      index: s.index, replyKeyCount: (s.replyKeys || []).length, dependsOn: (s.dependsOn || []).slice(),
      support: s.support, docCount: (s.docIds || []).length, learnedFromCount: (s.learnedFromSkeletons || []).length
    })),
    bounds: p.bounds
  });
  const redactSubgoalState = ss => ({
    mode: ss.mode, active: !!ss.active, frameCount: ss.frameCount || 0, bounds: ss.bounds,
    frames: (ss.frames || []).map(f => ({
      patternLength: (f.patternKeys || []).length, slotPos: f.slotPos, support: f.support,
      compositeDocCount: (f.compositeDocIds || []).length,
      components: (f.components || []).map(c => ({
        skeletonLength: (c.skeleton || []).length, replyKeyCount: (c.replyKey || '').split(' ').filter(Boolean).length,
        support: c.support, docCount: (c.docIds || []).length
      }))
    }))
  });
  const redactConstraintProfile = p => ({
    mode: p.mode, active: !!p.active, reason: p.reason, ruleCount: p.ruleCount || 0, implicationCount: p.implicationCount || 0,
    matchedRuleCount: (p.matchedRules || []).length, requiredKeyCount: (p.requiredKeys || []).length,
    propagatedCount: (p.propagated || []).length, conflictCount: (p.conflicts || []).length, conflict: !!p.conflict,
    decisive: !!p.decisive, applied: !!p.applied, confidence: p.confidence, uncertainty: p.uncertainty, bounds: p.bounds,
    matchedRules: (p.matchedRules || []).map(r => ({ id: r.id, antecedentCount: (r.antecedent || []).length, support: r.support, total: r.total, confidence: r.confidence, docCount: (r.docIds || []).length })),
    propagated: (p.propagated || []).map(x => ({ ruleId: x.ruleId, support: x.support, confidence: x.confidence, depth: x.depth }))
  });
  const redactConstraintState = cs => ({
    mode: cs.mode, active: !!cs.active, ruleCount: cs.ruleCount || 0, implicationCount: cs.implicationCount || 0, bounds: cs.bounds,
    rules: (cs.rules || []).map(r => ({ id: r.id, antecedentCount: (r.antecedent || []).length, support: r.support, total: r.total, confidence: r.confidence, docCount: (r.docIds || []).length })),
    implications: (cs.implications || []).map(r => ({ id: r.id, support: r.support, total: r.total, confidence: r.confidence, docCount: (r.docIds || []).length }))
  });
  const redactExplorationProfile = p => p ? ({
    mode: p.mode, active: !!p.active, applied: !!p.applied, reason: p.reason,
    basePool: p.basePool, minPool: p.minPool, maxPool: p.maxPool, poolSize: p.poolSize,
    availableCandidates: p.availableCandidates, effectivePoolSize: p.effectivePoolSize,
    temperatureMultiplier: p.temperatureMultiplier, minTempMultiplier: p.minTempMultiplier,
    maxTempMultiplier: p.maxTempMultiplier, effectiveTemperature: p.effectiveTemperature,
    noveltyStatus: p.noveltyStatus, noveltyScore: p.noveltyScore, confidence: p.confidence,
    observedSuccess: p.observedSuccess, observedConfidence: p.observedConfidence,
    outcomeSource: p.outcomeSource, outcomeEvidence: p.outcomeEvidence,
    observedOutcomeUncertainty: p.observedOutcomeUncertainty,
    noveltyPressure: p.noveltyPressure, uncertaintyPressure: p.uncertaintyPressure,
    confidencePressure: p.confidencePressure, outcomePressure: p.outcomePressure,
    failurePressure: p.failurePressure, successPressure: p.successPressure,
    expand: p.expand, exploit: p.exploit, composite: p.composite, bounds: p.bounds ? { ...p.bounds } : null
  }) : null;
  const redactExplorationSummary = st => st ? ({
    mode: st.mode, active: !!st.active, eventCount: st.eventCount ?? 0,
    totals: st.totals ? { ...st.totals } : null, observedSuccess: st.observedSuccess,
    observedConfidence: st.observedConfidence, outcomeSource: st.outcomeSource,
    outcomeEvidence: st.outcomeEvidence, outcomeUncertainty: st.outcomeUncertainty,
    bounds: st.bounds ? { ...st.bounds } : null,
    last: st.last ? {
      applied: !!st.last.applied, reason: st.last.reason, eventId: st.last.eventId, at: st.last.at,
      turn: st.last.turn, source: st.last.source, messageId: st.last.messageId, outcome: st.last.outcome,
      confidence: st.last.confidence, previousSuccess: st.last.previousSuccess, previousFailure: st.last.previousFailure,
      totalSuccess: st.last.totalSuccess, totalFailure: st.last.totalFailure
    } : null
  }) : null;
  const redactGenericEvidence = e => Object.fromEntries(Object.entries(e && typeof e === 'object' ? e : {})
    .map(([k, v]) => [k, typeof v === 'object' && v !== null ? { redacted: true, count: Array.isArray(v) ? v.length : undefined } : v])
    .filter(([, v]) => typeof v === 'number' || typeof v === 'boolean' || v === null || (typeof v === 'object' && v)));
  const redactMetacognition = p => p ? ({
    mode: p.mode, active: !!p.active, detected: !!p.detected, applied: !!p.applied, reason: p.reason,
    flagCodes: (p.flagCodes || []).slice(), flagCount: p.flagCount ?? (p.flags || []).length,
    flags: (p.flags || []).map(f => ({ code: f.code, severity: f.severity, evidence: redactGenericEvidence(f.evidence) })),
    severity: p.severity, penalty: p.penalty, confidence: p.confidence, uncertainty: p.uncertainty,
    eventCount: p.eventCount, totals: p.totals ? { ...p.totals } : undefined,
    flagCounts: p.flagCounts ? { ...p.flagCounts } : undefined, detectionRate: p.detectionRate,
    signals: Array.isArray(p.signals) ? p.signals.slice() : undefined,
    bounds: p.bounds ? { ...p.bounds } : null,
    last: p.last ? redactMetacognition(p.last) : undefined
  }) : null;
  const redactSelfSupervised = s => s ? ({
    mode: s.mode, active: !!s.active, applied: !!s.applied, reason: s.reason,
    factor: s.factor, normalizedFactor: s.normalizedFactor, matchedCount: s.matchedCount,
    confidence: s.confidence, boostedCandidates: s.boostedCandidates,
    relationCount: s.relationCount, observationCount: s.observationCount,
    totals: s.totals ? { ...s.totals } : undefined, sourceCounts: s.sourceCounts ? { ...s.sourceCounts } : undefined,
    topRelations: Array.isArray(s.topRelations) ? s.topRelations.map(r => ({ redacted: true, count: r.count, sources: { ...(r.sources || {}) } })) : undefined,
    predicted: s.predicted, support: s.support, predictions: Array.isArray(s.predictions) ? s.predictions.map(p => ({ redacted: true, probability: p.probability, count: p.count })) : undefined,
    observationId: s.observationId, keyCount: s.keyCount, pairCount: s.pairCount,
    last: s.last ? {
      applied: !!s.last.applied, reason: s.last.reason, observationId: s.last.observationId,
      at: s.last.at, turn: s.last.turn, source: s.last.source, recordId: s.last.recordId,
      messageId: s.last.messageId, labeled: !!s.last.labeled, keyCount: s.last.keyCount,
      pairCount: s.last.pairCount, relationCount: s.last.relationCount
    } : null,
    bounds: s.bounds ? { ...s.bounds } : null
  }) : null;
  const redactScheduler = p => p ? ({
    mode: p.mode, active: !!p.active, applied: !!p.applied, reason: p.reason,
    level: p.level, workUnits: p.workUnits, cancelled: !!p.cancelled,
    allocations: p.allocations ? { ...p.allocations } : undefined,
    caps: p.caps ? { ...p.caps } : undefined,
    executed: Array.isArray(p.executed) ? p.executed.slice() : undefined,
    skipped: Array.isArray(p.skipped) ? p.skipped.slice() : undefined,
    utility: p.utility ? Object.fromEntries(Object.entries(p.utility).map(([k, v]) => [k, { utility: v.utility, reliability: v.reliability, evidence: v.evidence, source: v.source }])) : undefined,
    knowledgeRetained: p.knowledgeRetained !== false,
    retrievalLimited: p.retrievalLimited, observed: p.observed ? { ...p.observed } : undefined,
    bounds: p.bounds ? { ...p.bounds } : null
  }) : null;
  const redactSchedulerSummary = st => st ? ({
    mode: st.mode, active: !!st.active, budgetLevel: st.budgetLevel, maxWorkUnits: st.maxWorkUnits,
    eventCount: st.eventCount ?? 0, totals: st.totals ? { ...st.totals } : null,
    bounds: st.bounds ? { ...st.bounds } : null, levels: st.levels ? JSON.parse(JSON.stringify(st.levels)) : undefined,
    knowledgeRetained: st.knowledgeRetained !== false,
    stages: st.stages ? Object.fromEntries(Object.entries(st.stages).map(([k, v]) => [k, {
      runs: v.runs, skipped: v.skipped, successes: v.successes, failures: v.failures,
      totalMs: v.totalMs, totalWorkUnits: v.totalWorkUnits, utility: v.utility, source: v.source
    }])) : undefined,
    lastPlan: redactScheduler(st.lastPlan), lastEvent: st.lastEvent ? {
      applied: !!st.lastEvent.applied, reason: st.lastEvent.reason, eventId: st.lastEvent.eventId,
      turn: st.lastEvent.turn, at: st.lastEvent.at, messageId: st.lastEvent.messageId,
      level: st.lastEvent.level, workUnits: st.lastEvent.workUnits, outcome: st.lastEvent.outcome,
      source: st.lastEvent.source, skipped: Array.isArray(st.lastEvent.skipped) ? st.lastEvent.skipped.slice() : [],
      observed: st.lastEvent.observed ? { ...st.lastEvent.observed } : undefined
    } : null
  }) : null;
  const redactChemistry = c => c ? ({
    mode: c.mode, active: !!c.active, applied: !!c.applied, reason: c.reason,
    levels: c.levels ? { ...c.levels } : undefined, tonic: c.tonic ? { ...c.tonic } : undefined,
    phasic: c.phasic ? { ...c.phasic } : undefined, baselines: c.baselines ? { ...c.baselines } : undefined,
    expectedReward: c.expectedReward, learningRate: c.learningRate, temperatureMultiplier: c.temperatureMultiplier,
    factor: c.factor, normalizedFactor: c.normalizedFactor, support: c.support, coverage: c.coverage,
    chosenFactor: c.chosenFactor, chosenNormalizedFactor: c.chosenNormalizedFactor, chosenReason: c.chosenReason,
    eventCount: c.eventCount ?? (c.events || []).length, totals: c.totals ? { ...c.totals } : undefined,
    events: Array.isArray(c.events) ? c.events.map(e => ({
      type: e.type, outcome: e.outcome, source: e.source, reward: e.reward, rpe: e.rpe, reset: !!e.reset,
      dopamine: e.dopamine, serotonin: e.serotonin, acetylcholine: e.acetylcholine, norepinephrine: e.norepinephrine,
      expectedReward: e.expectedReward, learningRate: e.learningRate, novelty: e.novelty, turn: e.turn, at: e.at
    })) : undefined,
    last: c.last ? ({
      type: c.last.type, outcome: c.last.outcome, source: c.last.source, reward: c.last.reward, rpe: c.last.rpe,
      reset: !!c.last.reset, dopamine: c.last.dopamine, serotonin: c.last.serotonin, acetylcholine: c.last.acetylcholine,
      norepinephrine: c.last.norepinephrine, expectedReward: c.last.expectedReward, learningRate: c.last.learningRate,
      novelty: c.last.novelty, turn: c.last.turn, at: c.last.at
    }) : null,
    bounds: c.bounds ? JSON.parse(JSON.stringify(c.bounds)) : null,
    model: c.model, realWorldClaim: false, clinicalClaim: false,
    boostedCandidates: c.boostedCandidates, discountedCandidates: c.discountedCandidates
  }) : null;
  const redactContinualSummary = st => st ? ({
    mode: st.mode, active: !!st.active, checkpointCount: st.checkpointCount ?? 0,
    evaluationCount: st.evaluationCount ?? 0, updateCount: st.updateCount ?? 0,
    updatesSinceCheckpoint: st.updatesSinceCheckpoint, updateInterval: st.updateInterval,
    totals: st.totals ? { ...st.totals } : null, bounds: st.bounds ? { ...st.bounds } : null,
    checkpoints: (st.checkpoints || []).map(c => ({
      checkpointId: c.checkpointId, label: c.label ? { redacted: true, length: String(c.label).length } : '',
      auto: !!c.auto, createdAt: c.createdAt, taskCount: c.taskCount,
      experienceCount: c.experienceCount, correctionCount: c.correctionCount,
      updateCount: c.updateCount, fingerprint: c.fingerprint, payloadBytes: c.payloadBytes
    })),
    lastCheckpoint: st.lastCheckpoint ? {
      checkpointId: st.lastCheckpoint.checkpointId, auto: !!st.lastCheckpoint.auto,
      createdAt: st.lastCheckpoint.createdAt, taskCount: st.lastCheckpoint.taskCount,
      experienceCount: st.lastCheckpoint.experienceCount, fingerprint: st.lastCheckpoint.fingerprint
    } : null,
    lastEvaluation: st.lastEvaluation ? {
      ok: st.lastEvaluation.ok !== false, evaluationId: st.lastEvaluation.evaluationId,
      checkpointId: st.lastEvaluation.checkpointId, at: st.lastEvaluation.at,
      turn: st.lastEvaluation.turn, auto: !!st.lastEvaluation.auto,
      taskCount: st.lastEvaluation.taskCount, runCount: st.lastEvaluation.runCount,
      current: st.lastEvaluation.current, baseline: st.lastEvaluation.baseline,
      delta: st.lastEvaluation.delta, regression: !!st.lastEvaluation.regression,
      baselineReliable: !!st.lastEvaluation.baselineReliable,
      heldOut: st.lastEvaluation.heldOut !== false, source: st.lastEvaluation.source,
      reason: st.lastEvaluation.reason,
      taskResults: (st.lastEvaluation.taskResults || []).map(r => ({ taskId: r.taskId, passed: !!r.passed, accuracy: r.accuracy }))
    } : null,
    lastRollback: st.lastRollback ? { ...st.lastRollback } : null
  }) : null;
  const redactStrategySummary = st => st ? ({
    mode: st.mode, active: !!st.active, eventCount: st.eventCount ?? 0,
    contextCount: st.contextCount ?? 0, familyCount: st.familyCount ?? 0,
    totals: st.totals ? { ...st.totals } : null, bounds: st.bounds ? { ...st.bounds } : null,
    families: (st.families || []).map(f => ({ family: f.family, success: f.success, failure: f.failure, lastTurn: f.lastTurn ?? null })),
    contexts: (st.contexts || []).map(c => ({
      bucket: c.bucket, strategyCount: (c.strategies || []).length,
      totalSuccess: (c.strategies || []).reduce((n, s) => n + (s.success || 0), 0),
      totalFailure: (c.strategies || []).reduce((n, s) => n + (s.failure || 0), 0),
      strategies: (c.strategies || []).map(s => ({ family: s.family, success: s.success, failure: s.failure, lastTurn: s.lastTurn ?? null }))
    })),
    last: st.last ? {
      applied: !!st.last.applied, reason: st.last.reason, eventId: st.last.eventId, at: st.last.at,
      turn: st.last.turn, source: st.last.source, messageId: st.last.messageId,
      family: st.last.family, bucket: st.last.bucket, outcome: st.last.outcome, confidence: st.last.confidence,
      previousSuccess: st.last.previousSuccess, previousFailure: st.last.previousFailure,
      totalSuccess: st.last.totalSuccess, totalFailure: st.last.totalFailure
    } : null
  }) : null;
  const redactCreditAssignment = a => a ? ({
    mode: a.mode, active: !!a.active, eventCount: a.eventCount, keyCount: a.keyCount,
    totals: a.totals, bounds: a.bounds,
    keys: (a.keys || []).map(k => ({ wrongKeyLength: k.wrongKeyLength ?? 0, negative: k.negative, count: k.count, lastTurn: k.lastTurn })),
    last: a.last ? {
      applied: !!a.last.applied, reason: a.last.reason, eventId: a.last.eventId, at: a.last.at,
      turn: a.last.turn, targetTurn: a.last.targetTurn,
      assignmentCount: a.last.assignmentCount || 0, creditedCount: a.last.creditedCount || 0,
      uncreditedCount: a.last.uncreditedCount || 0, keysAppliedCount: a.last.keysAppliedCount || 0,
      keyCount: a.last.keyCount ?? (a.last.keysApplied || []).length,
      assignments: (a.last.assignments || []).map(x => ({
        decisionTurn: x.decisionTurn, status: x.status, credited: !!x.credited, weight: x.weight,
        confidence: x.confidence, uncertainty: x.uncertainty,
        components: { overlap: x.components?.overlap ?? 0, continuity: x.components?.continuity ?? 0, recency: x.components?.recency ?? 0 },
        appliedKeyCount: x.appliedKeyCount || 0, appliedAmount: x.appliedAmount || 0, reason: x.reason
      }))
    } : null
  }) : null;
  const redactAttribution = a => a ? ({
    mode: a.mode, active: !!a.active, eventCount: a.eventCount, keyCount: a.keyCount, originCount: a.originCount,
    totals: a.totals, bounds: a.bounds,
    keys: (a.keys || []).map(k => ({ wrongKeyLength: k.wrongKeyLength ?? k.wrongKeyCount ?? 0, wrong: k.wrong, lastTurn: k.lastTurn })),
    origins: (a.origins || []).map(o => ({ origin: o.origin, wrong: o.wrong, lastTurn: o.lastTurn })),
    last: a.last ? {
      target: a.last.target, reason: a.last.reason, origin: a.last.origin, strategy: a.last.strategy,
      wrongKeyCount: a.last.wrongKeyCount ?? (a.last.wrongKeys || []).length,
      rightKeyCount: a.last.rightKeyCount ?? (a.last.rightKeys || []).length,
      wrongKeys: undefined, rightKeys: undefined,
      spanTypes: (a.last.spanTypes || []).slice(), originCount: a.last.originCount ?? 0,
      docIdCount: a.last.docIdCount ?? 0, constraintIdCount: a.last.constraintIdCount ?? 0,
      subgoalIdCount: a.last.subgoalIdCount ?? 0, causalId: a.last.causalId,
      confidence: a.last.confidence, uncertainty: a.last.uncertainty
    } : null
  }) : null;
  const redactRefinement = r => ({
    mode: r.mode, active: !!r.active, rounds: r.rounds, maxRounds: r.maxRounds, stopReason: r.stopReason,
    changed: !!r.changed, penalizedCount: r.penalizedCount,
    provisional: r.provisional ? { redacted: true } : null, refinedTop: r.refinedTop ? { redacted: true } : null,
    trace: (r.trace || []).map(t => ({
      round: t.round, candidate: t.candidate ? { redacted: true } : null, issues: (t.issues || []).slice(),
      unsupportedCount: t.unsupportedCount, factor: t.factor, before: t.before, after: t.after
    })), bounds: r.bounds, reason: r.reason
  });
  const redactOutcomeProfile = p => ({
    mode: p.mode, active: !!p.active, predicted: !!p.predicted, abstain: !!p.abstain, status: p.status, reason: p.reason,
    source: p.source, stateKeyCount: (p.stateKeys || []).length, nextStateKeyCount: (p.nextStateKeys || []).length,
    nextStateTextLength: String(p.nextStateText || '').length, nextTurnKeyCount: (p.nextTurnKeys || []).length,
    nextTurnHintLength: String(p.nextTurnHint || '').length, probability: p.probability, confidence: p.confidence,
    support: p.support, total: p.total, uncertainty: p.uncertainty, uncertain: !!p.uncertain, entropy: p.entropy,
    evidenceBased: !!p.evidenceBased, realWorldClaim: !!p.realWorldClaim, note: p.note, bounds: p.bounds,
    docCount: (p.docIds || []).length,
    alternatives: (p.alternatives || []).map(a => ({
      stateKeyCount: (a.stateKeys || []).length, probability: a.probability, confidence: a.confidence,
      count: a.count, total: a.total, sharedNextTurnKeyCount: (a.sharedNextTurnKeys || []).length, docCount: (a.docIds || []).length
    }))
  });
  const redactOutcomeState = os => ({
    mode: os.mode, active: !!os.active, docCount: os.docCount || 0, stateCount: os.stateCount || 0,
    transitionCount: os.transitionCount || 0, totalTransitions: os.totalTransitions || 0, bounds: os.bounds,
    note: os.note,
    states: (os.states || []).map(s => ({ stateKeyCount: (s.stateKeys || []).length, count: s.count })),
    transitions: (os.transitions || []).map(t => ({
      id: t.id, count: t.count, docCount: (t.docIds || []).length,
      sharedNextTurnKeyCount: (t.sharedNextTurnKeys || []).length, nextTurnDocCount: (t.nextTurnDocIds || []).length
    })),
    baseline: os.baseline ? { frequencyCount: os.baseline.frequencyCount, totalTransitions: os.baseline.totalTransitions, recencyStrategy: os.baseline.recencyStrategy } : null
  });
  const redactCausalHyp = h => ({
    id: h.id, status: h.status, evidenceLevel: h.evidenceLevel, confidence: h.confidence,
    correlationSupport: h.correlationSupport, causeTotal: h.causeTotal, correlationRatio: h.correlationRatio,
    contrastSupport: h.contrastSupport, contrastAgainst: h.contrastAgainst, sequenceCount: h.sequenceCount,
    evidence: (h.evidence || []).slice(), docCount: (h.docIds || []).length,
    contrastPairCountSupport: (h.contrastPairIdsSupport || []).length, contrastPairCountAgainst: (h.contrastPairIdsAgainst || []).length
  });
  const redactCausalProfile = p => ({
    mode: p.mode, active: !!p.active, reason: p.reason, hypothesisCount: p.hypothesisCount || 0,
    top: p.top ? redactCausalHyp(p.top) : null, hypotheses: (p.hypotheses || []).map(redactCausalHyp),
    status: p.status, evidenceLevel: p.evidenceLevel, confidence: p.confidence, applied: !!p.applied,
    correlationOnly: !!p.correlationOnly, contrastSupport: p.contrastSupport || 0, contrastAgainst: p.contrastAgainst || 0,
    correlationSupport: p.correlationSupport || 0, sequenceCount: p.sequenceCount || 0, uncertainty: p.uncertainty, bounds: p.bounds
  });
  const redactCausalState = cs => ({
    mode: cs.mode, active: !!cs.active, hypothesisCount: cs.hypothesisCount || 0, bounds: cs.bounds,
    hypotheses: (cs.hypotheses || []).map(redactCausalHyp)
  });
  const redactCfAnswer = a => a ? ({
    kind: a.kind, subtype: a.subtype || null, status: a.status || null, replyKind: a.replyKind || null,
    textLength: String(a.text || '').length, confidence: a.confidence ?? null,
    uncertaintyLevel: a.uncertainty?.level || null, hedged: !!a.hedged, experienceIdCount: a.experienceId ? 1 : 0,
    provenanceCount: (a.provenance || []).length,
    diagnostics: a.diagnostics ? {
      status: a.diagnostics.status, selection: a.diagnostics.selection || null,
      candidateCount: (a.diagnostics.candidates || []).length
    } : null
  }) : null;
  const redactCounterfactual = cf => ({
    mode: cf.mode, active: !!cf.active, ok: !!cf.ok, reason: cf.reason, changed: !!cf.changed,
    persistentUnchanged: !!cf.persistentUnchanged, seed: cf.seed ?? null,
    assumptionCount: cf.assumptionCount || (cf.assumptions || []).length || 0,
    answer: redactCfAnswer(cf.answer), baseline: redactCfAnswer(cf.baseline),
    isolation: cf.isolation ? {
      strategy: cf.isolation.strategy, originalStateUntouched: !!cf.isolation.originalStateUntouched,
      tempStoreRecordCount: cf.isolation.tempStoreRecordCount ?? null,
      replacedCount: cf.isolation.replacedCount ?? (cf.provenance?.replacedDocIds || []).length,
      temporaryCount: cf.isolation.temporaryCount ?? (cf.provenance?.temporaryDocIds || []).length
    } : null,
    provenance: cf.provenance ? {
      replacedCount: (cf.provenance.replacedDocIds || []).length,
      temporaryCount: (cf.provenance.temporaryDocIds || []).length,
      counterfactualDocCount: (cf.provenance.counterfactualDocIds || []).length,
      baselineDocCount: (cf.provenance.baselineDocIds || []).length
    } : null,
    bounds: cf.bounds
  });
  const redactLayer = l => l ? ({
    id: l.id, stated: !!l.stated, source: l.source, score: l.score,
    labelLength: String(l.label || l.when || '').length, textLength: String(l.text || '').length
  }) : null;
  const redactLayers = l => l ? ({
    mode: l.mode, active: !!l.active, messages: l.messages, totalLayers: l.totalLayers,
    layers: (l.layers || []).map(redactLayer), lastUsed: redactLayer(l.lastUsed),
    bounds: l.bounds, rule: l.rule
  }) : null;
  const redactTurn = turn => {
    if (!turn || includeChat) return JSON.parse(JSON.stringify(turn));
    const copy = JSON.parse(JSON.stringify(turn));
    if (copy.layers) copy.layers = copy.layers.status === 'tie'
      ? { status: 'tie', matchedCount: copy.layers.matchedCount, total: copy.layers.total, options: (copy.layers.options || []).map(redactLayer) }
      : { status: copy.layers.status, matchedCount: copy.layers.matchedCount, total: copy.layers.total, score: copy.layers.score, used: redactLayer(copy.layers.used) };
    if (copy.candidates) copy.candidates = (copy.candidates || []).map(c => {
      const out = { ...c };
      delete out.text;
      if (Array.isArray(c.attributionWrongKeys)) {
        out.attributionWrongKeyCount = c.attributionWrongKeys.length;
        delete out.attributionWrongKeys;
      }
      if (Array.isArray(c.creditWrongKeys)) {
        out.creditWrongKeyCount = c.creditWrongKeys.length;
        delete out.creditWrongKeys;
      }
      out.approximations = (c.approximations || []).map(a => ({ position: a.position, similarity: a.similarity }));
      out.pathCount = (c.paths || []).length;
      delete out.paths;
      if (Array.isArray(c.indirectPaths)) {
        out.indirectPaths = c.indirectPaths.map(p => ({
          targetLength: String(p.target || '').length, hop: p.hop, weight: p.weight,
          independentGroups: p.independentGroups, sharedDocDiscount: p.sharedDocDiscount,
          contribution: p.contribution, pathLength: (p.path || []).length, docCount: (p.docIds || []).length
        }));
      }
      if (c.correctionEvidence) {
        out.correctionEvidence = {
          appliedCount: (c.correctionEvidence.applied || []).length,
          matchCount: (c.correctionEvidence.matches || []).length,
          mistakeCount: (c.correctionEvidence.mistakes || []).length
        };
      }
      // Newer evidence blocks contain text-bearing keys, beliefs and history;
      // redacted reports keep only their numeric/status shape.
      if (c.contradiction) {
        const { replyKey, reply, ...rest } = c.contradiction;
        out.contradiction = { ...rest, replyKeyCount: replyKey ? 1 : 0, replyLength: String(reply || '').length };
      }
      if (c.belief) {
        out.belief = {
          status: c.belief.status, confidence: c.belief.confidence, support: c.belief.support,
          revised: !!c.belief.revised, contested: !!c.belief.contested,
          historyCount: (c.belief.history || []).length, dependentCount: (c.belief.dependents || []).length
        };
      }
      if (c.temporal) {
        out.temporal = { factor: c.temporal.factor, mode: c.temporal.mode, validAt: !!c.temporal.validAt, reason: c.temporal.reason, historyCount: c.temporal.historyCount };
      }
      if (c.entityContinuity) {
        out.entityContinuity = { mode: c.entityContinuity.mode, confidence: c.entityContinuity.confidence, matched: !!c.entityContinuity.matched, sourceTurnCount: (c.entityContinuity.sourceTurns || []).length };
      }
      if (c.wm) {
        out.wm = { mode: c.wm.mode, overlap: c.wm.overlap, strength: c.wm.strength, matchedKeyCount: (c.wm.matchedKeys || []).length, matchedInputCount: (c.wm.matchedInput || []).length, olderGoalTurns: (c.wm.olderGoalTurns || []).slice(), unresolved: c.wm.unresolved };
      }
      if (c.consolidation) {
        out.consolidation = { mode: c.consolidation.mode, factor: c.consolidation.factor, score: c.consolidation.score, coverage: c.consolidation.coverage, matchedCount: (c.consolidation.matched || []).length, reason: c.consolidation.reason };
      }
      if (c.interference) {
        out.interference = { mode: c.interference.mode, factor: c.interference.factor, risk: c.interference.risk, reason: c.interference.reason, priorSupport: c.interference.priorSupport, newSupport: c.interference.newSupport, priorDocCount: (c.interference.priorDocIds || []).length };
      }
      if (c.replay) {
        out.replay = { mode: c.replay.mode, strength: c.replay.strength, reps: c.replay.reps, boost: c.replay.boost, matchedDocCount: (c.replay.matchedDocIds || []).length };
      }
      if (c.novelty) {
        out.novelty = { mode: c.novelty.mode, status: c.novelty.status, score: c.novelty.score, verbatim: !!c.novelty.verbatim, factor: c.novelty.factor, reason: c.novelty.reason };
      }
      if (c.goal) {
        out.goal = {
          mode: c.goal.mode, active: !!c.goal.active, applied: !!c.goal.applied, matched: !!c.goal.matched,
          factor: c.goal.factor, gain: c.goal.gain, confidence: c.goal.confidence, reason: c.goal.reason,
          goalId: c.goal.goalId || null, hypothesisCount: c.goal.hypothesisCount || 0
        };
      }
      if (c.subgoals) {
        out.subgoals = {
          mode: c.subgoals.mode, active: !!c.subgoals.active, matched: !!c.subgoals.matched,
          factor: c.subgoals.factor, gain: c.subgoals.gain, frameId: c.subgoals.frameId || null,
          coverage: c.subgoals.coverage, matchedSubgoals: c.subgoals.matchedSubgoals || 0,
          subgoalCount: c.subgoals.subgoalCount || 0, confidence: c.subgoals.confidence,
          reason: c.subgoals.reason, dependencyCount: (c.subgoals.dependsOn || []).length
        };
      }
      if (c.constraints) {
        out.constraints = {
          mode: c.constraints.mode, active: !!c.constraints.active, applied: !!c.constraints.applied,
          compatible: c.constraints.compatible, factor: c.constraints.factor, gain: c.constraints.gain,
          normalizedFactor: c.constraintFactorNormalized ?? 1,
          requiredCount: c.constraints.requiredCount || 0, satisfiedCount: c.constraints.satisfiedCount || 0,
          missingCount: c.constraints.missingCount || 0, confidence: c.constraints.confidence,
          conflict: !!c.constraints.conflict, reason: c.constraints.reason, ruleCount: (c.constraints.ruleIds || []).length
        };
      }
      if (c.causal) {
        out.causal = {
          mode: c.causal.mode, active: !!c.causal.active, applied: !!c.causal.applied, matched: !!c.causal.matched,
          factor: c.causal.factor, gain: c.causal.gain, normalizedFactor: c.causalFactorNormalized ?? 1,
          hypothesisId: c.causal.hypothesisId || null, status: c.causal.status, evidenceLevel: c.causal.evidenceLevel,
          confidence: c.causal.confidence, correlationOnly: !!c.causal.correlationOnly, reason: c.causal.reason
        };
      }
      if (Array.isArray(out.sources)) out.sources = out.sources.map(() => 'redacted');
      return out;
    });
    if (Array.isArray(copy.correctionRules)) {
      copy.correctionRules = copy.correctionRules.map(r => {
        const { from, to, left, right, ...rest } = r;
        return { ...rest, hasContext: left !== '*' || right !== '*' };
      });
    }
    if (Array.isArray(copy.unfamiliar)) {
      copy.unfamiliar = copy.unfamiliar.map(u => ({
        equivalence: u.equivalence, observations: u.observations,
        neighborCount: (u.lexicalNeighbors || []).length
      }));
    }
    if (copy.retrieval) {
      copy.retrieval = {
        broadened: copy.retrieval.broadened, scoredDocs: copy.retrieval.scoredDocs,
        indirectCount: (copy.retrieval.indirect || []).length,
        mode: copy.retrieval.mode, totalDocs: copy.retrieval.totalDocs,
        evaluatedDocs: copy.retrieval.evaluatedDocs, candidateDocs: copy.retrieval.candidateDocs,
        skippedDocs: copy.retrieval.skippedDocs, postingsQueried: copy.retrieval.postingsQueried
      };
    }
    if (copy.episodic) {
      copy.episodic = {
        mode: copy.episodic.mode, totalDocs: copy.episodic.totalDocs,
        candidateDocs: copy.episodic.candidateDocs, evaluatedDocs: copy.episodic.evaluatedDocs,
        skippedDocs: copy.episodic.skippedDocs, postingsQueried: copy.episodic.postingsQueried,
        reduction: copy.episodic.reduction, scoredDocs: copy.episodic.scoredDocs,
        retrievedCount: (copy.episodic.retrievedIds || []).length
      };
    }
    if (copy.beliefs) {
      copy.beliefs = {
        mode: copy.beliefs.mode, inputs: copy.beliefs.inputs, claims: copy.beliefs.claims,
        active: copy.beliefs.active, superseded: copy.beliefs.superseded, retracted: copy.beliefs.retracted,
        revisedInputs: copy.beliefs.revisedInputs, contestedInputs: copy.beliefs.contestedInputs,
        dependentLinks: copy.beliefs.dependentLinks, eventCount: (copy.beliefs.events || []).length
      };
    }
    if (copy.sources) {
      copy.sources = {
        mode: copy.sources.mode, neutral: copy.sources.neutral, recordCount: copy.sources.recordCount,
        sources: (copy.sources.sources || []).map(s => ({
          confirmations: s.confirmations, errors: s.errors, reliability: s.reliability, uncertainty: s.uncertainty,
          experienceCount: (s.experiences || []).length,
          correctedCount: (s.correctedExperiences || []).length,
          withdrawnCount: (s.withdrawnExperiences || []).length
        }))
      };
    }
    if (copy.temporal) {
      copy.temporal = {
        mode: copy.temporal.mode, inputs: copy.temporal.inputs, events: copy.temporal.events,
        now: copy.temporal.now, queryTime: copy.temporal.queryTime,
        historyCount: (copy.temporal.history || []).length, recalledCount: (copy.temporal.recalled || []).length,
        stateProgression: !!copy.temporal.stateProgression
      };
    }
    if (copy.entities) {
      copy.entities = {
        mode: copy.entities.mode, active: !!copy.entities.active, resolved: !!copy.entities.resolved,
        ambiguous: !!copy.entities.ambiguous, reason: copy.entities.reason,
        referentCount: copy.entities.referent ? 1 : 0, referents: (copy.entities.referents || []).map(r => ({ confidence: r.confidence, recency: r.recency, mentions: r.mentions, relation: r.relation, docCount: (r.docIds || []).length })),
        priorTurns: copy.entities.priorTurns, currentTurn: copy.entities.currentTurn, minConfidence: copy.entities.minConfidence
      };
    }
    if (copy.interference) {
      copy.interference = {
        mode: copy.interference.mode, groupCount: copy.interference.groupCount, anchorCount: copy.interference.anchorCount,
        groups: (copy.interference.groups || []).map(g => ({
          representativeDocId: g.representativeDocId, priorSupport: g.priorSupport, newSupport: g.newSupport,
          supportRatio: g.supportRatio, rawRisk: g.rawRisk, adaptationFade: g.adaptationFade, risk: g.risk,
          totalDocs: g.totalDocs, priorDocCount: (g.priorDocIds || []).length,
          newReplies: (g.newReplies || []).map(v => ({ support: v.support, docCount: (v.docIds || []).length }))
        })),
        profile: copy.interference.profile ? { mode: copy.interference.profile.mode, factor: copy.interference.profile.factor, risk: copy.interference.profile.risk, reason: copy.interference.profile.reason } : null
      };
    }
    if (copy.calibration) {
      const c = copy.calibration;
      copy.calibration = {
        mode: c.mode, active: !!c.active, confidence: c.confidence, uncertaintyLevel: c.uncertaintyLevel,
        unsure: !!c.unsure, hedged: !!c.hedged, threshold: c.threshold, conflictBypass: !!c.conflictBypass,
        hedgeSuppressed: c.hedgeSuppressed, alternativeCount: (c.alternatives || []).length,
        alternativeFinals: (c.alternativeFinals || []).slice(), components: c.components,
        evidenceCount: (c.evidenceIds || []).length, supportSum: c.supportSum, revisedDocs: c.revisedDocs, reason: c.reason
      };
    }
    if (copy.calibrationState) {
      const cs = copy.calibrationState;
      copy.calibrationState = {
        mode: cs.mode, active: !!cs.active, predictions: cs.predictions, openPredictions: cs.openPredictions,
        correct: cs.correct, errors: cs.errors, brierSum: cs.brierSum, brierScore: cs.brierScore, outcomeBias: cs.outcomeBias,
        lastConfidence: cs.lastConfidence, lastUncertaintyLevel: cs.lastUncertaintyLevel, lastUnsure: cs.lastUnsure, lastHedged: cs.lastHedged
      };
    }
    if (copy.hedge) copy.hedge = { style: copy.hedge.style, alternativeCount: copy.hedge.alternativeCount };
    if (copy.goals) copy.goals = redactGoalProfile(copy.goals);
    if (copy.goalState) copy.goalState = redactGoalState(copy.goalState);
    if (copy.subgoals) copy.subgoals = redactSubgoalProfile(copy.subgoals);
    if (copy.subgoalState) copy.subgoalState = redactSubgoalState(copy.subgoalState);
    if (copy.constraints) copy.constraints = redactConstraintProfile(copy.constraints);
    if (copy.constraintState) copy.constraintState = redactConstraintState(copy.constraintState);
    if (copy.causal) copy.causal = redactCausalProfile(copy.causal);
    if (copy.causalState) copy.causalState = redactCausalState(copy.causalState);
    if (copy.outcome) copy.outcome = redactOutcomeProfile(copy.outcome);
    if (copy.outcomeState) copy.outcomeState = redactOutcomeState(copy.outcomeState);
    if (copy.refinement) copy.refinement = redactRefinement(copy.refinement);
    if (copy.counterfactual) copy.counterfactual = redactCounterfactual(copy.counterfactual);
    if (copy.inquiry) {
      const iq = copy.inquiry;
      copy.inquiry = {
        mode: iq.mode, active: !!iq.active, asked: !!iq.asked, featureOn: !!iq.featureOn, reason: iq.reason,
        frameCount: iq.frameCount, framesAvailable: iq.framesAvailable, frameId: iq.frameId || null,
        optionCount: iq.optionCount, entropy: iq.entropy, expectedInfoGain: iq.expectedInfoGain, helpfulness: iq.helpfulness,
        optionFinalCount: (iq.optionFinals || []).length, questionLength: String(iq.question || '').length,
        maxAskConfidence: iq.maxAskConfidence
      };
    }
    if (copy.inquiryOutcome) {
      const io = copy.inquiryOutcome;
      copy.inquiryOutcome = {
        frameId: io.frameId || null, outcome: io.outcome, turn: io.turn, at: io.at,
        matchedKeyCount: io.matchedKeyCount, resolution: io.resolution,
        selectedOptionLength: io.selectedOption ? String(io.selectedOption).length : 0
      };
    }
    if (copy.inquiryState) {
      const iq = copy.inquiryState;
      copy.inquiryState = {
        mode: iq.mode, active: !!iq.active, frameCount: iq.frameCount,
        frames: (iq.frames || []).map(f => ({ id: f.id, optionCount: f.optionCount, exampleDocId: f.exampleDocId, exampleQuestionLength: String(f.exampleQuestion || '').length, optionDocCount: (f.optionDocIds || []).length, optionReplyCount: (f.optionReplies || []).length, inputKeyCount: (f.inputKeys || []).length, createdFrom: f.createdFrom })),
        bounds: iq.bounds, outcomes: iq.outcomes, totals: iq.totals, helpfulness: iq.helpfulness,
        pending: iq.pending ? { frameId: iq.pending.frameId, turn: iq.pending.turn, askedAt: iq.pending.askedAt, meaningfulKeyCount: iq.pending.meaningfulKeyCount || 0 } : null,
        lastOutcome: iq.lastOutcome ? { frameId: iq.lastOutcome.frameId, outcome: iq.lastOutcome.outcome, turn: iq.lastOutcome.turn, at: iq.lastOutcome.at, matchedKeyCount: iq.lastOutcome.matchedKeyCount, resolution: iq.lastOutcome.resolution } : null,
        lastDecision: iq.lastDecision || null
      };
    }
    if (copy.novelty) {
      const n = copy.novelty;
      copy.novelty = {
        mode: n.mode, active: !!n.active, status: n.status, score: n.score, familiarity: n.familiarity,
        keyCount: n.keyCount, knownCount: n.knownCount, rareCount: n.rareCount, unknownCount: n.unknownCount,
        pairCount: n.pairCount, unseenPairCount: n.unseenPairCount, reason: n.reason
      };
    }
    if (copy.replay) {
      const rp = copy.replay;
      copy.replay = {
        mode: rp.mode, turnCounter: rp.turnCounter, totalReplays: rp.totalReplays,
        entries: (rp.entries || []).map(e => ({ strength: e.strength, reps: e.reps, interval: e.interval, nextTurn: e.nextTurn, lastTurn: e.lastTurn, priority: e.priority })),
        batch: rp.batch ? { mode: rp.batch.mode, turn: rp.batch.turn, processedCount: (rp.batch.processed || []).length, processed: (rp.batch.processed || []).map(p => ({ reps: p.reps, interval: p.interval, nextTurn: p.nextTurn, strength: p.strength, priority: p.priority, reasonCount: (p.reasons || []).length })) } : null
      };
    }
    if (copy.replayState) {
      const rs = copy.replayState;
      copy.replayState = {
        mode: rs.mode, turnCounter: rs.turnCounter, totalReplays: rs.totalReplays,
        lastBatch: rs.lastBatch ? { mode: rs.lastBatch.mode, turn: rs.lastBatch.turn, processedCount: (rs.lastBatch.processed || []).length } : null,
        entries: (rs.entries || []).map(e => ({ reps: e.reps, interval: e.interval, nextTurn: e.nextTurn, lastTurn: e.lastTurn, strength: e.strength, priority: e.priority, reasonCount: (e.reasons || []).length })),
        bounds: rs.bounds
      };
    }
    if (copy.consolidation) {
      copy.consolidation = {
        mode: copy.consolidation.mode, entryCount: copy.consolidation.entryCount, keyCount: copy.consolidation.keyCount,
        profile: copy.consolidation.profile ? {
          mode: copy.consolidation.profile.mode, entryCount: copy.consolidation.profile.entryCount,
          keyCount: (copy.consolidation.profile.keys || []).length, reason: copy.consolidation.profile.reason
        } : null
      };
    }
    if (copy.workingMemory) {
      copy.workingMemory = {
        mode: copy.workingMemory.mode, active: !!copy.workingMemory.active,
        reason: copy.workingMemory.reason, blockedByRecentContext: !!copy.workingMemory.blockedByRecentContext,
        focusKeyCount: (copy.workingMemory.focusKeys || []).length,
        focusWeights: (copy.workingMemory.focusKeys || []).map(k => k.weight),
        matchedKeyCount: (copy.workingMemory.matchedKeys || []).length,
        olderGoals: (copy.workingMemory.olderGoals || []).map(g => ({ id: g.id, turn: g.turn, weight: g.weight })),
        unresolvedCount: (copy.workingMemory.unresolved || []).length,
        nextTurn: copy.workingMemory.nextTurn
      };
    }
    if (copy.entityContinuity) {
      copy.entityContinuity = {
        mode: copy.entityContinuity.mode, active: !!copy.entityContinuity.active,
        turnCounter: copy.entityContinuity.turnCounter,
        turns: (copy.entityContinuity.turns || []).map(t => ({ turn: t.turn, keyCount: (t.keys || []).length, replyKeyCount: (t.replyKeys || []).length, at: t.at, correctedAt: t.correctedAt })),
        entities: (copy.entityContinuity.entities || []).map(e => ({ weight: e.weight, mentions: e.mentions, lastTurn: e.lastTurn })),
        profile: copy.entityContinuity.profile ? {
          mode: copy.entityContinuity.profile.mode, active: !!copy.entityContinuity.profile.active,
          resolved: !!copy.entityContinuity.profile.resolved, ambiguous: !!copy.entityContinuity.profile.ambiguous,
          reason: copy.entityContinuity.profile.reason, referentCount: copy.entityContinuity.profile.referent ? 1 : 0,
          referentConfidence: copy.entityContinuity.profile.referent?.confidence ?? null,
          referentCountTotal: (copy.entityContinuity.profile.referents || []).length,
          priorTurns: copy.entityContinuity.profile.priorTurns
        } : null
      };
    }
    if (copy.workingMemoryState) {
      const w = copy.workingMemoryState;
      copy.workingMemoryState = {
        mode: w.mode, active: !!w.active, turnCounter: w.turnCounter, lastUpdate: w.lastUpdate,
        goals: (w.goals || []).map(g => ({ id: g.id, turn: g.turn, weight: g.weight, status: g.status, ambiguous: !!g.ambiguous, conflicted: !!g.conflicted, keyCount: (g.keys || []).length, replyKeyCount: (g.replyKeys || []).length, focusKeyCount: (g.focusKeys || []).length, resolvedCount: (g.resolvedUnresolved || []).length })),
        entities: (w.entities || []).map(e => ({ weight: e.weight, lastTurn: e.lastTurn, goalCount: (e.goalIds || []).length })),
        unresolved: (w.unresolved || []).map(u => ({ id: u.id, turn: u.turn, kind: u.kind, occurrences: u.occurrences, keyCount: (u.keys || []).length, at: u.at, detail: u.detail })),
        resolved: (w.resolved || []).map(u => ({ id: u.id, turn: u.turn, kind: u.kind, resolvedTurn: u.resolvedTurn, resolvedBy: u.resolvedBy, resolvedAt: u.resolvedAt, resolvedByKeyCount: (u.resolvedByKeys || []).length })),
        resolvedCount: w.resolvedCount, bounds: w.bounds
      };
    }
    if (copy.episodicIndex) {
      copy.episodicIndex = {
        mode: copy.episodicIndex.mode, totalDocs: copy.episodicIndex.totalDocs,
        postings: copy.episodicIndex.postings, tagCategories: copy.episodicIndex.tagCategories,
        updates: copy.episodicIndex.updates, conceptUpdates: copy.episodicIndex.conceptUpdates,
        conceptDirtyDocs: copy.episodicIndex.conceptDirtyDocs,
        provenanceCount: (copy.episodicIndex.provenance || []).length,
        lastQuery: copy.episodicIndex.lastQuery ? { mode: copy.episodicIndex.lastQuery.mode, totalDocs: copy.episodicIndex.lastQuery.totalDocs, candidateDocs: copy.episodicIndex.lastQuery.candidateDocs, evaluatedDocs: copy.episodicIndex.lastQuery.evaluatedDocs, postingsQueried: copy.episodicIndex.lastQuery.postingsQueried } : null
      };
    }
    if (copy.guidance) {
      copy.guidance = {
        ...copy.guidance,
        keys: (copy.guidance.keys || []).map(({ key, ...rest }) => rest),
        conflictCount: (copy.guidance.conflict || []).length, conflict: [],
        sources: (copy.guidance.sources || []).map(s => ({ id: s.id, relevance: s.relevance, keyCount: (s.keys || []).length }))
      };
    }
    if (Array.isArray(copy.guidanceKeys)) copy.guidanceKeys = [];
    if (copy.selection) {
      copy.selection = { ...copy.selection, chosenText: copy.selection.chosenText ? { redacted: true } : null, pool: (copy.selection.pool || []).map(p => ({ final: p.final })) };
      if (copy.selection.engine) {
        const { text, runnerUpText, ...engineSafe } = copy.selection.engine;
        copy.selection.engine = engineSafe;
      }
      if (copy.selection.competition) {
        const comp = copy.selection.competition;
        copy.selection.competition = {
          ...comp, winner: comp.winner ? { redacted: true } : null, top: comp.top ? { redacted: true } : null,
          evidenceDimensions: (comp.evidenceDimensions || []).slice(), provenance: (comp.provenance || []).map(() => 'redacted')
        };
      }
      if (copy.selection.refinement) copy.selection.refinement = redactRefinement(copy.selection.refinement);
      if (copy.selection.exploration) copy.selection.exploration = redactExplorationProfile(copy.selection.exploration);
      if (copy.selection.metacognition) copy.selection.metacognition = redactMetacognition(copy.selection.metacognition);
      if (copy.selection.selfSupervised) copy.selection.selfSupervised = redactSelfSupervised(copy.selection.selfSupervised);
      if (copy.selection.chemistry) copy.selection.chemistry = redactChemistry(copy.selection.chemistry);
      if (copy.selection.scheduler) copy.selection.scheduler = redactScheduler(copy.selection.scheduler);
    }
    if (copy.attribution) copy.attribution = redactAttribution(copy.attribution);
    if (copy.creditAssignment) copy.creditAssignment = redactCreditAssignment(copy.creditAssignment);
    if (copy.strategySelection) copy.strategySelection = redactStrategySummary(copy.strategySelection);
    if (copy.exploration) copy.exploration = redactExplorationProfile(copy.exploration);
    if (copy.adaptiveExploration) copy.adaptiveExploration = redactExplorationSummary(copy.adaptiveExploration);
    if (copy.metacognition) copy.metacognition = redactMetacognition(copy.metacognition);
    if (copy.metacognitionTurn) copy.metacognitionTurn = redactMetacognition(copy.metacognitionTurn);
    if (copy.metacognitionState) copy.metacognitionState = redactMetacognition(copy.metacognitionState);
    if (copy.selfSupervised) copy.selfSupervised = redactSelfSupervised(copy.selfSupervised);
    if (copy.selfSupervisedTurn) copy.selfSupervisedTurn = redactSelfSupervised(copy.selfSupervisedTurn);
    if (copy.selfSupervisedState) copy.selfSupervisedState = redactSelfSupervised(copy.selfSupervisedState);
    if (copy.scheduler) copy.scheduler = redactScheduler(copy.scheduler);
    if (copy.schedulerTurn) copy.schedulerTurn = redactScheduler(copy.schedulerTurn);
    if (copy.schedulerState) copy.schedulerState = redactSchedulerSummary(copy.schedulerState);
    if (copy.continualEvaluation) copy.continualEvaluation = redactContinualSummary(copy.continualEvaluation);
    if (copy.chemistry) copy.chemistry = redactChemistry(copy.chemistry);
    if (copy.chemistryState) copy.chemistryState = redactChemistry(copy.chemistryState);
    if (copy.chemistryTurn) copy.chemistryTurn = redactChemistry(copy.chemistryTurn);
    if (copy.chemistrySelection) copy.chemistrySelection = redactChemistry(copy.chemistrySelection);
    if (copy.neurochemistry) copy.neurochemistry = redactChemistry(copy.neurochemistry);
    return copy;
  };
  const redactStats = stats => {
    if (!stats || typeof stats !== 'object') return stats;
    const s = JSON.parse(JSON.stringify(stats));
    if (s.calibration) {
      s.calibration = { ...s.calibration, active: !!s.calibration.active };
    }
    if (s.inquiry) {
      const iq = s.inquiry;
      s.inquiry = {
        mode: iq.mode, active: !!iq.active, frameCount: iq.frameCount,
        frames: (iq.frames || []).map(f => ({ id: f.id, optionCount: f.optionCount, exampleDocId: f.exampleDocId, exampleQuestionLength: String(f.exampleQuestion || '').length, optionDocCount: (f.optionDocIds || []).length, optionReplyCount: (f.optionReplies || []).length, inputKeyCount: (f.inputKeys || []).length, createdFrom: f.createdFrom })),
        bounds: iq.bounds, outcomes: iq.outcomes, totals: iq.totals, helpfulness: iq.helpfulness,
        pending: iq.pending ? { frameId: iq.pending.frameId, turn: iq.pending.turn, askedAt: iq.pending.askedAt, meaningfulKeyCount: iq.pending.meaningfulKeyCount || 0 } : null,
        lastOutcome: iq.lastOutcome ? { frameId: iq.lastOutcome.frameId, outcome: iq.lastOutcome.outcome, turn: iq.lastOutcome.turn, at: iq.lastOutcome.at, matchedKeyCount: iq.lastOutcome.matchedKeyCount, resolution: iq.lastOutcome.resolution } : null,
        lastDecision: iq.lastDecision || null
      };
    }
    if (s.goals) s.goals = redactGoalState(s.goals);
    if (s.subgoals) s.subgoals = redactSubgoalState(s.subgoals);
    if (s.constraints) s.constraints = redactConstraintState(s.constraints);
    if (s.causal) s.causal = redactCausalState(s.causal);
    if (s.outcome) s.outcome = redactOutcomeState(s.outcome);
    if (s.attribution) s.attribution = redactAttribution(s.attribution);
    if (s.creditAssignment) s.creditAssignment = redactCreditAssignment(s.creditAssignment);
    if (s.strategySelection) s.strategySelection = redactStrategySummary(s.strategySelection);
    if (s.adaptiveExploration) s.adaptiveExploration = redactExplorationSummary(s.adaptiveExploration);
    if (s.metacognition) s.metacognition = redactMetacognition(s.metacognition);
    if (s.selfSupervised) s.selfSupervised = redactSelfSupervised(s.selfSupervised);
    if (s.resourceScheduler) s.resourceScheduler = redactSchedulerSummary(s.resourceScheduler);
    if (s.continualEvaluation) s.continualEvaluation = redactContinualSummary(s.continualEvaluation);
    if (s.neurochemistry) s.neurochemistry = redactChemistry(s.neurochemistry);
    if (s.layers) s.layers = redactLayers(s.layers);
    if (s.novelty) {
      const n = s.novelty;
      s.novelty = {
        mode: n.mode, totalDocs: n.totalDocs, keyCount: n.keyCount, knownKeyCount: n.knownKeyCount,
        rareKeyCount: n.rareKeyCount, pairCount: n.pairCount, profile: n.profile ? { mode: n.profile.mode, status: n.profile.status, score: n.profile.score, reason: n.profile.reason } : null
      };
    }
    if (s.replay) {
      const rp = s.replay;
      s.replay = {
        mode: rp.mode, turnCounter: rp.turnCounter, totalReplays: rp.totalReplays,
        lastBatch: rp.lastBatch ? { mode: rp.lastBatch.mode, turn: rp.lastBatch.turn, processedCount: (rp.lastBatch.processed || []).length } : null,
        entries: (rp.entries || []).map(e => ({ reps: e.reps, interval: e.interval, nextTurn: e.nextTurn, lastTurn: e.lastTurn, strength: e.strength, priority: e.priority, reasonCount: (e.reasons || []).length })),
        bounds: rp.bounds
      };
    }
    if (s.interference) {
      s.interference = {
        mode: s.interference.mode, groupCount: s.interference.groupCount, anchorCount: s.interference.anchorCount,
        groups: (s.interference.groups || []).map(g => ({ representativeDocId: g.representativeDocId, priorSupport: g.priorSupport, newSupport: g.newSupport, risk: g.risk, rawRisk: g.rawRisk, adaptationFade: g.adaptationFade, priorDocCount: (g.priorDocIds || []).length, newReplies: (g.newReplies || []).map(v => ({ support: v.support, docCount: (v.docIds || []).length })) })),
        profile: s.interference.profile ? { mode: s.interference.profile.mode, factor: s.interference.profile.factor, risk: s.interference.profile.risk, reason: s.interference.profile.reason } : null
      };
    }
    if (s.consolidation) {
      s.consolidation = {
        mode: s.consolidation.mode, entryCount: s.consolidation.entryCount, keyCount: s.consolidation.keyCount,
        profile: s.consolidation.profile ? {
          mode: s.consolidation.profile.mode, entryCount: s.consolidation.profile.entryCount,
          keyCount: (s.consolidation.profile.keys || []).length, reason: s.consolidation.profile.reason
        } : null
      };
    }
    if (s.beliefs) {
      s.beliefs = {
        mode: s.beliefs.mode, inputs: s.beliefs.inputs, claims: s.beliefs.claims,
        active: s.beliefs.active, superseded: s.beliefs.superseded, retracted: s.beliefs.retracted,
        revisedInputs: s.beliefs.revisedInputs, contestedInputs: s.beliefs.contestedInputs,
        dependentLinks: s.beliefs.dependentLinks, eventCount: (s.beliefs.events || []).length,
        activeClaims: (s.beliefs.activeClaims || []).map(c => ({ status: c.status, confidence: c.confidence, support: c.support, revised: !!c.revised }))
      };
    }
    if (s.sources) {
      s.sources = {
        mode: s.sources.mode, neutral: s.sources.neutral, recordCount: s.sources.recordCount,
        sources: (s.sources.sources || []).map(x => ({
          confirmations: x.confirmations, errors: x.errors, reliability: x.reliability, uncertainty: x.uncertainty,
          experienceCount: (x.experiences || []).length, correctedCount: (x.correctedExperiences || []).length,
          withdrawnCount: (x.withdrawnExperiences || []).length
        }))
      };
    }
    if (s.temporal) s.temporal = { mode: s.temporal.mode, inputs: s.temporal.inputs, events: s.temporal.events, now: s.temporal.now, queryTime: s.temporal.queryTime };
    if (s.entityContinuity) {
      const ec = s.entityContinuity;
      s.entityContinuity = {
        mode: ec.mode, active: !!ec.active, turnCounter: ec.turnCounter,
        turns: (ec.turns || []).map(t => ({ turn: t.turn, keyCount: (t.keys || []).length, replyKeyCount: (t.replyKeys || []).length, at: t.at })),
        entities: (ec.entities || []).map(e => ({ weight: e.weight, mentions: e.mentions, lastTurn: e.lastTurn })),
        profile: ec.profile ? {
          mode: ec.profile.mode, active: !!ec.profile.active, resolved: !!ec.profile.resolved,
          ambiguous: !!ec.profile.ambiguous, reason: ec.profile.reason,
          referentCount: ec.profile.referent ? 1 : 0,
          referentConfidence: ec.profile.referent?.confidence ?? null,
          referentCountTotal: (ec.profile.referents || []).length, priorTurns: ec.profile.priorTurns
        } : null
      };
    }
    if (s.workingMemory) {
      const w = s.workingMemory;
      s.workingMemory = {
        mode: w.mode, active: !!w.active, turnCounter: w.turnCounter, lastUpdate: w.lastUpdate,
        goals: (w.goals || []).map(g => ({ id: g.id, turn: g.turn, weight: g.weight, status: g.status, ambiguous: !!g.ambiguous, conflicted: !!g.conflicted, keyCount: (g.keys || []).length, replyKeyCount: (g.replyKeys || []).length, focusKeyCount: (g.focusKeys || []).length, resolvedCount: (g.resolvedUnresolved || []).length })),
        entities: (w.entities || []).map(e => ({ weight: e.weight, lastTurn: e.lastTurn, goalCount: (e.goalIds || []).length })),
        unresolved: (w.unresolved || []).map(u => ({ id: u.id, turn: u.turn, kind: u.kind, occurrences: u.occurrences, keyCount: (u.keys || []).length, at: u.at, detail: u.detail })),
        resolved: (w.resolved || []).map(u => ({ id: u.id, turn: u.turn, kind: u.kind, resolvedTurn: u.resolvedTurn, resolvedBy: u.resolvedBy, resolvedAt: u.resolvedAt, resolvedByKeyCount: (u.resolvedByKeys || []).length })),
        resolvedCount: w.resolvedCount, bounds: w.bounds,
        profile: w.profile ? { mode: w.profile.mode, reason: w.profile.reason, blockedByRecentContext: !!w.profile.blockedByRecentContext, focusKeyCount: (w.profile.focusKeys || []).length, matchedKeyCount: (w.profile.matchedKeys || []).length, olderGoals: (w.profile.olderGoals || []).map(g => ({ id: g.id, turn: g.turn, weight: g.weight })), unresolvedCount: (w.profile.unresolved || []).length } : null
      };
    }
    if (s.episodicIndex) {
      const e = s.episodicIndex;
      s.episodicIndex = {
        mode: e.mode, totalDocs: e.totalDocs, postings: e.postings, tagCategories: e.tagCategories,
        updates: e.updates, conceptUpdates: e.conceptUpdates, conceptDirtyDocs: e.conceptDirtyDocs,
        provenanceCount: (e.provenance || []).length,
        lastQuery: e.lastQuery ? { mode: e.lastQuery.mode, totalDocs: e.lastQuery.totalDocs, candidateDocs: e.lastQuery.candidateDocs, evaluatedDocs: e.lastQuery.evaluatedDocs, postingsQueried: e.lastQuery.postingsQueried } : null
      };
    }
    return s;
  };
  const report = {
    format: 'PNZNextDiagnostics',
    schema: 1,
    created: new Date().toISOString(),
    stats: redactStats(stats),
    settings,
    lastTurn: redactTurn(lastDiagnostics),
    tokenizer: tokenizer ? { tokens: tokenizer.tokens.length, merges: tokenizer.merges.slice() } : null,
    experiences: experiences.map(e => ({
      id: e.id, kind: e.kind, support: e.support, revisions: e.revisions.length,
      guidance: e.guidance.length, corrections: (e.corrections || []).length, scoped: !!e.context?.after
    }))
  };
  if (includeChat) report.chat = chat.map(m => ({ role: m.role, kind: m.kind, text: m.text, at: m.at }));
  return report;
}

// Plain name of the part that produced a reply, for the one-line Lab readout.
export function lastAnswerRoute(msg, diag) {
  if (!msg) return '—';
  if (msg.kind === 'teaching' || msg.kind === 'tool') return 'teaching';
  const replyKind = String(msg.replyKind || '');
  const refused = !!msg.refused || msg.replyKindCanonical === 'conflicts' || msg.replyKindCanonical === 'refused' || /conflict|refus/i.test(replyKind);
  if (refused) return 'refusal';
  const abstained = !!msg.abstained || msg.replyKindCanonical === 'does-not-know' || replyKind === 'unsupported-question' || (msg.kind === 'status' && !msg.tenseOnly && !msg.layerUsed);
  if (abstained) return 'abstain';
  if (msg.engineDecided && msg.engineOnly && hasEngineLineage(msg)) return 'engine';
  if (msg.layerUsed) return 'layer';
  if (msg.engineDecided) return 'engine';
  for (const [name, field] of [['comparison', 'comparisonInference'], ['category', 'categoryInference'], ['quantity', 'quantityInference'], ['percent', 'percentInference'], ['quantifier', 'quantifierInference'], ['estimate', 'estimateInference']]) {
    if (msg[field] && msg[field].inferred === true) return name;
  }
  if (msg.tenseOnly) return 'fact';
  if (diag?.selection?.engineDecided || diag?.selection?.engineOnly || diag?.engineOnly) return 'engine';
  const chosenText = diag?.selection?.chosenText || msg.text;
  const candidates = Array.isArray(diag?.candidates) ? diag.candidates : [];
  const chosen = candidates.find(c => c.text === chosenText) || candidates.find(c => c.text === msg.text) || null;
  if (chosen) {
    const origins = chosen.origins || [];
    const tier = chosen.directMatch?.tier || diag.selection?.directMatch?.tier || null;
    if (tier === 'exact' || tier === 'near' || tier === 'reworded' || origins.includes('recall')) return 'recall';
    if (origins.includes('fact') || chosen.factMatch || tier === 'fact') return 'fact';
    return 'engine';
  }
  if (diag?.factMatches?.length) return 'fact';
  return 'other';
}

export function lastAnswerLineage(msg, diag) {
  return lastAnswerRoute(msg, diag) === 'engine' ? lineageReadout(msg) : '';
}

export function lastAnswerReadout(msg, diag) {
  const route = lastAnswerRoute(msg, diag);
  const lineage = lastAnswerLineage(msg, diag);
  return 'Last route: ' + route + (lineage ? ' \u00b7 ' + lineage : '');
}

export { parseGuidance };
