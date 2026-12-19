// IDE-style guidance comments for Teach and Fix editors.
// - A line whose first non-space character is '#' is guidance, not dialogue.
// - A literal leading '#' is written as '\#' at the start of the line
//   (optional leading whitespace allowed before the backslash).
// - Guidance is parsed out before any learning and never enters dialogue.

export function classifyLine(line) {
  const m = /^(\s*)(#|\\(#))(.*)$/.exec(line);
  if (!m) return { guidance: false, escaped: false };
  if (m[2] === '#') return { guidance: true, escaped: false };
  return { guidance: false, escaped: true };
}

// Per-line map used by the live editor highlight. True means gray guidance line.
export function guidanceLineMask(text) {
  return String(text ?? '').split('\n').map(line => classifyLine(line).guidance);
}

export function parseGuidance(text) {
  const source = String(text ?? '');
  const lines = source.split('\n');
  const dialogueLines = [];
  const guidance = [];
  let escapedCount = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const cls = classifyLine(line);
    if (cls.guidance) {
      const body = line.replace(/^\s*#\s?/, '').trimEnd();
      guidance.push({
        index: guidance.length,
        line: i,
        text: body,
        afterDialogueLine: dialogueLines.length - 1
      });
      continue;
    }
    if (cls.escaped) {
      // Remove the escaping backslash; keep the literal leading '#'.
      dialectPush(dialogueLines, line.replace(/^(\s*)\\(#)/, '$1$2'));
      escapedCount++;
      continue;
    }
    dialogueLines.push(line);
  }
  // Drop trailing blank lines left behind when guidance lines are removed.
  while (dialogueLines.length && dialogueLines[dialogueLines.length - 1].trim() === '') dialogueLines.pop();
  const rawDialogue = dialogueLines.join('\n');
  return {
    dialogue: rawDialogue,
    guidance,
    escaped: escapedCount,
    guidanceOnly: rawDialogue.trim() === '' && guidance.length > 0
  };
}

function dialectPush(list, value) {
  list.push(value);
}

export function formatGuidanceForDisplay(guidance) {
  return (guidance || []).map(g => '#' + (g.text ? ' ' + g.text : '')).join('\n');
}

// Guidance tokens become learned features. This is tokenization only; no
// meaning is assigned to any word.
export function guidanceText(guidance) {
  return (guidance || []).map(g => g.text).join(' ');
}
