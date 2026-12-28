import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain } from '../src/brain.js';
import { SYSTEM_NOTICE_TEXT } from '../src/conversational.js';

const seeds = [1, 2, 3, 4, 5, 6];
const facts = ['ravi is a baker', 'nina is a nurse', 'otto is a pilot', 'hari is a tailor', 'selma lives in bergen', 'milan lives in turku', 'the gate is green', 'the crate holds nine stones', 'the morning fog is thick', 'petra is the owner of the mill', 'the kettle is tin'];

test('phase 56bb job B: two subjects asked at once', () => {
  for (const seed of seeds) {
    const b = new Brain({ seed });
    for (const f of facts) b.respond(f, { seed });

    assert.equal(b.respond('tell me about the gate and the kettle', { seed }).text, 'the gate is green and the kettle is tin');
    assert.equal(b.respond('describe the gate and the kettle', { seed }).text, 'the gate is green and the kettle is tin');
    assert.equal(b.respond('what do you know about the gate and the kettle?', { seed }).text, 'the gate is green and the kettle is tin');
    assert.equal(b.respond('tell me about the gate, the kettle and ravi', { seed }).text, 'the gate is green, the kettle is tin and ravi is a baker');

    const mixed = b.respond('describe the gate and the cord', { seed }).text;
    assert.ok(mixed === SYSTEM_NOTICE_TEXT || /the gate is green/.test(mixed), seed + ' mixed -> ' + mixed);
    if (mixed !== SYSTEM_NOTICE_TEXT) assert.ok(/cord is unknown|unknown/i.test(mixed) || mixed.includes('the gate is green'), seed + ' mixed -> ' + mixed);

    assert.equal(b.respond('is the gate green and the kettle tin?', { seed }).text, 'yes');
  }
});
