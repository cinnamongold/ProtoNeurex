// Feature 08: latent grammatical roles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const ROWS = [
  ['kavo rilds ren', 'ren polishes the glim'],
  ['milo rilds tavi', 'tavi polishes the glim'],
  ['sora bants luma', 'luma polishes the glim'],
  ['pico bants nora', 'nora polishes the glim']
];

const clone = x => JSON.parse(JSON.stringify(x));

function trained(seed = 23) {
  const b = new Brain({ seed });
  for (const [input, replyText] of ROWS) b.teach({ input, replyText });
  return b;
}

function fresh(brain, prompt, seed = 1) {
  const b = Brain.fromSave(clone(brain.snapshot()));
  b.chat = [];
  b.recentOutputs = [];
  const msg = b.respond(prompt, { seed });
  const diag = b.lastDiagnostics;
  return { msg, brain: b, texts: (diag.candidates || []).map(c => c.text), cands: diag.candidates || [], roles: diag.roles };
}

function roleCands(r) {
  return r.cands.filter(c => c.origins.includes('latent-role'));
}

test('latent role frames classify closed anchors and open argument roles with provenance', () => {
  const before = new Brain({ seed: 23 });
  assert.equal(before.language.latentRoleSummary(before.language.keyList('zuki rilds vemi')).active.length, 0, 'no role predictions before teaching');
  const b = trained();
  b.language.ensureLatentRoles();
  assert.equal(b.language.roleFrames.length, 1);
  const frame = b.language.roleFrames[0];
  assert.equal(frame.support, 4);
  assert.deepEqual(frame.docIds, ['exp_1', 'exp_2', 'exp_3', 'exp_4']);
  assert.equal(frame.replyPattern, '* polishes the glim');
  const [subject, predicate, object] = frame.roles;
  assert.equal(subject.inputPos, 0);
  assert.equal(subject.kind, 'open-role');
  assert.deepEqual(subject.keys, ['kavo', 'milo', 'pico', 'sora']);
  assert.equal(predicate.kind, 'closed-anchor');
  assert.deepEqual(predicate.keys, ['bants', 'rilds']);
  assert.equal(object.kind, 'mapped-argument');
  assert.deepEqual(object.replyPositions, [0]);
  assert.deepEqual(frame.mapping.map(m => [m.inputPos, m.replyPositions]), [[2, [0]]]);
  const s = b.language.latentRoleSummary(b.language.keyList('zuki rilds vemi'));
  assert.equal(s.mode, 'latent-roles');
  assert.equal(s.active.length, 1);
  assert.equal(s.active[0].prediction.closed.length, 1);
  assert.deepEqual(s.active[0].novelPositions, [0, 2]);
});

test('invented vocabulary in a familiar structure gets a role-based reply only with the feature on', () => {
  const b = trained();
  const on = fresh(b, 'zuki rilds vemi', 2);
  assert.equal(on.msg.text, 'vemi polishes the glim');
  const rc = roleCands(on);
  assert.equal(rc.length, 1);
  assert.ok(rc[0].role && rc[0].role.support === 4 && rc[0].role.docIds.length === 4);
  assert.deepEqual(rc[0].role.novelPositions, [0, 2]);
  assert.equal(rc[0].role.roles[1].kind, 'closed-anchor');
  assert.equal(rc[0].role.roles[2].key, 'vemi');
  assert.equal(on.roles.active.length, 1);
  assert.equal(on.roles.active[0].text, 'vemi polishes the glim');

  const knownSubject = fresh(b, 'zuki rilds ren', 2);
  assert.equal(knownSubject.msg.text, 'ren polishes the glim');
  assert.ok(roleCands(knownSubject).some(c => c.text === 'ren polishes the glim'));

  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('latentRoles', false);
  const rOff = fresh(off, 'zuki rilds vemi', 2);
  assert.equal(roleCands(rOff).length, 0, 'feature off creates no latent-role candidate');
  assert.equal(rOff.texts.includes('vemi polishes the glim'), false, 'feature off cannot fill the invented object role');
  assert.equal(rOff.roles.mode, 'off');
  assert.equal(rOff.roles.active.length, 0);
  assert.equal(rOff.roles.frameCount, 0);
});

test('negative controls: closed role substitutions and swapped roles are rejected', () => {
  const b = trained();
  const controls = [
    'zuki ziffs vemi',      // unseen predicate in the closed anchor role
    'tavi rilds kavo',      // subject and object roles swapped
    'ren rilds kavo',       // object key placed in the subject role
    'kavo rilds kavo',      // same key asked to fill two roles
    'zuki rilds',           // wrong structure length
    'zuki rilds vemi grom'  // extra token
  ];
  for (const prompt of controls) {
    const r = fresh(b, prompt, 4);
    assert.equal(roleCands(r).length, 0, 'no latent-role candidate for: ' + prompt);
    assert.equal(r.roles.active.length, 0, 'no active role frame for: ' + prompt);
  }
  // Known keys in their own roles are not conflicts.
  const ok = fresh(b, 'kavo bants voss', 4);
  assert.ok(roleCands(ok).some(c => c.text === 'voss polishes the glim'), 'unseen object with seen subject/predicate is allowed');
});

test('role predictions and role state survive round trips and toggle persistence', () => {
  const b = trained();
  const keyList = b.language.keyList('zuki rilds vemi');
  const before = b.language.latentRoleSummary(keyList);
  const restored = Brain.fromSave(clone(b.snapshot()));
  const after = restored.language.latentRoleSummary(keyList);
  assert.deepEqual(after, before);
  const t1 = fresh(b, 'zuki rilds vemi', 5);
  const t2 = fresh(restored, 'zuki rilds vemi', 5);
  assert.equal(t1.msg.text, t2.msg.text);
  assert.deepEqual(t1.texts, t2.texts);
  assert.deepEqual(t1.cands.find(c => c.role), t2.cands.find(c => c.role));

  const off = Brain.fromSave(clone(b.snapshot()));
  off.setFeature('latentRoles', false);
  const reloadedOff = Brain.fromSave(clone(off.snapshot()));
  assert.equal(reloadedOff.settings.features.latentRoles, false);
  assert.equal(reloadedOff.language.latentRoleSummary(keyList).mode, 'off');
  assert.equal(reloadedOff.language.roleFrames.length, 0);
});

test('role evidence grows dynamically when a new example is taught', () => {
  const b = trained();
  const before = b.language.latentRoleSummary(b.language.keyList('zuki rilds vemi')).active[0];
  assert.equal(before.support, 4);
  b.teach({ input: 'luma bants voss', replyText: 'voss polishes the glim' });
  const after = b.language.latentRoleSummary(b.language.keyList('zuki rilds vemi'));
  assert.equal(after.active[0].support, 5);
  assert.ok(after.frames[0].docIds.includes('exp_5'));
  assert.ok(after.frames[0].roles[0].keys.includes('luma'));
  assert.ok(after.frames[0].roles[2].keys.includes('voss'));
});
