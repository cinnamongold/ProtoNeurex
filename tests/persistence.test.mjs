import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { Tokenizer } from '../src/tokenizer.js';
import {
  migrateSave, migrateWithRollback, validateSave, developmentScore, shouldReplace,
  BrainStorage, MemoryBackend, exportBackup, importBackup, SAVE_FORMAT, SAVE_VERSION
} from '../src/persistence.js';

function richBrain() {
  const b = new Brain({ seed: 2024 });
  b.teach({ input: 'welcome ivy', replyText: 'glad to see ivy!' });
  b.teach({ input: 'welcome zora', replyText: 'glad to see zora!\n# keep greetings warm' });
  b.respond('welcome ivy', { seed: 9 });
  b.teach({ input: 'glorp', replyText: 'glorp shimmers' });
  return b;
}

test('snapshot and restore keep all learned state', () => {
  const b = richBrain();
  const msg = b.respond('welcome zora', { seed: 4 });
  const fixed = b.fixAnswer({ messageId: msg.id, text: 'welcome back zora!\n# shorter' });
  assert.equal(fixed.ok, true);
  const fixedRec = fixed.record;
  const askInput = fixedRec.input;
  const snap = b.snapshot();
  const restored = Brain.fromSave(JSON.parse(JSON.stringify(snap)));
  const s1 = b.snapshot(), s2 = restored.snapshot();
  assert.deepEqual(s2.experiences, s1.experiences);
  assert.deepEqual(s2.tokenizer, s1.tokenizer);
  assert.deepEqual(s2.neural, s1.neural);
  assert.deepEqual(s2.chat, s1.chat);
  assert.deepEqual(s2.recentOutputs, s1.recentOutputs);
  assert.deepEqual(s2.settings, s1.settings);
  const rec = restored.store.get(fixedRec.id);
  assert.ok(rec.revisions.length >= 2);
  assert.equal(rec.guidance[0].text, 'shorter');
  const others = restored.store.all().filter(r => r.id !== fixedRec.id);
  assert.ok(others.every(r => r.guidance.every(g => g.text !== 'shorter')), 'guidance stays attached to its own experience id');
  // Learned language and correction survive reload. The corrected reply is
  // briefly discouraged right after it was shown, so start a fresh window.
  assert.ok(restored.recentOutputs.includes('welcome back zora'));
  restored.recentOutputs.length = 0;
  const out = restored.respond(askInput, { seed: 3 });
  assert.ok(restored.lastDiagnostics.candidates.some(c => c.text === 'welcome back zora!'));
  assert.ok(out.text.length > 0);
});

test('v1 saves migrate to v4 idempotently and keep vocabulary ids', () => {
  const v1 = {
    format: SAVE_FORMAT, version: 1, created: '2026-01-01T00:00:00.000Z',
    tokenizer: { version: 1, chars: [...'ab c'] },
    legacyWords: ['zorb'],
    experiences: [
      { input: 'hi zorb', reply: 'zorb greets you', count: 3 },
      { input: 'bye', reply: 'safe travels', count: 1 },
      { input: '', reply: 'invalid entry' }
    ],
    chat: [{ role: 'user', text: 'hi zorb' }, { role: 'organism', text: 'zorb greets you', kind: 'locked' }],
    settings: { neuralMode: 'on' }
  };
  const original = JSON.parse(JSON.stringify(v1));
  const r1 = migrateSave(v1);
  assert.deepEqual(v1, original, 'input is not mutated');
  assert.equal(r1.migrated, true);
  assert.equal(r1.save.version, SAVE_VERSION);
  assert.ok(r1.steps.includes('v1->v2') && r1.steps.includes('v2->v3') && r1.steps.includes('v3->v4'));
  assert.equal(r1.save.experiences.records.length, 2, 'invalid entry dropped, valid ones kept');
  const zorbExp = r1.save.experiences.records.find(r => r.input === 'hi zorb');
  assert.equal(zorbExp.support, 3);
  const tk = Tokenizer.from(r1.save.tokenizer);
  assert.equal(tk.byText.get('a').id, 3, 'legacy character ids kept');
  assert.ok(tk.byText.has('zorb'), 'legacy word token present');
  const r2 = migrateSave(r1.save);
  assert.equal(r2.migrated, false);
  assert.deepEqual(r2.save, r1.save, 'migration is idempotent');
  const brain = Brain.fromSave(v1);
  assert.equal(brain.chat.length, 2);
  assert.equal(brain.store.all().find(r => r.input === 'bye').reply, 'safe travels');
  const out = brain.respond('hi zorb', { seed: 2 });
  assert.ok(brain.lastDiagnostics.candidates.some(c => c.text === 'zorb greets you'));
  assert.ok(out.text.length > 0);
});

test('v2 saves migrate to v4 and corrupt saves fail with rollback', () => {
  const b = richBrain();
  const current = b.snapshot();
  const v2 = { ...current, version: 2, migration: { steps: ['v1->v2'] } };
  delete v2.migration.migrated;
  const res = migrateSave(v2);
  assert.equal(res.save.version, 4);
  assert.deepEqual(res.steps, ['v2->v3', 'v3->v4']);
  const again = migrateSave(res.save);
  assert.deepEqual(again.save, res.save);

  const broken = { ...v2, neural: { ...v2.neural, weights: [1, 2, 3] } };
  // Corrupt neural data is replaced by a fresh network in v2->v3 only when invalid,
  // but an unknown version or bad structure must throw.
  const badVersion = { ...current, version: 99 };
  assert.throws(() => migrateSave(badVersion), /Unsupported save version/);
  assert.throws(() => migrateSave({ format: 'Other', version: 1 }), /Unknown save format/);
  const rolled = migrateWithRollback(badVersion);
  assert.equal(rolled.save, null);
  assert.deepEqual(rolled.rollback(), badVersion);
  const ok = migrateWithRollback(v2);
  assert.equal(ok.migrated, true);
  assert.deepEqual(ok.original, v2);
  assert.equal(ok.rollback().version, 2);
  void broken;
});

test('upstream .pnb backups adapt into experiences without losing taught exchanges', () => {
  const upstream = {
    format: 'ProtoNeuronzBrain', schema: 1, created: '2026-02-02T00:00:00.000Z',
    snapshot: {
      version: '0.1.0',
      language: {
        pairs: [
          { q: 'hello', a: 'hi there', prev: '', scope: '' },
          { q: 'what is a flurb', a: 'a test object', prev: '', scope: '' }
        ]
      },
      anchors: [{ q: 'pavo', a: 'ober domi', prev: '', scope: '', count: 4 }],
      vocab: [{ t: 'hello', n: 2 }, { t: 'pavo', n: 1 }, { t: '<end>', n: 1 }],
      chat: [{ role: 'user', text: 'hello' }, { role: 'organism', text: 'hi there', kind: 'locked' }]
    }
  };
  const res = migrateSave(upstream);
  assert.equal(res.save.version, 4);
  assert.ok(res.steps.includes('upstream-pnb->v1'));
  const recs = res.save.experiences.records;
  assert.equal(recs.length, 3);
  assert.ok(recs.some(r => r.input === 'pavo' && r.support === 4));
  assert.ok(res.save.tokenizer.tokens.some(t => t.text === 'pavo'));
  assert.ok(res.save.migration.dropped && res.save.migration.dropped.length > 0, 'dropped legacy state is reported');
  assert.equal(migrateSave(res.save).migrated, false);
});

test('a less-developed save never overwrites a richer one', () => {
  const storage = new BrainStorage(new MemoryBackend());
  const rich = richBrain().snapshot();
  const poor = new Brain().snapshot();
  assert.ok(developmentScore(rich) > developmentScore(poor));
  const first = storage.save(rich);
  assert.equal(first.ok, true);
  const blocked = storage.save(poor);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'less-developed');
  const loaded = storage.load();
  assert.equal(loaded.ok, true);
  assert.equal(loaded.save.experiences.records.length, rich.experiences.records.length);
  const guard = shouldReplace(rich, poor);
  assert.equal(guard.allow, false);
  assert.equal(shouldReplace(null, poor).allow, true);
  assert.equal(shouldReplace(poor, rich).allow, true);
});

test('storage keeps a previous save, rolls back write failures and recovers from corruption', () => {
  const backend = new MemoryBackend();
  const storage = new BrainStorage(backend);
  const b1 = new Brain(); b1.teach({ input: 'a', replyText: 'first reply' });
  const b2 = new Brain(); b2.teach({ input: 'a', replyText: 'first reply' }); b2.teach({ input: 'b', replyText: 'second reply' });
  assert.equal(storage.save(b1.snapshot()).ok, true);
  const s2 = b2.snapshot();
  assert.equal(storage.save(s2).ok, true);
  assert.ok(backend.getItem('pnznext.previous'), 'previous slot kept');
  // Simulated write failure leaves the richer save in place.
  const b3 = new Brain(); b3.teach({ input: 'c', replyText: 'third reply' }); b3.teach({ input: 'd', replyText: 'fourth reply' }); b3.teach({ input: 'e', replyText: 'fifth reply' });
  backend.failNextSet = true;
  const failed = storage.save(b3.snapshot());
  assert.equal(failed.ok, false);
  assert.equal(failed.reason, 'write-failed');
  assert.equal(storage.load().save.experiences.records.length, 2, 'rich save still intact after failure');
  // Corrupt current slot: load falls back to the previous valid slot.
  backend.setItem('pnznext.current', '{not json');
  const recovered = storage.load();
  assert.equal(recovered.ok, true);
  assert.equal(recovered.fromBackup, true);
  assert.equal(recovered.save.experiences.records.length, 1);
});

test('backup export and import round-trip and guard against downgrade', () => {
  const b = richBrain();
  const json = b.toBackupJSON();
  const imported = importBackup(json);
  assert.equal(imported.save.version, 4);
  const restored = Brain.fromSave(imported.save);
  assert.equal(restored.store.all().length, b.store.all().length);
  assert.throws(() => importBackup('not json'), /not valid JSON/);
  assert.throws(() => importBackup(JSON.stringify({ format: SAVE_FORMAT, version: 1, tokenizer: { version: 99 } })), /migrat|tokenizer|Unknown/i);
  const storage = new BrainStorage(new MemoryBackend());
  const guard = storage.importText(JSON.stringify(new Brain().snapshot()), b.snapshot());
  assert.equal(guard.ok, false);
  assert.equal(guard.reason, 'less-developed');
  assert.equal(exportBackup(b.snapshot()).includes('"version": 4'), true);
});

test('legacy storage load migrates a stored v1 save', () => {
  const backend = new MemoryBackend();
  const v1 = {
    format: SAVE_FORMAT, version: 1, created: '2026-01-01T00:00:00.000Z',
    tokenizer: { version: 1, chars: [...'abc'] },
    experiences: [{ input: 'hi', reply: 'hello friend' }]
  };
  backend.setItem('pnznext.current', JSON.stringify(v1));
  const storage = new BrainStorage(backend);
  const loaded = storage.load();
  assert.equal(loaded.ok, true);
  assert.equal(loaded.migrated, true);
  assert.equal(loaded.save.version, 4);
  const brain = Brain.fromSave(loaded.save);
  assert.equal(brain.store.all()[0].reply, 'hello friend');
  assert.equal(validateSave(loaded.save).ok, true);
});

test('v3 saves migrate to v4 with rebuilt correction analyses and normalized new fields', () => {
  const b = richBrain();
  const msg = b.respond('welcome zora', { seed: 9 });
  b.fixAnswer({ messageId: msg.id, text: 'glad to see zora!!' });
  const current = b.snapshot();
  assert.ok(current.version === SAVE_VERSION && SAVE_VERSION === 4);
  const v3 = JSON.parse(JSON.stringify(current));
  v3.version = 3;
  v3.migration = { steps: ['v1->v2', 'v2->v3'] };
  delete v3.unfamiliar;
  delete v3.selfGeneratedTurns;
  for (const r of v3.experiences.records) delete r.corrections;
  const res = migrateSave(v3);
  assert.equal(res.save.version, 4);
  assert.deepEqual(res.steps, ['v3->v4']);
  assert.ok(res.save.migration.steps.includes('v3->v4'));
  assert.deepEqual(res.save.unfamiliar, []);
  assert.equal(res.save.selfGeneratedTurns, 0);
  for (const r of res.save.experiences.records) assert.ok(Array.isArray(r.corrections));
  const corrected = res.save.experiences.records.find(r => r.revisions.length > 1);
  assert.ok(corrected && corrected.corrections.length >= 1, 'lineage becomes a differential analysis');
  assert.equal(corrected.corrections[0].analysis.changed, true);
  assert.ok(Array.isArray(corrected.corrections[0].analysis.spans));
  const tkBefore = Tokenizer.from(v3.tokenizer), tkAfter = Tokenizer.from(res.save.tokenizer);
  for (const t of tkBefore.tokens) assert.equal(tkAfter.byText.get(t.text)?.id, t.id, 'token ids stay stable');
  assert.equal(migrateSave(res.save).migrated, false);

  // New observational fields survive migration when present.
  const v3b = JSON.parse(JSON.stringify(v3));
  v3b.unfamiliar = [{ key: 'zzz', surface: 'zzz', count: 2, contexts: ['x'] }];
  v3b.selfGeneratedTurns = 7;
  const rb = migrateSave(v3b);
  assert.equal(rb.save.unfamiliar.length, 1);
  assert.equal(rb.save.unfamiliar[0].count, 2);
  assert.equal(rb.save.selfGeneratedTurns, 7);

  // Malformed new fields are rejected by validation.
  assert.equal(validateSave({ ...res.save, unfamiliar: [{ key: '', count: 0 }] }).ok, false);
  assert.equal(validateSave({ ...res.save, selfGeneratedTurns: -1 }).ok, false);
  assert.equal(validateSave({ ...res.save, seq: 0 }).ok, false);
  assert.equal(validateSave({ ...res.save, unfamiliar: 'not-an-array' }).ok, false);
  const restored = Brain.fromSave(res.save);
  assert.equal(restored.store.all().length, b.store.all().length);
  assert.ok(restored.language.docs.length > 0);
});
