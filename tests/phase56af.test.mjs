import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';

const seeds = [1, 2, 3, 4, 5, 6];

test('phase 56af job A: negated quantity yes/no', () => {
  for (const seed of seeds) {
    let b = new Brain({ seed });
    b.respond('the crate holds nine stones', { seed });
    assert.equal(b.respond('does the crate not hold nine stones?', { seed }).text, 'no');
    assert.equal(b.respond('does the crate not hold ten stones?', { seed }).text, 'yes');
    assert.equal(b.respond('is the crate not holding nine stones?', { seed }).text, 'no');
    assert.equal(b.respond('is the crate not holding ten stones?', { seed }).text, 'yes');
    assert.equal(b.respond('does the crate not hold nine?', { seed }).text, 'no');
    assert.equal(b.respond('does the crate not hold 9 stones?', { seed }).text, 'no');
    assert.equal(b.respond('does the crate not hold 10 stones?', { seed }).text, 'yes');

    b = new Brain({ seed });
    b.respond('the crate holds 9 stones', { seed });
    assert.equal(b.respond('does the crate not hold 9 stones?', { seed }).text, 'no');
    assert.equal(b.respond('does the crate not hold 10 stones?', { seed }).text, 'yes');
  }
});

test('phase 56af job B: made-of negation and disjunction', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the lamp is brass', { seed });
    assert.equal(b.respond('is the lamp not made of brass?', { seed }).text, 'no');

    const k = new Brain({ seed });
    k.respond('the kettle is tin', { seed });
    assert.equal(k.respond('is the kettle made of tin or iron?', { seed }).text, 'tin');
    assert.equal(k.respond('is the kettle made of iron or tin?', { seed }).text, 'tin');
    assert.equal(k.respond('is the kettle made of tin or brass?', { seed }).text, 'tin');
    assert.equal(k.respond('is the kettle made of iron or brass?', { seed }).text, 'no');
  }
});

test('phase 56af job C: quantity wh value only', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the crate holds nine stones', { seed });
    assert.equal(b.respond('how many stones does the crate hold?', { seed }).text, 'nine');
    assert.equal(b.respond('how many stones are in the crate?', { seed }).text, 'nine');
    assert.equal(b.respond('how many stones does it hold?', { seed }).text, 'nine');
    assert.equal(b.respond('what does the crate hold?', { seed }).text, 'nine');

    const d = new Brain({ seed });
    d.respond('the crate holds 9 stones', { seed });
    assert.equal(d.respond('how many stones does the crate hold?', { seed }).text, '9');
    assert.equal(d.respond('what does the crate hold?', { seed }).text, '9');
  }
});
