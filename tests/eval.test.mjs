// Offline evaluation corpus, split and script checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  loadCorpus, splitFacts, majorityBaseline, normalize, isCorrect, evaluate, evaluateMulti, evaluatePolarity, hashFactId, DEFAULT_CORPUS
} from '../scripts/eval.mjs';

const toyCorpus = {
  name: 'toy-eval',
  version: 1,
  about: 'synthetic test fixture',
  facts: [
    { id: 't1', topic: 'a', fact: 'The car is red.', answer: 'red', questions: [
      { text: 'What color is the car?', kind: 'base' },
      { text: 'Which color is the car?', kind: 'paraphrase' },
      { text: 'What color is the cr?', kind: 'misspelling' }
    ] },
    { id: 't2', topic: 'a', fact: 'The boat is blue.', answer: 'blue', questions: [
      { text: 'What color is the boat?', kind: 'base' },
      { text: 'Which color does the boat have?', kind: 'paraphrase' },
      { text: 'The boat is what color?', kind: 'reordered' }
    ] },
    { id: 't3', topic: 'b', fact: 'The rose is red.', answer: 'red', questions: [
      { text: 'What color is the rose?', kind: 'base' },
      { text: 'Which color is the rose?', kind: 'paraphrase' },
      { text: 'What color is the roze?', kind: 'misspelling' }
    ] },
    { id: 't4', topic: 'b', fact: 'The cup is blue.', answer: 'blue', questions: [
      { text: 'What color is the cup?', kind: 'base' },
      { text: 'Which color does the cup have?', kind: 'paraphrase' },
      { text: 'The cup is what color?', kind: 'reordered' }
    ] },
    { id: 't5', topic: 'c', fact: 'The leaf is green.', answer: 'green', questions: [
      { text: 'What color is the leaf?', kind: 'base' },
      { text: 'Which color is the leaf?', kind: 'paraphrase' },
      { text: 'What color is the leef?', kind: 'misspelling' }
    ] },
    { id: 't6', topic: 'c', fact: 'The sky is gray.', answer: 'gray', questions: [
      { text: 'What color is the sky?', kind: 'base' },
      { text: 'Which color does the sky have?', kind: 'paraphrase' },
      { text: 'The sky is what color?', kind: 'reordered' }
    ] }
  ]
};

test('repo eval corpus is valid invented data with all required question kinds', () => {
  const corpus = loadCorpus(DEFAULT_CORPUS);
  assert.equal(corpus.facts.length, 120);
  const questions = corpus.facts.flatMap(f => f.questions);
  assert.equal(questions.length, 360);
  assert.ok(corpus.facts.length >= 100, 'several hundred pairs expected across question wordings');
  assert.match(corpus.about, /invented/i);
  assert.match(corpus.about, /offline/i);
  const kinds = {};
  for (const q of questions) kinds[q.kind] = (kinds[q.kind] || 0) + 1;
  assert.deepEqual(kinds, { base: 120, paraphrase: 120, reordered: 60, misspelling: 60 });
  const topics = new Set(corpus.facts.map(f => f.topic));
  assert.ok(topics.size >= 8, 'varied topics expected');
  const answers = corpus.facts.map(f => normalize(f.answer));
  assert.ok(new Set(answers).size < answers.length, 'shared answers expected');
  assert.ok(new Set(answers).size > 20, 'many distinct answers expected');
  for (const fact of corpus.facts) {
    const base = fact.questions.find(q => q.kind === 'base');
    assert.ok(base, fact.id + ' has a base question');
    assert.ok(fact.questions.some(q => q.kind === 'paraphrase'), fact.id + ' has a paraphrase');
    for (const q of fact.questions) {
      if (q.kind === 'misspelling' || q.kind === 'reordered') {
        assert.notEqual(normalize(q.text), normalize(base.text), fact.id + ' ' + q.kind + ' differs from base');
      }
    }
  }
});

test('fact split is deterministic, fact-disjoint, and has no cross-split question wording', () => {
  const corpus = loadCorpus(DEFAULT_CORPUS);
  const a = splitFacts(corpus.facts, { testFraction: 0.3 });
  const b = splitFacts(corpus.facts, { testFraction: 0.3 });
  const c = splitFacts(corpus.facts.slice().reverse(), { testFraction: 0.3 });
  assert.equal(a.train.length, 84);
  assert.equal(a.test.length, 36);
  assert.deepEqual(a.train.map(f => f.id).sort(), b.train.map(f => f.id).sort());
  assert.deepEqual(a.test.map(f => f.id).sort(), b.test.map(f => f.id).sort());
  assert.deepEqual(a.train.map(f => f.id).sort(), c.train.map(f => f.id).sort());
  assert.deepEqual(a.test.map(f => f.id).sort(), c.test.map(f => f.id).sort());
  const trainIds = new Set(a.train.map(f => f.id));
  const testIds = new Set(a.test.map(f => f.id));
  for (const id of testIds) assert.equal(trainIds.has(id), false, 'fact appears in both splits: ' + id);
  assert.equal(trainIds.size + testIds.size, corpus.facts.length);
  const trainQ = new Set(a.train.flatMap(f => f.questions.map(q => normalize(q.text))));
  for (const q of a.test.flatMap(f => f.questions.map(q => q.text))) {
    assert.equal(trainQ.has(normalize(q)), false, 'held-out question was taught: ' + q);
  }
  assert.equal(a.test.flatMap(f => f.questions).length, 108);
  assert.equal(a.train.flatMap(f => f.questions).length, 252);
  assert.notEqual(hashFactId('garden-01'), hashFactId('garden-02'));
});

test('comparison normalizes case, punctuation and accents and stays strict on answers', () => {
  assert.equal(normalize('  Blue! '), 'blue');
  assert.equal(normalize('Café,'), 'cafe');
  assert.equal(normalize('old   bridge.'), 'old bridge');
  assert.equal(isCorrect('Blue.', 'blue'), true);
  assert.equal(isCorrect('blue / red', 'blue'), false, 'hedged alternatives are not an exact answer');
  assert.equal(isCorrect('the blue one', 'blue'), false);
  assert.equal(isCorrect('', 'blue'), false);
});

test('majority baseline chooses the most common training answer deterministically', () => {
  assert.equal(majorityBaseline([
    { answer: 'red' }, { answer: 'blue' }, { answer: 'red' }
  ]), 'red');
  assert.equal(majorityBaseline([
    { answer: 'red' }, { answer: 'blue' }
  ]), 'blue', 'ties resolve alphabetically');
  assert.equal(majorityBaseline(loadCorpus(DEFAULT_CORPUS).facts), 'blue');
});

test('evaluate reports brain, baselines and every required breakdown on a held-out toy corpus', () => {
  const report = evaluate({ corpus: toyCorpus, testFraction: 0.34, seed: 3, brainSeed: 7, verbose: false });
  assert.equal(report.split.by, 'fact-id-fnv1a');
  assert.equal(report.split.trainFacts + report.split.testFacts, 6);
  assert.equal(report.split.testFacts, 2);
  assert.equal(report.split.testQuestions, 6);
  assert.equal(report.split.trainQuestions, 12);
  assert.equal(report.heldOut.brain.total, 6);
  assert.equal(report.heldOut.majority.total, 6);
  assert.equal(report.heldOut.echo.total, 6);
  assert.equal(report.heldOut.brain.accuracy, +(report.heldOut.brain.correct / 6).toFixed(4));
  // The brain still remembers every exact taught question from the training facts.
  assert.equal(report.exactTaught.brain.total, 12);
  assert.equal(report.exactTaught.brain.correct, 12);
  assert.equal(report.exactTaught.brain.accuracy, 1);
  assert.equal(report.exactTaught.echo.correct, 0);
  const kindTotal = Object.values(report.heldOutByKind).reduce((n, r) => n + r.total, 0);
  assert.equal(kindTotal, report.split.testQuestions);
  for (const kind of ['base', 'paraphrase', 'reordered', 'misspelling']) {
    assert.ok(report.heldOutByKind[kind], 'kind present: ' + kind);
    assert.equal(typeof report.heldOutByKind[kind].accuracy, 'number');
    assert.equal(report.heldOutByKind[kind].majority.total, report.heldOutByKind[kind].total);
    assert.equal(report.heldOutByKind[kind].echo.total, report.heldOutByKind[kind].total);
  }
  assert.equal(report.heldOutByAnswerAvailability.sharedAnswer.total + report.heldOutByAnswerAvailability.unseenAnswer.total, 6);
  assert.equal(report.heldOutHedged.total, 6);
  assert.equal(report.heldOutHedged.hedged + report.heldOutHedged.unhedged, 6);
  assert.equal(typeof report.majorityAnswer, 'string');
  assert.equal(report.failures.length + report.heldOut.brain.correct, 6, 'failures list matches accuracy');
  assert.equal(report.exactTaughtFailures.length, 0);
});

test('multi-split evaluation reports mean, spread, abstentions and per-relation coverage', () => {
  const report = evaluateMulti({ corpus: toyCorpus, testFraction: 0.34, seeds: [0, 1], seed: 3, brainSeed: 7, verbose: false });
  assert.deepEqual(report.multiSplit.seeds, [0, 1]);
  assert.equal(report.multiSplit.perSeed.length, 2);
  assert.ok(report.multiSplit.conditions['heldOut.brain.accuracy']);
  assert.equal(typeof report.multiSplit.conditions['heldOut.brain.accuracy'].mean, 'number');
  assert.equal(typeof report.multiSplit.conditions['heldOut.brain.accuracy'].spread, 'number');
  assert.ok(report.multiSplit.conditions['heldOut.brain.abstained']);
  assert.ok(report.multiSplit.conditions['wording.paraphrase.brain.accuracy']);
  assert.ok(report.multiSplit.conditions['exactTaught.brain.accuracy']);
  assert.ok(report.wordingSplit.perRelation.color, 'per-relation wording coverage present');
  assert.equal(report.wordingSplit.relationCoverage.relationsPresent >= 1, true);
  assert.equal(report.wordingSplit.perRelation.color.answered, report.wordingSplit.perRelation.color.total - report.wordingSplit.perRelation.color.abstained);
  assert.ok(report.multiSplit.perRelation.wording.color);
  assert.ok(report.multiSplit.perRelation.heldOut.color);
  const a = splitFacts(toyCorpus.facts, { testFraction: 0.34, seed: 0 });
  const b = splitFacts(toyCorpus.facts, { testFraction: 0.34, seed: 1 });
  assert.notDeepEqual(a.test.map(f => f.id).sort(), b.test.map(f => f.id).sort(), 'a split seed changes held-out facts');
});

test('repo corpus has a separate negation and tense section with 20 questions each and no source copies', () => {
  const corpus = loadCorpus(DEFAULT_CORPUS);
  assert.ok(corpus.polarity, 'polarity section exists');
  assert.equal(corpus.polarity.negation.questions.length, 20);
  assert.equal(corpus.polarity.tense.questions.length, 20);
  assert.ok(corpus.facts.length === 120, 'original fact split is unchanged');
  const report = evaluatePolarity(corpus, { seed: 1337, brainSeed: 7 });
  assert.equal(report.negation.setupFailures.length, 0);
  assert.equal(report.tense.setupFailures.length, 0);
  assert.equal(report.negation.total, 20);
  assert.equal(report.negation.correct, 20);
  assert.equal(report.negation.wrong, 0);
  assert.equal(report.negation.abstained, 8, '4 no-match negative questions and 4 positive guards abstain');
  assert.equal(report.tense.total, 20);
  assert.equal(report.tense.correct, 20);
  assert.equal(report.tense.wrong, 0);
  assert.equal(report.tense.abstained, 0);
  assert.equal(report.tense.answeredWithPresentState, 20);
  assert.equal(report.tense.plainPresentAnswers, 0);
  const src = readFileSync(new URL('../src/facts.js', import.meta.url), 'utf8') + readFileSync(new URL('../src/brain.js', import.meta.url), 'utf8');
  for (const q of corpus.polarity.negation.questions) assert.equal(src.includes(q.text), false, 'negation question stays out of src: ' + q.text);
  for (const q of corpus.polarity.tense.questions) assert.equal(src.includes(q.text), false, 'tense question stays out of src: ' + q.text);
});

test('corpus validator rejects missing files, empty facts and duplicate questions', () => {
  assert.throws(() => loadCorpus(DEFAULT_CORPUS + '.missing'), /ENOENT|no such file/i);
  const empty = '/tmp/eval-empty-corpus.json';
  writeFileSync(empty, JSON.stringify({ facts: [] }));
  assert.throws(() => loadCorpus(empty), /non-empty facts array/);
  const duplicate = '/tmp/eval-duplicate-corpus.json';
  writeFileSync(duplicate, JSON.stringify({ facts: [
    { id: 'a', answer: 'red', questions: [{ text: 'What color is the car?', kind: 'base' }, { text: 'what color is the car', kind: 'paraphrase' }] }
  ] }));
  assert.throws(() => loadCorpus(duplicate), /duplicate question wording/);
  const badKind = '/tmp/eval-bad-kind-corpus.json';
  writeFileSync(badKind, JSON.stringify({ facts: [
    { id: 'a', answer: 'red', questions: [{ text: 'What color is the car?', kind: 'unknown' }] }
  ] }));
  assert.throws(() => loadCorpus(badKind), /unknown question kind/);
});
