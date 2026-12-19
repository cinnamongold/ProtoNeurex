// Pure UI helpers, importable from Node tests.
import { parseGuidance } from './guidance.js';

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
  return !['status', 'tool', 'teaching'].includes(msg.kind);
}

export function buildDiagnosticsReport({ stats, lastDiagnostics, settings, chat = [], includeChat = false, tokenizer = null, experiences = [] }) {
  // Redaction removes every text-bearing field from the turn, including new
  // diagnostic evidence (rewrite surfaces, approximations, guidance keys,
  // paths, selection pool), so an export without conversation keeps counts
  // and numbers only.
  const redactTurn = turn => {
    if (!turn || includeChat) return JSON.parse(JSON.stringify(turn));
    const copy = JSON.parse(JSON.stringify(turn));
    copy.candidates = (copy.candidates || []).map(c => {
      const out = { ...c };
      delete out.text;
      out.approximations = (c.approximations || []).map(a => ({ position: a.position, similarity: a.similarity }));
      out.pathCount = (c.paths || []).length;
      delete out.paths;
      if (c.correctionEvidence) {
        out.correctionEvidence = {
          appliedCount: (c.correctionEvidence.applied || []).length,
          matchCount: (c.correctionEvidence.matches || []).length,
          mistakeCount: (c.correctionEvidence.mistakes || []).length
        };
      }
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
        indirectCount: (copy.retrieval.indirect || []).length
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
      copy.selection = { ...copy.selection, pool: (copy.selection.pool || []).map(p => ({ final: p.final })) };
    }
    return copy;
  };
  const report = {
    format: 'PNZNextDiagnostics',
    schema: 1,
    created: new Date().toISOString(),
    stats,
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

export { parseGuidance };
