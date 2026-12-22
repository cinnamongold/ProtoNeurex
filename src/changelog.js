// RULE: Every new piece must add a new entry at the TOP of CHANGELOG before it
// ships. Each entry needs a real date (YYYY-MM-DD), a short plain title, and one
// or two short plain lines a non-coder can read. Do not put commit hashes in
// visible text. tests/changelog.test.mjs fails if the list is unsorted, a date
// is missing, or a line is empty.

export const CHANGELOG = [
  {
    id: 'phase-53-benchmark-fix-2026-12-22',
    date: '2026-12-22',
    title: 'Fixed the held-out benchmark and re-baselined',
    lines: [
      'Stopped teaching test-fact wordings before scoring held-out; honest baseline is 1/108 unseen facts with 3 wrong.',
      'New names: recall, unfamiliar wording, unseen facts, reasoning from learned facts; old figure labelled legacy.'
    ]
  },
  {
    id: 'phase-52-warmchat-candidate-fallback-2026-12-22',
    date: '2026-12-22',
    title: 'Warm-chat candidate retrieval and full-system fallback',
    lines: [
      'Candidate retrieval now runs on every turn, including warm chats; guard filter restored and candidate answers marked non-dialogue.',
      'Full system now falls back to engine candidate answers on unparsed abstentions: 38/96, zero wrong, matching engine alone.'
    ]
  },
  {
    id: 'phase-51-adversarial-candidate-fixes-2026-12-22',
    date: '2026-12-22',
    title: 'Adversarial wording set, candidate wiring fix, and 462 of 462 probes',
    lines: [
      'Added 96 adversarial wording cases across six trap types; full system and engine alone score zero wrong.',
      'Candidate retrieval now runs every turn; last four hard probes closed; facts 94/108, wording 222/240, taught 248/252, zero wrong.'
    ]
  },
  {
    id: 'phase-50-candidate-retrieval-2026-12-22',
    date: '2026-12-22',
    title: 'Candidate fact retrieval and abstention safety',
    lines: [
      'Engine now indexes taught facts by subject and object word forms with learned IDF weights, improving held-out recall.',
      'Hard mode stays at 458 of 462 and the full test suite passes.'
    ]
  },
  {
    id: 'weakness-hunt-49-2026-12-22',
    date: '2026-12-22',
    title: 'Diagnosed engine misses and loosened abstention',
    lines: [
      'Hard mode now passes 458 of 462 after better spelling tolerance.',
      'Engine held-out facts rose from 40 to 58 of 108, and wording from 155 to 185 of 240, with no wrong answers.'
    ]
  },
  {
    id: 'weakness-hunt-48b-2026-12-22',
    date: '2026-12-22',
    title: 'Spelling tolerance and a vector attempt',
    lines: [
      'Hard mode now passes 432 of 462 after general spelling tolerance for rotated and swapped letters.',
      'Tried learned word vectors for question-to-fact matching. They scored 28 of 72 alone and did not help, so they were removed.'
    ]
  },
  {
    id: 'weakness-hunt-48-2026-12-22',
    date: '2026-12-22',
    title: 'Harder wording fixes and an engine attempt',
    lines: [
      'Hard mode now passes 433 of 462 probes after better filler handling and repeated-question cleanup.',
      'Tried a new wording feature in the engine abstention model. It did not change held-out numbers, so it was reverted.'
    ]
  },
  {
    id: 'weakness-hunt-47-2026-12-22',
    date: '2026-12-22',
    title: 'Harder probes and a filler fix',
    lines: [
      'Added a hard probe mode that rewords every probe. It found 107 failures, mostly wording the parsers missed.',
      'Stripping polite filler from input fixed 57 of them. Engine numbers stayed the same, with zero wrong answers.'
    ]
  },
  {
    id: 'weakness-hunt-46-2026-12-22',
    date: '2026-12-22',
    title: 'Weakness hunt and 462 passing probes',
    lines: [
      'Ran 462 generated probes over the routes the app already has. All pass.',
      'Offline eval and engine-alone eval match Phase 44. Phone timings and route share are updated in the docs.'
    ]
  },
  {
    id: 'dreams-main-chat-declutter-2026-12-22',
    date: '2026-12-22',
    title: 'Dreams in the main chat and a cleaner phone screen',
    lines: [
      'Dreams now land in the main chat by default, marked with a Dream badge, with sources behind a where from toggle.',
      'Settings has Dreams in a separate menu to bring back the old thread. The phone header keeps one menu button and panels open one at a time.'
    ]
  },
  {
    id: 'dream-topics-2026-12-21',
    date: '2026-12-21',
    title: 'Dream up a topic from what the brain learned',
    lines: [
      'The plus menu has Dream up a topic. It mixes two or three learned pieces into a playful question in its own bounded thread.',
      'Dreams are marked, saved, shown in Knowledge as Dream and deleted after a confirm. Flag off hides the action, dreams stay readable.'
    ]
  },
  {
    id: 'readable-brain-file-2026-12-21',
    date: '2026-12-21',
    title: 'Export and import a readable brain file',
    lines: [
      'Settings can export a small readable .pnz.json file with taught pairs, fixed replies, facts, layers, words, pins and chat in plain text.',
      'Import shows a summary first, then merge that keeps your wording on clashes or replace behind a second confirm. Bad files are refused.'
    ]
  },
  {
    id: 'engine-knowledge-search-2026-12-21',
    date: '2026-12-21',
    title: 'Search what the brain learned and pin useful items',
    lines: [
      'The Knowledge panel searches taught pairs, fixed replies, facts, chains, words and chat turns, with kind and warning filters.',
      'Up to 8 items can be pinned for quick reach, survive save, reload and import, and never change answers.'
    ]
  },
  {
    id: 'engine-history-undo-2026-12-21',
    date: '2026-12-21',
    title: 'See what changed the brain and undo the last safe action',
    lines: [
      'History keeps the last 10 learning actions with short plain rows for teaches, fixes, guidance, features, imports and chat learning.',
      'Undo restores the exact prior state after a confirm step and refuses plainly when later learning depends on the action.'
    ]
  },
  {
    id: 'engine-save-credit-2026-12-21',
    date: '2026-12-21',
    title: 'Saving stays reliable after many corrections',
    lines: [
      'Credit events list at most 16 keys while keeping the true applied-key count, and old in-memory credit state is cleaned before saving.',
      'Restored continual-evaluation settings stay inside their documented bounds, so loaded saves no longer fail after new checkpoints.'
    ]
  },
  {
    id: 'engine-why-selfcheck-2026-12-21',
    date: '2026-12-21',
    title: 'Answers explain themselves and check their own work',
    lines: [
      'Asking why repeats the taught facts, chain hops, time or turn behind the last answer in learned explanation wording; unclear cases abstain.',
      'A second path re-checks comparison, quantity, percent and time answers, names both paths in lineage and logs any disagreement.'
    ]
  },
  {
    id: 'engine-time-followups-2026-12-21',
    date: '2026-12-21',
    title: 'Facts over time and follow-up questions',
    lines: [
      'Taught time words like used to and on Monday keep old and new values apart; past and future questions use only the matching time.',
      'Follow-ups like "what about the jar?" or "it" reuse the last taught subject or property, and abstain when unsure.'
    ]
  },
  {
    id: 'engine-dialogue-signals-2026-12-21',
    date: '2026-12-21',
    title: 'Engine learns dialogue and wider honesty',
    lines: [
      'The engine alone now uses learned chat context, layer keys, negation and tense wording, answering those sections with zero wrong.',
      'Phone-profile median answer time fell from 495 ms to 285 ms after caching repeated state work; full answers stay the same.'
    ]
  },
  {
    id: 'engine-honesty-zero-wrong-2026-12-21',
    date: '2026-12-21',
    title: 'Engine alone never answers wrong',
    lines: [
      'The engine alone now skips chat/layer routes and uses a learned fact-evidence gate, so every engine-alone section has zero wrong answers.',
      'The chain covers category properties, overrides, quantity sums and differences, percent links and ties, keeping every hop id in lineage.'
    ]
  },
  {
    id: 'engine-chain-reasoning-2026-12-21',
    date: '2026-12-21',
    title: 'The engine walks taught facts',
    lines: [
      'The engine now walks taught facts with a learned next-fact and stop step, so reasoning sections answer alone with zero wrong.',
      'Safe reasoning routes move to the engine; every engine answer names its taught-fact lineage in the Lab and full eval stays identical.'
    ]
  },
  {
    id: 'engine-fact-level-generalization-2026-12-21',
    date: '2026-12-21',
    title: 'Neural engine learns facts, not just wording',
    lines: [
      'The candidate engine now trains against answers of other taught facts, so it can pick the asked fact beyond exact wording.',
      'Engine-only runs abstain when unsure, and held-out fact and wording scores rise with no new full-system wrong answers.'
    ]
  },
  {
    id: 'engine-recall-competition-2026-12-21',
    date: '2026-12-21',
    title: 'Neural engine competes on recall',
    lines: [
      'The neural candidate engine now answers confident recall questions first and falls back to plain recall when unsure.',
      'Spaced reviews strengthen learned pairs, and the Lab shows which route answered the last message.'
    ]
  },
  {
    id: 'quantifier-property-chain-2026-12-21',
    date: '2026-12-21',
    title: 'All rules chain through plain properties',
    lines: [
      'An all rule now chains through a plain class property, while some and most still do not become all.',
      'Conflicting class properties are refused or left undecided instead of picking one.'
    ]
  },
  {
    id: 'question-coverage-2026-12-21',
    date: '2026-12-21',
    title: 'More question forms reach known facts',
    lines: [
      'Reworded recall, yes/no facts, action and location questions, long messages and count totals now reach what the brain knows.',
      'Unknown subjects and near ties still get no guess, and no fixed reply sentences were added.'
    ]
  },
  {
    id: 'weakness-hunt-probes-2026-12-21',
    date: '2026-12-21',
    title: 'Probe hunt and fact changes',
    lines: [
      'A probe harness now attacks every brain path and ranks real failures in a weakness table.',
      'Changing a taught value now replaces the old one, and which-is-heavier questions use known chains.'
    ]
  },
  {
    id: 'loose-numbers-bounds-2026-12-21',
    date: '2026-12-21',
    title: 'Loose numbers and bounds',
    lines: [
      'Loose numbers like about 25 minutes stay rough, and bounds like at least 4 kg stay bounded.',
      'Sums, differences and percentages follow that strength, bad bounds are refused for a fix, and guesses are skipped.'
    ]
  },
  {
    id: 'quantifier-rules-2026-12-20',
    date: '2026-12-20',
    title: 'Rules with all, most, some and no',
    lines: [
      'The brain can now use rules with all, most, some and no, and it chains all rules safely.',
      'Most, some and not all stay undecided, and a rule that contradicts another or loops back is refused for you to correct.'
    ]
  },
  {
    id: 'percent-reasoning-2026-12-20',
    date: '2026-12-20',
    title: 'Percent questions and careful changes',
    lines: [
      'The brain can now work out percentages from numbers you taught it, including increases, decreases and comparisons.',
      'It refuses mixed units and zero division, and it never guesses a missing base number.'
    ]
  },
  {
    id: 'optimization-sweep-2026-12-20',
    date: '2026-12-20',
    title: 'Smaller app and capped diagnostics',
    lines: [
      'Unused code is gone and diagnostic exports stay under a small fixed byte cap.',
      'When a diagnostic is cut, it shows a clear marker with the real size.'
    ]
  },
  {
    id: 'no-fixed-replies-2026-12-20',
    date: '2026-12-20',
    title: 'Replies come only from learned words',
    lines: [
      'Every reply now uses words learned from you or your facts, not a built-in sentence frame.',
      'If the brain has no wording for a kind of reply, it shows a notice you can double-tap to teach.'
    ]
  },
  {
    id: 'clear-icons-changelog-2026-12-20',
    date: '2026-12-20',
    title: 'Clear icons and a changelog',
    lines: [
      'Buttons now show simple drawn icons with plain names.',
      "Settings has a What's new page you can read on your phone."
    ]
  },
  {
    id: 'single-reply-2026-12-20',
    date: '2026-12-20',
    title: 'One answer at a time',
    lines: [
      'The brain no longer joins two answers with a slash when it is unsure.',
      'It gives one answer and puts other ideas in the details.'
    ]
  },
  {
    id: 'layered-replies-2026-12-20',
    date: '2026-12-20',
    title: 'Replies that fit the moment',
    lines: [
      'A message can now have more than one learned reply for different times or topics.',
      'The brain picks the best match and keeps the other replies saved.'
    ]
  },
  {
    id: 'conversational-learning-2026-12-20',
    date: '2026-12-20',
    title: 'Learns from normal chat',
    lines: [
      'The brain now learns useful wording and facts from ordinary messages.',
      'It can learn short reply habits, such as how to say it does not know.'
    ]
  },
  {
    id: 'quantity-reasoning-2026-12-20',
    date: '2026-12-20',
    title: 'Careful amount questions',
    lines: [
      'Questions about sizes, weights and units now get careful answers.',
      'Unsafe or unsupported sums are refused and saved facts are left unchanged.'
    ]
  },
  {
    id: 'category-inference-2026-12-20',
    date: '2026-12-20',
    title: 'Groups and shared properties',
    lines: [
      'The brain can answer questions about groups and the properties they share.',
      'It respects exceptions and refuses loops or conflicting claims.'
    ]
  },
  {
    id: 'transitive-comparison-2026-12-20',
    date: '2026-12-20',
    title: 'Comparisons through a chain',
    lines: [
      'The brain can compare things through several known facts, such as A before B and B before C.',
      'It refuses loops and keeps saved facts unchanged.'
    ]
  },
  {
    id: 'negation-tense-2026-12-20',
    date: '2026-12-20',
    title: 'Not and past-tense questions',
    lines: [
      'Questions with "not" and questions about the past now get honest answers.',
      'The brain says when it only knows how things stand now.'
    ]
  },
  {
    id: 'features-panel-2026-12-20',
    date: '2026-12-20',
    title: 'Features panel',
    lines: [
      'A new Features panel lists every learned ability with a live readout.',
      'You can turn each one on or off and reset all to on.'
    ]
  },
  {
    id: 'facts-and-answers-2026-12-20',
    date: '2026-12-20',
    title: 'Facts and honest "I do not know"',
    lines: [
      'The brain now learns facts from your examples and answers fact questions in new wordings.',
      'If it has no support, it says it does not know yet instead of guessing.'
    ]
  },
  {
    id: 'account-sync-2026-12-20',
    date: '2026-12-20',
    title: 'Optional account sync',
    lines: [
      'You can sign in by email to sync your brain between devices.',
      'The app still works offline and while signed out.'
    ]
  },
  {
    id: 'chemistry-helper-2026-12-19',
    date: '2026-12-19',
    title: 'A small chemistry helper',
    lines: [
      'A bounded messenger layer now nudges the brain toward recent and well-supported answers.',
      'It is an internal helper, not a claim about real brain chemistry.'
    ]
  },
  {
    id: 'first-build-2026-12-19',
    date: '2026-12-19',
    title: 'First working build',
    lines: [
      'The first browser version of Protoneuronz Next was built.',
      'It learns examples you teach, saves them in your browser, and builds replies from what it learned.'
    ]
  }
];

export const CHANGELOG_STORAGE_KEY = 'pnz.changelogSeen';

export function latestChangelogId(entries = CHANGELOG) {
  return entries.length ? entries[0].id : '';
}

export function isChangelogUnread(seenId, entries = CHANGELOG) {
  const latest = latestChangelogId(entries);
  return !!latest && seenId !== latest;
}

export function readSeenChangelogId(backend) {
  try {
    return backend?.getItem?.(CHANGELOG_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function markChangelogSeen(backend, entries = CHANGELOG) {
  const latest = latestChangelogId(entries);
  try {
    if (latest) backend?.setItem?.(CHANGELOG_STORAGE_KEY, latest);
  } catch {
    // A browser with storage disabled can still read the changelog.
  }
  return latest;
}

export function formatChangelogDate(iso) {
  const date = new Date(iso + 'T00:00:00Z');
  if (Number.isNaN(date.getTime())) return String(iso || '');
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
