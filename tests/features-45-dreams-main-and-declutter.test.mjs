import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Brain } from '../src/brain.js';
import { parseBrainFile, exportBrainFile, replaceBrainFile } from '../src/brainfile.js';
import { FEATURE_KEYS } from '../src/features.js';

const T0 = '2026-12-21T10:00:00.000Z';
const T1 = '2026-12-21T10:05:00.000Z';
const T2 = '2026-12-21T10:10:00.000Z';
const clone = x => JSON.parse(JSON.stringify(x));

function learnedBrain(seed = 45) {
  const b = new Brain({ seed });
  b.teach({ input: 'the lantern is blue', replyText: 'the lantern glows blue', now: T0 });
  b.teach({ input: 'the river carries a silver stone', replyText: 'the river runs cold', now: T0 });
  b.teach({ input: 'mira keeps a red feather in the box', replyText: 'the feather is soft', now: T0 });
  b.teach({ input: 'the quiet garden has six green pots', replyText: 'the garden smells fresh', now: T0 });
  b.teach({ input: 'kora is a bird', replyText: 'kora is a bird', now: T0 });
  b.teach({ input: 'the kora stone is heavier than the veko feather', replyText: 'the kora stone is heavier', now: T0 });
  b.teach({ input: 'the kora stone weighs 12 kg', replyText: '12 kg', now: T0 });
  return b;
}

test('phase 45 a dream in main chat adds one marked message and defaults to off', () => {
  const b = learnedBrain();
  assert.equal(b.settings.features.dreamsInSeparateMenu, false);
  const before = clone(b.chat);
  const res = b.dreamUp({ seed: 11, now: T1 });
  assert.equal(res.ok, true, res.message || '');
  assert.equal(b.chat.length, before.length + 1, 'one dream message enters the main log');
  const msg = b.chat[b.chat.length - 1];
  assert.equal(msg.dream, true);
  assert.equal(msg.dreamTopic, true);
  assert.equal(msg.dreamId, res.dream.id);
  assert.ok(Array.isArray(msg.sources) && msg.sources.length >= 2);
});

test('phase 45 replying to a main-chat dream uses normal rules', () => {
  const plain = learnedBrain(46);
  const withDream = learnedBrain(46);
  withDream.dreamUp({ seed: 4, now: T1 });
  const q = 'the lantern is blue';
  const a = plain.respond(q, { seed: 3, now: T2 }).text;
  const b = withDream.respond(q, { seed: 3, now: T2 }).text;
  assert.equal(b, a, 'normal reply stays the same with a dream in the log');
  const unknown = withDream.respond('what is the moon made of?', { seed: 3, now: T2 });
  assert.equal(unknown.abstained, true, 'abstention still works after a dream');
});

test('phase 45 separate-menu mode works and toggling keeps dreams readable', () => {
  const b = learnedBrain();
  b.setFeature('dreamsInSeparateMenu', true);
  const before = clone(b.chat);
  const res = b.dreamUp({ seed: 7, now: T1 });
  assert.equal(res.ok, true, res.message || '');
  assert.deepEqual(b.chat, before, 'separate mode keeps the dream out of main chat');
  assert.equal(b.respondInDream(res.dream.id, 'the lantern is blue', { seed: 2, now: T2 }).ok, true);

  b.setFeature('dreamsInSeparateMenu', false);
  assert.equal(b.dreams().length, 1, 'the dream survives toggling off');
  assert.equal(b.deleteDream(res.dream.id).reason, 'confirm-required');
  assert.equal(b.deleteDream(res.dream.id, { confirmed: true }).ok, true);
  assert.equal(b.dreams().length, 0);
});

test('phase 45 readable brain file round trip keeps main and separate dreams', () => {
  const b = learnedBrain();
  b.dreamUp({ seed: 3, now: T1 }); // main-chat dream
  b.setFeature('dreamsInSeparateMenu', true);
  const separate = b.dreamUp({ seed: 9, now: T1 });
  assert.equal(separate.ok, true);
  b.respondInDream(separate.dream.id, 'the lantern is blue', { seed: 2, now: T2 });

  const text = exportBrainFile(b, { now: T2 });
  const parsed = parseBrainFile(text);
  assert.equal(parsed.ok, true, parsed.message || '');
  const replaced = replaceBrainFile(b, parsed, { confirmed: true, now: T2 });
  assert.equal(replaced.ok, true, replaced.message || '');
  assert.equal(replaced.brain.dreams().length, b.dreams().length);
  assert.deepEqual(replaced.brain.chat, b.chat, 'main chat dreams survive import');
});

test('phase 45 header is decluttered at phone width', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const topbarStart = html.indexOf('<header class="topbar">');
  const topbarEnd = html.indexOf('</header>', topbarStart);
  const topbar = html.slice(topbarStart, topbarEnd);
  const headerButtons = [...topbar.matchAll(/<button\\b/g)].length;
  assert.equal(headerButtons, 0, 'header keeps no action buttons on a phone');
  assert.ok(html.includes('id="moreButton"'), 'one tidy menu still opens every action');
  assert.ok(!html.includes('class="bar-actions"'), 'old header button row is gone');
});

test('phase 45 pre-44 readable file imports with an empty dream list', () => {
  const b = learnedBrain();
  const text = exportBrainFile(b, { now: T2 });
  const obj = JSON.parse(text);
  delete obj.dreams;
  delete obj.counts.dreams;
  if (obj.exactState) delete obj.exactState.dreams;
  const parsed = parseBrainFile(JSON.stringify(obj));
  assert.equal(parsed.ok, true, parsed.message || '');
  assert.equal(parsed.summary.counts.dreams, 0, 'import summary says zero dreams');
  const replaced = replaceBrainFile(b, parsed, { confirmed: true, now: T2 });
  assert.equal(replaced.ok, true, replaced.message || '');
  assert.equal(replaced.brain.dreams().length, 0);
});