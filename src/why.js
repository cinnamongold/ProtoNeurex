// "Why" explanations built only from owner-taught fact wording, chain hops,
// time labels and dialogue turn or layer evidence. The reply-kind wrapper is
// learned separately, like every other reply kind.

function clean(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

export function parseWhyQuestion(text) {
  const raw = clean(text);
  if (!raw) return null;
  if (/^why\b/i.test(raw)) return { kind: 'why' };
  if (/^how\s+(?:do|did|can|could|would)\s+you\s+know\b/i.test(raw)) return { kind: 'how-know' };
  if (/^prove\s+(?:it|that|this)\b/i.test(raw)) return { kind: 'prove' };
  return null;
}

function isMissingAnswer(msg) {
  if (!msg) return false;
  if (msg.kind === 'teaching' || msg.kind === 'tool') return false;
  if (msg.abstained || msg.replyKind === 'unsupported-question' || msg.replyKindCanonical === 'does-not-know' || msg.replyKindCanonical === 'unparsed') return true;
  if (msg.refused || msg.rejected || msg.replyKindCanonical === 'refused' || /refusal/.test(String(msg.replyKind || ''))) return true;
  if (msg.timeFact && msg.timeFact.answered === false) return true;
  if (msg.followupContext && msg.followupContext.answered === false) return true;
  return false;
}

function subjectKeyOf(fact) {
  if (fact?.subjectKey) return String(fact.subjectKey).toLowerCase();
  return clean(fact?.subject || '').toLowerCase().replace(/^(?:a|an|the)\s+/, '');
}

function objectKeyOf(fact) {
  return clean(fact?.object || '').toLowerCase().replace(/^(?:a|an|the)\s+/, '');
}

function comparisonConclusion(facts) {
  if (!Array.isArray(facts) || facts.length < 2) return '';
  const links = list => list.length > 1 && list.every((f, i) => i === list.length - 1 ||
    (f && list[i + 1] && subjectKeyOf(list[i + 1]) === objectKeyOf(f)));
  let logical = links(facts) ? facts.slice() : (links(facts.slice().reverse()) ? facts.slice().reverse() : null);
  if (!logical) return '';
  const first = logical[0], last = logical[logical.length - 1];
  const wording = clean(first?.wording);
  const object = clean(first?.object);
  const tail = clean(last?.object);
  if (!wording || !object || !tail) return '';
  const lowerW = wording.toLowerCase(), lowerO = object.toLowerCase();
  if (!lowerW.endsWith(lowerO)) return '';
  return wording.slice(0, wording.length - object.length) + tail;
}

function addUnique(list, text) {
  const s = clean(text);
  if (!s) return;
  if (list.some(x => clean(x).toLowerCase() === s.toLowerCase())) return;
  list.push(s);
}

export function buildWhyEvidence(last, { priorPrompt = '', facts = [], wordingForId = null, timeFacts = null } = {}) {
  if (!last) return { status: 'abstain', reason: 'no-previous-answer', evidence: '', lines: [], factIds: [] };
  if (isMissingAnswer(last)) {
    const prompt = clean(priorPrompt);
    if (!prompt) return { status: 'abstain', reason: 'missing-question', evidence: '', lines: [], factIds: [] };
    return {
      status: 'missing', reason: last.refused || /refus/.test(String(last.replyKind || '')) ? 'last-refusal' : 'last-abstention',
      evidence: prompt, lines: [prompt], factIds: []
    };
  }
  const lin = last.engineLineage;
  const hasLineage = !!(lin && Array.isArray(lin.factIds) && lin.factIds.length &&
    typeof lin.text === 'string' && lin.text.trim());
  if (!hasLineage) return { status: 'abstain', reason: 'no-lineage', evidence: '', lines: [], factIds: [] };

  const byId = new Map((facts || []).map(f => [f.recordId, f]));
  const textFor = id => {
    const f = byId.get(id);
    if (f?.wording) return clean(f.wording);
    if (typeof wordingForId === 'function') return clean(wordingForId(id));
    return '';
  };
  const primaryIds = [...new Set((lin.factIds || []).filter(Boolean))];
  const lines = [];
  let mode = 'fact';

  const comp = last.comparisonInference;
  if (comp && comp.inferred === true) {
    mode = 'comparison-chain';
    const chain = Array.isArray(comp.chain) ? comp.chain.map(clean).filter(Boolean) : [];
    if (chain.length) chain.forEach(x => addUnique(lines, x));
    else primaryIds.forEach(id => addUnique(lines, textFor(id)));
    const orderedFacts = [];
    for (const id of primaryIds) {
      const f = byId.get(id);
      if (f) orderedFacts.push(f);
    }
    if (orderedFacts.length >= 2) {
      const conclusion = comparisonConclusion(orderedFacts);
      if (conclusion) addUnique(lines, conclusion);
    }
  } else if (last.quantityInference && last.quantityInference.inferred === true) {
    mode = last.quantityInference.type === 'value' ? 'fact' : 'quantity-chain';
    primaryIds.forEach(id => addUnique(lines, textFor(id)));
    const conclusion = clean(last.quantityInference.working || last.quantityInference.answer || '');
    if (last.quantityInference.type !== 'value' && conclusion) addUnique(lines, conclusion);
  } else if (last.percentInference && last.percentInference.inferred === true) {
    mode = 'percent-chain';
    primaryIds.forEach(id => addUnique(lines, textFor(id)));
    const conclusion = clean(last.percentInference.working || last.percentInference.answer || '');
    if (conclusion) addUnique(lines, conclusion);
  } else if (last.timeFact && last.timeFact.answered !== false) {
    mode = 'time';
    const timeIds = [...new Set([...(last.timeFact.factIds || []), ...primaryIds].filter(Boolean))];
    const labels = [];
    const addLabel = x => { const s = clean(x); if (s) labels.push(s); };
    if (last.timeFact.time?.label) addLabel(last.timeFact.time.label);
    if (last.timeFact.evidence?.time) addLabel(last.timeFact.evidence.time);
    for (const id of timeIds) {
      let line = textFor(id);
      const f = byId.get(id);
      const factLabel = f?.time?.label || last.timeFact.time?.label || last.timeFact.evidence?.time || '';
      if (!line) line = clean(last.engineLineage?.text || '');
      const lower = line.toLowerCase();
      if (factLabel && !lower.includes(factLabel.toLowerCase()) && !labels.some(l => lower.includes(l.toLowerCase()))) {
        line = (line ? line + ' ' : '') + '[' + factLabel + ']';
      }
      addUnique(lines, line);
    }
    if (!lines.length) addUnique(lines, lin.text);
  } else if (last.followupContext && last.followupContext.answered !== false) {
    mode = 'followup';
    const turn = last.followupContext.turn;
    const ids = [...new Set([last.followupContext.factId, ...(last.followupContext.factIds || []), ...primaryIds].filter(Boolean))];
    for (const id of ids) {
      let line = textFor(id);
      if (!line) continue;
      if (Number.isInteger(turn) && turn >= 1) line += ' (turn ' + turn + ')';
      addUnique(lines, line);
    }
    if (!lines.length) {
      let line = lin.text;
      if (Number.isInteger(turn) && turn >= 1) line += ' (turn ' + turn + ')';
      addUnique(lines, line);
    }
  } else if (last.layerUsed || last.dialogueContext) {
    mode = 'layer';
    const layer = last.layerUsed || {};
    const when = clean(layer.when || layer.label || last.dialogueContext?.when || '');
    const layerId = clean(layer.id || last.dialogueContext?.layerId || '');
    const label = when || layerId;
    const turn = last.dialogueContext?.turn;
    if (label) addUnique(lines, label);
    for (const factId of primaryIds) {
      let text = textFor(factId);
      if (!text) continue;
      if (!label && Number.isInteger(turn) && turn >= 1) text += ' (turn ' + turn + ')';
      addUnique(lines, text);
    }
    if (!lines.length) {
      let fallback = lin.text;
      if (!label && Number.isInteger(turn) && turn >= 1) fallback += ' (turn ' + turn + ')';
      addUnique(lines, fallback);
    }
  } else {
    primaryIds.forEach(id => addUnique(lines, textFor(id)));
    if (!lines.length) addUnique(lines, lin.text);
  }
  if (!lines.length) return { status: 'abstain', reason: 'no-lineage', evidence: '', lines: [], factIds: primaryIds };
  void timeFacts;
  return {
    status: 'lineage', mode, evidence: lines.join('\n'), lines,
    factIds: primaryIds
  };
}
