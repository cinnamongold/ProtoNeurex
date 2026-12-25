// Offline evaluation corpus, split and script checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import {
  loadCorpus, splitFacts, majorityBaseline, normalize, isCorrect, evaluate, evaluateMulti, evaluatePolarity, evaluateReasoning, evaluateCategory, evaluateQuantities, evaluatePercent, evaluateQuantifier, evaluateEstimates, evaluateConversational, evaluateLayers, evaluateSingleReplyGuard, isJoinedTwoAnswer, hashFactId, DEFAULT_CORPUS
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
  // Unseen facts must never be answered: abstain every time (Job C).
  assert.equal(report.heldOutByAnswerAvailability.unseenAnswer.wrong, 0, 'unseen facts must not be guessed');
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

test('repo corpus has a separate safe comparison reasoning section with 30+ questions and traps and no source copies', () => {
  const corpus = loadCorpus(DEFAULT_CORPUS);
  assert.ok(corpus.reasoning, 'reasoning section exists');
  const caseQuestions = corpus.reasoning.cases.flatMap(part => part.questions);
  assert.ok(caseQuestions.length >= 30, 'about 30 reasoning questions');
  assert.ok(corpus.reasoning.cases.length >= 6, 'several comparison scales');
  assert.equal(new Set(corpus.reasoning.cases.map(part => part.scale)).size, corpus.reasoning.cases.length);
  assert.ok(corpus.reasoning.cycleTraps.attempts.length >= 2, 'cycle traps exist');
  assert.ok(caseQuestions.some(q => q.kind === 'cross-scale'), 'cross-scale trap exists');
  assert.ok(corpus.facts.length === 120, 'original fact split is unchanged');
  const report = evaluateReasoning(corpus, { seed: 1337, brainSeed: 7 });
  assert.equal(report.setupFailures.length, 0);
  assert.equal(report.total, 37);
  assert.equal(report.correct, 37);
  assert.equal(report.wrong, 0);
  assert.equal(report.abstained, 5);
  assert.equal(report.cycleTraps.refused, corpus.reasoning.cycleTraps.attempts.length);
  assert.equal(report.cycleTraps.wrong, 0);
  assert.equal(report.cycleTraps.storedUnchanged, true);
  for (const kind of ['one-step', 'two-step', 'three-step', 'reverse', 'superlative', 'tie', 'cross-scale', 'untaught', 'cycle-trap']) {
    assert.ok(report.byKind[kind] && report.byKind[kind].total > 0, 'reasoning kind covered: ' + kind);
    assert.equal(report.byKind[kind].wrong, 0, 'reasoning kind has no wrong answers: ' + kind);
  }
  const src = readdirSync(new URL('../src/', import.meta.url))
    .filter(f => f.endsWith('.js'))
    .map(f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')).join('\n');
  for (const q of caseQuestions) assert.equal(src.includes(q.text), false, 'reasoning question stays out of src: ' + q.text);
  for (const q of corpus.reasoning.cycleTraps.questions) assert.equal(src.includes(q.text), false, 'cycle trap question stays out of src: ' + q.text);
  for (const q of corpus.reasoning.cycleTraps.attempts) assert.equal(src.includes(q.input), false, 'cycle trap statement stays out of src: ' + q.input);
  for (const part of corpus.reasoning.cases) {
    for (const row of part.teach) assert.equal(src.includes(row.input), false, 'reasoning teach statement stays out of src: ' + row.input);
  }
});

test('repo corpus has a separate safe category section with 30+ questions and traps and no source copies', () => {
  const corpus = loadCorpus(DEFAULT_CORPUS);
  assert.ok(corpus.category, 'category section exists');
  const caseQuestions = corpus.category.cases.flatMap(part => part.questions);
  assert.ok(caseQuestions.length >= 30, 'about 30 category questions');
  assert.ok(corpus.category.cases.length >= 5, 'several category cases');
  assert.ok(corpus.category.traps.attempts.length >= 3, 'loop and conflict traps exist');
  assert.ok(caseQuestions.some(q => q.kind === 'override'), 'override question exists');
  assert.ok(caseQuestions.some(q => q.kind === 'negative-property'), 'negative property trap exists');
  assert.ok(caseQuestions.some(q => q.kind === 'unmodelled'), 'unmodelled rule trap exists');
  assert.ok(corpus.facts.length === 120, 'original fact split is unchanged');
  const report = evaluateCategory(corpus, { seed: 1337, brainSeed: 7 });
  assert.equal(report.setupFailures.length, 0);
  assert.equal(report.total, 36);
  assert.equal(report.correct, 36);
  assert.equal(report.wrong, 0);
  assert.equal(report.abstained, 7);
  assert.equal(report.traps.refused, corpus.category.traps.attempts.length);
  assert.equal(report.traps.wrong, 0);
  assert.equal(report.traps.storedUnchanged, true);
  for (const kind of ['one-step', 'two-step', 'three-step', 'kind-of', 'what-is', 'property', 'override', 'negative-property', 'unmodelled', 'untaught', 'category-trap']) {
    assert.ok(report.byKind[kind] && report.byKind[kind].total > 0, 'category kind covered: ' + kind);
    assert.equal(report.byKind[kind].wrong, 0, 'category kind has no wrong answers: ' + kind);
  }
  const src = readdirSync(new URL('../src/', import.meta.url))
    .filter(f => f.endsWith('.js'))
    .map(f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')).join('\n');
  for (const q of caseQuestions) assert.equal(src.includes(q.text), false, 'category question stays out of src: ' + q.text);
  for (const part of corpus.category.cases) {
    for (const row of part.teach) assert.equal(src.includes(row.input), false, 'category teach statement stays out of src: ' + row.input);
  }
  for (const q of corpus.category.traps.questions) assert.equal(src.includes(q.text), false, 'category trap question stays out of src: ' + q.text);
  for (const q of corpus.category.traps.attempts) assert.equal(src.includes(q.input), false, 'category trap statement stays out of src: ' + q.input);
});

test('repo corpus has a separate safe quantities section with 30+ questions and traps and no source copies', () => {
  const corpus = loadCorpus(DEFAULT_CORPUS);
  assert.ok(corpus.quantities, 'quantities section exists');
  const caseQuestions = corpus.quantities.cases.flatMap(part => part.questions);
  assert.ok(caseQuestions.length >= 30, 'about 30 quantity questions');
  assert.ok(corpus.quantities.cases.length >= 4, 'several quantity cases');
  assert.ok(corpus.quantities.traps.questions.length >= 6, 'mixed-family, unparseable and untaught traps exist');
  assert.ok(caseQuestions.some(q => q.kind === 'value'), 'value question exists');
  assert.ok(caseQuestions.some(q => q.kind === 'convert'), 'conversion question exists');
  assert.ok(caseQuestions.some(q => q.kind === 'difference'), 'difference question exists');
  assert.ok(caseQuestions.some(q => q.kind === 'how-many-more'), 'how many more question exists');
  assert.ok(corpus.quantities.traps.questions.some(q => q.kind === 'trap-mixed-convert'), 'mixed conversion trap exists');
  assert.ok(corpus.quantities.traps.questions.some(q => q.kind === 'trap-unparseable'), 'unparseable trap exists');
  assert.ok(corpus.quantities.traps.questions.some(q => q.kind === 'trap-untaught'), 'untaught trap exists');
  assert.ok(corpus.facts.length === 120, 'original fact split is unchanged');
  const report = evaluateQuantities(corpus, { seed: 1337, brainSeed: 7 });
  assert.equal(report.setupFailures.length, 0);
  assert.equal(report.total, 52);
  assert.equal(report.correct, 52);
  assert.equal(report.wrong, 0);
  assert.equal(report.abstained, 8);
  assert.equal(report.traps.questions, 16);
  assert.equal(report.traps.correct, 16);
  assert.equal(report.traps.refused, 8);
  assert.equal(report.traps.wrong, 0);
  assert.equal(report.traps.storedUnchanged, true);
  for (const kind of ['value', 'compare', 'compare-reverse', 'convert', 'difference', 'how-many-more', 'total', 'trap-mixed-convert', 'trap-mixed-compare', 'trap-mixed-total', 'trap-unparseable', 'trap-untaught']) {
    assert.ok(report.byKind[kind] && report.byKind[kind].total > 0, 'quantity kind covered: ' + kind);
    assert.equal(report.byKind[kind].wrong, 0, 'quantity kind has no wrong answers: ' + kind);
  }
  const src = readdirSync(new URL('../src/', import.meta.url))
    .filter(f => f.endsWith('.js'))
    .map(f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')).join('\n');
  for (const q of caseQuestions) assert.equal(src.includes(q.text), false, 'quantity question stays out of src: ' + q.text);
  for (const part of corpus.quantities.cases) {
    for (const row of part.teach) assert.equal(src.includes(row.input), false, 'quantity teach statement stays out of src: ' + row.input);
  }
  for (const q of corpus.quantities.traps.questions) assert.equal(src.includes(q.text), false, 'quantity trap question stays out of src: ' + q.text);
  for (const row of corpus.quantities.traps.teach) assert.equal(src.includes(row.input), false, 'quantity trap statement stays out of src: ' + row.input);
});

test('repo corpus has a separate percent section with expected abstentions, 0 wrong and no source copies', () => {
  const corpus = loadCorpus(DEFAULT_CORPUS);
  assert.ok(corpus.percent, 'percent section exists');
  const caseQuestions = corpus.percent.cases.flatMap(part => part.questions);
  assert.equal(caseQuestions.length, 32);
  assert.equal(corpus.percent.cases.length, 5);
  assert.equal(corpus.percent.traps.questions.length, 9);
  for (const kind of ['trap-mixed-unit', 'trap-zero-base', 'trap-untaught', 'trap-unknown-base', 'trap-percent-of-percent']) {
    assert.ok(corpus.percent.traps.questions.some(q => q.kind === kind), 'percent trap exists: ' + kind);
  }
  const abstentions = corpus.percent.traps.questions.filter(q => /do not know that yet/i.test(q.expected));
  assert.equal(abstentions.length, 5, 'expected abstentions are listed');
  assert.equal(corpus.facts.length, 120, 'original fact split is unchanged');
  const report = evaluatePercent(corpus, { seed: 1337, brainSeed: 7 });
  assert.equal(report.setupFailures.length, 0);
  assert.equal(report.total, 41);
  assert.equal(report.correct, 41);
  assert.equal(report.wrong, 0);
  assert.equal(report.abstained, 5);
  assert.equal(report.traps.questions, 9);
  assert.equal(report.traps.correct, 9);
  assert.equal(report.traps.refused, 4);
  assert.equal(report.traps.abstained, 5);
  assert.equal(report.traps.wrong, 0);
  assert.equal(report.traps.storedUnchanged, true);
  for (const kind of ['percent-of', 'percent-of-plain', 'percent-plus', 'percent-minus', 'percent-link-query', 'percent-relative-more', 'percent-compare-more', 'percent-change', 'percent-change-rounded', 'trap-mixed-unit', 'trap-zero-base', 'trap-untaught', 'trap-unknown-base', 'trap-percent-of-percent']) {
    assert.ok(report.byKind[kind] && report.byKind[kind].total > 0, 'percent kind covered: ' + kind);
    assert.equal(report.byKind[kind].wrong, 0, 'percent kind has no wrong answers: ' + kind);
  }
  assert.ok(report.rows.some(r => r.kind === 'percent-change-rounded' && r.rounded === true), 'rounded percent is marked');
  const src = readdirSync(new URL('../src/', import.meta.url))
    .filter(f => f.endsWith('.js'))
    .map(f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')).join('\n');
  for (const q of caseQuestions) assert.equal(src.includes(q.text), false, 'percent question stays out of src: ' + q.text);
  for (const part of corpus.percent.cases) {
    for (const row of part.teach) assert.equal(src.includes(row.input), false, 'percent teach statement stays out of src: ' + row.input);
  }
  for (const q of corpus.percent.traps.questions) assert.equal(src.includes(q.text), false, 'percent trap question stays out of src: ' + q.text);
  for (const row of corpus.percent.traps.teach) assert.equal(src.includes(row.input), false, 'percent trap statement stays out of src: ' + row.input);
});

test('repo corpus has a separate quantifier section with expected abstentions, refusals, 0 wrong and no source copies', () => {
  const corpus = loadCorpus(DEFAULT_CORPUS);
  assert.ok(corpus.quantifier, 'quantifier section exists');
  const caseQuestions = corpus.quantifier.cases.flatMap(part => part.questions);
  assert.equal(caseQuestions.length, 11);
  assert.equal(corpus.quantifier.cases.length, 6);
  assert.equal(corpus.quantifier.traps.questions.length, 7);
  const attempts = corpus.quantifier.traps.attempts;
  assert.ok(attempts.some(a => a.expectedReason === 'quantifier-conflict'), 'conflict attempt listed');
  assert.ok(attempts.some(a => a.expectedReason === 'quantifier-loop'), 'loop attempt listed');
  assert.ok(attempts.some(a => /^allowed-/.test(a.expectedReason)), 'allowed attempts listed');
  const abstentions = [...caseQuestions, ...corpus.quantifier.traps.questions].filter(q => /do not know that yet/i.test(q.expected));
  assert.equal(abstentions.length, 7, 'expected abstentions are listed');
  assert.equal(corpus.facts.length, 120, 'original fact split is unchanged');
  const report = evaluateQuantifier(corpus, { seed: 1337, brainSeed: 7 });
  assert.equal(report.setupFailures.length, 0);
  assert.equal(report.total, 27);
  assert.equal(report.correct, 27);
  assert.equal(report.wrong, 0);
  assert.equal(report.abstained, 7);
  assert.equal(report.traps.attempts, attempts.length);
  assert.equal(report.traps.correct, attempts.length);
  assert.equal(report.traps.refused, attempts.filter(a => !/^allowed-/.test(a.expectedReason)).length);
  assert.equal(report.traps.questions, 7);
  assert.equal(report.traps.abstained, 5);
  assert.equal(report.traps.wrong, 0);
  assert.equal(report.traps.storedUnchanged, true);
  for (const kind of ['all-are', 'no-rule', 'weak-abstain', 'probably', 'chain', 'quantifier-trap', 'trap-repetition', 'trap-probably', 'trap-subclass', 'trap-not-all', 'trap-not-all-probably', 'trap-no-stronger', 'trap-weak-no-certain']) {
    assert.ok(report.byKind[kind] && report.byKind[kind].total > 0, 'quantifier kind covered: ' + kind);
    assert.equal(report.byKind[kind].wrong, 0, 'quantifier kind has no wrong answers: ' + kind);
  }
  assert.ok(report.rows.some(r => r.kind === 'probably' && r.certainty === false), 'probably answer keeps weak certainty');
  assert.ok(report.rows.some(r => r.kind === 'all-are' && r.certainty === true), 'all answer is certain');
  const src = readdirSync(new URL('../src/', import.meta.url))
    .filter(f => f.endsWith('.js'))
    .map(f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')).join('\n');
  for (const q of caseQuestions) assert.equal(src.includes(q.text), false, 'quantifier question stays out of src: ' + q.text);
  for (const part of corpus.quantifier.cases) {
    for (const row of part.teach) assert.equal(src.includes(row.input), false, 'quantifier teach statement stays out of src: ' + row.input);
  }
  for (const q of corpus.quantifier.traps.questions) assert.equal(src.includes(q.text), false, 'quantifier trap question stays out of src: ' + q.text);
  for (const row of corpus.quantifier.traps.teach) assert.equal(src.includes(row.input), false, 'quantifier trap statement stays out of src: ' + row.input);
  for (const row of attempts) assert.equal(src.includes(row.input), false, 'quantifier trap attempt stays out of src: ' + row.input);
});

test('repo corpus has a separate estimates section with expected abstentions, refusals, 0 wrong and no source copies', () => {
  const corpus = loadCorpus(DEFAULT_CORPUS);
  assert.ok(corpus.estimates, 'estimates section exists');
  const caseQuestions = corpus.estimates.cases.flatMap(part => part.questions);
  assert.equal(caseQuestions.length, 13);
  assert.equal(corpus.estimates.cases.length, 6);
  assert.equal(corpus.estimates.traps.questions.length, 6);
  const attempts = corpus.estimates.traps.attempts;
  assert.ok(attempts.some(a => a.expectedReason === 'estimate-conflict'), 'conflict attempt listed');
  assert.ok(attempts.some(a => /^allowed-/.test(a.expectedReason)), 'allowed attempts listed');
  const abstentions = [...caseQuestions, ...corpus.estimates.traps.questions].filter(q => /do not know that yet|doesn.t know how to respond/i.test(q.expected));
  assert.equal(abstentions.length, 4, 'expected abstentions are listed');
  assert.ok(corpus.estimates.traps.questions.some(q => /^I cannot /.test(q.expected)), 'refusal question listed');
  assert.equal(corpus.facts.length, 120, 'original fact split is unchanged');
  const report = evaluateEstimates(corpus, { seed: 1337, brainSeed: 7 });
  assert.equal(report.setupFailures.length, 0);
  assert.equal(report.total, 25);
  assert.equal(report.correct, 25);
  assert.equal(report.wrong, 0);
  assert.equal(report.abstained, 4);
  assert.equal(report.traps.attempts, attempts.length);
  assert.equal(report.traps.correct, attempts.length);
  assert.equal(report.traps.refused, attempts.filter(a => !/^allowed-/.test(a.expectedReason)).length);
  assert.equal(report.traps.questions, 6);
  assert.equal(report.traps.abstained, 3);
  assert.equal(report.traps.refusedQuestions, 1);
  assert.equal(report.traps.wrong, 0);
  assert.equal(report.traps.storedUnchanged, true);
  for (const kind of ['about-answer', 'bound-total', 'bound-answer', 'bound-difference', 'about-total', 'about-difference', 'about-percent', 'bound-percent', 'estimates-trap', 'trap-compare', 'trap-difference-undecided', 'trap-untaught', 'trap-mixed-units', 'trap-repetition', 'trap-convert']) {
    assert.ok(report.byKind[kind] && report.byKind[kind].total > 0, 'estimates kind covered: ' + kind);
    assert.equal(report.byKind[kind].wrong, 0, 'estimates kind has no wrong answers: ' + kind);
  }
  assert.ok(report.rows.some(r => r.kind === 'about-answer' && r.marker === 'about'), 'rough answer keeps about marker');
  const src = readdirSync(new URL('../src/', import.meta.url))
    .filter(f => f.endsWith('.js'))
    .map(f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')).join('\n');
  for (const q of caseQuestions) assert.equal(src.includes(q.text), false, 'estimates question stays out of src: ' + q.text);
  for (const part of corpus.estimates.cases) {
    for (const row of part.teach) assert.equal(src.includes(row.input), false, 'estimates teach statement stays out of src: ' + row.input);
  }
  for (const q of corpus.estimates.traps.questions) assert.equal(src.includes(q.text), false, 'estimates trap question stays out of src: ' + q.text);
  for (const row of corpus.estimates.traps.teach) assert.equal(src.includes(row.input), false, 'estimates trap statement stays out of src: ' + row.input);
  for (const row of attempts) assert.equal(src.includes(row.input), false, 'estimates trap attempt stays out of src: ' + row.input);
});

test('repo corpus has a separate conversational learning section with 30 cases, 0 wrong and no source copies', () => {
  const corpus = loadCorpus(DEFAULT_CORPUS);
  assert.ok(corpus.conversational, 'conversational section exists');
  assert.equal(corpus.conversational.cases.length, 30);
  const report = evaluateConversational(corpus, { seed: 1337, brainSeed: 7 });
  assert.equal(report.setupFailures, undefined);
  assert.equal(report.total, 30);
  assert.equal(report.correct, 30);
  assert.equal(report.wrong, 0);
  assert.equal(report.failures.length, 0);
  for (const cat of ['facts-from-chat', 'clarify-once', 'corrections-winning', 'teach-line-boost', 'reply-kind-wording']) {
    assert.ok(report.byCategory[cat] && report.byCategory[cat].total > 0, 'conversational category covered: ' + cat);
    assert.equal(report.byCategory[cat].wrong, 0, 'conversational category has no wrong cases: ' + cat);
  }
  const src = readdirSync(new URL('../src/', import.meta.url))
    .filter(f => f.endsWith('.js'))
    .map(f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8'))
    .join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const part of corpus.conversational.cases) {
    for (const step of part.steps) {
      const text = step.text || step.wording || '';
      if (text && text.length >= 8) assert.equal(src.includes(text), false, 'conversational eval text stays out of src: ' + text);
    }
  }
});

test('repo corpus has a separate layered replies section with 25 cases, 0 wrong and no source copies', () => {
  const corpus = loadCorpus(DEFAULT_CORPUS);
  assert.ok(corpus.layers, 'layers section exists');
  assert.equal(corpus.layers.cases.length, 25);
  const report = evaluateLayers(corpus, { seed: 1337, brainSeed: 7 });
  assert.equal(report.total, 25);
  assert.equal(report.correct, 25);
  assert.equal(report.wrong, 0);
  assert.equal(report.failures.length, 0);
  for (const cat of ['two-contexts', 'retention', 'specificity', 'tie', 'flag-off', 'honesty']) {
    assert.ok(report.byCategory[cat] && report.byCategory[cat].total > 0, 'layers category covered: ' + cat);
    assert.equal(report.byCategory[cat].wrong, 0, 'layers category has no wrong cases: ' + cat);
  }
  const src = readdirSync(new URL('../src/', import.meta.url))
    .filter(f => f.endsWith('.js'))
    .map(f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8'))
    .join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const part of corpus.layers.cases) {
    for (const step of part.steps) {
      for (const text of [step.text, step.wording, step.input, step.replyText]) {
        if (text && text.length >= 8) assert.equal(src.includes(text), false, 'layers eval text stays out of src: ' + text);
      }
    }
  }
});

test('single-reply eval guard catches two-answer text and passes single-candidate replies', () => {
  assert.equal(isJoinedTwoAnswer('actually did / good', ['actually did', 'good']), true);
  assert.equal(isJoinedTwoAnswer('good', ['actually did', 'good']), false);
  assert.equal(isJoinedTwoAnswer('good / actually did', ['good', 'actually did']), true);
  const guard = evaluateSingleReplyGuard({ seed: 1337, brainSeed: 7 });
  assert.ok(guard.total >= 4, 'owner prompt fixtures are checked');
  assert.ok(guard.twoCandidateRows >= 2, 'low-confidence two-candidate prompts are checked');
  assert.equal(guard.joined, 0);
  assert.equal(guard.wrong, 0);
  assert.equal(guard.failures.length, 0);
  for (const row of guard.rows) {
    assert.equal(row.reply.includes(' / '), false, 'no slash join in reply: ' + row.prompt);
    if (row.twoCandidates) assert.ok(row.alternatives.includes(row.reply), 'reply is one candidate: ' + row.prompt);
  }
  const report = evaluate({ corpus: toyCorpus, testFraction: 0.34, seed: 3, brainSeed: 7, verbose: false });
  assert.ok(report.singleReply, 'eval report includes the single-reply guard');
  assert.equal(report.singleReply.wrong, 0);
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
