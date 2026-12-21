import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain, ABSTAIN_TEXT } from '../src/brain.js';

function teach(brain, input, replyText = 'noted') {
  const res = brain.teach({ input, replyText });
  assert.equal(res.ok, true, input);
}

test('reworded recall matches shared content words, word order and light spelling, and abstains on no match or near tie', () => {
  const b = new Brain({ seed: 3 });
  teach(b, 'what is the word for rulo?', 'blue square');
  teach(b, 'give me the word for pimo?', 'amber oval');
  assert.equal(b.respond('tell me the word for rulo?', { seed: 7 }).text, 'blue square');
  assert.equal(b.respond('what is the word for pimo?', { seed: 7 }).text, 'amber oval');
  assert.equal(b.respond('word for rulo what is?', { seed: 7 }).text, 'blue square');
  assert.equal(b.respond('what is the word for rulo?', { seed: 7 }).text, 'blue square');
  assert.equal(b.respond('tell me the word for rluo?', { seed: 7 }).text, 'blue square', 'light spelling tolerance on a reworded ask');
  assert.equal(b.respond('what is the word for kibo?', { seed: 7 }).text, ABSTAIN_TEXT, 'no content match abstains');

  const tie = new Brain({ seed: 3 });
  teach(tie, 'what is the word for rulo?', 'blue square');
  teach(tie, 'give me the word for rulo?', 'red triangle');
  assert.equal(tie.respond('tell me the word for rulo?', { seed: 7 }).text, ABSTAIN_TEXT, 'a near tie abstains');
});

test('yes/no questions answer from a known single-valued fact and state the known value when the ask is wrong', () => {
  const b = new Brain({ seed: 3 });
  teach(b, 'the car is blue');
  teach(b, 'the box is made of wood');
  teach(b, 'the card is square');
  const yes = b.respond('is the car blue?', { seed: 7 });
  assert.equal(yes.replyKind, 'fact');
  assert.match(yes.text, /\bblue\b/i);
  assert.equal(yes.text.includes('know how to respond'), false);
  const no = b.respond('is the car red?', { seed: 7 });
  assert.match(no.text, /\bblue\b/i, 'the known value answers the wrong guess');
  assert.doesNotMatch(no.text, /\bred\b/i, 'the wrong value is never repeated as true');
  assert.match(b.respond('is the box made of metal?', { seed: 7 }).text, /wood/i);
  assert.match(b.respond('is the box made of wood?', { seed: 7 }).text, /wood/i);
  assert.match(b.respond('is the card round?', { seed: 7 }).text, /square/i);
  assert.equal(b.respond('is the bike red?', { seed: 7 }).text, ABSTAIN_TEXT, 'unknown subject abstains');
});

test('action questions reach the stored action verb and abstain for another verb', () => {
  const b = new Brain({ seed: 3 });
  teach(b, 'the cat eats fish');
  teach(b, 'the cat carries a lantern');
  assert.equal(b.respond('what does the cat eat?', { seed: 7 }).text, 'fish');
  assert.equal(b.respond('what does the cat carry?', { seed: 7 }).text, 'lantern');
  assert.equal(b.respond('what does the cat wear?', { seed: 7 }).text, ABSTAIN_TEXT, 'other verb abstains');
  assert.equal(b.respond('what does the dog eat?', { seed: 7 }).text, ABSTAIN_TEXT, 'unknown subject abstains');
  const pair = new Brain({ seed: 3 });
  teach(pair, 'what does the market sell fresh?', 'fish');
  assert.equal(pair.respond('what does the market sell fresh?', { seed: 7 }).text, 'fish');
});

test('location "is in" statements answer where questions without changing color or material facts', () => {
  const b = new Brain({ seed: 3 });
  teach(b, 'the book is in the drawer');
  teach(b, 'the car is red');
  teach(b, 'the box is made of wood');
  teach(b, 'the cat is on the mat');
  assert.match(b.respond('where is the book?', { seed: 7 }).text, /drawer/i);
  assert.match(b.respond('where is the cat?', { seed: 7 }).text, /mat/i);
  assert.equal(b.respond('where is the pen?', { seed: 7 }).text, ABSTAIN_TEXT, 'unknown location abstains');
  assert.equal(b.listFacts().find(f => f.subject === 'the car').relation, 'color');
  assert.equal(b.listFacts().find(f => f.subject === 'the box').relation, 'material');
  assert.match(b.respond('what color is the car?', { seed: 7 }).text, /red/i);
  assert.match(b.respond('what is the box made of?', { seed: 7 }).text, /wood/i);
});

test('a question buried in long filler is found and answered, and the filler does not become a fact', () => {
  const b = new Brain({ seed: 3 });
  teach(b, 'the zafo is blue');
  const filler = 'please tell me again with care '.repeat(40);
  const answered = b.respond(filler + 'what color is the zafo?', { seed: 7 });
  assert.equal(answered.text, 'blue');
  const yesNo = b.respond(filler + 'is the zafo blue?', { seed: 7 });
  assert.match(yesNo.text, /\bblue\b/i);
  const friendly = b.respond('Hi, I hope you had a good day at the market and everything was calm, what color is the zafo?', { seed: 7 });
  assert.equal(friendly.text, 'blue');
  assert.equal(b.listFacts().length, 1, 'long filler never becomes a fact');
});

test('natural count-total wording sums two known subjects and still abstains when one side is unknown', () => {
  const b = new Brain({ seed: 3 });
  teach(b, 'the bag has 12 apples');
  teach(b, 'the basket has 5 apples');
  const total = b.respond('how many apples are in the bag and the basket?', { seed: 7 });
  assert.equal(total.replyKind, 'quantity-inference');
  assert.match(total.text, /17 apples/);
  assert.match(total.text, /\+/);
  assert.match(b.respond('how many apples are in the bag?', { seed: 7 }).text, /12 apples/);
  assert.equal(b.respond('how many apples are in the bag and the crate?', { seed: 7 }).text, ABSTAIN_TEXT);
});
