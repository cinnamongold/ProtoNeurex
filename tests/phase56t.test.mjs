import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const NOTICE = "doesn't know";

function teachKind(brain, input, wording) {
  const m = brain.respond(input, { seed: 7 });
  const res = brain.fixAnswer({ messageId: m.id, text: wording });
  assert.equal(res.ok, true);
  return m;
}

test('Job A: greeting correction teaches greeting wording', () => {
  const b = new Brain({ seed: 1337 });
  const m = b.respond('hi', { seed: 7 });
  assert.ok(String(m.text).includes(NOTICE));
  teachKind(b, 'hi', 'hey nico');
  const again = b.respond('hi', { seed: 7 });
  assert.ok(!String(again.text).includes(NOTICE));
  assert.equal(again.text.toLowerCase().replace(/[^a-z ]/g, '').trim(), 'hey nico');
  const reworded = b.respond('hi friend', { seed: 7 });
  assert.ok(!String(reworded.text).includes(NOTICE));
  assert.equal(reworded.text.toLowerCase().replace(/[^a-z ]/g, '').trim(), 'hey nico');
});

test('Job A: feeling correction teaches feeling wording', () => {
  const b = new Brain({ seed: 1337 });
  teachKind(b, 'i am sad', 'cheer up');
  const again = b.respond('i am sad', { seed: 7 });
  assert.ok(!String(again.text).includes(NOTICE));
  assert.equal(again.text.toLowerCase().replace(/[^a-z ]/g, '').trim(), 'cheer up');
  const reworded = b.respond('i feel bad', { seed: 7 });
  assert.ok(!String(reworded.text).includes(NOTICE));
  assert.equal(reworded.text.toLowerCase().replace(/[^a-z ]/g, '').trim(), 'cheer up');
});

test('Job A: acknowledge correction teaches acknowledge wording', () => {
  const b = new Brain({ seed: 1337 });
  teachKind(b, 'thanks', 'noted');
  const again = b.respond('thanks', { seed: 7 });
  assert.ok(!String(again.text).includes(NOTICE));
  assert.equal(again.text.toLowerCase().replace(/[^a-z ]/g, '').trim(), 'noted');
  const reworded = b.respond('thank you', { seed: 7 });
  assert.ok(!String(reworded.text).includes(NOTICE));
  assert.equal(reworded.text.toLowerCase().replace(/[^a-z ]/g, '').trim(), 'noted');
});

test('Job A: statement correction teaches acknowledge wording', () => {
  const b = new Brain({ seed: 1337 });
  teachKind(b, 'the box is red', 'got it');
  const again = b.respond('the box is red', { seed: 7 });
  assert.ok(!String(again.text).includes(NOTICE));
  assert.equal(again.text.toLowerCase().replace(/[^a-z ]/g, '').trim(), 'got it');
  const reworded = b.respond('the car is blue', { seed: 7 });
  assert.ok(!String(reworded.text).includes(NOTICE));
  assert.equal(reworded.text.toLowerCase().replace(/[^a-z ]/g, '').trim(), 'got it');
});

test('Job A: story correction teaches acknowledge wording', () => {
  const b = new Brain({ seed: 1337 });
  teachKind(b, 'once upon a time the box was red', 'story noted');
  const again = b.respond('once upon a time the box was red', { seed: 7 });
  assert.ok(!String(again.text).includes(NOTICE));
  assert.equal(again.text.toLowerCase().replace(/[^a-z ]/g, '').trim(), 'story noted');
  const reworded = b.respond('a long time ago there was a box', { seed: 7 });
  assert.ok(!String(reworded.text).includes(NOTICE));
  assert.equal(reworded.text.toLowerCase().replace(/[^a-z ]/g, '').trim(), 'story noted');
});

test('Job A: unknown turn stays on does-not-know', () => {
  const b = new Brain({ seed: 1337 });
  const m = b.respond('xyzzy plugh', { seed: 7 });
  assert.ok(String(m.text).includes(NOTICE));
  const res = b.fixAnswer({ messageId: m.id, text: 'no idea' });
  assert.equal(res.ok, true);
  assert.equal(res.replyKind, 'does-not-know');
});

test('Job B: ambiguous owner link abstains', () => {
  const b = new Brain({ seed: 1 });
  for (const s of ['the cello is owned by pia', 'the cello is owned by ruben', 'pia lives in tromso', 'ruben lives in bergen']) {
    b.respond(s, { seed: 2 });
  }
  const m = b.respond('where does the owner of the cello live?', { seed: 2 });
  assert.ok(String(m.text).includes(NOTICE));
});

test('Job B: what city does the owner live in', () => {
  const b = new Brain({ seed: 1 });
  for (const s of ['the violin is owned by noor', 'noor lives in oslo']) b.respond(s, { seed: 2 });
  assert.equal(b.respond('what city does the owner of the violin live in?', { seed: 2 }).text, 'oslo');
});

test('Job B: job reads works as', () => {
  const b = new Brain({ seed: 1 });
  for (const s of ['the bakery is owned by sven', 'sven works as a joiner']) b.respond(s, { seed: 2 });
  assert.equal(b.respond("what is the job of the bakery's owner?", { seed: 2 }).text, 'joiner');
});

test('Job B: weighs more/less than opens mass comparison', () => {
  const b = new Brain({ seed: 1 });
  for (const s of ['the boulder weighs more than the crate', 'the crate weighs more than the pail']) b.respond(s, { seed: 2 });
  const lighter = b.respond('which is lighter?', { seed: 2 });
  assert.ok(!String(lighter.text).includes(NOTICE));
  const heavier = b.respond('which is heavier?', { seed: 2 });
  assert.ok(!String(heavier.text).includes(NOTICE));
});
