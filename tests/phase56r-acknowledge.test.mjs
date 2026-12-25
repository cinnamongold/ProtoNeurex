import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain, ABSTAIN_TEXT } from '../src/brain.js';

test('acknowledge reply kind is reachable for thanks and short acknowledgements', () => {
  const b = new Brain({ seed: 1 });
  for (const t of ['thanks!', 'thank you', 'ok']) {
    const m = b.respond(t, { seed: 7 });
    assert.equal(m.replyKind, 'acknowledge', t + ' should be an acknowledgement');
    assert.equal(m.abstained, true, t + ' should abstain without wording');
  }
  const cool = b.respond('cool', { seed: 7 });
  assert.equal(cool.replyKind, 'insufficient-language', 'cool is not an acknowledgement');

  const b2 = new Brain({ seed: 1 });
  b2.teachReplyKind('greeting', 'hello there');
  const thanksGreet = b2.respond('thanks!', { seed: 7 });
  assert.equal(thanksGreet.abstained, true, 'thanks must not reuse greeting wording');
  assert.notEqual(thanksGreet.text, 'hello there!');

  const b3 = new Brain({ seed: 1 });
  b3.teachReplyKind('acknowledge', 'any time');
  for (const t of ['thanks!', 'thank you', 'thanks so much', 'ok', 'got it', 'noted']) {
    const m = b3.respond(t, { seed: 7 });
    assert.equal(String(m.text || '').toLowerCase().replace(/[.!?]/g, '').trim(), 'any time', t + ' should use the taught acknowledgement wording');
    assert.equal(m.replyKind, 'acknowledge', t);
  }
});

