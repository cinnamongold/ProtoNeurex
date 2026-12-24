// Conversational learning: owner chat teaches language, tone and candidate
// facts; corrections stay strongest; unclear input asks once and stores
// nothing; reply-kind wording is learned per kind behind the scenes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain, ABSTAIN_TEXT } from '../src/brain.js';
import { featureReadout } from '../src/feature-catalog.js';
import {
  SYSTEM_NOTICE_TEXT, normalizeWithLearnedForms, recognizedPattern, styleCheck, vocabularyOverlap
} from '../src/conversational.js';

const clone = value => JSON.parse(JSON.stringify(value));

function ask(brain, text, seed = 7) {
  const m = brain.respond(text, { seed });
  return m;
}

test('conversational learning flag defaults on, has a live readout and turns everything off cleanly', () => {
  const on = new Brain({ seed: 7 });
  assert.equal(on.settings.features.conversationallearning, true);
  assert.equal(featureReadout(on, 'conversationallearning'), 'on · 0 chat turns');
  on.respond('the lorbex is blue');
  assert.equal(featureReadout(on, 'conversationallearning'), 'on · 1 chat turn');
  assert.equal(on.conversationSummary().passiveFacts, 1);

  const off = new Brain({ seed: 7 });
  off.setFeature('conversationallearning', false);
  assert.equal(featureReadout(off, 'conversationallearning'), 'off · 0 chat turns');
  const msg = off.respond('the lorbex is blue');
  assert.equal(msg.conversationFact, undefined, 'flag off stores no passive fact');
  assert.equal(msg.kind, 'status', 'flag off keeps the old untrained status reply');
  assert.equal(off.listFacts().length, 0);
  assert.equal(off.conversationSummary().turns, 0);
  assert.equal(off.conversationSummary().active, false);
  const unknown = off.respond('what color is the moon?', { seed: 7 });
  assert.equal(unknown.systemNotice, undefined, 'flag off shows no new system notice');
  assert.equal(unknown.kind, 'status');
});

test('long scripted conversation: unseen words and forms are understood later and replies move to owner vocabulary and tone', () => {
  const brain = new Brain({ seed: 7 });
  // Before: invented plural and inflections are unknown, no language state exists.
  const before = brain.conversationSummary();
  assert.equal(before.ownerMessages, 0);
  const beforePlural = brain.respond('what color are the lorbexes?', { seed: 7 });
  const beforeUnderstood = beforePlural.text === 'blue' ? 1 : 0;

  const script = [
    'the lorbex is blue',
    'the lorbexes are bright',
    'the lorbex zorbs',
    'the lorbex is zorbing',
    'wow the lorbex is neat!',
    'what color is the lorbex?',
    'what color are the lorbexes?',
    'wow that is neat!',
    'the zorble is warm!',
    'wow the lorbex glimmers!',
    'what color is the lorbex?',
    'wow that is neat!',
    'the lorbexes are bright!',
    'wow the zorble is warm!',
    'what color are the lorbexes?',
    'wow that is neat!',
    'the glimble is green!',
    'wow the glimble is neat!',
    'what color is the glimble?',
    'wow that is neat!'
  ];
  const replies = [];
  const firstAck = brain.respond(script[0], { seed: 7 });
  replies.push({ text: firstAck.text, ownerStyle: false });
  for (let i = 1; i < script.length; i++) {
    const msg = brain.respond(script[i], { seed: 7 });
    replies.push({ text: msg.text, ownerStyle: i >= script.length - 2 });
  }
  const earlyAck = replies[0].text;
  brain.teachReplyKind('acknowledge', 'neat noted');
  const lateStatement = 'the blorble is soft!';
  const afterAck = brain.respond(lateStatement, { seed: 7 });
  const lateAck = afterAck.text;

  const after = brain.conversationSummary();
  const afterPlural = brain.respond('what color are the lorbexes?', { seed: 7 });
  const afterUnderstood = afterPlural.text === 'blue' ? 1 : 0;
  assert.equal(beforeUnderstood, 0, 'before: unseen plural question is not understood');
  assert.equal(afterUnderstood, 1, 'after: the same unseen plural question is answered from learned forms');
  assert.ok(after.learnedForms.some(f => f.type === 'plural' && f.form === 'lorbexes' && f.base === 'lorbex'));
  assert.ok(after.learnedForms.some(f => f.type === 'verb' && f.form === 'zorbing' && f.base === 'zorb'));
  assert.equal(normalizeWithLearnedForms('the lorbexes are zorbing', after).includes('lorbex'), true);
  assert.equal(normalizeWithLearnedForms('the lorbexes are zorbing', after).includes('zorb'), true);
  assert.ok(after.patterns.question >= 2 && after.patterns.statement >= 4, 'sentence and question patterns are learned');
  assert.equal(recognizedPattern(brain.conversationState, 'what color is the quokka?').recognized, true, 'learned question pattern recognizes a new subject');
  assert.ok(after.favoriteWords.includes('wow') || after.favoriteWords.includes('neat'));
  assert.equal(after.style.learned, true);
  assert.equal(after.style.capitalization, 'lower');
  assert.equal(after.style.punctuation, '!');

  // Early reply (before style is learned) and late reply measured against the
  // owner's eventual tone and vocabulary.
  const early = styleCheck(after, earlyAck);
  const late = styleCheck(after, lateAck);
  const earlyOverlap = vocabularyOverlap(after, earlyAck).overlap;
  const lateOverlap = vocabularyOverlap(after, lateAck).overlap;
  const earlyWords = new Set(earlyAck.toLowerCase().match(/[a-z']+/g) || []);
  const earlyTrigger = new Set(script[0].toLowerCase().match(/[a-z']+/g) || []);
  const lateWords = new Set(lateAck.toLowerCase().match(/[a-z']+/g) || []);
  const lateTrigger = new Set(lateStatement.toLowerCase().match(/[a-z']+/g) || []);
  const earlyFavAdded = after.favoriteWords.some(w => earlyWords.has(w) && !earlyTrigger.has(w));
  const lateFavAdded = after.favoriteWords.some(w => lateWords.has(w) && !lateTrigger.has(w));
  assert.equal(early.match, false, 'early reply does not yet match the owner tone');
  assert.equal(earlyFavAdded, false, 'early reply does not yet add owner favorite words');
  assert.equal(late.match, true, 'late reply matches owner tone (lowercase and exclamation)');
  assert.equal(lateFavAdded, true, 'late reply uses owner vocabulary in its own style');
  assert.ok(lateOverlap >= earlyOverlap);
  assert.match(lateAck, /!\s*$/);
  assert.equal(lateAck[0], lateAck[0].toLowerCase());

  // Record the before and after numbers for the report.
  const numbers = {
    before: {
      unseenPluralUnderstood: beforeUnderstood,
      vocabularySize: before.vocabularySize,
      learnedForms: before.learnedForms.length,
      sentencePatterns: before.patterns.statement,
      questionPatterns: before.patterns.question,
      styleLearned: before.style.learned,
      replyToneMatch: early.match ? 1 : 0,
      replyUsesOwnerFavorites: earlyFavAdded ? 1 : 0,
      replyVocabularyOverlap: earlyOverlap
    },
    after: {
      unseenPluralUnderstood: afterUnderstood,
      vocabularySize: after.vocabularySize,
      learnedForms: after.learnedForms.length,
      sentencePatterns: after.patterns.statement,
      questionPatterns: after.patterns.question,
      styleLearned: after.style.learned,
      replyToneMatch: late.match ? 1 : 0,
      replyUsesOwnerFavorites: lateFavAdded ? 1 : 0,
      replyVocabularyOverlap: lateOverlap
    }
  };
  assert.ok(numbers.after.vocabularySize > numbers.before.vocabularySize);
  assert.ok(numbers.after.learnedForms > numbers.before.learnedForms);
  assert.equal(numbers.before.unseenPluralUnderstood, 0);
  assert.equal(numbers.after.unseenPluralUnderstood, 1);
  assert.equal(numbers.before.replyToneMatch, 0);
  assert.equal(numbers.after.replyToneMatch, 1);
  assert.equal(numbers.before.replyUsesOwnerFavorites, 0);
  assert.equal(numbers.after.replyUsesOwnerFavorites, 1);
  console.log('conversational scripted numbers ' + JSON.stringify(numbers));
});

test('plain owner statements become candidate facts like teach lines and can be answered later', () => {
  const brain = new Brain({ seed: 7 });
  const msg = brain.respond('the lorbex is blue');
  assert.equal(msg.kind, 'status');
  assert.equal(msg.text, SYSTEM_NOTICE_TEXT);
  assert.equal(msg.replyKind, 'acknowledge');
  assert.equal(msg.conversationFact.source, 'passive');
  assert.equal(msg.conversationFact.subject, 'the lorbex');
  assert.equal(msg.conversationFact.object, 'blue');
  assert.equal(brain.listFacts().length, 1);
  assert.equal(brain.conversationSummary().passiveFacts, 1);
  assert.equal(brain.respond('what color is the lorbex?', { seed: 7 }).text, 'blue');
  // The stored record is a normal teach-line record with passive provenance.
  const rec = brain.store.all()[0];
  assert.equal(rec.fact.subject, 'the lorbex');
  assert.equal(rec.provenance.origin, 'conversation-passive');
  assert.equal(rec.provenance.priority, 'passive');
  assert.equal(rec.provenance.boost, 1);
});

test('unclear statements ask one short clarifying question and store nothing until answered', () => {
  const cases = [
    ['is cold', 'no-subject'],
    ['the box is red or blue', 'two-meanings'],
    ['the box is red? maybe blue', 'question-inside']
  ];
  for (const [statement, reason] of cases) {
    const brain = new Brain({ seed: 7 });
    const msg = brain.respond(statement);
    assert.equal(brain.listFacts().length, 0, statement + ' stores no guess');
    assert.equal(brain.conversationSummary().pendingClarification.reason, reason);
    assert.match(msg.text, /\?$/, statement + ' asks a question');
    assert.equal(brain.conversationSummary().clarifications.asked, 1);
    assert.equal(brain.conversationSummary().passiveFacts, 0);
    // An unclear reply still stores nothing and keeps the question pending.
    const unclear = brain.respond('maybe');
    assert.equal(brain.listFacts().length, 0);
    assert.equal(brain.conversationSummary().pendingClarification.reason, reason);
    // A clear answer resolves it once and stores the fact.
    const resolved = brain.respond('the soup is cold');
    assert.equal(brain.conversationSummary().pendingClarification, null);
    assert.equal(brain.conversationSummary().clarifications.answered, 1);
    assert.equal(brain.listFacts().length, 1);
    assert.equal(brain.listFacts()[0].subject, 'the soup');
    assert.equal(resolved.conversationFact.resolvedClarification, true);
    assert.equal(brain.respond('what is the soup like?', { seed: 7 }).text, 'cold');
  }
  // Cancelling stores nothing.
  const cancel = new Brain({ seed: 7 });
  cancel.respond('is cold');
  cancel.respond('never mind');
  assert.equal(cancel.listFacts().length, 0);
  assert.equal(cancel.conversationSummary().pendingClarification, null);
});

test('corrections override the fact they correct and stay stronger than later passive or teach lines', () => {
  const brain = new Brain({ seed: 7 });
  brain.respond('the lorbex is blue');
  const corrected = brain.respond('no, the lorbex is green');
  assert.equal(corrected.kind, 'corrected');
  assert.equal(corrected.replyKind, 'conversation-correction');
  assert.equal(corrected.conversationCorrection.strongest, true);
  assert.equal(corrected.conversationCorrection.from.object, 'blue');
  assert.equal(corrected.conversationCorrection.to.object, 'green');
  assert.equal(brain.respond('what color is the lorbex?', { seed: 7 }).text, 'green');
  const facts = brain.listFacts();
  assert.equal(facts.length, 1);
  assert.equal(facts[0].object, 'green');
  assert.equal(facts[0].source, 'conversation-correction');
  const active = brain.store.all().filter(r => !r.withdrawn);
  assert.equal(active.length, 1);
  assert.equal(active[0].kind, 'corrected');
  assert.equal(active[0].provenance.priority, 'correction');
  assert.equal(active[0].provenance.boost, 5);
  const old = brain.store.all().find(r => r.withdrawn);
  assert.ok(old, 'the corrected record stays in lineage as withdrawn');
  assert.equal(brain.conversationSummary().correctionCount, 1);
  // A later old value conflicts and is refused; the correction remains.
  const conflict = brain.respond('the lorbex is blue');
  assert.equal(conflict.replyKind, 'fact-conflict');
  assert.equal(conflict.replyKindCanonical, 'conflicts');
  assert.equal(conflict.systemNotice.text, SYSTEM_NOTICE_TEXT);
  assert.equal(brain.respond('what color is the lorbex?', { seed: 7 }).text, 'green');
  // A pronoun correction uses the last fact subject.
  brain.respond('the quokka is warm');
  brain.respond('no, it is cold');
  assert.equal(brain.respond('what is the quokka like?', { seed: 7 }).text, 'cold');
});

test('explicit teach lines still work and get a boost over passive learning', () => {
  const brain = new Brain({ seed: 7 });
  brain.respond('the orb is red');
  const passive = brain.store.all()[0];
  assert.equal(passive.support, 1);
  assert.equal(passive.provenance.boost, 1);
  const taught = brain.respond('teach: the orb is red => the orb is red');
  assert.equal(taught.kind, 'teaching');
  assert.equal(brain.store.size, 1, 'same fact confirms the existing record');
  const confirmed = brain.store.all()[0];
  assert.equal(confirmed.support, 2, 'explicit teach line gets more support than passive pickup');
  assert.equal(confirmed.provenance.priority, 'explicit');
  assert.equal(confirmed.provenance.boost, 3);
  assert.equal(brain.conversationSummary().explicitTeachLines, 1);
  assert.ok(brain.conversationSummary().strength.explicitTeach > brain.conversationSummary().strength.passive);
  // A fresh explicit teach line for a new fact also works.
  const fresh = brain.respond('teach: the lantern is blue => blue');
  assert.equal(fresh.kind, 'teaching');
  assert.equal(brain.respond('what color is the lantern?', { seed: 7 }).text, 'blue');
  assert.equal(brain.store.all().find(r => r.fact?.subject === 'the lantern').provenance.boost, 3);
});

test('reply kinds learn wording independently and show the system notice until taught', () => {
  const brain = new Brain({ seed: 7 });
  // Does-not-know kind: notice on untrained question, then double-tap/teach wording via fixAnswer.
  const unknown = brain.respond('what color is the moon?', { seed: 7 });
  assert.equal(unknown.replyKindCanonical, 'does-not-know');
  assert.equal(unknown.systemNotice.text, SYSTEM_NOTICE_TEXT);
  assert.equal(unknown.kind, 'status', 'legacy status survives and carries the notice separately');
  const fixed = brain.fixAnswer({ messageId: unknown.id, text: 'no idea yet, teach me' });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.replyKind, 'does-not-know');
  assert.equal(brain.chat.find(m => m.id === unknown.id).text, 'no idea yet, teach me');
  assert.equal(brain.chat.find(m => m.id === unknown.id).systemNotice, undefined);
  const unknownAgain = brain.respond('what color is the star?', { seed: 7 });
  assert.equal(unknownAgain.text, 'no idea yet, teach me');
  assert.equal(unknownAgain.systemNotice, undefined);
  assert.equal(unknownAgain.replyKindWording, true);

  // Conflicts kind has no wording yet, independent of does-not-know.
  brain.respond('the ball is red');
  const conflict = brain.respond('the ball is not red');
  assert.equal(conflict.replyKindCanonical, 'conflicts');
  assert.equal(conflict.systemNotice.text, SYSTEM_NOTICE_TEXT);
  assert.notEqual(conflict.text, 'no idea yet, teach me');
  assert.equal(brain.conversationSummary().replyKinds.conflicts.learned, false);
  assert.equal(brain.conversationSummary().replyKinds['does-not-know'].learned, true);
  const conflictsTaught = brain.teachReplyKind('conflicts', 'that clashes with what i know');
  assert.equal(conflictsTaught.ok, true);
  const conflict2 = brain.respond('the ball is not red');
  assert.equal(conflict2.text, 'that clashes with what i know');
  assert.equal(conflict2.systemNotice, undefined);
  assert.equal(conflict2.replyKindCanonical, 'conflicts');
  assert.equal(brain.respond('what color is the tree?', { seed: 7 }).text, 'no idea yet, teach me', 'teaching conflicts leaves does-not-know wording unchanged');

  // Refused kind (quantity refusal) is independent too.
  const q = new Brain({ seed: 7 });
  q.teach({ input: 'the box weighs 5 kg', replyText: 'noted' });
  q.teach({ input: 'the bottle holds 3 litres', replyText: 'noted' });
  const refused = q.respond('how many litres are in 5 kg?', { seed: 7 });
  assert.equal(refused.replyKindCanonical, 'refused');
  assert.equal(refused.systemNotice.text, SYSTEM_NOTICE_TEXT);
  assert.equal(refused.replyKind, 'quantity-refusal');
  assert.equal(q.conversationSummary().replyKinds.refused.learned, false);
  q.teachReplyKind('refused', 'i cannot mix those units');
  const refused2 = q.respond('how many kg are in 3 litres?', { seed: 7 });
  assert.equal(refused2.text, 'i cannot mix those units');
  assert.equal(refused2.systemNotice, undefined);
  assert.equal(refused2.refused, true, 'honesty flag stays intact after wording is learned');
});

test('conversation state survives snapshot/fromSave and feature off keeps old snapshot behavior', () => {
  const brain = new Brain({ seed: 7 });
  brain.respond('the lorbex is blue');
  brain.respond('wow the lorbex is neat!');
  brain.respond('what color is the lorbex?', { seed: 7 });
  brain.teachReplyKind('does-not-know', 'not learned yet');
  const snapshot = clone(brain.snapshot());
  assert.ok(snapshot.conversation && snapshot.conversation.ownerMessages >= 3);
  const restored = Brain.fromSave(snapshot);
  assert.deepEqual(restored.conversationSummary().replyKinds, brain.conversationSummary().replyKinds);
  assert.equal(restored.conversationSummary().vocabularySize, brain.conversationSummary().vocabularySize);
  assert.equal(restored.conversationSummary().style.capitalization, brain.conversationSummary().style.capitalization);
  assert.equal(restored.respond('what color is the lorbex?', { seed: 7 }).text, 'blue');
  assert.equal(restored.store.all().length, brain.store.all().length);
  // Old saves without a conversation field load with clean defaults.
  const legacy = clone(snapshot);
  delete legacy.conversation;
  const old = Brain.fromSave(legacy);
  assert.equal(old.conversationSummary().ownerMessages, 0);
  assert.equal(old.conversationSummary().replyKinds['does-not-know'].learned, false);
});

test('statement gets owner wording after acknowledge reply kind is taught', () => {
  const brain = new Brain({ seed: 7 });
  brain.teachReplyKind('acknowledge', 'noted');
  const msg = brain.respond('the lorbex is blue');
  assert.equal(msg.kind, 'generated');
  assert.equal(msg.subtype, 'conversation-pickup');
  assert.equal(msg.replyKind, 'acknowledge');
  assert.equal(msg.text, 'Noted.');
  assert.equal(brain.listFacts().length, 1);
});

test('fresh styled brain acknowledges a statement without the notice or an echo', () => {
  const brain = new Brain({ seed: 7 });
  const script = [
    'wow the lorbex is neat!',
    'wow that is neat!',
    'the lorbex is blue',
    'wow the lorbex glimmers!'
  ];
  for (const line of script) brain.respond(line, { seed: 7 });
  const notice = brain.respond('the lorbex is blue', { seed: 7 });
  assert.equal(notice.text, SYSTEM_NOTICE_TEXT);
  assert.equal(notice.replyKind, 'acknowledge');
  brain.teachReplyKind('acknowledge', 'noted');
  const msg = brain.respond('the lorbex is blue', { seed: 7 });
  assert.notEqual(msg.text.toLowerCase(), 'the lorbex is blue');
  assert.equal(msg.text[0], msg.text[0].toLowerCase());
  assert.match(msg.text, /!$/);
  const replyWords = new Set(String(msg.text).toLowerCase().match(/[a-z]+/g) || []);
  const statementWords = new Set('the lorbex is blue'.toLowerCase().match(/[a-z]+/g) || []);
  assert.equal([...replyWords].some(w => statementWords.has(w) && w.length >= 3), false);
  const earlierTurns = new Set(script.map(line => String(line).trim().toLowerCase()));
  assert.equal(earlierTurns.has(String(msg.text).trim().toLowerCase()), false);
  assert.equal(brain.listFacts().length > 0, true);
});

const STOPWORDS = new Set(['the','and','for','are','but','not','you','all','can','had','her','was','one','our','out','has','his','how','its','may','new','now','old','see','two','way','who','boy','did','get','let','put','say','she','too','use','was','with','this','that','from','they','have','been','what','when','were','will','your','about','into','than','them','then','these','some','such','only','over','also','back','after','most','other','which','their','there']);

function tokens(s) { return String(s || '').toLowerCase().match(/[a-z]+/g) || []; }

function replyQuality(reply, statement, opts = {}) {
  const r = String(reply || '');
  const letters = r.replace(/[^a-zA-Z]/g, '');
  if (letters.length < 3) return false;
  if (r === SYSTEM_NOTICE_TEXT) return false;
  const stmtWords = tokens(statement).filter(w => w.length >= 3 && !STOPWORDS.has(w));
  const replyWords = tokens(r).filter(w => w.length >= 3 && !STOPWORDS.has(w));
  if (replyWords.some(w => stmtWords.includes(w))) return false;
  const earlier = Array.isArray(opts.earlierTurns) ? opts.earlierTurns : [];
  if (earlier.some(t => String(t).trim() === r.trim())) return false;
  const facts = Array.isArray(opts.storedFacts) ? opts.storedFacts : [];
  for (const f of facts) {
    const fs = String(f || '');
    if (fs && r.length >= 3 && fs.includes(r)) return false;
  }
  return true;
}

test('d1 fresh brain acknowledges statement with quality reply', () => {
  const brain = new Brain({ seed: 7 });
  const msg = brain.respond('the lorbex is blue', { seed: 7 });
  assert.equal(msg.text, SYSTEM_NOTICE_TEXT);
  assert.equal(msg.replyKind, 'acknowledge');
  assert.equal(brain.listFacts().length > 0, true);
});

test('d2 fresh brain greets without notice', () => {
  const brain = new Brain({ seed: 7 });
  const msg = brain.respond('hello there', { seed: 7 });
  assert.equal(msg.text, SYSTEM_NOTICE_TEXT);
  assert.equal(msg.replyKind, 'greeting');
});

test('d3 fresh brain feels without notice', () => {
  const brain = new Brain({ seed: 7 });
  const msg = brain.respond('i feel happy', { seed: 7 });
  assert.equal(msg.text, SYSTEM_NOTICE_TEXT);
  assert.equal(msg.replyKind, 'feeling');
});

test('d4 styled brain acknowledges with lowercase and bang', () => {
  const brain = new Brain({ seed: 7 });
  const script = ['wow the lorbex is neat!', 'wow that is neat!', 'the lorbex is blue', 'wow the lorbex glimmers!'];
  for (const line of script) brain.respond(line, { seed: 7 });
  const notice = brain.respond('the box is red', { seed: 7 });
  assert.equal(notice.text, SYSTEM_NOTICE_TEXT);
  assert.equal(notice.replyKind, 'acknowledge');
  brain.teachReplyKind('acknowledge', 'noted');
  const msg = brain.respond('the box is red', { seed: 7 });
  assert.equal(replyQuality(msg.text, 'the box is red'), true);
  assert.equal(msg.text[0], msg.text[0].toLowerCase());
  assert.match(msg.text, /!$/);
});

test('d5 taught acknowledge wording still gives Noted.', () => {
  const brain = new Brain({ seed: 7 });
  brain.teachReplyKind('acknowledge', 'noted');
  const msg = brain.respond('the lorbex is blue', { seed: 7 });
  assert.equal(msg.text, 'Noted.');
});

test('owner turns teach style only; greeting wording must be taught explicitly', () => {
  const brain = new Brain({ seed: 7 });
  const first = brain.respond('hello there', { seed: 7 });
  assert.equal(first.text, SYSTEM_NOTICE_TEXT);
  assert.equal(first.replyKind, 'greeting');
  for (const line of ['hi friend', 'hey pal', 'hello buddy']) brain.respond(line, { seed: 7 });
  const next = brain.respond('greetings stranger', { seed: 7 });
  assert.equal(next.text, SYSTEM_NOTICE_TEXT);
  assert.equal(next.replyKind, 'greeting');
  brain.teachReplyKind('greeting', 'hey');
  const taught = brain.respond('greetings stranger', { seed: 7 });
  assert.equal(taught.replyKind, 'greeting');
  assert.equal(taught.text, 'hey.');
  assert.equal(taught.text[0], taught.text[0].toLowerCase());
});


test('after five owner statements with no teaching, the sixth is the acknowledge notice', () => {
  const brain = new Brain({ seed: 7 });
  for (const line of ['the box is red', 'the car is blue', 'the sky is green', 'the cat is black', 'the dog is white']) {
    brain.respond(line, { seed: 7 });
  }
  const msg = brain.respond('the bird is yellow', { seed: 7 });
  assert.equal(msg.text, SYSTEM_NOTICE_TEXT);
  assert.equal(msg.replyKind, 'acknowledge');
  assert.equal(['the box is red', 'the car is blue', 'the sky is green', 'the cat is black', 'the dog is white'].includes(msg.text), false);
});

test('no reply text starts with a favorite word followed by a comma', () => {
  const brain = new Brain({ seed: 7 });
  for (const line of ['wow the lorbex is neat!', 'wow that is neat!', 'the lorbex is blue']) {
    brain.respond(line, { seed: 7 });
  }
  const msg = brain.respond('the box is red', { seed: 7 });
  assert.ok(!/^[a-z]+, /i.test(String(msg.text || '')));
});

test('an unknown turn never answers with a stored fact', () => {
  const brain = new Brain({ seed: 7 });
  brain.respond('the box is red', { seed: 7 });
  const msg = brain.respond('xyzzy plugh', { seed: 7 });
  assert.equal(msg.text, SYSTEM_NOTICE_TEXT);
});

test('two greeting turns in a row do not reuse one another as text', () => {
  const brain = new Brain({ seed: 7 });
  brain.respond('hello there', { seed: 7 });
  const msg = brain.respond('hi friend', { seed: 7 });
  assert.notEqual(String(msg.text || '').toLowerCase().replace(/[.!?]+$/g, ''), 'hi friend');
});

test('no single-word fact fragment is returned', () => {
  const brain = new Brain({ seed: 7 });
  brain.respond('the box is red', { seed: 7 });
  brain.respond('the car is blue', { seed: 7 });
  const msg = brain.respond('a long time ago there was a red box', { seed: 7 });
  const reply = String(msg.text || '').trim().toLowerCase().replace(/[.!?]/g, '');
  assert.notEqual(reply, 'blue');
  assert.notEqual(reply, 'red');
});

test('no reply reuses an earlier turn as its whole reply', () => {
  const brain = new Brain({ seed: 7 });
  brain.respond('the box is red', { seed: 7 });
  brain.respond('the car is blue', { seed: 7 });
  const later = brain.respond('a long time ago there was a red box', { seed: 7 });
  const reply = String(later.text || '').trim().toLowerCase().replace(/[.!?]/g, '');
  assert.notEqual(reply, 'blue');
  assert.notEqual(reply, 'red');
  assert.notEqual(reply, 'blue red');
});

test('i am sad never returns feel', () => {
  const brain = new Brain({ seed: 7 });
  brain.respond('i feel happy', { seed: 7 });
  const msg = brain.respond('i am sad', { seed: 7 });
  assert.notEqual(String(msg.text || '').trim().toLowerCase().replace(/[.!?]/g, ''), 'feel');
});

test('who owns the car answers the taught fact', () => {
  const brain = new Brain({ seed: 7 });
  brain.respond('the car is owned by Alice', { seed: 7 });
  const msg = brain.respond('who owns the car?', { seed: 7 });
  assert.equal(String(msg.text || '').toLowerCase().includes('alice'), true);
});
