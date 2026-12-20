// Percentage reasoning: taught bases, safe increases and decreases, percent
// versus number comparisons, mixed-unit refusals, zero cases and learned
// reply-kind wording.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain, ABSTAIN_TEXT } from '../src/brain.js';
import { featureReadout } from '../src/feature-catalog.js';
import { SYSTEM_NOTICE_TEXT, replyKindWording } from '../src/conversational.js';

function ask(brain, text) {
  return { msg: brain.respond(text, { seed: 7 }) };
}

function stores() {
  const b = new Brain({ seed: 1 });
  b.teach({ input: 'the jar holds 400 ml', replyText: 'noted' });
  b.teach({ input: 'the cart holds 250 ml', replyText: 'noted' });
  b.teach({ input: 'the box weighs 2 kg', replyText: 'noted' });
  b.teach({ input: 'the price is 200', replyText: 'noted' });
  b.teach({ input: 'the sack weighs a few kg', replyText: 'noted' });
  return b;
}

test('percent flag is on by default, has a live readout and is in the Reasoning group', () => {
  const b = new Brain({ seed: 1 });
  assert.equal(b.settings.features.percentreasoning, true);
  assert.equal(featureReadout(b, 'percentreasoning'), 'on · 0 percent facts');
  const taught = stores();
  assert.equal(taught.settings.features.percentreasoning, true);
  assert.equal(taught.percentSummary().active, true);
  assert.equal(taught.percentSummary().bases, 1);
  assert.equal(taught.percentSummary().percentFacts, 1);
  assert.equal(featureReadout(taught, 'percentreasoning'), 'on · 1 percent fact');
  const linked = new Brain({ seed: 1 });
  linked.teach({ input: 'the jar holds 400 ml', replyText: 'noted' });
  linked.teach({ input: 'the box is 20% heavier than the jar', replyText: 'noted' });
  linked.teach({ input: 'the price is 200', replyText: 'noted' });
  linked.teach({ input: 'the price went up 10%', replyText: 'noted' });
  assert.equal(linked.percentSummary().links, 1);
  assert.equal(linked.percentSummary().changes, 1);
  assert.equal(featureReadout(linked, 'percentreasoning'), 'on · 3 percent facts');
});

test('percent of a taught quantity or plain number uses the owner words and exact values', () => {
  const b = stores();
  const jar = ask(b, 'what is 25% of the jar?').msg;
  assert.equal(jar.text, '25% of 400 ml is 100 ml');
  assert.equal(jar.replyKind, 'percent-inference');
  assert.equal(jar.replyKindCanonical, 'answer');
  assert.equal(jar.percentInference.type, 'of');
  assert.equal(jar.percentInference.rounded, false);
  assert.equal(ask(b, 'what is 10 percent of the cart?').msg.text, '10% of 250 ml is 25 ml');
  assert.equal(ask(b, 'what is 15% of the cart?').msg.text, '15% of 250 ml is 37.5 ml');
  assert.equal(ask(b, 'what is 10% of the price?').msg.text, '10% of 200 is 20');
  assert.equal(ask(b, 'what is 30% of 200?').msg.text, '30% of 200 is 60');
  assert.equal(ask(b, 'what is 25% of 80 ml?').msg.text, '25% of 80 ml is 20 ml');
  assert.equal(ask(b, 'what is 0% of 50?').msg.text, '0% of 50 is 0');
  assert.equal(ask(b, 'what is 25% of 0?').msg.text, '25% of 0 is 0');
});

test('percent increases and decreases work from numbers, taught bases and statements', () => {
  const b = stores();
  assert.equal(ask(b, 'what is 50 plus 10 percent?').msg.text, '50 + 10% = 55');
  assert.equal(ask(b, 'what is 50 minus 10 percent?').msg.text, '50 - 10% = 45');
  assert.equal(ask(b, 'what is 80 plus 25%?').msg.text, '80 + 25% = 100');

  const linked = new Brain({ seed: 1 });
  linked.teach({ input: 'the jar holds 400 ml', replyText: 'noted' });
  linked.teach({ input: 'the box is 20% heavier than the jar', replyText: 'noted' });
  const linkFact = linked.listFacts().find(f => f.relation === 'percent-link');
  assert.ok(linkFact);
  assert.equal(linkFact.subjectKey, 'box');
  assert.equal(linkFact.percentKey, 'jar');
  assert.equal(linkFact.object, 'the jar');
  assert.equal(linkFact.percentValue, '20');
  assert.equal(linkFact.percentDirection, 'more');
  const derived = ask(linked, 'how much does the box weigh?').msg;
  assert.equal(derived.text, 'the box is 20% heavier than the jar: 20% of 400 ml is 80 ml; 400 ml + 80 ml = 480 ml');
  assert.equal(derived.percentInference.type, 'link-query');
  assert.equal(ask(linked, 'what is 20% heavier than the jar?').msg.text,
    '20% of 400 ml is 80 ml; 400 ml + 80 ml = 480 ml');

  const lighter = new Brain({ seed: 1 });
  lighter.teach({ input: 'the jar holds 400 ml', replyText: 'noted' });
  lighter.teach({ input: 'the cup is 25% lighter than the jar', replyText: 'noted' });
  assert.equal(ask(lighter, 'how much does the cup hold?').msg.text,
    'the cup is 25% lighter than the jar: 25% of 400 ml is 100 ml; 400 ml - 100 ml = 300 ml');
  assert.equal(ask(lighter, 'what is 25% lighter than the jar?').msg.text,
    '25% of 400 ml is 100 ml; 400 ml - 100 ml = 300 ml');

  const price = new Brain({ seed: 1 });
  price.teach({ input: 'the price is 200', replyText: 'noted' });
  price.teach({ input: 'the price went up 10%', replyText: 'noted' });
  assert.equal(price.listFacts().find(f => f.relation === 'percent-change').percentDirection, 'up');
  assert.equal(ask(price, 'what is the price now?').msg.text,
    'the price is 220: 10% of 200 is 20; 200 + 20 = 220');

  const down = new Brain({ seed: 1 });
  down.teach({ input: 'the price is 200', replyText: 'noted' });
  down.teach({ input: 'the price went down 10%', replyText: 'noted' });
  assert.equal(ask(down, 'what is the price after the decrease?').msg.text,
    'the price is 180: 10% of 200 is 20; 200 - 20 = 180');
});

test('percent change is exact when clean and says about when rounded', () => {
  const b = new Brain({ seed: 1 });
  const up = ask(b, 'what is the percent change from 40 to 50?').msg;
  assert.equal(up.text, '(50 - 40) / 40 = 25%');
  assert.equal(up.percentInference.rounded, false);
  const rounded = ask(b, 'what is the percent change from 3 to 4?').msg;
  assert.equal(rounded.text, '(4 - 3) / 3 = about 33.3%');
  assert.equal(rounded.percentInference.rounded, true);
  assert.equal(ask(b, 'what is the percentage increase from 3 to 4?').msg.text, '(4 - 3) / 3 = about 33.3%');
  assert.equal(ask(b, 'what is the percent change from 50 to 40?').msg.text, '(40 - 50) / 50 = -20%');
  assert.equal(ask(b, 'what is the percent change from 2 kg to 500 g?').msg.text, '(500 g - 2 kg) / 2 kg = -75%');
});

test('percent versus number comparison is worked out and mixed units are refused', () => {
  const b = stores();
  const more = ask(b, 'is 30% of 200 more than 50?').msg;
  assert.equal(more.text, '30% of 200 is 60; 60 > 50');
  assert.equal(more.percentInference.type, 'compare');
  assert.equal(more.percentInference.comparison, '>');
  assert.equal(ask(b, 'is 20% of 200 more than 50?').msg.text, '20% of 200 is 40; 40 < 50');
  assert.equal(ask(b, 'is 25% of 200 less than 60?').msg.text, '25% of 200 is 50; 50 < 60');
  assert.equal(ask(b, 'is 20% of the box more than 500 g?').msg.text, '20% of 2 kg is 0.4 kg; 0.4 kg < 500 g');

  const mixed = ask(b, 'is 20% of 10 ml more than 5 kg?').msg;
  assert.equal(mixed.replyKind, 'percent-refusal');
  assert.equal(mixed.replyKindCanonical, 'refused');
  assert.equal(mixed.refused, true);
  assert.equal(mixed.text, SYSTEM_NOTICE_TEXT);
  assert.equal(mixed.percentInference.reason, 'mixed-unit-compare');
  assert.doesNotMatch(mixed.text, /Infinity|NaN/);
});

test('zero division, untaught bases, unknown quantities and percent of percent abstain or refuse plainly', () => {
  const b = stores();
  const zero = ask(b, 'what is the percent change from 0 to 50?').msg;
  assert.equal(zero.replyKind, 'percent-refusal');
  assert.equal(zero.replyKindCanonical, 'refused');
  assert.equal(zero.refused, true);
  assert.equal(zero.percentInference.reason, 'zero-base');
  assert.doesNotMatch(zero.text, /Infinity|NaN|∞/);
  assert.equal(zero.text, SYSTEM_NOTICE_TEXT);
  const zeroUnit = ask(b, 'what is the percentage increase from 0 ml to 50 ml?').msg;
  assert.equal(zeroUnit.refused, true);
  assert.equal(zeroUnit.percentInference.reason, 'zero-base');

  for (const q of [
    'what is 25% of the sack?',
    'what is 20% of 25%?',
    'what is 20% of 25 percent?',
    'what is 25% of the crate?'
  ]) {
    const msg = ask(b, q).msg;
    assert.equal(msg.text, ABSTAIN_TEXT, q);
    assert.equal(msg.abstained, true, q);
    assert.equal(msg.replyKindCanonical, 'does-not-know', q);
    assert.doesNotMatch(msg.text, /\d/, q);
  }
  assert.equal(ask(b, 'what is 20% of 25%?').msg.abstentionReason, 'percent-of-percent');
  assert.equal(ask(b, 'what is 25% of the sack?').msg.abstentionReason, 'unknown-base');

  const untaught = new Brain({ seed: 1 });
  assert.equal(ask(untaught, 'what is 25% of the jar?').msg.abstained, true);
  const noLink = ask(untaught, 'how much does the box weigh?').msg;
  assert.equal(noLink.text, ABSTAIN_TEXT);
  assert.notEqual(noLink.replyKind, 'percent-inference');
  assert.equal(ask(untaught, 'what is 25% of the jar?').msg.abstentionReason, 'untaught-base');
  const linkedNoBase = new Brain({ seed: 1 });
  linkedNoBase.teach({ input: 'the box is 20% heavier than the jar', replyText: 'noted' });
  assert.equal(ask(linkedNoBase, 'how much does the box weigh?').msg.abstained, true);
  assert.equal(ask(linkedNoBase, 'how much does the box weigh?').msg.abstentionReason, 'untaught-base');
});

test('percent refusals and abstentions use learned reply wording and the double-tap teach path', () => {
  const b = stores();
  const refused = ask(b, 'is 20% of 10 ml more than 5 kg?').msg;
  assert.equal(refused.text, SYSTEM_NOTICE_TEXT);
  assert.equal(refused.systemNotice.kind, 'refused');
  const fixed = b.fixAnswer({ messageId: refused.id, text: 'those units do not mix in my percent notes' });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.replyKind, 'refused');
  assert.equal(replyKindWording(b.conversationState, 'refused'), 'those units do not mix in my percent notes');
  const again = ask(b, 'is 20% of 10 ml more than 5 kg?').msg;
  assert.equal(again.replyKindCanonical, 'refused');
  assert.equal(again.text, 'those units do not mix in my percent notes');
  assert.equal(again.systemNotice, undefined);

  const gap = ask(b, 'what is 25% of the crate?').msg;
  assert.equal(gap.text, SYSTEM_NOTICE_TEXT);
  assert.equal(gap.systemNotice.kind, 'does-not-know');
  const fixedGap = b.fixAnswer({ messageId: gap.id, text: 'I have not been taught that base yet' });
  assert.equal(fixedGap.ok, true);
  assert.equal(fixedGap.replyKind, 'does-not-know');
  const gapAgain = ask(b, 'what is 25% of the crate?').msg;
  assert.equal(gapAgain.text, 'I have not been taught that base yet');
  assert.equal(gapAgain.systemNotice, undefined);

  // A fresh refusal keeps the student's own taught wording after a reload.
  const fresh = new Brain({ seed: 1 });
  fresh.teachReplyKind('refused', 'that percentage question breaks my unit rule');
  const restored = Brain.fromSave(JSON.parse(JSON.stringify(fresh.snapshot())));
  restored.teach({ input: 'the jar holds 400 ml', replyText: 'noted' });
  const restoredMixed = ask(restored, 'is 20% of 10 ml more than 5 kg?').msg;
  assert.equal(restoredMixed.text, 'that percentage question breaks my unit rule');
});

test('percent facts survive snapshot restore and never print non-finite text', () => {
  const b = stores();
  b.teach({ input: 'the box is 20% heavier than the jar', replyText: 'noted' });
  b.teach({ input: 'the price went up 10%', replyText: 'noted' });
  const restored = Brain.fromSave(JSON.parse(JSON.stringify(b.snapshot())));
  assert.equal(featureReadout(restored, 'percentreasoning'), 'on · 3 percent facts');
  assert.equal(ask(restored, 'what is 25% of the jar?').msg.text, '25% of 400 ml is 100 ml');
  assert.equal(ask(restored, 'how much does the box weigh?').msg.text,
    'the box is 20% heavier than the jar: 20% of 400 ml is 80 ml; 400 ml + 80 ml = 480 ml');
  assert.equal(ask(restored, 'what is the price now?').msg.text,
    'the price is 220: 10% of 200 is 20; 200 + 20 = 220');
  for (const q of ['what is 25% of 0?', 'what is the percent change from 0 to 50?', 'what is 20% of 25%?']) {
    const msg = ask(restored, q).msg;
    assert.doesNotMatch(msg.text, /Infinity|NaN|undefined|null/);
  }
});

test('percent flag off restores the exact older fact extraction and question routing', () => {
  const b = new Brain({ seed: 1 });
  b.setFeature('percentreasoning', false);
  assert.equal(b.settings.features.percentreasoning, false);
  assert.equal(featureReadout(b, 'percentreasoning'), 'off · 0 percent facts');
  const base = b.teach({ input: 'the price is 200', replyText: 'noted' });
  assert.equal(base.ok, true);
  assert.equal(base.record.fact.relation, 'property', 'old parser treats a plain number statement as a property');
  const link = b.teach({ input: 'the box is 20% heavier than the jar', replyText: 'noted' });
  assert.equal(link.ok, true);
  assert.equal(link.record.fact.relation, 'property');
  b.teach({ input: 'the jar holds 400 ml', replyText: 'noted' });
  b.teach({ input: 'the price went up 10%', replyText: 'noted' });
  assert.equal(b.listFacts().filter(f => String(f.relation).startsWith('percent-')).length, 0);
  assert.equal(b.percentSummary().active, false);
  assert.equal(b.percentSummary().percentFacts, 0);
  assert.equal(featureReadout(b, 'percentreasoning'), 'off · 0 percent facts');
  for (const q of [
    'what is 25% of the jar?',
    'is 30% of 200 more than 50?',
    'is 20% of 10 ml more than 5 kg?',
    'what is 50 plus 10 percent?',
    'what is the percent change from 0 to 50?'
  ]) {
    const msg = ask(b, q).msg;
    assert.equal(msg.percentInference, undefined, q);
    assert.notEqual(msg.replyKind, 'percent-inference', q);
    assert.notEqual(msg.replyKind, 'percent-refusal', q);
  }
  // Existing quantity answers are untouched while percent is off.
  assert.equal(ask(b, 'how much does the jar hold?').msg.text, 'the jar holds 400 ml.');
});
