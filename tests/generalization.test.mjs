// Generalization: grammar cues, bounded spelling matching and strict abstention.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ABSTAIN_TEXT, Brain
} from '../src/brain.js';
import {
  extractFactFromPair, extractFactFromStatement, extractQuestionQueries,
  lookupFacts, spellingDistance, maxSpellingDistance, contentTokens
} from '../src/facts.js';

function fresh(brain) {
  brain.chat = [];
  brain.recentOutputs = [];
  return brain;
}

function factRecord(id, subject, relation, object) {
  return {
    recordId: id, subject, relation, object,
    wording: subject, kind: 'question', subjectKey: '', support: 1
  };
}

test('general grammar rules cover inversion, relatives, relation cues and reordered clauses on new subjects', () => {
  const cases = [
    ['What color is the alder lantern?', 'crimson', 'Which color does the alder lantern have?'],
    ['What color is the alder lantern?', 'crimson', 'The alder lantern is what color?'],
    ['What color is the alder lantern on the porch?', 'crimson', 'The lantern that sits on the porch is what color?'],
    ['What is the mossy cart made of?', 'birch', 'Which material is the mossy cart made from?'],
    ['What is the mossy cart made of?', 'birch', 'What is the mossy cart made off?'],
    ['What is the oak chest made of?', 'cedar', 'Made of what is the oak chest?'],
    ['How many candles are on the stone table?', 'seven', 'What number of candles sit on the stone table?'],
    ['Who owns the brass compass?', 'Mira', 'Whose compass is the brass one?'],
    ['Where is the harbor crane?', 'pier', 'In which place is the harbor crane kept?'],
    ['Where is the harbor crane?', 'pier', 'Where is the harbor crane located?'],
    ['Where is the harbor crane?', 'pier', 'Which building stands next to the harbor crane?'],
    ['Where does the ferry cross?', 'river', 'Which water does the ferry cross?'],
    ['When does the chapel bell start?', 'noon', 'At what time does the chapel bell begin?'],
    ['What is the field guide about?', 'birds', 'Which subject does the field guide cover?'],
    ['Which farm does the cheese come from?', 'Lora', 'What is the name of the farm that makes the cheese?'],
    ['What is the harbor beacon called?', 'Tamsin', 'What is the harbor beacon called?'],
    ['What does the market sell fresh?', 'fish', 'Which fresh food can you buy at the market?'],
    ['What does the market sell fresh?', 'fish', 'Fresh fish, what does the market sell?'],
    ['What is the drummer box made of?', 'birch', 'The drummer plays a box made of what?'],
    ['What is the drummer box made of?', 'birch', 'Which material is the box played by the drummer made from?'],
    ['What color is the guard tower at dusk?', 'orange', 'At dusk, the tower is what color?']
  ];
  for (const [base, answer, question] of cases) {
    const b = new Brain({ seed: 1 });
    b.teach({ input: base, replyText: answer });
    fresh(b);
    const msg = b.respond(question, { seed: 7 });
    assert.equal(msg.text, answer, question + ' (base: ' + base + ')');
    assert.ok(b.lastDiagnostics.factMatches.length > 0, 'fact matched for ' + question);
  }
});

test('reordered question forms parse as questions, not as declarative facts', () => {
  assert.equal(extractFactFromStatement('The alder lantern is what color?'), null);
  const fact = extractFactFromPair('The alder lantern is what color?', 'crimson');
  assert.equal(fact.relation, 'color');
  assert.equal(fact.subjectKey, 'alder lantern');
  const material = extractFactFromPair('The drummer plays a box made of what?', 'birch');
  assert.equal(material.relation, 'material');
  assert.ok(material.subjectKey.includes('box'));
  const queries = extractQuestionQueries('At noon, who starts work?');
  assert.equal(queries[0].relation, 'time');
  assert.equal(queries[0].context, 'At noon');
});

test('bounded spelling similarity resolves a known subject but abstains on a tie', () => {
  const fact = factRecord('f1', 'zephyr stone', 'material', 'glass');
  const hit = lookupFacts([fact], 'What is the zephry stone made of?');
  assert.equal(hit.length, 1);
  assert.equal(hit[0].object, 'glass');
  assert.equal(spellingDistance('zephry', 'zephyr'), 1);
  assert.equal(maxSpellingDistance('zephry', 'zephyr'), 1);
  assert.equal(spellingDistance('crocodile', 'crocodiel'), 1);
  assert.equal(maxSpellingDistance('crocodile', 'crocodiel'), 2);
  assert.equal(maxSpellingDistance('fix', 'fox'), 0, 'short tokens do not fuzzy match');

  const cart = factRecord('f2', 'cart', 'color', 'red');
  const cast = factRecord('f3', 'cast', 'color', 'blue');
  assert.equal(lookupFacts([cart, cast], 'What color is the cant?').length, 0, 'equal-distance candidates tie and abstain');

  const b = new Brain({ seed: 1 });
  b.teach({ input: 'what color is the cart?', replyText: 'red' });
  b.teach({ input: 'what color is the cast?', replyText: 'blue' });
  fresh(b);
  const msg = b.respond('what color is the cant?', { seed: 7 });
  assert.equal(msg.kind, 'status');
  assert.equal(msg.replyKind, 'unsupported-question');
  assert.equal(msg.abstained, true);
  assert.equal(msg.text, ABSTAIN_TEXT);
  assert.equal(b.lastDiagnostics.factMatches.length, 0);
});

test('a known different subject is not replaced by a similar known subject', () => {
  const gate = factRecord('f1', 'gate', 'color', 'red');
  const gale = factRecord('f2', 'gale', 'color', 'blue');
  const hit = lookupFacts([gate, gale], 'What color is the gale?');
  assert.equal(hit.length, 1);
  assert.equal(hit[0].subject, 'gale');
  assert.equal(hit[0].object, 'blue');
  const fox = factRecord('f3', 'fox', 'color', 'orange');
  assert.equal(lookupFacts([fox], 'What color is the fix?').length, 0, 'short different word does not match');
});

test('a reworded or misspelled supported question answers through the fact layer', () => {
  const b = new Brain({ seed: 1 });
  b.teach({ input: 'What color is the alder lantern?', replyText: 'crimson' });
  fresh(b);
  assert.equal(b.respond('Which color does the alder lantern have?', { seed: 7 }).text, 'crimson');
  fresh(b);
  assert.equal(b.respond('What color is the alder lantren?', { seed: 7 }).text, 'crimson');
});

test('unparsed forms and parsed relations with no stored support abstain', () => {
  const b = new Brain({ seed: 1 });
  b.teach({ input: 'What color is the alder lantern?', replyText: 'crimson' });
  b.teach({ input: 'The river sings at dawn.', replyText: 'yes' });

  fresh(b);
  let msg = b.respond('Why does the river sing?', { seed: 7 });
  assert.equal(msg.kind, 'status');
  assert.equal(msg.replyKind, 'unsupported-question');
  assert.equal(msg.abstained, true);
  assert.equal(msg.text, ABSTAIN_TEXT);
  assert.equal(b.lastDiagnostics.abstention.reason, 'unparsed-question');

  fresh(b);
  msg = b.respond('What material is the alder lantern made of?', { seed: 7 });
  assert.equal(msg.kind, 'status');
  assert.equal(msg.abstained, true);
  assert.equal(msg.text, ABSTAIN_TEXT);
  assert.equal(b.lastDiagnostics.abstention.reason, 'parsed-relation-has-no-stored-support');

  // The two unsupported forms from the phase-14 eval must not reuse a nearby
  // stored fact for another subject.
  const c = new Brain({ seed: 1 });
  c.teach({ input: 'What is the box of old maps made of?', replyText: 'paper' });
  c.teach({ input: 'What does the saw cut?', replyText: 'wood' });
  fresh(c);
  msg = c.respond('The drummer plays a box made of what?', { seed: 7 });
  assert.equal(msg.abstained, true);
  assert.equal(msg.text, ABSTAIN_TEXT);
  fresh(c);
  msg = c.respond('What does the market sell fresh?', { seed: 7 });
  assert.equal(msg.abstained, true);
  assert.equal(msg.text, ABSTAIN_TEXT);
});

test('short-token typos allow one missing/extra letter or swap, not a 2-letter word or substitution', () => {
  const cases = [
    [factRecord('f1', 'the old well', 'shape', 'round'), 'What shape is the old wll?', 'round'],
    [factRecord('f2', 'the red mug', 'location', 'cupboard'), 'Where is the red mugg?', 'cupboard'],
    [factRecord('f3', 'the bright sun', 'color', 'yellow'), 'What color is the bright sunn?', 'yellow'],
    [factRecord('f4', 'the big barn', 'color', 'red'), 'What color is the big brn?', 'red'],
    [factRecord('f5', 'the horse eat hay', 'time', 'morning'), 'When does the horse eat hya?', 'morning'],
    [factRecord('f6', 'the map by the door', 'material', 'paper'), 'What is the map by the dor made of?', 'paper']
  ];
  for (const [fact, question, answer] of cases) {
    const hits = lookupFacts([fact], question);
    assert.equal(hits.length, 1, question);
    assert.equal(hits[0].object, answer, question);
  }
  assert.equal(spellingDistance('hya', 'hay'), 1);
  assert.equal(maxSpellingDistance('ky', 'key'), 0, 'two-letter words stay exact');
  const key = factRecord('k1', 'the old key', 'location', 'drawer');
  assert.equal(lookupFacts([key], 'Where is the old ky?').length, 0, '2-letter typo does not fuzzy match');
  assert.equal(lookupFacts([key], 'Where is the old koy?').length, 0, '3-letter substitution does not fuzzy match');
  assert.equal(lookupFacts([key], 'Where is the old key?')[0].object, 'drawer');
});

test('repeated-letter plural normalization reads egggs as egg without touching normal words', () => {
  assert.ok(contentTokens('How many egggs does the cook add?').includes('egg'));
  assert.ok(!contentTokens('How many egggs does the cook add?').includes('eggg'));
  assert.ok(contentTokens('the glass').includes('glass'));
  assert.deepEqual(contentTokens('eggs'), ['egg']);
  const fact = factRecord('f1', 'eggs does the cook add', 'quantity', 'seven');
  assert.equal(lookupFacts([fact], 'How many egggs does the cook add?')[0].object, 'seven');
  const b = new Brain({ seed: 1 });
  b.teach({ input: 'How many eggs does the cook add?', replyText: 'seven' });
  fresh(b);
  assert.equal(b.respond('How many egggs does the cook add?', { seed: 7 }).text, 'seven');
});

test('a typo in the fixed name verb cue is accepted only in that cue position', () => {
  const fact = factRecord('f1', 'the weather report', 'name', 'Veln');
  assert.equal(lookupFacts([fact], 'What place does the weather report nme?')[0]?.object, 'Veln');
  assert.equal(lookupFacts([fact], 'What place does the weather report name?')[0]?.object, 'Veln');
  assert.equal(lookupFacts([fact], 'What place does the weather report make?').length, 0);
  const b = new Brain({ seed: 1 });
  b.teach({ input: 'What place does the weather report name?', replyText: 'Veln' });
  fresh(b);
  assert.equal(b.respond('What place does the weather report nme?', { seed: 7 }).text, 'Veln');
  fresh(b);
  const msg = b.respond('What place does the weather report make?', { seed: 7 });
  assert.equal(msg.abstained, true);
});

test('a misspelled preposition before a determiner acts as a function word, not a subject head', () => {
  assert.deepEqual(contentTokens('the clouds abov the hill'), ['cloud', 'hill']);
  assert.ok(contentTokens('the brick oven is warm').includes('oven'));
  assert.ok(contentTokens('the old wall').includes('wall'));
  for (const [subject, answer, question] of [
    ['the clouds above the hill', 'gray', 'What color are the clouds abov the hill?'],
    ['the lantern above the door', 'red', 'What color is the lantern abov the door?']
  ]) {
    const fact = factRecord('f1', subject, 'color', answer);
    assert.equal(lookupFacts([fact], question)[0]?.object, answer, question);
  }
  const b = new Brain({ seed: 1 });
  b.teach({ input: 'What color are the clouds above the hill?', replyText: 'gray' });
  fresh(b);
  assert.equal(b.respond('What color are the clouds abov the hill?', { seed: 7 }).text, 'gray');
});

test('a postposed what-kind clause links the clause subject to the kind noun', () => {
  const queries = extractQuestionQueries('The hens sleep in what kind of coop?');
  assert.ok(queries.some(q => q.relation === 'material' && q.pattern === 'material-kind-postposed'));
  const b = new Brain({ seed: 1 });
  b.teach({ input: 'What is the hen coop made of?', replyText: 'stone' });
  fresh(b);
  const msg = b.respond('The hens sleep in what kind of coop?', { seed: 7 });
  assert.equal(msg.text, 'stone');
  assert.ok(b.lastDiagnostics.factMatches.length > 0);
});

test('reordered clauses with an omitted subject and the suop tie keep abstaining', () => {
  const b = new Brain({ seed: 1 });
  b.teach({ input: 'Where is the shed?', replyText: 'north' });
  b.teach({ input: 'Where is the sharp knife?', replyText: 'board' });
  b.teach({ input: 'Where is the soft pillow?', replyText: 'bed' });
  for (const q of ['North of the pond, what stands there?', 'On the board, what lies there?', 'On the bed, what is there?']) {
    fresh(b);
    const msg = b.respond(q, { seed: 7 });
    assert.equal(msg.kind, 'status', q);
    assert.equal(msg.replyKind, 'unsupported-question', q);
    assert.equal(msg.abstained, true, q);
    assert.equal(msg.text, ABSTAIN_TEXT, q);
    assert.equal(b.lastDiagnostics.factMatches.length, 0, q);
  }
  const facts = [
    factRecord('f1', 'the bowl for the soup', 'color', 'blue'),
    factRecord('f2', 'the bus that stops at the museum', 'color', 'blue')
  ];
  assert.equal(lookupFacts(facts, 'What color is the bowl for the suop?').length, 0, 'tie stays abstained');
  assert.equal(lookupFacts(facts, 'What color is the bowl for the soup?')[0].object, 'blue');
});
