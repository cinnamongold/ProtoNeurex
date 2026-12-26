import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const seeds = [1, 2, 3, 4, 5, 6];

test('phase 56ag job A: negated quantity yes/no for have/contain/carry', () => {
  for (const seed of seeds) {
    let b = new Brain({ seed });
    b.respond('the crate has nine stones', { seed });
    assert.equal(b.respond('does the crate not have nine stones?', { seed }).text, 'no');
    assert.equal(b.respond('does the crate not have ten stones?', { seed }).text, 'yes');
    assert.equal(b.respond('does the crate have not nine stones?', { seed }).text, 'no');

    b = new Brain({ seed });
    b.respond('the crate contains nine stones', { seed });
    assert.equal(b.respond('does the crate not contain nine stones?', { seed }).text, 'no');
    assert.equal(b.respond('does the crate not contain ten stones?', { seed }).text, 'yes');

    b = new Brain({ seed });
    b.respond('the crate carries nine stones', { seed });
    assert.equal(b.respond('does the crate not carry nine stones?', { seed }).text, 'no');
    assert.equal(b.respond('does the crate not carry ten stones?', { seed }).text, 'yes');

    b = new Brain({ seed });
    b.respond('the crate carries nine stones', { seed });
    assert.equal(b.respond('is the crate carrying nine stones?', { seed }).text, 'yes');
  }
});

test('phase 56ag job B: time yes/no forms', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the meeting is at noon', { seed });
    assert.equal(b.respond('does the meeting happen at noon?', { seed }).text, 'yes');
    assert.equal(b.respond('does the meeting start at noon?', { seed }).text, 'yes');
    assert.equal(b.respond('is the meeting scheduled for noon?', { seed }).text, 'yes');

    const c = new Brain({ seed });
    c.respond('the meeting is at noon', { seed });
    assert.equal(c.respond('does the meeting not happen at noon?', { seed }).text, 'no');
    assert.equal(c.respond('does the meeting not start at noon?', { seed }).text, 'no');
    assert.equal(c.respond('is the meeting not scheduled for noon?', { seed }).text, 'no');
  }
});

test('phase 56ag job C: quantity wh trailing time and carry', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the crate holds nine stones', { seed });
    assert.equal(b.respond('how many stones are in the crate now?', { seed }).text, 'nine');
    assert.equal(b.respond('how many stones does the crate hold today?', { seed }).text, 'nine');

    const c = new Brain({ seed });
    c.respond('the crate carries nine stones', { seed });
    assert.equal(c.respond('how many stones does the crate carry?', { seed }).text, 'nine');
  }
});

test('phase 56ag job D: role wh value only and phrasings', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('hari is a tailor', { seed });
    assert.equal(b.respond('what does hari do?', { seed }).text, 'a tailor');
    assert.equal(b.respond('what is hari?', { seed }).text, 'a tailor');
    assert.equal(b.respond('what does hari work as?', { seed }).text, 'a tailor');
    assert.equal(b.respond('what job does hari have?', { seed }).text, 'a tailor');
    assert.equal(b.respond("what is hari's job?", { seed }).text, 'a tailor');
    assert.equal(b.respond('who is the tailor?', { seed }).text, 'hari');
    assert.equal(b.respond('does hari work as a tailor?', { seed }).text, 'yes');

    const i = new Brain({ seed });
    assert.equal(i.respond('what does ivo do?', { seed }).text, 'The system doesn\'t know how to respond. Double-tap to teach it');
  }
});
