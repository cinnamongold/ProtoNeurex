// Layered replies: circumstance keys, most-specific resolution, ties,
// retention of old layers, flag-off replace behaviour, the layer list reuse
// path, persistence and honesty (layers never change facts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { featureReadout } from '../src/feature-catalog.js';
import {
  LAYER_BOUNDS, emptyLayerState, restoreLayerState, addLayer, resolveLayers,
  parseWhen, momentFrom, layersForInput, countLayers, publicLayer
} from '../src/layers.js';
import { buildDiagnosticsReport } from '../src/ui-helpers.js';

const NIGHT = '2026-01-01T23:00:00.000Z';
const MORN = '2026-01-02T09:00:00.000Z';
const AFT = '2026-01-02T15:00:00.000Z';
const EVE = '2026-01-02T19:00:00.000Z';
const T0 = '2026-06-01T12:00:00.000Z';
const clone = v => JSON.parse(JSON.stringify(v));
const short = msg => ({ text: msg.text, kind: msg.kind, layerUsed: msg.layerUsed, layerTie: msg.layerTie });

test('layered replies flag defaults on, has its own live readout and turns off cleanly', () => {
  const b = new Brain({ seed: 7 });
  assert.equal(b.settings.features.layeredreplies, true);
  assert.equal(featureReadout(b, 'layeredreplies'), 'on · 0 layers');
  b.teach({ input: 'yo', replyText: 'hello one', now: T0 });
  assert.equal(featureReadout(b, 'layeredreplies'), 'on · 1 layer');
  b.teach({ input: 'yo', replyText: 'hello two', when: 'when I ask at night', now: NIGHT });
  assert.equal(featureReadout(b, 'layeredreplies'), 'on · 2 layers');

  const off = new Brain({ seed: 7 });
  off.setFeature('layeredreplies', false);
  assert.equal(featureReadout(off, 'layeredreplies'), 'off · 0 layers');
  off.teach({ input: 'ping', replyText: 'pong', now: T0 });
  const msg = off.respond('ping', { seed: 7, now: T0 });
  assert.equal(msg.text, 'pong');
  assert.equal(msg.layerUsed, undefined, 'flag off uses the old path with no layer metadata');
  assert.equal(off.layerSummary().totalLayers, 0);
  assert.equal(featureReadout(off, 'layeredreplies'), 'off · 0 layers');
  // Off is today's replace behaviour: a fix replaces the stored reply.
  off.fixAnswer({ messageId: msg.id, text: 'pong replaced', now: T0 });
  assert.equal(off.respond('ping', { seed: 7, now: T0 }).text, 'pong replaced');
  assert.equal(off.layerSummary().totalLayers, 0);
});

test('circumstance parser supports time of day, topic, stage and named contexts', () => {
  assert.deepEqual(parseWhen('when I ask at night'), { raw: 'when I ask at night', timeOfDay: 'night', topic: null, stage: null });
  assert.deepEqual(parseWhen('when I ask in the morning'), { raw: 'when I ask in the morning', timeOfDay: 'morning', topic: null, stage: null });
  assert.equal(parseWhen('when I ask in the afternoon').timeOfDay, 'afternoon');
  assert.equal(parseWhen('when I ask in the evening').timeOfDay, 'evening');
  const box = parseWhen('when we talk about the box');
  assert.equal(box.topic, 'box');
  assert.equal(parseWhen('when it is the first exchange').stage, 'first');
  assert.equal(parseWhen('when it is a later exchange').stage, 'later');
  const combined = parseWhen('when we talk about the box at night');
  assert.equal(combined.timeOfDay, 'night');
  assert.equal(combined.topic, 'box');
  assert.equal(parseWhen('plain words without a context'), null);
  // Moment keys use UTC hour buckets and earlier turn topic/stage.
  assert.equal(momentFrom({ now: NIGHT }).timeOfDay, 'night');
  assert.equal(momentFrom({ now: MORN }).timeOfDay, 'morning');
  assert.equal(momentFrom({ now: AFT }).timeOfDay, 'afternoon');
  assert.equal(momentFrom({ now: EVE }).timeOfDay, 'evening');
  const m = momentFrom({ now: MORN, prevText: 'tell me about the box', userTurns: 2 });
  assert.equal(m.stage, 'later');
  assert.equal(m.topic, 'box');
});

test('same message under two circumstances gives two different correct replies', () => {
  const b = new Brain({ seed: 7 });
  b.teach({ input: 'greet me', replyText: 'night reply', when: 'when I ask at night', now: T0 });
  assert.equal(b.respond('greet me', { seed: 7, now: NIGHT }).text, 'night reply');
  const morningMsg = b.respond('greet me', { seed: 7, now: MORN });
  assert.equal(morningMsg.text, 'night reply');
  const fixed = b.fixAnswer({ messageId: morningMsg.id, text: 'morning reply', when: 'when I ask in the morning', now: MORN });
  assert.equal(fixed.ok, true);
  assert.equal(b.respond('greet me', { seed: 7, now: MORN }).text, 'morning reply');
  assert.equal(b.respond('greet me', { seed: 7, now: NIGHT }).text, 'night reply');
  assert.equal(b.layerSummary().totalLayers, 2);

  // Topic context: previous turn decides between box wording and the plain layer.
  const t = new Brain({ seed: 7 });
  t.teach({ input: 'say a thing', replyText: 'plain words', now: T0 });
  t.respond('tell me about the box', { seed: 7, now: T0 });
  const plainMsg = t.respond('say a thing', { seed: 7, now: T0 });
  assert.equal(plainMsg.text, 'plain words');
  t.fixAnswer({ messageId: plainMsg.id, text: 'box words', when: 'when we talk about the box', now: T0 });
  t.respond('tell me about the lamp', { seed: 7, now: T0 });
  assert.equal(t.respond('say a thing', { seed: 7, now: T0 }).text, 'plain words');
  t.respond('tell me about the box', { seed: 7, now: T0 });
  const boxMsg = t.respond('say a thing', { seed: 7, now: T0 });
  assert.equal(boxMsg.text, 'box words');
  assert.match(boxMsg.layerUsed.label, /box/);
  assert.deepEqual(t.layersFor('say a thing').map(l => l.text).sort(), ['box words', 'plain words']);
});

test('a fix or teach keeps older layers stored and usable in their own circumstances', () => {
  const b = new Brain({ seed: 7 });
  b.teach({ input: 'hold the line', replyText: 'alpha words', now: T0 });
  const first = b.respond('hold the line', { seed: 7, now: T0 });
  assert.equal(first.text, 'alpha words');
  b.fixAnswer({ messageId: first.id, text: 'beta words', now: T0 });
  assert.equal(b.respond('hold the line', { seed: 7, now: T0 }).text, 'beta words');
  const second = b.respond('hold the line', { seed: 7, now: T0 });
  b.fixAnswer({ messageId: second.id, text: 'gamma words', now: T0 });
  assert.equal(b.respond('hold the line', { seed: 7, now: T0 }).text, 'gamma words');
  assert.equal(b.layerSummary().totalLayers, 3);
  const texts = b.layersFor('hold the line').map(l => l.text);
  assert.deepEqual(texts.sort(), ['alpha words', 'beta words', 'gamma words']);
  assert.equal(b.store.all().filter(r => !r.withdrawn).length, 1, 'store still holds one active experience');
  assert.equal(b.store.all()[0].originalReply, 'alpha words', 'original reply lineage stays');

  // Teaching the same message in a new named context keeps both contexts.
  const t = new Brain({ seed: 7 });
  t.teach({ input: 'repeat me', replyText: 'box reply', when: 'when we talk about the box', now: T0 });
  t.teach({ input: 'repeat me', replyText: 'lamp reply', when: 'when we talk about the lamp', now: T0 });
  t.respond('tell me about the box', { seed: 7, now: T0 });
  assert.equal(t.respond('repeat me', { seed: 7, now: T0 }).text, 'box reply');
  t.respond('tell me about the lamp', { seed: 7, now: T0 });
  assert.equal(t.respond('repeat me', { seed: 7, now: T0 }).text, 'lamp reply');
  assert.equal(t.layerSummary().totalLayers, 2);
});

test('most specific circumstance wins, then newest layer with the same key', () => {
  const b = new Brain({ seed: 7 });
  b.teach({ input: 'spec', replyText: 'moment plain', now: NIGHT });
  b.teach({ input: 'spec', replyText: 'box night', when: 'when we talk about the box at night', now: NIGHT });
  b.respond('tell me about the box', { seed: 7, now: NIGHT });
  const night = b.respond('spec', { seed: 7, now: NIGHT });
  assert.equal(night.text, 'box night', 'topic+time named key beats the moment layer');
  assert.equal(night.layerUsed.label, 'when we talk about the box at night');
  // A second layer at the same exact key supersedes older wording there.
  b.teach({ input: 'spec', replyText: 'box night newer', when: 'when we talk about the box at night', now: T0 });
  b.respond('tell me about the box', { seed: 7, now: NIGHT });
  assert.equal(b.respond('spec', { seed: 7, now: NIGHT }).text, 'box night newer');
  assert.equal(b.layersFor('spec').length, 3, 'older same-key layer stays stored');
  // Named topic+time beats topic only at night, and topic only stays usable by day.
  const t = new Brain({ seed: 7 });
  t.teach({ input: 'spec two', replyText: 'base two', now: T0 });
  t.respond('tell me about the box', { seed: 7, now: T0 });
  const base = t.respond('spec two', { seed: 7, now: T0 });
  t.fixAnswer({ messageId: base.id, text: 'box only', when: 'when we talk about the box', now: T0 });
  t.respond('tell me about the box', { seed: 7, now: NIGHT });
  const boxMsg = t.respond('spec two', { seed: 7, now: NIGHT });
  assert.equal(boxMsg.text, 'box only');
  t.fixAnswer({ messageId: boxMsg.id, text: 'box night', when: 'when we talk about the box at night', now: NIGHT });
  t.respond('tell me about the box', { seed: 7, now: NIGHT });
  assert.equal(t.respond('spec two', { seed: 7, now: NIGHT }).text, 'box night');
  t.respond('tell me about the box', { seed: 7, now: MORN });
  assert.equal(t.respond('spec two', { seed: 7, now: MORN }).text, 'box only');
});

test('equal disagreeing layers ask one short question and never guess or change facts', () => {
  const b = new Brain({ seed: 7 });
  b.teach({ input: 'what now?', replyText: 'night words', when: 'when I ask at night', now: T0 });
  b.teach({ input: 'what now?', replyText: 'box words', when: 'when we talk about the box', now: T0 });
  b.respond('tell me about the box', { seed: 7, now: NIGHT });
  const tie = b.respond('what now?', { seed: 7, now: NIGHT });
  assert.match(tie.text, /\?$/, 'tie asks a question');
  assert.equal(tie.layerTie.options.length, 2);
  assert.equal(tie.layerUsed, undefined);
  assert.deepEqual(tie.layerTie.options.map(o => o.text).sort(), ['box words', 'night words']);
  assert.equal(tie.layerTie.matchedCount >= 2, true);
  // A more specific layer resolves the tie.
  const fixed = b.fixAnswer({ messageId: tie.id, text: 'both words', when: 'when we talk about the box at night', now: NIGHT });
  assert.equal(fixed.ok, true);
  b.respond('tell me about the box', { seed: 7, now: NIGHT });
  const resolved = b.respond('what now?', { seed: 7, now: NIGHT });
  assert.equal(resolved.text, 'both words');
  assert.equal(resolved.layerTie, undefined);
  assert.equal(resolved.layerUsed.text, 'both words');

  // Resolver unit: equal disagreeing keys tie; an agreeing duplicate picks newest.
  const state = emptyLayerState();
  const m = momentFrom({ now: T0, prevText: '', userTurns: 0 });
  addLayer(state, { input: 'x', text: 'one', when: 'when we talk about the box', moment: m, now: T0 });
  addLayer(state, { input: 'x', text: 'two', when: 'when I ask at night', moment: m, now: T0 });
  assert.equal(resolveLayers(state, 'x', { now: NIGHT, prevText: 'tell me about the box', userTurns: 0 }).status, 'tie');
  assert.equal(resolveLayers(state, 'x', { now: NIGHT, prevText: '', userTurns: 0 }).status, 'win');
});

test('layer list reuse path makes an older layer current again and persists across reload', () => {
  const b = new Brain({ seed: 7 });
  b.teach({ input: 'call', replyText: 'old call', now: T0 });
  const msg = b.respond('call', { seed: 7, now: T0 });
  b.fixAnswer({ messageId: msg.id, text: 'new call', now: T0 });
  assert.equal(b.respond('call', { seed: 7, now: T0 }).text, 'new call');
  const layers = b.layersFor('call');
  const old = layers.find(l => l.text === 'old call');
  assert.ok(old, 'older layer is listed with wording and circumstance');
  const reused = b.useLayer(old.id, { now: T0 });
  assert.equal(reused.ok, true);
  assert.equal(reused.layer.text, 'old call');
  assert.equal(typeof reused.layer.label, 'string');
  assert.ok(reused.layer.label.length > 0, 'public layer exposes a circumstance label');
  assert.equal(b.respond('call', { seed: 7, now: T0 }).text, 'old call', 'tap to use the older layer again');
  assert.ok(b.layerSummary().totalLayers >= 3);

  const snap = b.snapshot();
  const restored = Brain.fromSave(clone(snap));
  assert.equal(restored.layerSummary().totalLayers, b.layerSummary().totalLayers);
  assert.deepEqual(restored.layersFor('call').map(l => l.text), b.layersFor('call').map(l => l.text));
  assert.equal(restored.respond('call', { seed: 7, now: T0 }).text, 'old call');
  const off = clone(snap);
  off.settings.features.layeredreplies = false;
  const offRestored = Brain.fromSave(off);
  assert.equal(offRestored.layerSummary().active, false);
  assert.equal(offRestored.layersFor('call').length, 3, 'layers stay stored while ignored');
  const oldSave = clone(snap);
  delete oldSave.layers;
  const oldLoaded = Brain.fromSave(oldSave);
  assert.equal(oldLoaded.layerSummary().totalLayers, 0, 'old saves load with clean layer defaults');
  assert.equal(oldLoaded.respond('call', { seed: 7, now: T0 }).text, 'new call');
});

test('layers never change facts, conflicts stay refused and missing reply kinds keep the system notice', () => {
  const b = new Brain({ seed: 7 });
  b.teach({ input: 'the kava is blue', replyText: 'blue', now: T0 });
  const ans = b.respond('what color is the kava?', { seed: 7, now: T0 });
  assert.equal(ans.text, 'blue');
  const factBefore = JSON.stringify(b.listFacts());
  const fixed = b.fixAnswer({ messageId: ans.id, text: 'deep blue shade', when: 'when we talk about the box', now: T0 });
  assert.equal(fixed.ok, true);
  assert.equal(JSON.stringify(b.listFacts()), factBefore, 'named layer fix leaves facts exactly unchanged');
  b.respond('tell me about the box', { seed: 7, now: T0 });
  assert.equal(b.respond('what color is the kava?', { seed: 7, now: T0 }).text, 'deep blue shade');
  assert.equal(JSON.stringify(b.listFacts()), factBefore);
  b.respond('tell me about the lamp', { seed: 7, now: T0 });
  assert.equal(b.respond('what color is the kava?', { seed: 7, now: T0 }).text, 'blue');
  assert.equal(b.listFacts()[0].object, 'blue');

  // A conflicting fact is still refused even when a layer exists for another message.
  b.teach({ input: 'the torva is not red', replyText: 'the torva', now: T0 });
  const refused = b.teach({ input: 'the torva is red', replyText: 'red', now: T0 });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'fact-conflict');

  // Unworded reply kind keeps the system notice; double-tap teaching still works.
  const u = new Brain({ seed: 7 });
  const unknown = u.respond('what is the qorb?', { seed: 7 });
  assert.equal(unknown.systemNotice.kind, 'does-not-know');
  const taught = u.fixAnswer({ messageId: unknown.id, text: 'I do not know the qorb yet' });
  assert.equal(taught.ok, true);
  assert.equal(taught.replyKind, 'does-not-know');

  // Auto-learned language never creates fact entries through layers.
  const a = new Brain({ seed: 7 });
  a.respond('the vurn is soft', { seed: 7 });
  const factsBefore = a.listFacts().length;
  a.teach({ input: 'wave hello', replyText: 'wave back', when: 'when we talk about the box', now: T0 });
  a.respond('tell me about the box', { seed: 7, now: T0 });
  a.respond('wave hello', { seed: 7, now: T0 });
  assert.equal(a.listFacts().length, factsBefore, 'layer use stores no new facts');
});

test('layer state is bounded and diagnostics redaction removes layer wording', () => {
  const state = emptyLayerState();
  const m = momentFrom({ now: T0 });
  for (let i = 0; i < LAYER_BOUNDS.maxLayers + 8; i++) {
    addLayer(state, { input: 'bounded ' + i, text: 'reply ' + i, moment: m, now: T0 });
  }
  const capped = Math.min(LAYER_BOUNDS.maxLayers, LAYER_BOUNDS.maxMessages);
  assert.equal(countLayers(state), capped);
  assert.equal(layersForInput(state, 'bounded 0').length, 0, 'oldest layer evicted');
  assert.equal(layersForInput(state, 'bounded ' + (LAYER_BOUNDS.maxLayers + 7)).length, 1);
  const restored = restoreLayerState(clone(state));
  assert.equal(countLayers(restored), capped);
  assert.equal(restoreLayerState({ messages: 'bad' }).messages && Object.keys(restoreLayerState({ messages: 'bad' }).messages).length, 0);

  const b = new Brain({ seed: 7 });
  b.teach({ input: 'secret prompt', replyText: 'secret layer wording', when: 'when I ask at night', now: T0 });
  const msg = b.respond('secret prompt', { seed: 7, now: NIGHT });
  assert.ok(msg.layerUsed, 'stated layer is used');
  const report = buildDiagnosticsReport({
    stats: b.stats(), lastDiagnostics: b.lastDiagnostics, settings: b.settings,
    chat: b.chat, includeChat: false, tokenizer: b.tokenizer, experiences: b.store.all()
  });
  assert.equal(JSON.stringify(report).includes('secret layer wording'), false, 'redacted diagnostics omit layer wording');
  const full = buildDiagnosticsReport({
    stats: b.stats(), lastDiagnostics: b.lastDiagnostics, settings: b.settings,
    chat: b.chat, includeChat: true, tokenizer: b.tokenizer, experiences: b.store.all()
  });
  assert.equal(JSON.stringify(full).includes('secret layer wording'), true);
  assert.ok(publicLayer(msg.layerUsed).label.length > 0);
});
