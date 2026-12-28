import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const seeds = [1, 2, 3, 4, 5, 6];

function story(b, seed) {
  ['selma lives in bergen', 'the lamp is brass', 'ivo works at nordic', 'petra owns the mill', 'hari is a tailor', 'the meeting is at noon', 'the crate holds nine stones']
    .forEach(f => b.respond(f, { seed }));
}

test('phase 56ad job A: -ing disjunction for work, location and role', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    story(b, seed);
    // work
    assert.equal(b.respond('is ivo working at nordic or acme?', { seed }).text, 'at nordic');
    assert.equal(b.respond('is ivo working at acme or nordic?', { seed }).text, 'at nordic');
    assert.equal(b.respond('is ivo working at acme or berlin?', { seed }).text, 'no');
    // location
    assert.equal(b.respond('is selma living in oslo or bergen?', { seed }).text, 'in bergen');
    assert.equal(b.respond('is selma living in bergen or oslo?', { seed }).text, 'in bergen');
    assert.equal(b.respond('is selma living in oslo or turku?', { seed }).text, 'no');
    // role
    assert.equal(b.respond('is hari being a baker or a tailor?', { seed }).text, 'a tailor');
    assert.equal(b.respond('is hari being a tailor or a baker?', { seed }).text, 'a tailor');
    assert.equal(b.respond('is hari being a baker or a nurse?', { seed }).text, 'no');
  }
});

test('phase 56ad job B: closed-world consistency across relations', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    story(b, seed);
    // colour
    assert.equal(b.respond('is the lamp brass?', { seed }).text, 'yes');
    assert.equal(b.respond('is the lamp iron?', { seed }).text, 'no');
    assert.equal(b.respond('is the lamp round?', { seed }).text, SYSTEM_NOTICE_TEXT);
    // location
    assert.equal(b.respond('is selma in bergen?', { seed }).text, 'yes');
    assert.equal(b.respond('is selma in oslo?', { seed }).text, 'no');
    assert.equal(b.respond('is selma a baker?', { seed }).text, SYSTEM_NOTICE_TEXT);
    // role
    assert.equal(b.respond('is hari a tailor?', { seed }).text, 'yes');
    assert.equal(b.respond('is hari a baker?', { seed }).text, 'no');
    assert.equal(b.respond('is hari in oslo?', { seed }).text, SYSTEM_NOTICE_TEXT);
    // ownership
    assert.equal(b.respond('is the mill owned by petra?', { seed }).text, 'yes');
    assert.equal(b.respond('is the mill owned by ivo?', { seed }).text, 'no');
    assert.equal(b.respond('is the mill brass?', { seed }).text, SYSTEM_NOTICE_TEXT);
    // material
    assert.equal(b.respond('is the lamp brass?', { seed }).text, 'yes');
    assert.equal(b.respond('is the lamp iron?', { seed }).text, 'no');
    assert.equal(b.respond('is the lamp round?', { seed }).text, SYSTEM_NOTICE_TEXT);
    // time
    assert.equal(b.respond('is the meeting at noon?', { seed }).text, 'yes');
    assert.equal(b.respond('is the meeting at midnight?', { seed }).text, 'no');
    assert.equal(b.respond('is the meeting blue?', { seed }).text, SYSTEM_NOTICE_TEXT);
  }
});

test('phase 56ad job C: quantity yes/no and disjunction', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    story(b, seed);
    assert.equal(b.respond('does the crate hold nine stones?', { seed }).text, 'yes');
    assert.equal(b.respond('does the crate hold ten stones?', { seed }).text, 'no');
    assert.equal(b.respond('does the crate hold nine or ten stones?', { seed }).text, 'nine stones');
  }
});
