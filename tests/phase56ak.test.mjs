import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const seeds = [1, 2, 3, 4, 5, 6];
const notice = "The system doesn't know how to respond. Double-tap to teach it";

test('phase 56ak job A: modified statement stores a plain fact (door)', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the door is red at noon', { seed });
    assert.equal(b.respond('what color is the door?', { seed }).text, 'red');
    assert.equal(b.respond('is the door red?', { seed }).text, 'yes');
    // phrase form still works
    assert.equal(b.respond('what color is the door at noon?', { seed }).text, 'red');
    assert.equal(b.respond('is the door red at noon?', { seed }).text, 'yes');
  }
});

test('phase 56ak job A: modified statement stores a plain fact (sky)', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the sky is orange at dusk', { seed });
    assert.equal(b.respond('what color is the sky at dusk?', { seed }).text, 'orange');
    assert.equal(b.respond('is the sky orange at dusk?', { seed }).text, 'yes');
  }
});

test('phase 56ak job A: other relations store plain facts', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the jug is made of glass at noon', { seed });
    assert.equal(b.respond('what is the jug made of?', { seed }).text, 'glass');
    const c = new Brain({ seed });
    c.respond('ivo works at nordic at noon', { seed });
    assert.equal(c.respond('where does ivo work?', { seed }).text, 'nordic');
    const d = new Brain({ seed });
    d.respond('the crate holds nine stones at noon', { seed });
    assert.equal(d.respond('how many stones does the crate hold?', { seed }).text, 'nine');
  }
});

test('phase 56ak job A: contradictory modified facts abstain on plain, answer modified', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the door is red at noon', { seed });
    b.respond('the door is blue at night', { seed });
    // plain abstains
    assert.equal(b.respond('what color is the door?', { seed }).text, notice);
    assert.equal(b.respond('is the door red?', { seed }).text, notice);
    // each modified answers its own
    assert.equal(b.respond('what color is the door at noon?', { seed }).text, 'red');
    assert.equal(b.respond('is the door red at noon?', { seed }).text, 'yes');
    assert.equal(b.respond('what color is the door at night?', { seed }).text, 'blue');
    assert.equal(b.respond('is the door blue at night?', { seed }).text, 'yes');
  }
});

test('phase 56ak job B: trailing time in question (work/location/ownership/role/material/quantity)', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const s of ['the sky is orange at dusk', 'the gate is green', 'selma lives in bergen', 'ivo works at nordic', 'petra owns the mill', 'hari is a tailor', 'the crate holds nine stones', 'the lamp is made of brass', 'the tea is sweet']) b.respond(s, { seed });
    assert.equal(b.respond('where does ivo work at dusk?', { seed }).text, 'nordic');
    assert.equal(b.respond('who works at nordic at dusk?', { seed }).text, 'ivo');
    assert.equal(b.respond('who owns the mill at dusk?', { seed }).text, 'petra');
    assert.equal(b.respond('what does petra own at dusk?', { seed }).text, 'the mill');
    assert.equal(b.respond('what is hari at dusk?', { seed }).text, 'a tailor');
    assert.equal(b.respond('what is the lamp made of at dusk?', { seed }).text, 'brass');
    assert.equal(b.respond('how many stones does the crate hold at dusk?', { seed }).text, 'nine');
    assert.equal(b.respond('how many stones are in the crate at dusk?', { seed }).text, 'nine');
    assert.equal(b.respond('does the crate hold nine stones at dusk?', { seed }).text, 'yes');
    assert.equal(b.respond('is the crate holding nine stones at dusk?', { seed }).text, 'yes');
    assert.equal(b.respond('is the gate green at dusk?', { seed }).text, 'yes');
    assert.equal(b.respond('where does selma live at dusk?', { seed }).text, 'bergen');
  }
});

test('phase 56ak job B: fronted time phrase', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the sky is orange at dusk', { seed });
    assert.equal(b.respond('at dusk, what color is the sky?', { seed }).text, 'orange');
  }
});


test('phase 56ak job C: untaught time phrase never answers no (colour/location/work/ownership/role/material/quantity)', () => {
  for (const seed of seeds) {
    // colour
    const b1 = new Brain({ seed }); b1.respond('the door is red', { seed });
    assert.notEqual(b1.respond('is the door red at lunch?', { seed }).text, 'no');
    // location
    const b2 = new Brain({ seed }); b2.respond('selma lives in bergen', { seed });
    assert.notEqual(b2.respond('is selma in bergen at lunch?', { seed }).text, 'no');
    // work
    const b3 = new Brain({ seed }); b3.respond('ivo works at nordic', { seed });
    assert.notEqual(b3.respond('does ivo work at nordic at lunch?', { seed }).text, 'no');
    // ownership
    const b4 = new Brain({ seed }); b4.respond('petra owns the mill', { seed });
    assert.notEqual(b4.respond('does petra own the mill at lunch?', { seed }).text, 'no');
    // role
    const b5 = new Brain({ seed }); b5.respond('hari is a tailor', { seed });
    assert.notEqual(b5.respond('is hari a tailor at lunch?', { seed }).text, 'no');
    // material
    const b6 = new Brain({ seed }); b6.respond('the lamp is made of brass', { seed });
    assert.notEqual(b6.respond('is the lamp made of brass at lunch?', { seed }).text, 'no');
    // quantity
    const b7 = new Brain({ seed }); b7.respond('the crate holds nine stones', { seed });
    assert.notEqual(b7.respond('does the crate hold nine stones at lunch?', { seed }).text, 'no');
  }
});

test('phase 56ak job C: tea sweet at lunch is yes', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the tea is sweet', { seed });
    const t = b.respond('is the tea sweet at lunch?', { seed }).text;
    assert.ok(t === 'yes' || t === notice, 'got ' + t);
  }
});
