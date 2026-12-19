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
  const names = { analogy: 'from learned structure', reuse: 'from a learned example', composed: 'composed from examples', generated: 'generated from learned language', transitions: 'generated from learned language' };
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
  const redactTurn = turn => {
    if (!turn || includeChat) return turn;
    return {
      ...turn,
      candidates: (turn.candidates || []).map(({ text, ...rest }) => rest)
    };
  };
  const report = {
    format: 'PNZNextDiagnostics',
    schema: 1,
    created: new Date().toISOString(),
    stats,
    settings,
    lastTurn: redactTurn(lastDiagnostics),
    tokenizer: tokenizer ? { tokens: tokenizer.tokens.length, merges: tokenizer.merges.slice() } : null,
    experiences: experiences.map(e => ({ id: e.id, kind: e.kind, support: e.support, revisions: e.revisions.length, guidance: e.guidance.length, scoped: !!e.context?.after }))
  };
  if (includeChat) report.chat = chat.map(m => ({ role: m.role, kind: m.kind, text: m.text, at: m.at }));
  return report;
}

export { parseGuidance };
