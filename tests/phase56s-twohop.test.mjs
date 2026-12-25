import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

function teach(brain, ...stmts) {
  for (const s of stmts) brain.teach({ input: s, replyText: 'ok' });
}

test('two-hop owner location', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'the car belongs to ana', 'ana lives in lima');
  assert.equal(b.respond('where does the owner of the car live?', { seed: 2 }).text, 'lima');
  assert.equal(b.respond("which city is the car's owner in?", { seed: 2 }).text, 'lima');
});

test('two-hop owner job', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'the shop is owned by ben', "ben's job is baker");
  assert.equal(b.respond("what is the job of the shop's owner?", { seed: 2 }).text, 'baker');
});

test('two-hop owner name', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'the kite belongs to cara', 'cara is called carla');
  assert.equal(b.respond('what is the owner of the kite called?', { seed: 2 }).text, 'carla');
});

test('two-hop location chain', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'the mill is in york', 'york is in england');
  assert.equal(b.respond('which country is the mill in?', { seed: 2 }).text, 'england');
});

test('two-hop abstains on missing second hop', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'the car belongs to ana');
  const m = b.respond('where does the owner of the car live?', { seed: 2 });
  assert.ok(String(m.text).includes("doesn't know"));
});

test('two-hop abstains on ambiguous owner', () => {
  const b = new Brain({ seed: 1 });
  teach(b, 'the car belongs to ana', 'the car belongs to bob', 'ana lives in lima');
  const m = b.respond('where does the owner of the car live?', { seed: 2 });
  assert.ok(String(m.text).includes("doesn't know"));
});

test('two-hop fresh brain abstains', () => {
  const b = new Brain({ seed: 1 });
  const m = b.respond('where does the owner of the car live?', { seed: 2 });
  assert.ok(String(m.text).includes("doesn't know"));
});
