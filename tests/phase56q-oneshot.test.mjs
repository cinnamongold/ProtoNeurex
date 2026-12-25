import test from 'node:test';
import assert from 'node:assert/strict';
import { Brain, ABSTAIN_TEXT } from '../src/brain.js';

const rows = [
  ['ana owns the car', 'ana', 'who owns the car?'],
  ['ben owns the bike', 'ben', 'who owns the bike?'],
  ['the boat belongs to cara', 'cara', 'who does the boat belong to?'],
  ['dana owns the desk', 'dana', 'who owns the desk?'],
  ['the house belongs to eva', 'eva', 'who does the house belong to?'],
  ['finn owns the guitar', 'finn', 'who owns the guitar?'],
  ['the watch belongs to gina', 'gina', 'who does the watch belong to?'],
  ['hana drives a red truck', 'red truck', 'what does hana drive?'],
  ['ivan drives a green bus', 'green bus', 'what does ivan drive?'],
  ['julia drives a yellow taxi', 'yellow taxi', 'what does julia drive?'],
  ['kai drives a silver scooter', 'silver scooter', 'what does kai drive?'],
  ['lara drives a black sedan', 'black sedan', 'what does lara drive?'],
  ['milo drives a white van', 'white van', 'what does milo drive?'],
  ['nora drives a blue coupe', 'blue coupe', 'what does nora drive?'],
  ['olga lives in berlin', 'berlin', 'where does olga live?'],
  ['paul lives in cairo', 'cairo', 'where does paul live?'],
  ['quinn lives in denver', 'denver', 'where does quinn live?'],
  ['rosa lives in edinburgh', 'edinburgh', 'where does rosa live?'],
  ['sam lives in florence', 'florence', 'where does sam live?'],
  ['tina lives in geneva', 'geneva', 'where does tina live?'],
  ['uma lives in helsinki', 'helsinki', 'where does uma live?'],
  ['the cup is made of glass', 'glass', 'what is the cup made of?'],
  ['the pendant is made of gold', 'gold', 'what is the pendant made of?'],
  ['the mat is made of rubber', 'rubber', 'what is the mat made of?'],
  ['the bowl is made of clay', 'clay', 'what is the bowl made of?'],
  ['the flute is made of silver', 'silver', 'what is the flute made of?'],
  ['the crate is made of pine', 'pine', 'what is the crate made of?'],
  ['the tile is made of slate', 'slate', 'what is the tile made of?'],
  ["victor's job is baker", 'baker', "what is victor's job?"],
  ["wendy's job is clerk", 'clerk', "what is wendy's job?"],
  ["xavier's job is dentist", 'dentist', "what is xavier's job?"],
  ["yara's job is editor", 'editor', "what is yara's job?"],
  ["zane's job is florist", 'florist', "what is zane's job?"],
  ["abby's job is guard", 'guard', "what is abby's job?"],
  ['the concert starts at 8', '8', 'when does the concert start?'],
  ['the parade begins at 9', '9', 'when does the parade begin?'],
  ['the trial opens at 10', '10', 'when does the trial open?'],
  ['the store closes at 6', '6', 'when does the store close?'],
  ['the bell rings at 7', '7', 'when does the bell ring?'],
  ['the game ends at 5', '5', 'when does the game end?'],
];

test('one-shot fact learning answers reworded questions for 40 taught facts', () => {
  let pass = 0;
  for (let i = 0; i < rows.length; i++) {
    const [stmt, expected, q] = rows[i];
    const b = new Brain({ seed: 1 });
    const res = b.teach({ input: stmt, replyText: expected });
    assert.equal(res.ok, true, 'teach failed row ' + (i + 1));
    b.chat = []; b.recentOutputs = [];
    const msg = b.respond(q, { seed: 7 });
    const reply = String(msg.text || '');
    const abstained = msg.abstained === true || reply === ABSTAIN_TEXT;
    assert.equal(abstained, false, 'row ' + (i + 1) + ' abstained: ' + stmt + ' -> ' + q);
    assert.equal(reply, expected, 'row ' + (i + 1) + ' wrong reply: ' + stmt + ' -> ' + q);
    pass++;
  }
  assert.equal(pass, rows.length);
});