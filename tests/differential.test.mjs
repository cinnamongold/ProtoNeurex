// Differential learning from corrections (Spec 01 item 2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { analyzeCorrection, extractRewriteRules, alignmentTokens } from '../src/differential.js';
import { buildCandidates } from '../src/generator.js';

const tokOf = brain => t => brain.language.tokensWithOffsets(t);

function correctStored(brain, input, from, to, extra = {}) {
  const rec = brain.store.all().find(r => r.input === input && r.reply === from);
  assert.ok(rec, 'stored example exists: ' + input + ' → ' + from);
  const res = brain.store.correct({ experienceId: rec.id, input, displayedReply: from, correctionText: to, tokenize: tokOf(brain), ...extra });
  assert.equal(res.changed, true);
  // Mirror the production path: learned surface is added, then derived state.
  brain.tokenizer.observe(input);
  brain.tokenizer.observe(res.record.reply);
  for (const g of res.record.guidance) brain.tokenizer.learn(g.text);
  brain.rebuild();
  return res;
}

test('alignment extracts substitutions, insertions, deletions, reorders and contexts', () => {
  const sub = analyzeCorrection('the fen holds qal', 'the fen keeps qal', { tokenize: alignmentTokens });
  assert.equal(sub.magnitude, 'minor');
  const span = sub.spans.find(s => s.type === 'substitute');
  assert.deepEqual(span.oldKeys, ['holds']);
  assert.deepEqual(span.newKeys, ['keeps']);
  assert.equal(span.left, 'fen');
  assert.equal(span.right, 'qal');
  assert.equal(span.char.removed, 'hold');
  assert.equal(span.char.added, 'keep');
  assert.equal(span.char.commonSuffix, 's');
  assert.equal(span.char.commonPrefix, '');

  const ins = analyzeCorrection('vemi so', 'vemi very so', { tokenize: alignmentTokens });
  const insSpan = ins.spans.find(s => s.type === 'insert');
  assert.deepEqual(insSpan.newKeys.filter(k => k.trim()), ['very']);
  assert.equal(insSpan.left, 'vemi');
  assert.equal(insSpan.right, 'so');
  assert.equal(insSpan.newText.trim(), 'very');

  const del = analyzeCorrection('vemi very so', 'vemi so', { tokenize: alignmentTokens });
  assert.equal(del.spans[0].type, 'delete');
  assert.deepEqual(del.spans[0].oldKeys.filter(k => k.trim()), ['very']);
  assert.equal(del.spans[0].oldText.trim(), 'very');

  const reorder = analyzeCorrection('alpha beta gamma', 'gamma beta alpha', { tokenize: alignmentTokens });
  assert.ok(reorder.spans.some(s => s.type === 'reorder'), 'movement is detected as a reorder');
  const moveRule = extractRewriteRules(reorder)[0];
  assert.equal(moveRule.kind, 'reorder');
  assert.deepEqual(moveRule.oldKeys.slice().sort(), moveRule.newKeys.slice().sort(), 'moved tokens keep the same bag');
  assert.equal(moveRule.oldKeys.length, 2, 'two of three tokens moved relative to the common order');
  assert.notDeepEqual(moveRule.oldKeys, moveRule.newKeys, 'their order changed');
  assert.ok(moveRule.oldKeys.every(k => ['alpha', 'beta', 'gamma'].includes(k)));
});

test('small punctuation and case edits remain informative; large edits are not rewrite rules', () => {
  const punct = analyzeCorrection('vemi so', 'vemi so.', { tokenize: alignmentTokens });
  assert.equal(punct.magnitude, 'punctuation');
  assert.equal(punct.punctuationOnly, true);
  assert.equal(punct.changed, true);
  const rules = extractRewriteRules(punct);
  assert.equal(rules.length, 1);
  assert.equal(rules[0].kind, 'insert');
  assert.equal(rules[0].newText, '.');

  const caseEdit = analyzeCorrection('vemi so', 'Vemi so', { tokenize: alignmentTokens });
  assert.equal(caseEdit.magnitude, 'punctuation');
  assert.ok(extractRewriteRules(caseEdit)[0].newText.includes('V'));

  const major = analyzeCorrection(
    'the amber signal is glowing brightly today',
    'please check the northern gate before the evening bell rings',
    { tokenize: alignmentTokens }
  );
  assert.equal(major.magnitude, 'major');
  assert.equal(extractRewriteRules(major).length, 0, 'major edits are relevance evidence, not surface rewrites');
});

test('punctuation-only correction rewrites candidates without erasing the old form', () => {
  const brain = new Brain({ seed: 9 });
  brain.teach({ input: 'vemi so', replyText: 'vemi so' });
  const msg = brain.respond('vemi so', { seed: 2 });
  assert.equal(msg.text, 'vemi so');
  const fixed = brain.fixAnswer({ messageId: msg.id, text: 'vemi so.' });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.record.reply, 'vemi so.');
  assert.equal(fixed.record.corrections.length, 1);
  assert.equal(fixed.record.corrections[0].analysis.magnitude, 'punctuation');
  assert.ok(brain.language.editRules.length >= 1, 'an insertion rule was learned');
  const out = buildCandidates({
    language: brain.language, tokenizer: brain.tokenizer, neural: brain.neural,
    inputText: 'vemi so', seed: 4, recentOutputs: [], neuralMode: 'off'
  });
  const texts = out.candidates.map(c => c.text);
  assert.ok(texts.includes('vemi so.'), 'corrected punctuation is a candidate: ' + texts.join(' | '));
  assert.ok(out.candidates.some(c => c.kind === 'edited' || c.correctionEvidence.matches.length > 0));
});

test('repeated corrections update one experience without duplicate reinforcement', () => {
  const brain = new Brain({ seed: 10 });
  brain.teach({ input: 'plink vorb', replyText: 'vorb rings soft' });
  const msg = brain.respond('plink vorb', { seed: 3 });
  const first = brain.fixAnswer({ messageId: msg.id, text: 'vorb rings loud' });
  assert.equal(first.changed, true);
  const second = brain.fixAnswer({ messageId: msg.id, text: 'vorb rings clear' });
  assert.equal(second.changed, true);
  const rec = brain.store.get(first.record.id);
  assert.equal(rec.support, 1, 'edits do not inflate support');
  assert.equal(rec.corrections.length, 2, 'two distinct change analyses stored');
  assert.equal(rec.originalReply, 'vorb rings soft');
  assert.equal(rec.reply, 'vorb rings clear');
  assert.equal(rec.revisions.length, 3);
  const again = brain.fixAnswer({ messageId: msg.id, text: 'vorb rings clear' });
  assert.equal(again.changed, false);
  assert.equal(rec.revisions.length, 3);
  // Repeated identical rewrite evidence in one experience counts once.
  const rule = brain.language.editRules.find(r => r.newText.includes('loud'));
  if (rule) assert.equal(rule.count, 1);
  const allRuleCounts = brain.language.editRules.reduce((n, r) => n + r.experiences.length, 0);
  assert.ok(allRuleCounts <= brain.language.editRules.length * 1, 'one experience per rule evidence');
});

test('correction rules transfer to held-out inputs with new vocabulary', () => {
  const brain = new Brain({ seed: 21 });
  const wrongs = [
    ['mira nol', 'mira zup nol'],
    ['tavi nol', 'tavi zup nol'],
    ['kora lim', 'kora zup lim'],
    ['sena lim', 'sena zup lim'],
    ['bela dax', 'bela zup dax']
  ];
  for (const [input, reply] of wrongs) brain.teach({ input, replyText: reply });
  // Correct four of five examples with different left and right contexts.
  correctStored(brain, 'mira nol', 'mira zup nol', 'mira zub nol');
  correctStored(brain, 'tavi nol', 'tavi zup nol', 'tavi zub nol');
  correctStored(brain, 'kora lim', 'kora zup lim', 'kora zub lim');
  correctStored(brain, 'sena lim', 'sena zup lim', 'sena zub lim');
  const rule = brain.language.editRules.find(r => r.oldKeys.includes('zup') && r.newKeys.includes('zub'));
  assert.ok(rule, 'substitution rule zup → zub learned');
  assert.equal(rule.count, 4, 'four distinct experiences support it');
  assert.equal(rule.left, '*', 'varying left contexts generalize');
  assert.equal(rule.right, '*', 'varying right contexts generalize');
  assert.ok(rule.confidence > 0.75);

  // Held-out input gets a wrong template from the uncorrected example
  // (bela zup dax -> juna zup dax); the learned edit rewrites it.
  const built = buildCandidates({
    language: brain.language, tokenizer: brain.tokenizer, neural: brain.neural,
    inputText: 'juna dax', seed: 5, recentOutputs: [], neuralMode: 'off'
  });
  const texts = built.candidates.map(c => c.text);
  assert.ok(texts.includes('juna zup dax'), 'the template from the uncorrected example still exists');
  assert.ok(texts.includes('juna zub dax'), 'the edit rule builds a corrected held-out candidate: ' + texts.join(' | '));
  const wrong = built.candidates.find(c => c.text === 'juna zup dax');
  const right = built.candidates.find(c => c.text === 'juna zub dax');
  assert.ok(right.final > wrong.final, 'corrected form outranks the mistaken form');
  assert.ok(wrong.final > 0, 'mistaken form is discouraged, not banned');
  assert.ok((right.correctionEvidence.applied || right.correctionEvidence.matches).length >= 1, 'diagnostics name the evidence');

  // Another held-out input with a new word in the second position.
  const built2 = buildCandidates({
    language: brain.language, tokenizer: brain.tokenizer, neural: brain.neural,
    inputText: 'vemi dax', seed: 5, recentOutputs: [], neuralMode: 'off'
  });
  assert.ok(built2.candidates.some(c => c.text === 'vemi zub dax'));

  // Unseen 'nol' input also receives the rewrite.
  const built3 = buildCandidates({
    language: brain.language, tokenizer: brain.tokenizer, neural: brain.neural,
    inputText: 'vemi nol', seed: 5, recentOutputs: [], neuralMode: 'off'
  });
  assert.ok(built3.candidates.some(c => c.text === 'vemi zub nol'));
});

test('narrow correction evidence stays contextual', () => {
  const brain = new Brain({ seed: 22 });
  brain.teach({ input: 'mira nol', replyText: 'mira zup nol' });
  brain.teach({ input: 'tavi nol', replyText: 'tavi zup nol' });
  brain.teach({ input: 'kora lim', replyText: 'kora zup lim' });
  brain.teach({ input: 'bela dax', replyText: 'bela zup dax' });
  correctStored(brain, 'mira nol', 'mira zup nol', 'mira zub nol');
  correctStored(brain, 'tavi nol', 'tavi zup nol', 'tavi zub nol');
  const rule = brain.language.editRules.find(r => r.oldKeys.includes('zup'));
  assert.ok(rule);
  assert.equal(rule.left, '*');
  assert.equal(rule.right, 'nol', 'right context stays fixed when evidence only covers nol');
  const inScope = buildCandidates({
    language: brain.language, tokenizer: brain.tokenizer, neural: brain.neural,
    inputText: 'vemi nol', seed: 5, recentOutputs: [], neuralMode: 'off'
  });
  assert.ok(inScope.candidates.some(c => c.text === 'vemi zub nol'), 'transfer inside supported scope');
  const outScope = buildCandidates({
    language: brain.language, tokenizer: brain.tokenizer, neural: brain.neural,
    inputText: 'juna lim', seed: 5, recentOutputs: [], neuralMode: 'off'
  });
  assert.ok(outScope.candidates.some(c => c.text === 'juna zup lim'));
  assert.ok(!outScope.candidates.some(c => c.text === 'juna zub lim'), 'no rewrite outside supported scope');
});

test('major correction is stored, changes the displayed target, and adds no rewrite rule', () => {
  const brain = new Brain({ seed: 23 });
  brain.teach({ input: 'status', replyText: 'the amber lamp glows today' });
  const msg = brain.respond('status', { seed: 1 });
  const fixed = brain.fixAnswer({ messageId: msg.id, text: 'the gate opens at sunrise tomorrow' });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.record.reply, 'the gate opens at sunrise tomorrow');
  assert.equal(fixed.record.corrections.length, 1);
  assert.equal(fixed.record.corrections[0].analysis.magnitude, 'major');
  assert.equal(fixed.record.support, 1);
  assert.equal(brain.language.editRules.length, 0, 'major edits do not become surface rewrites');
  const out = brain.respond('status', { seed: 8 });
  assert.ok(brain.lastDiagnostics.candidates.some(c => c.text === 'the gate opens at sunrise tomorrow'));
  assert.ok(out.text.length > 0);
});
