import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

test('phase 56z job A: yes/no-shaped questions never leak a value', () => {
  const auxQuestions = [
    'is the car steel?',
    'is mira blue?',
    'is the lamp blue?',
    'is the door green?',
    'is mira oslo?',
    'is oslo mira?',
    'does lena work at initech?',
    'does pia work at initech?',
    'does pia work at beta?',
    'was the door blue?',
    'were the lamps wood?',
    'did mira live in oslo?',
    'do mira and otto live in oslo?',
    'can a robin fly?',
    'has the box 5 apples?',
    'are the doors blue?',
    'is pia in turku?',
    'does otto work at initech?',
    'is the lamp wood?',
    'is the car owned by otto?',
    'does the lamp glow?',
    'is mira tall?',
    'was mira in oslo?',
    'did otto work at acme?',
    'do people live in oslo?',
    'can mira fly?',
    'has mira a car?',
    'are birds animals?',
    'is the sky blue?',
    'does the door open?',
    'was the car red?',
    'were birds flying?',
    'did the bell ring?',
    'do cats meow?',
    'can dogs swim?',
    'has the house a door?',
    'are cats mammals?',
    'is water wet?',
    'does fire burn?',
    'was the night dark?'
  ];
  assert.ok(auxQuestions.length >= 40);

  for (const seed of [1, 2, 3, 4, 5, 7]) {
    const b = new Brain({ seed });
    b.respond('the car is owned by otto', { seed: 7 });
    b.respond('mira lives in bergen', { seed: 7 });
    b.respond('the door is blue', { seed: 7 });
    b.respond('the lamp is wood', { seed: 7 });
    b.respond('pia works at initech', { seed: 7 });
    b.respond('otto works at initech', { seed: 7 });
    b.respond('lena works for initech', { seed: 7 });
    b.respond('mira lives in oslo', { seed: 7 });

    assert.equal(b.respond('is the car steel?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('is mira blue?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('is the lamp blue?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('is the door green?', { seed: 7 }).text, 'no', 'seed ' + seed);
    assert.equal(b.respond('is mira oslo?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('is oslo mira?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('does lena work at initech?', { seed: 7 }).text, 'yes', 'seed ' + seed);

    for (const q of auxQuestions) {
      if (b._yesNoAnswer(q) === undefined) continue;
      const reply = b.respond(q, { seed: 7 }).text;
      assert.ok(reply === 'yes' || reply === 'no' || reply === SYSTEM_NOTICE_TEXT, 'seed ' + seed + ' q=' + q + ' got ' + reply);
    }
  }
});

test('phase 56z job B: negation in either half of a conjunction', () => {
  for (const seed of [1, 2, 3, 4, 5, 7]) {
    const b = new Brain({ seed });
    b.respond('lena lives in turku', { seed: 7 });
    b.respond('lena works at initech', { seed: 7 });
    b.respond('pia lives in turku', { seed: 7 });
    b.respond('pia works at acme', { seed: 7 });

    assert.equal(b.respond('who does not work at acme and live in turku?', { seed: 7 }).text, 'lena', 'seed ' + seed);
    assert.equal(b.respond('who does not live in turku and work at initech?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('how many people do not live in turku and work at initech?', { seed: 7 }).text, 'none', 'seed ' + seed);

    assert.equal(b.respond('who does not live in turku and work at beta?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('how many people do not live in turku and work at beta?', { seed: 7 }).text, "The system doesn't know how to respond. Double-tap to teach it", 'seed ' + seed);
    assert.equal(b.respond('who lives in turku and does not work at beta?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(b.respond('how many people live in turku and do not work at beta?', { seed: 7 }).text, "The system doesn't know how to respond. Double-tap to teach it", 'seed ' + seed);
  }
});

test('phase 56z job C: same employer with at and for is one employer', () => {
  for (const seed of [1, 2, 3, 4, 5, 7]) {
    const b = new Brain({ seed });
    b.respond('pia works at initech', { seed: 7 });
    b.respond('pia works for initech', { seed: 7 });
    assert.equal(b.respond('who works at initech?', { seed: 7 }).text, 'pia', 'seed ' + seed);
    assert.equal(b.respond('who works for initech?', { seed: 7 }).text, 'pia', 'seed ' + seed);
    assert.equal(b.respond('where does pia work?', { seed: 7 }).text, 'initech', 'seed ' + seed);
    assert.equal(b.respond('how many people work at initech?', { seed: 7 }).text, 'one', 'seed ' + seed);
    assert.equal(b.respond('does pia work at initech?', { seed: 7 }).text, 'yes', 'seed ' + seed);

    const c = new Brain({ seed });
    c.respond('pia works at initech', { seed: 7 });
    c.respond('pia works for acme', { seed: 7 });
    assert.equal(c.respond('who works at initech?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(c.respond('where does pia work?', { seed: 7 }).text, SYSTEM_NOTICE_TEXT, 'seed ' + seed);
    assert.equal(c.respond('how many people work at initech?', { seed: 7 }).text, 'none', 'seed ' + seed);
  }
});
