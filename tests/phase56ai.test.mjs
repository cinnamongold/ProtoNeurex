import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const seeds = [1, 2, 3, 4, 5, 6];
const notice = "The system doesn't know how to respond. Double-tap to teach it";
const story = [
  'selma lives in bergen', 'the lamp is brass', 'ivo works at nordic',
  'petra owns the mill', 'hari is a tailor', 'the meeting is at noon',
  'the crate holds nine stones', 'the gate is green',
  'boris works at hilton', 'zara owns the boat'
];

test('phase 56ai job A: role value choices name the value only', () => {
  for (const seed of seeds) {
    let b = new Brain({ seed });
    for (const s of story) b.respond(s, { seed });
    b.respond('nina is a baker', { seed });
    b.respond('hari is a tailor', { seed });
    assert.equal(b.respond('who works as a tailor, hari or boris?', { seed }).text, 'hari');
    assert.equal(b.respond('who is a baker, nina or zara?', { seed }).text, 'nina');
    assert.equal(b.respond('what is hari, a tailor or a baker?', { seed }).text, 'a tailor');
  }
});

test('phase 56ai job B: ownership and work choices name the value', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const s of story) b.respond(s, { seed });
    assert.equal(b.respond('who owns the mill, petra or zara?', { seed }).text, 'petra');
    assert.equal(b.respond('what does petra own, the mill or the boat?', { seed }).text, 'the mill');
    assert.equal(b.respond('where does ivo work, nordic or hilton?', { seed }).text, 'nordic');
    assert.equal(b.respond('who works at hilton, ivo or boris?', { seed }).text, 'boris');
  }
});

test('phase 56ai job C: contractions are rhetorical yes answers', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const s of story) b.respond(s, { seed });
    b.respond('nina is a baker', { seed });
    assert.equal(b.respond("isn't the gate green?", { seed }).text, 'yes');
    assert.equal(b.respond("isn't ivo at nordic?", { seed }).text, 'yes');
    assert.equal(b.respond("isn't the lamp brass?", { seed }).text, 'yes');
    assert.equal(b.respond("isn't the meeting at noon?", { seed }).text, 'yes');
    assert.equal(b.respond("isn't nina a baker?", { seed }).text, 'yes');
    assert.equal(b.respond('is the gate green?', { seed }).text, 'yes');
    assert.equal(b.respond('is hari a tailor?', { seed }).text, 'yes');
    assert.equal(b.respond('is hari a baker?', { seed }).text, 'no');
    assert.equal(b.respond("isn't petra the owner of the mill?", { seed }).text, notice);
  }
});

test('phase 56ai job D: role phrasings and possessives answer the role', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('hari is a tailor', { seed });
    b.respond('hans is a nurse', { seed });
    b.respond('lena is a nurse', { seed });
    b.respond('agnes is a cook', { seed });
    assert.equal(b.respond('what is the job of hari?', { seed }).text, 'a tailor');
    assert.equal(b.respond('hari works as what?', { seed }).text, 'a tailor');
    assert.equal(b.respond("what is agnes' job?", { seed }).text, 'a cook');
    assert.equal(b.respond("what is hans's job?", { seed }).text, 'a nurse');
    assert.equal(b.respond("what is lena's job?", { seed }).text, 'a nurse');
    assert.equal(b.respond('what is hans?', { seed }).text, 'a nurse');
    assert.equal(b.respond('what job does hari have?', { seed }).text, 'a tailor');
    assert.equal(b.respond('what does hari work as?', { seed }).text, 'a tailor');
    assert.equal(b.respond('who works as a tailor?', { seed }).text, 'hari');
  }
});

test('phase 56ai job E: trailing in the story is stripped from who questions', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('nina is a baker', { seed });
    assert.equal(b.respond('who is a baker in the story?', { seed }).text, 'nina');
  }
});

test('phase 56ai where choice still works', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('selma lives in bergen', { seed });
    assert.equal(b.respond('where does selma live, bergen or oslo?', { seed }).text, 'bergen');
    assert.equal(b.respond('where does selma live, bergen or turku?', { seed }).text, 'bergen');
    assert.equal(b.respond('where does selma live, oslo or turku?', { seed }).text, notice);
  }
});