import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const seeds = [1,2,3,4,5,6];

test('phase 56aa job A: yes/no-shaped questions never leak a value', () => {
  const facts = [
    'the door is blue',
    'the shop is red',
    'the lamp is wood',
    'mira lives in oslo',
    'otto lives in bergen',
    'lena works at initech',
    'pia works for acme',
    'the car is owned by otto',
    'the violin is owned by mira'
  ];
  const aux = ['is','does','do','was','did','were','are','can','has','have'];
  const subjects = ['mira','otto','lena','pia','the door','the car','the lamp','the violin','the shop'];
  const fillers = ['steel','wood','blue','red','green','oslo','bergen','turku','initech','acme','a nurse','a baker'];
  for (const seed of seeds) {
    const b = new Brain({ seed });
    facts.forEach(f => b.respond(f, { seed }));
    let count = 0;
    for (const subj of subjects) {
      for (const f of fillers) {
        for (const v of aux) {
          if (count >= 40) break;
          const q = v + ' ' + subj + ' ' + f + '?';
          const reply = b.respond(q, { seed }).text;
          assert.ok(reply === 'yes' || reply === 'no' || reply === SYSTEM_NOTICE_TEXT,
            'seed ' + seed + ' q=' + q + ' got ' + reply);
          count++;
        }
        if (count >= 40) break;
      }
      if (count >= 40) break;
    }
    // specific rows
    const b2 = new Brain({ seed });
    ['lena works at initech','pia works for acme','mira lives in oslo'].forEach(f => b2.respond(f, { seed }));
    assert.equal(b2.respond('does lena work at initech?', { seed }).text, 'yes');
    assert.equal(b2.respond('does lena work at acme?', { seed }).text, 'no');
    const b3 = new Brain({ seed });
    b3.respond('mira lives in oslo', { seed });
    assert.equal(b3.respond('is mira oslo?', { seed }).text, SYSTEM_NOTICE_TEXT);
    assert.equal(b3.respond('is oslo mira?', { seed }).text, SYSTEM_NOTICE_TEXT);
    // badly formed leak
    const b4 = new Brain({ seed });
    b4.respond('the door is blue', { seed });
    assert.equal(b4.respond('does the door blue?', { seed }).text, SYSTEM_NOTICE_TEXT);
  }
});

test('phase 56aa job B: negation in either half of a conjunction', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    ['lena lives in turku','lena works at initech','pia lives in turku','pia works at acme','otto lives in bergen','otto works at acme']
      .forEach(f => b.respond(f, { seed }));
    assert.equal(b.respond('who does not live in oslo?', { seed }).text, 'lena and pia and otto');
    assert.equal(b.respond('who does not work at acme?', { seed }).text, 'lena');
    assert.equal(b.respond('who does not live in turku and work at acme?', { seed }).text, 'otto');
    assert.equal(b.respond('who does not live in oslo and work at acme?', { seed }).text, 'pia and otto');
  }
});

test('phase 56aa job C: disjunction yes/no', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    b.respond('the door is blue', { seed });
    assert.equal(b.respond('is the door blue or red?', { seed }).text, 'yes');
    assert.equal(b.respond('is the door green or red?', { seed }).text, 'no');
    const c = new Brain({ seed });
    assert.equal(c.respond('is the door blue or red?', { seed }).text, SYSTEM_NOTICE_TEXT);
  }
});
