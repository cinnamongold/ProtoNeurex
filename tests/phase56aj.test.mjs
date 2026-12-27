import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const seeds = [1, 2, 3, 4, 5, 6];
const notice = "The system doesn't know how to respond. Double-tap to teach it";

const story = [
  'selma lives in bergen', 'the lamp is brass', 'ivo works at nordic',
  'petra owns the mill', 'hari is a tailor', 'the meeting is at noon',
  'the crate holds nine stones', 'the gate is green',
  'boris works at hilton', 'zara owns the boat', 'nina is a baker'
];

test('phase 56aj job A: property questions recall the stored value', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the tea is sweet', { seed });
    b.respond('the soup is hot', { seed });
    assert.equal(b.respond('What is the tea like?', { seed }).text, 'sweet');
    assert.equal(b.respond('What is the soup like?', { seed }).text, 'hot');
    assert.equal(b.respond('Sweet, what is the tea like?', { seed }).text, 'sweet');
    assert.equal(b.respond('Hot, what is the soup like?', { seed }).text, 'hot');
  }
});

test('phase 56aj job B: ownership object-side question', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const s of story) b.respond(s, { seed });
    assert.equal(b.respond('who owns the mill?', { seed }).text, 'petra');
    assert.equal(b.respond('what does petra own?', { seed }).text, 'the mill');
    assert.equal(b.respond('what does zara own?', { seed }).text, 'the boat');
  }
});

test('phase 56aj job C: wrong work value answers no', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const s of story) b.respond(s, { seed });
    assert.equal(b.respond('is ivo at nordic?', { seed }).text, 'yes');
    assert.equal(b.respond('is ivo at hilton?', { seed }).text, 'no');
    assert.equal(b.respond("isn't ivo at hilton?", { seed }).text, 'no');
    assert.equal(b.respond('does ivo work at hilton?', { seed }).text, 'no');
  }
});

test('phase 56aj job D: three-option place choice', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const s of story) b.respond(s, { seed });
    assert.equal(b.respond('where does selma live, bergen or oslo?', { seed }).text, 'bergen');
    assert.equal(b.respond('where does selma live, oslo, bergen or lima?', { seed }).text, 'bergen');
    assert.equal(b.respond('who works as a tailor, hari, boris or nina?', { seed }).text, 'hari');
    assert.equal(b.respond('how many stones does the crate hold, ten, nine or eleven?', { seed }).text, 'nine');
    assert.equal(b.respond('what colour is the gate, red, blue or green?', { seed }).text, 'green');
  }
});

test('phase 56aj job E: property yes/no closed world', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the tea is sweet', { seed });
    assert.equal(b.respond('is the tea sweet?', { seed }).text, 'yes');
    assert.equal(b.respond('is the tea sour?', { seed }).text, 'no');
  }
});

test('phase 56aj job A: reordered property trailing clause', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the tea is sweet', { seed });
    assert.equal(b.respond('Sweet, what is the tea like?', { seed }).text, 'sweet');
  }
});

test('phase 56aj unknown property stays notice', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    assert.equal(b.respond('is the tea sweet?', { seed }).text, notice);
  }
});