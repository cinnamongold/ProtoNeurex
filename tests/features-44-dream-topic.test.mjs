// Phase 44: dream topics from learned material only, separate dream threads,
// strict bounds, readable file round trip, Knowledge kind dream and delete.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Brain } from '../src/brain.js';
import { validateSave } from '../src/persistence.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';
import { FEATURE_KEYS } from '../src/features.js';
import { FEATURE_GROUPS, featureReadout } from '../src/feature-catalog.js';
import { KNOWLEDGE_KINDS, KNOWLEDGE_KIND_LABELS } from '../src/knowledge.js';
import { exportBrainFile, parseBrainFile, replaceBrainFile } from '../src/brainfile.js';
import {
  DREAM_BOUNDS, emptyDreamState, sanitizeDreamState, validateDreamState
} from '../src/dreams.js';

const T0 = '2026-12-21T10:00:00.000Z';
const T1 = '2026-12-21T10:05:00.000Z';
const T2 = '2026-12-21T10:10:00.000Z';
const T3 = '2026-12-21T10:15:00.000Z';
const clone = x => JSON.parse(JSON.stringify(x));

function learnedBrain(seed = 44) {
  const b = new Brain({ seed });
  b.teach({ input: 'the lantern is blue', replyText: 'the lantern glows blue', now: T0 });
  b.teach({ input: 'the river carries a silver stone', replyText: 'the river runs cold', now: T0 });
  b.teach({ input: 'mira keeps a red feather in the box', replyText: 'the feather is soft', now: T0 });
  b.teach({ input: 'the quiet garden has six green pots', replyText: 'the garden smells fresh', now: T0 });
  b.teach({ input: 'kora is a bird', replyText: 'kora is a bird', now: T0 });
  b.teach({ input: 'the kora stone is heavier than the veko feather', replyText: 'the kora stone is heavier', now: T0 });
  b.teach({ input: 'the kora stone weighs 12 kg', replyText: '12 kg', now: T0 });
  b.setFeature('dreamsInSeparateMenu', true);
  return b;
}

function learnedWords(b) {
  const words = new Set();
  const add = text => {
    for (const w of String(text ?? '').toLowerCase().match(/[\p{L}][\p{L}'-]*/gu) || []) words.add(w);
  };
  const snap = b.snapshot();
  for (const rec of snap.experiences.records) {
    add(rec.input); add(rec.reply);
    if (rec.fact?.wording) add(rec.fact.wording);
  }
  for (const token of b.tokenizer.tokens) if (token.kind === 'word') add(token.text);
  for (const key of Object.keys(b.conversationState.words || {})) add(key);
  for (const fact of b.factEntries || []) add(fact.wording || '');
  return words;
}

test('phase 44 dream generation uses learned material only and a fresh brain shows the system notice', () => {
  const fresh = new Brain({ seed: 7 });
  const empty = fresh.dreamUp({ seed: 5, now: T0 });
  assert.equal(empty.ok, false, 'no learned material means no dream topic');
  assert.equal(empty.topic, '', 'no topic comes from nothing');
  assert.equal(empty.message, SYSTEM_NOTICE_TEXT, 'the system notice is shown inside the dream message');
  assert.equal(empty.dream.messages[0].systemNotice.kind, 'dream');
  assert.equal(empty.dream.messages[0].text, SYSTEM_NOTICE_TEXT);
  assert.equal(empty.dream.notice, true);

  const b = learnedBrain();
  const vocab = learnedWords(b);
  const made = b.dreamUp({ seed: 11, now: T1 });
  assert.equal(made.ok, true, made.message || '');
  const dream = made.dream;
  assert.ok(dream.topic.length > 0 && dream.topic.length <= DREAM_BOUNDS.maxTopicLength);
  assert.ok(dream.topic.endsWith('?'), 'a dream topic asks: ' + dream.topic);
  assert.ok(dream.title.length > 0 && dream.title.length <= DREAM_BOUNDS.maxTitleLength);
  assert.ok(Array.isArray(dream.sources) && dream.sources.length >= 2 && dream.sources.length <= 3, 'two or three learned pieces are mixed');
  const sourceTexts = dream.sources.map(s => s.kind + '|' + s.label);
  assert.equal(new Set(sourceTexts).size, sourceTexts.length, 'sources are distinct pieces');
  const topicWords = dream.topic.toLowerCase().match(/[\p{L}][\p{L}'-]*/gu) || [];
  assert.ok(topicWords.length >= 2);
  for (const word of topicWords) assert.equal(vocab.has(word), true, 'dream word must be learned: ' + word);
  const taughtTexts = b.store.all().filter(r => r.kind !== 'equivalence').flatMap(r => [r.input.toLowerCase(), r.reply.toLowerCase()]);
  assert.ok(!taughtTexts.includes(dream.topic.toLowerCase()), 'dream is not a restatement of one taught item');
  const middle = dream.topic.replace(/\?$/, '').trim();
  assert.ok(!taughtTexts.includes(middle), 'dream content is newly mixed');
});

test('phase 44 no fixed dream wording or frame exists in source', () => {
  const files = readdirSync(new URL('../src', import.meta.url)).filter(f => f.endsWith('.js'));
  const sources = Object.fromEntries(files.map(f => [f, readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')]));
  const banned = [
    /\bwhat if\b/i, /\bsuppose\b/i, /\bi wonder\b/i, /\bwonder\b/i, /\bimagine\b/i,
    /\bperhaps\b/i, /\bonce upon a time\b/i, /\bdream about\b/i, /\bcould it be\b/i,
    /\bwouldn't it be\b/i, /\bin a world where\b/i, /\bmaybe\b/i
  ];
  for (const [name, text] of Object.entries(sources)) {
    if (name === 'dreams.js') {
      for (const re of banned) assert.doesNotMatch(text, re, name + ' contains fixed dream wording: ' + re);
      continue;
    }
    for (const line of text.split('\n')) {
      if (!/dream/i.test(line)) continue;
      for (const re of banned) assert.doesNotMatch(line, re, name + ' dream code contains fixed dream wording: ' + re);
    }
  }
  const dreamsSource = sources['dreams.js'];
  assert.ok(dreamsSource, 'dream module exists');
  assert.ok(!/(?:FRAME|TEMPLATE|SENTENCE)\s*=\s*["'`][^"'`]*(?:\s+[^"'`]*){3,}["'`]/i.test(dreamsSource), 'no authored dream sentence frame constant');
});

test('phase 44 a dream never asserts an untaught fact and is a question or what-if', () => {
  const b = learnedBrain(45);
  const vocab = learnedWords(b);
  const taught = new Set(b.store.all().filter(r => r.kind !== 'equivalence').flatMap(r => [r.input.toLowerCase(), r.reply.toLowerCase()]));
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const res = b.dreamUp({ seed, now: T1 });
    assert.equal(res.ok, true, res.message || '');
    const topic = res.dream.topic;
    assert.ok(topic.endsWith('?') || /^what if\b/i.test(topic) || /^suppose\b/i.test(topic), 'dream is a question or what-if: ' + topic);
    if (topic.endsWith('?')) assert.ok(!/[.!]\s*$/.test(topic), 'question never ends like a claim');
    for (const word of topic.toLowerCase().match(/[\p{L}][\p{L}'-]*/gu) || []) {
      assert.equal(vocab.has(word), true, 'no untaught word in dream: ' + word);
    }
    assert.equal(taught.has(topic.toLowerCase()), false, 'dream never equals a taught claim');
  }
  // A fresh notice is the system gap message, not a claim.
  const empty = new Brain({ seed: 8 }).dreamUp({ seed: 1, now: T0 });
  assert.equal(empty.topic, '');
  assert.equal(empty.message, SYSTEM_NOTICE_TEXT);
});

test('phase 44 dream thread is separate from main chat, survives reload, appears in Knowledge as dream and deletes on confirm', () => {
  const b = learnedBrain(46);
  b.respond('the lantern is blue', { seed: 1, now: T0 });
  const mainBefore = clone(b.chat);
  const made = b.dreamUp({ seed: 9, now: T1 });
  assert.equal(made.ok, true, made.message || '');
  const dreamId = made.dream.id;
  assert.deepEqual(b.chat, mainBefore, 'dream topic does not enter the main chat log');
  const mainAnswerClone = Brain.fromSave(clone(b.snapshot()));
  const expected = mainAnswerClone.respond('the lantern is blue', { seed: 3, now: T2 }).text;

  const reply = b.respondInDream(dreamId, 'the lantern is blue', { seed: 3, now: T2 });
  assert.equal(reply.ok, true, reply.message || '');
  assert.equal(reply.messages.length, 2);
  assert.equal(reply.messages[0].role, 'user');
  assert.equal(reply.messages[1].role, 'brain');
  assert.equal(reply.messages[1].text, expected, 'dream thread uses the same answer rules as main chat');
  assert.deepEqual(b.chat, mainBefore, 'dream replies stay out of the main chat log');
  const thread = b.dreams().find(d => d.id === dreamId);
  assert.equal(thread.messages.length, 3, 'topic plus user and brain reply');
  assert.ok(thread.messages.some(m => m.role === 'brain' && m.text === expected));

  const reloaded = Brain.fromSave(clone(b.snapshot()));
  assert.deepEqual(reloaded.dreams(), b.dreams(), 'dreams survive save and reload');
  assert.deepEqual(reloaded.chat, mainBefore, 'main chat stays separate after reload');
  assert.equal(reloaded.knowledgeSearch({ query: 'lantern', kind: 'dream' }).ok, true);
  const listed = reloaded.knowledgeSearch({ query: '', kind: 'dream' });
  assert.equal(listed.ok, true, 'dream filter lists dreams');
  const item = listed.items.find(i => i.kind === 'dream' && i.id === 'dream:' + dreamId);
  assert.ok(item, 'dream appears in Knowledge with kind dream');
  assert.equal(item.dreamId, dreamId);
  assert.equal(item.title, thread.title);

  assert.equal(reloaded.deleteDream(dreamId).ok, false, 'delete needs confirmation');
  assert.equal(reloaded.deleteDream(dreamId).reason, 'confirm-required');
  assert.equal(reloaded.dreams().length, 1, 'refused delete keeps the dream');
  const deleted = reloaded.deleteDream(dreamId, { confirmed: true });
  assert.equal(deleted.ok, true, deleted.message || '');
  assert.equal(reloaded.dreams().length, 0);
  assert.equal(reloaded.knowledgeSearch({ query: '', kind: 'dream' }).items.length, 0);
  assert.equal(validateSave(reloaded.snapshot()).ok, true);
});

test('phase 44 readable brain file round trip keeps the same dream', () => {
  const b = learnedBrain(47);
  const made = b.dreamUp({ seed: 13, now: T1 });
  assert.equal(made.ok, true, made.message || '');
  const reply = b.respondInDream(made.dream.id, 'the lantern is blue', { seed: 2, now: T2 });
  assert.equal(reply.ok, true);
  const text = exportBrainFile(b, { now: T3 });
  const obj = JSON.parse(text);
  assert.ok(Array.isArray(obj.dreams), 'readable file has a dreams section');
  assert.equal(obj.dreams.length, 1);
  assert.equal(obj.counts.dreams, 1);
  assert.equal(obj.dreams[0].title, made.dream.title);
  assert.ok(obj.dreams[0].topic.includes('?') || obj.dreams[0].topic === '');
  assert.equal(Object.keys(obj).at(-1), 'exactState');
  const parsed = parseBrainFile(text);
  assert.equal(parsed.ok, true, parsed.message || '');
  assert.equal(parsed.summary.counts.dreams, 1, 'import summary counts dreams');
  const replaced = replaceBrainFile(b, parsed, { confirmed: true, now: T3 });
  assert.equal(replaced.ok, true, replaced.message || '');
  assert.deepEqual(replaced.brain.dreams(), b.dreams(), 'same dream and thread after import');
  assert.equal(replaced.brain.dreams()[0].topic, made.dream.topic);
  assert.equal(replaced.brain.dreams()[0].messages.length, 3);
  assert.equal(exportBrainFile(replaced.brain, { now: T3 }), text, 'round trip re-export is byte-identical');
});

test('phase 44 dream count and thread bounds are shared and over-limit dreams are refused cleanly', () => {
  assert.equal(DREAM_BOUNDS.maxDreams > 0, true);
  assert.equal(DREAM_BOUNDS.maxMessagesPerDream, 150, 'dream thread uses the main chat bound');
  assert.equal(DREAM_BOUNDS.maxTotalMessages > 0, true);
  const b = learnedBrain(48);
  for (let i = 0; i < DREAM_BOUNDS.maxDreams; i++) {
    const res = b.dreamUp({ seed: 20 + i, now: T1 });
    assert.equal(res.ok, true, 'dream ' + i + ': ' + (res.message || ''));
  }
  assert.equal(b.dreams().length, DREAM_BOUNDS.maxDreams);
  const over = b.dreamUp({ seed: 99, now: T2 });
  assert.equal(over.ok, false);
  assert.equal(over.reason, 'dream-limit');
  assert.match(over.message, /dream|limit/i);
  assert.equal(b.dreams().length, DREAM_BOUNDS.maxDreams, 'producer refuses beyond the cap');

  // Producer refuses a full thread.
  const first = b.dreams()[0];
  const filled = clone(b.snapshot());
  const target = filled.dreams.dreams.find(d => d.id === first.id);
  while (target.messages.length < DREAM_BOUNDS.maxMessagesPerDream) {
    target.messages.push({ id: 'dm_fill_' + target.messages.length, role: 'user', text: 'the lantern is blue', at: T1, kind: 'message' });
  }
  assert.equal(validateSave(filled).ok, true, 'exactly at the thread bound is valid');
  filled.dreams.dreams[0].messages.push({ id: 'dm_one_more', role: 'user', text: 'one more', at: T2, kind: 'message' });
  const threadOver = validateSave(filled);
  assert.equal(threadOver.ok, false, 'validator refuses a thread over the bound');
  assert.match(threadOver.error, /dream/i);
  assert.throws(() => Brain.fromSave(clone(filled)), /dream|Invalid save/i, 'restorer refuses an over-limit dream');
  const sanitized = sanitizeDreamState(filled.dreams);
  assert.equal(sanitized.dreams[0].messages.length, DREAM_BOUNDS.maxMessagesPerDream, 'sanitizer clamps to the shared bound');
  assert.equal(validateDreamState(sanitized), null);

  // Over-limit dream list is refused by the save validator and by readable import.
  const many = clone(b.snapshot());
  many.dreams.dreams.push({ ...clone(many.dreams.dreams[0]), id: 'dream_999' });
  const listOver = validateSave(many);
  assert.equal(listOver.ok, false);
  assert.match(listOver.error, /dream/i);
  const text = exportBrainFile(b, { now: T3 });
  const obj = JSON.parse(text);
  obj.dreams.push(clone(obj.dreams[0]));
  obj.dreams[obj.dreams.length - 1].id = 'dream_999';
  obj.counts.dreams = obj.dreams.length;
  const parsedMany = parseBrainFile(JSON.stringify(obj));
  assert.equal(parsedMany.ok, false, 'readable import refuses over-limit dreams');
  assert.match(parsedMany.message, /dream|too many|limit/i);

  // Producer refuses a full thread before any answer changes state.
  b.dreamState = sanitizeDreamState(filled.dreams);
  const fullReply = b.respondInDream(first.id, 'the lantern is blue', { seed: 1, now: T3 });
  assert.equal(fullReply.ok, false);
  assert.equal(fullReply.reason, 'thread-limit');
  assert.match(fullReply.message, /dream|thread|limit/i);
  assert.equal(b.dreams().find(d => d.id === first.id).messages.length, DREAM_BOUNDS.maxMessagesPerDream);
});

test('phase 44 main chat answers are identical with dreams present', () => {
  const plain = learnedBrain(49);
  const withDreams = learnedBrain(49);
  assert.equal(withDreams.dreamUp({ seed: 4, now: T1 }).ok, true);
  withDreams.dreamUp({ seed: 5, now: T1 });
  const questions = [
    'the lantern is blue', 'kora is a bird', 'the kora stone weighs 12 kg',
    'which is heavier, the kora stone or the veko feather?', 'what color is the lantern?',
    'mira keeps a red feather in the box', 'unknown thing about the moon'
  ];
  for (const q of questions) {
    const a = plain.respond(q, { seed: 3, now: T3 });
    const b = withDreams.respond(q, { seed: 3, now: T3 });
    assert.deepEqual(
      { text: b.text, kind: b.kind || null, replyKind: b.replyKind || null, replyKindCanonical: b.replyKindCanonical || null, provenance: b.provenance || null },
      { text: a.text, kind: a.kind || null, replyKind: a.replyKind || null, replyKindCanonical: a.replyKindCanonical || null, provenance: a.provenance || null },
      'main chat answer stays identical for: ' + q
    );
  }
  assert.equal(validateSave(withDreams.snapshot()).ok, true);
});

test('phase 44 feature flag, action icon, knowledge filter and dream dialog are wired', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const uiSource = readFileSync(new URL('../src/ui.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  assert.equal(FEATURE_KEYS.includes('dreamTopics'), true);
  const row = FEATURE_GROUPS.flatMap(g => g.items).find(item => item.key === 'dreamTopics');
  assert.ok(row, 'dream flag is in the catalog');
  assert.equal(row.number, '58');
  const b = new Brain({ seed: 7 });
  assert.equal(b.settings.features.dreamTopics, true);
  assert.equal(featureReadout(b, 'dreamTopics'), 'on · 0 dreams');
  b.dreamUp({ seed: 1, now: T0 });
  assert.match(featureReadout(b, 'dreamTopics'), /^on · 1 dream/);
  b.setFeature('dreamTopics', false);
  assert.match(featureReadout(b, 'dreamTopics'), /^off · 1 dream/);
  const off = learnedBrain(50);
  off.dreamUp({ seed: 2, now: T1 });
  off.setFeature('dreamTopics', false);
  const refused = off.dreamUp({ seed: 3, now: T2 });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'feature-off');
  assert.equal(off.knowledgeSearch({ query: '', kind: 'dream' }).items.length, 1, 'existing dreams stay readable when the flag is off');
  assert.equal(KNOWLEDGE_KINDS.includes('dream'), true);
  assert.equal(KNOWLEDGE_KIND_LABELS.dream, 'Dream');

  assert.ok(html.includes('id="dreamOpen"'));
  const extrasStart = html.indexOf('<div id="extras"');
  const extrasEnd = html.indexOf('</div>', extrasStart);
  const extras = html.slice(extrasStart, extrasEnd);
  assert.ok(extras.includes('id="dreamOpen"'), 'dream action sits in the + menu');
  const dreamButtonAt = html.indexOf('id="dreamOpen"');
  const tagStart = html.lastIndexOf('<button', dreamButtonAt);
  const tagEnd = html.indexOf('</button>', dreamButtonAt);
  const tag = html.slice(tagStart, tagEnd + '</button>'.length);
  assert.match(tag, /<use href="#i-[a-z-]+"/, 'dream action has a readable icon');
  assert.match(tag, /aria-label="[^"]+"/, 'dream action has an accessible name');
  assert.ok(html.includes('<symbol id="i-sparkles"'), 'dream icon symbol exists');
  assert.ok(html.includes('id="dreamDialog"'));
  assert.ok(html.includes('id="dreamThreadMessages"'));
  assert.ok(html.includes('id="dreamReplyForm"'));
  assert.ok(html.includes('id="dreamAnother"'));
  assert.ok(html.includes('id="dreamDelete"'));
  assert.ok(html.includes('id="dreamDeleteConfirm"'));
  assert.ok(html.includes('id="dreamDeleteConfirmButton"'));
  const knowledgeFilter = html.match(/<button[^>]*class="knowledge-filter"[^>]*data-kind="dream"[^>]*>/)?.[0] || '';
  assert.ok(knowledgeFilter, 'Knowledge panel has a dream filter');
  const dialogStart = html.indexOf('<dialog id="dreamDialog"');
  const dialogEnd = html.indexOf('</dialog>', dialogStart);
  const dialog = html.slice(dialogStart, dialogEnd);
  assert.ok(!dialog.includes('—'), 'dream dialog has no em dash');
  assert.ok(!dialog.includes('&mdash;'), 'dream dialog has no em dash entity');
  const dialogButtons = dialog.split('<button').slice(1);
  assert.ok(dialogButtons.length >= 6, 'dream dialog has close, reply, another, delete and confirm buttons');
  for (const part of dialogButtons) {
    assert.match(part.slice(0, part.indexOf('</button>')), /<use href="#i-[a-z-]+"/, 'every dream dialog button has a readable icon');
  }
  assert.match(uiSource, /dreamUp\(/, 'UI calls dreamUp');
  assert.match(uiSource, /respondInDream\(/, 'UI continues dream threads through the brain');
  assert.match(uiSource, /deleteDream\([^)]*confirmed: true/, 'UI deletes a dream only after a clear confirm');
  assert.match(uiSource, /dreamTopics/, 'UI reads the dream flag');
  assert.match(css, /\.dream-dialog[^{]*\{[^}]*overflow-wrap:anywhere/, 'dream dialog wraps on a phone');
  assert.match(css, /\.dream-actions button\{[^}]*min-height:40px/, 'dream buttons keep 40px touch targets');
});
