// Feature 57: readable brain file (.pnz.json) export, validated import,
// merge and confirmed replace. The readable sections are a deterministic view
// of learned knowledge; exactState at the end carries the answer-relevant
// state that the app cannot rebuild safely (and leaves out checkpoint backups
// and migration bookkeeping).

import { Brain } from './brain.js';
import { Tokenizer } from './tokenizer.js';
import {
  SAVE_FORMAT, SAVE_VERSION, validateSave, exportBackup
} from './persistence.js';
import { FEATURE_KEYS } from './features.js';
import { KNOWLEDGE_BOUNDS, isKnowledgePinId, buildKnowledgeItems } from './knowledge.js';
import { LAYER_BOUNDS, normalizeLayerInput } from './layers.js';
import { DREAM_BOUNDS, DREAM_SOURCE_KINDS, validateDreamState } from './dreams.js';

export const BRAIN_FILE_FORMAT = 'PNZNextReadableBrain';
export const BRAIN_FILE_SCHEMA = 1;
export const BRAIN_FILE_APP = 'protoneuronz-next';
export const BRAIN_FILE_APP_VERSION = '0.1.0-phase1';

export const FILE_BOUNDS = Object.freeze({
  maxFileBytes: 2 * 1024 * 1024,
  maxTextLength: 20000,
  maxItems: 4096,
  maxFacts: 8192,
  maxCategories: 8192,
  maxQuantities: 4096,
  maxComparisons: 4096,
  maxChains: 64,
  maxLayers: 1024,
  maxWords: 600,
  maxPins: KNOWLEDGE_BOUNDS.maxPins,
  maxConversationTurns: 150,
  maxGuidanceLines: 16,
  maxDreams: DREAM_BOUNDS.maxDreams
});

export { FILE_BOUNDS as BRAIN_FILE_BOUNDS };

export const COUNT_KEYS = Object.freeze([
  'taughtPairs', 'fixedReplies', 'facts', 'categories', 'quantities', 'comparisons',
  'chains', 'layers', 'words', 'pins', 'conversationTurns', 'dreams'
]);

const TOP_KEYS = Object.freeze([
  'format', 'schema', 'app', 'appVersion', 'exportedAt', 'counts',
  'taught', 'fixed', 'facts', 'categories', 'quantities', 'comparisons', 'chains',
  'layers', 'words', 'pins', 'conversation', 'dreams', 'exactState'
]);
const REQUIRED_TOP_KEYS = Object.freeze(TOP_KEYS.filter(key => key !== 'dreams'));

const SECTION_KEYS = Object.freeze([
  'taught', 'fixed', 'facts', 'categories', 'quantities', 'comparisons', 'chains',
  'layers', 'words', 'pins', 'conversation', 'dreams'
]);

const SECTION_COUNT_KEY = Object.freeze({
  taught: 'taughtPairs', fixed: 'fixedReplies', facts: 'facts', categories: 'categories',
  quantities: 'quantities', comparisons: 'comparisons', chains: 'chains', layers: 'layers',
  words: 'words', pins: 'pins', conversation: 'conversationTurns', dreams: 'dreams'
});

const SECTION_LIMIT = Object.freeze({
  taught: 'maxItems', fixed: 'maxItems', facts: 'maxFacts', categories: 'maxCategories',
  quantities: 'maxQuantities', comparisons: 'maxComparisons', chains: 'maxChains',
  layers: 'maxLayers', words: 'maxWords', pins: 'maxPins', conversation: 'maxConversationTurns', dreams: 'maxDreams'
});

const SECTION_RULES = Object.freeze({
  taught: { required: ['input', 'reply', 'when', 'guidance', 'support'], optional: ['withdrawn'] },
  fixed: { required: ['input', 'reply', 'earlierReply', 'when', 'guidance', 'support'], optional: ['withdrawn'] },
  facts: { required: ['relation', 'subject', 'property', 'value', 'wording'], optional: [] },
  categories: { required: ['subject', 'wording'], optional: ['category', 'property', 'value'] },
  quantities: { required: ['subject', 'value', 'wording'], optional: [] },
  comparisons: { required: ['subject', 'direction', 'scale', 'object', 'wording'], optional: [] },
  chains: { required: ['kind', 'steps'], optional: [] },
  layers: { required: ['input', 'reply', 'when', 'timeOfDay', 'topic', 'stage'], optional: [] },
  words: { required: ['word', 'kind'], optional: [] },
  pins: { required: ['id', 'kind', 'title'], optional: [] },
  conversation: { required: ['role', 'text', 'at', 'kind'], optional: [] },
  dreams: { required: ['id', 'title', 'topic', 'createdAt', 'updatedAt', 'notice', 'sources', 'messages'], optional: [] }
});

const CORE_KEYS = Object.freeze([
  'format', 'version', 'created', 'tokenizer', 'experiences', 'neural', 'settings', 'chat',
  'recentOutputs', 'unfamiliar', 'selfGeneratedTurns', 'seq', 'entityContinuity',
  'workingMemory', 'replay', 'calibration', 'inquiry', 'attribution', 'creditAssignment',
  'strategySelection', 'adaptiveExploration', 'metacognition', 'selfSupervised',
  'resourceScheduler', 'neurochemistry', 'conversation', 'layers', 'selfCheck', 'history',
  'knowledge', 'dreams'
]);

const SETTINGS_KEYS = Object.freeze(['neuralMode', 'neuralGain', 'guidanceGain', 'features', 'factContrast']);
const TOKENIZER_KEYS = Object.freeze(['version', 'nextId', 'tokens', 'merges', 'rejectedMerges', 'pairCounts', 'observations', 'wordFreq']);
const NEURAL_KEYS = Object.freeze(['version', 'seed', 'n', 'cap', 'ticks', 'spikes', 'births', 'pruned', 'dopamine', 'novelty', 'v', 'u', 'trace', 'rate', 'kind', 'targets', 'weights', 'elig', 'readout']);
const EXPERIENCE_SNAPSHOT_KEYS = Object.freeze(['schema', 'nextId', 'order', 'records']);
const RECORD_KEYS = Object.freeze([
  'id', 'kind', 'input', 'reply', 'originalReply', 'fact', 'guidance', 'guidanceSource',
  'context', 'revisions', 'corrections', 'provenance', 'support', 'confirmations',
  'withdrawn', 'withdrawnAt', 'withdrawnReason', 'a', 'b'
]);

const encoder = new TextEncoder();
const clone = value => JSON.parse(JSON.stringify(value));
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);
const byteLength = text => encoder.encode(text).length;
const normLower = value => String(value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

function fail(reason, message) {
  return { ok: false, reason, message, error: message };
}

function isFixedRecord(rec) {
  return rec?.kind === 'corrected' ||
    (rec?.revisions?.length || 0) > 1 ||
    (rec?.corrections?.length || 0) > 0 ||
    (typeof rec?.originalReply === 'string' && rec.originalReply !== '' && rec.originalReply !== rec.reply);
}

function guidanceTexts(rec) {
  return (Array.isArray(rec?.guidance) ? rec.guidance : [])
    .map(g => String(g && typeof g === 'object' ? g.text ?? '' : g ?? ''))
    .filter(text => text.length > 0)
    .slice(0, FILE_BOUNDS.maxGuidanceLines);
}

function factReadable(fact) {
  const relation = String(fact?.relation ?? 'fact');
  let property = fact?.property !== undefined && fact?.property !== null && String(fact.property) !== ''
    ? String(fact.property)
    : relation;
  let value = fact?.value;
  if (value === undefined || value === null || value === '') value = fact?.object;
  if (relation === 'comparison') {
    const comparative = fact?.comparative || (fact?.direction === 'less' ? 'less' : 'more');
    property = String(comparative) + ' than';
    value = fact?.object;
  } else if (relation === 'category') {
    property = 'is';
    value = fact?.object;
  } else if (relation === 'category-property') {
    property = fact?.property || fact?.form || 'property';
    value = fact?.object;
  } else if (relation === 'quantity') {
    property = fact?.quantityMeasure || fact?.quantityFamily || 'amount';
    value = fact?.object ?? [fact?.quantityValue, fact?.quantityUnit].filter(v => v !== undefined && v !== null && v !== '').join(' ');
  }
  return {
    relation,
    subject: String(fact?.subject ?? ''),
    property: String(property ?? ''),
    value: String(value ?? ''),
    wording: String(fact?.wording ?? '')
  };
}

function factWording(fact) {
  const explicit = String(fact?.wording ?? '').replace(/\s+/g, ' ').trim();
  if (explicit) return explicit;
  return [fact?.subject, fact?.property, fact?.object, fact?.value].map(v => String(v ?? '').trim()).filter(Boolean).join(' ');
}

export function buildReadableSections(brain) {
  const snap = brain.snapshot();
  const records = Array.isArray(snap.experiences?.records) ? snap.experiences.records : [];
  const taught = [];
  const fixed = [];
  for (const rec of records) {
    if (!rec || rec.kind === 'equivalence') continue;
    const guidance = guidanceTexts(rec);
    const when = String(rec.context?.after ?? '');
    const support = Number.isFinite(rec.support) ? rec.support : 1;
    const base = { input: String(rec.input ?? ''), reply: String(rec.reply ?? ''), when, guidance, support };
    if (rec.withdrawn) base.withdrawn = true;
    if (isFixedRecord(rec)) {
      fixed.push({
        input: base.input,
        reply: base.reply,
        earlierReply: String(rec.originalReply ?? ''),
        when: base.when,
        guidance: base.guidance,
        support: base.support,
        ...(rec.withdrawn ? { withdrawn: true } : {})
      });
    } else {
      taught.push(base);
    }
  }

  const factEntries = Array.isArray(brain.factEntries) ? brain.factEntries : [];
  const facts = factEntries.map(factReadable);
  const categories = [];
  const quantities = [];
  const comparisons = [];
  for (const fact of factEntries) {
    if (!fact) continue;
    const relation = String(fact.relation ?? '');
    const wording = factWording(fact);
    if (relation === 'category') {
      categories.push({ subject: String(fact.subject ?? ''), category: String(fact.object ?? ''), wording });
    } else if (relation === 'category-property') {
      categories.push({
        subject: String(fact.subject ?? ''),
        property: String(fact.property || fact.form || 'property'),
        value: String(fact.object ?? ''),
        wording
      });
    } else if (relation === 'quantity') {
      const value = fact.object ?? [fact.quantityValue, fact.quantityUnit].filter(v => v !== undefined && v !== null && v !== '').join(' ');
      quantities.push({ subject: String(fact.subject ?? ''), value: String(value ?? ''), wording });
    } else if (relation === 'comparison') {
      comparisons.push({
        subject: String(fact.subject ?? ''),
        direction: String(fact.direction || 'more'),
        scale: String(fact.scale || ''),
        object: String(fact.object ?? ''),
        wording
      });
    }
  }

  const allItems = buildKnowledgeItems(brain);
  const chains = [];
  for (const item of allItems) {
    if (item.kind !== 'chain') continue;
    const steps = [];
    for (const line of item.builtFrom) {
      const m = /^Fact: "([\s\S]*)"\.$/.exec(line);
      if (m) steps.push(m[1]);
    }
    if (steps.length < 2) {
      const parts = String(item.title || '').split(' then ').filter(Boolean);
      steps.push(...parts);
    }
    if (steps.length >= 2) chains.push({ kind: item.typeLabel, steps: steps.slice(0, 4) });
    if (chains.length >= FILE_BOUNDS.maxChains) break;
  }

  const layers = [];
  const messages = snap.layers?.messages && typeof snap.layers.messages === 'object' ? snap.layers.messages : {};
  for (const key of Object.keys(messages).sort()) {
    const entry = messages[key];
    const list = Array.isArray(entry?.layers) ? entry.layers.slice().sort((a, b) => (a.order || 0) - (b.order || 0)) : [];
    for (const layer of list) {
      if (!layer || typeof layer.text !== 'string') continue;
      const circ = layer.circumstance && typeof layer.circumstance === 'object' ? layer.circumstance : {};
      layers.push({
        input: String(layer.input || entry.input || ''),
        reply: String(layer.text),
        when: String(layer.when || ''),
        timeOfDay: String(circ.timeOfDay || ''),
        topic: String(circ.topic || ''),
        stage: String(circ.stage || '')
      });
      if (layers.length >= FILE_BOUNDS.maxLayers) break;
    }
    if (layers.length >= FILE_BOUNDS.maxLayers) break;
  }

  const words = [];
  for (const item of allItems) {
    if (item.kind !== 'word') continue;
    words.push({ word: item.title, kind: item.typeLabel === 'Category word' ? 'category' : 'learned' });
    if (words.length >= FILE_BOUNDS.maxWords) break;
  }
  words.sort((a, b) => (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));

  const itemById = new Map(allItems.map(item => [item.id, item]));
  const rawPins = Array.isArray(snap.knowledge?.pins) ? snap.knowledge.pins : [];
  const pins = rawPins.slice(0, FILE_BOUNDS.maxPins).map(id => {
    const item = itemById.get(id);
    return { id, kind: item ? item.kind : 'unknown', title: item ? item.title : '' };
  });

  const conversation = (Array.isArray(snap.chat) ? snap.chat : []).slice(0, FILE_BOUNDS.maxConversationTurns).map(msg => ({
    role: msg?.role === 'brain' ? 'brain' : 'user',
    text: String(msg?.text ?? ''),
    at: typeof msg?.at === 'string' ? msg.at : '',
    kind: String(msg?.kind || (msg?.role === 'user' ? 'message' : 'reply'))
  }));

  const dreams = (Array.isArray(snap.dreams?.dreams) ? snap.dreams.dreams : []).slice(0, FILE_BOUNDS.maxDreams).map(dream => ({
    id: String(dream?.id ?? ''),
    title: String(dream?.title ?? ''),
    topic: String(dream?.topic ?? ''),
    createdAt: String(dream?.createdAt ?? ''),
    updatedAt: String(dream?.updatedAt ?? ''),
    notice: !!dream?.notice,
    sources: (Array.isArray(dream?.sources) ? dream.sources : [])
      .slice(0, DREAM_BOUNDS.maxSources)
      .map(source => String(source?.kind ?? '') + ': ' + String(source?.label ?? '')),
    messages: (Array.isArray(dream?.messages) ? dream.messages : [])
      .slice(0, DREAM_BOUNDS.maxMessagesPerDream)
      .map(message => ({
        role: message?.role === 'brain' ? 'brain' : 'user',
        text: String(message?.text ?? ''),
        at: String(message?.at ?? ''),
        kind: String(message?.kind || (message?.role === 'user' ? 'message' : 'reply')),
        dream: !!message?.dream
      }))
  }));

  const counts = {
    taughtPairs: taught.length,
    fixedReplies: fixed.length,
    facts: facts.length,
    categories: categories.length,
    quantities: quantities.length,
    comparisons: comparisons.length,
    chains: chains.length,
    layers: layers.length,
    words: words.length,
    pins: pins.length,
    conversationTurns: conversation.length,
    dreams: dreams.length
  };

  return { taught, fixed, facts, categories, quantities, comparisons, chains, layers, words, pins, conversation, dreams, counts };
}

export function brainFileCounts(brain) {
  return buildReadableSections(brain).counts;
}

export function brainFileItemCounts(brain) {
  const counts = brainFileCounts(brain);
  const total = COUNT_KEYS.reduce((sum, key) => sum + (counts[key] || 0), 0);
  return { counts, total };
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (!plain(value)) return value;
  const out = {};
  for (const key of Object.keys(value).sort()) {
    if (value[key] === undefined) continue;
    out[key] = canonicalize(value[key]);
  }
  return out;
}

function trimCoreSnapshot(snapshot) {
  const core = clone(snapshot);
  delete core.continualEvaluation;
  delete core.migration;
  return canonicalize(core);
}

export function formatReadableJson(value) {
  const indent = '  ';
  const format = (node, level) => {
    if (node === null || typeof node !== 'object') return JSON.stringify(node) ?? 'null';
    const pad = indent.repeat(level);
    const inner = indent.repeat(level + 1);
    if (Array.isArray(node)) {
      if (!node.length) return '[]';
      if (node.every(item => item === null || typeof item !== 'object')) {
        return '[' + node.map(item => JSON.stringify(item)).join(', ') + ']';
      }
      if (node.every(item => Array.isArray(item))) {
        const rows = node.map(item => item.every(x => x === null || typeof x !== 'object')
          ? '[' + item.map(x => JSON.stringify(x)).join(', ') + ']'
          : format(item, level + 1));
        return '[\n' + rows.map(row => inner + row).join(',\n') + '\n' + pad + ']';
      }
      return '[\n' + node.map(item => inner + format(item, level + 1)).join(',\n') + '\n' + pad + ']';
    }
    const keys = Object.keys(node).filter(key => node[key] !== undefined);
    if (!keys.length) return '{}';
    return '{\n' + keys.map(key => inner + JSON.stringify(key) + ': ' + format(node[key], level + 1)).join(',\n') + '\n' + pad + '}';
  };
  return format(value, 0) + '\n';
}

function normalizeStamp(now) {
  if (now instanceof Date && Number.isFinite(now.getTime())) return now.toISOString();
  if (typeof now === 'string' && now.length <= 40 && Number.isFinite(Date.parse(now))) return now;
  return new Date().toISOString();
}

function renderReadableFile(brain, nowValue) {
  const now = normalizeStamp(nowValue);
  const snapshot = brain.snapshot();
  const sections = buildReadableSections(brain);
  for (const section of SECTION_KEYS) {
    const sectionError = validateSectionItems(section, sections[section]);
    if (sectionError) throw new Error('The readable brain file cannot be saved: ' + sectionError);
  }
  const core = trimCoreSnapshot(snapshot);
  const file = {
    format: BRAIN_FILE_FORMAT,
    schema: BRAIN_FILE_SCHEMA,
    app: BRAIN_FILE_APP,
    appVersion: BRAIN_FILE_APP_VERSION,
    exportedAt: now,
    counts: sections.counts,
    taught: sections.taught,
    fixed: sections.fixed,
    facts: sections.facts,
    categories: sections.categories,
    quantities: sections.quantities,
    comparisons: sections.comparisons,
    chains: sections.chains,
    layers: sections.layers,
    words: sections.words,
    pins: sections.pins,
    conversation: sections.conversation,
    dreams: sections.dreams,
    exactState: core
  };
  const text = formatReadableJson(file);
  if (byteLength(text) > FILE_BOUNDS.maxFileBytes) {
    throw new Error('The readable brain file is too large. The limit is 2 MB.');
  }
  return text;
}

export function exportBrainFile(brain, { now = new Date().toISOString() } = {}) {
  if (!brain || typeof brain.snapshot !== 'function') throw new Error('No brain to export.');
  if (brain.settings?.features?.readableBrainFile === false) {
    return exportBackup(brain.snapshot(), { now: normalizeStamp(now) });
  }
  return renderReadableFile(brain, now);
}

function unknownKeys(object, allowed) {
  return Object.keys(object).filter(key => !allowed.includes(key));
}

function checkPlainObject(value) {
  return plain(value);
}

function validateTextField(value, label) {
  if (typeof value !== 'string') return label + ' must be text.';
  if (value.length > FILE_BOUNDS.maxTextLength) return label + ' text is too long.';
  return null;
}

function validateSectionItems(section, list) {
  const limitKey = SECTION_LIMIT[section];
  const limit = FILE_BOUNDS[limitKey];
  if (!Array.isArray(list)) return section + ' must be a list.';
  if (list.length > limit) return section + ' has too many items. The limit is ' + limit + '.';
  let totalDreamMessages = 0;
  const rules = SECTION_RULES[section];
  const allowed = [...rules.required, ...rules.optional];
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const label = section + ' item ' + (i + 1);
    if (!checkPlainObject(item)) return label + ' must be an object.';
    const extra = unknownKeys(item, allowed);
    if (extra.length) return 'Unknown field in ' + label + ': ' + extra[0] + '.';
    for (const req of rules.required) if (!(req in item)) return 'Missing field in ' + label + ': ' + req + '.';
    if (section === 'taught' || section === 'fixed') {
      for (const key of ['input', 'reply', 'when', 'earlierReply'].filter(k => k in item)) {
        const err = validateTextField(item[key], label + ' ' + key);
        if (err) return err;
      }
      if (!item.input.trim() && section === 'taught') return label + ' input is empty.';
      if (!Array.isArray(item.guidance)) return label + ' guidance must be a list.';
      if (item.guidance.length > FILE_BOUNDS.maxGuidanceLines) return label + ' has too many guidance lines.';
      for (const line of item.guidance) {
        const err = validateTextField(line, label + ' guidance');
        if (err) return err;
      }
      if (!Number.isFinite(item.support) || item.support < 0) return label + ' support is invalid.';
      if (item.withdrawn !== undefined && typeof item.withdrawn !== 'boolean') return label + ' withdrawn must be true or false.';
    } else if (section === 'facts') {
      for (const key of ['relation', 'subject', 'property', 'value', 'wording']) {
        const err = validateTextField(item[key], label + ' ' + key);
        if (err) return err;
      }
      if (!item.wording) return label + ' wording is empty.';
    } else if (section === 'categories') {
      const hasLink = 'category' in item;
      const hasProperty = 'property' in item || 'value' in item;
      if ((hasLink && hasProperty) || (!hasLink && !hasProperty)) return label + ' must have category or property and value.';
      for (const key of ['subject', 'category', 'property', 'value', 'wording'].filter(k => k in item)) {
        const err = validateTextField(item[key], label + ' ' + key);
        if (err) return err;
      }
      if (!item.wording || (!item.category && !item.value)) return label + ' is empty.';
    } else if (section === 'quantities') {
      for (const key of ['subject', 'value', 'wording']) {
        const err = validateTextField(item[key], label + ' ' + key);
        if (err) return err;
      }
      if (!item.wording || !item.value) return label + ' is empty.';
    } else if (section === 'comparisons') {
      for (const key of ['subject', 'direction', 'scale', 'object', 'wording']) {
        const err = validateTextField(item[key], label + ' ' + key);
        if (err) return err;
      }
      if (!item.wording || !item.subject || !item.object) return label + ' is empty.';
    } else if (section === 'chains') {
      const err = validateTextField(item.kind, label + ' kind');
      if (err) return err;
      if (!Array.isArray(item.steps) || item.steps.length < 2 || item.steps.length > 4) return label + ' needs 2 to 4 steps.';
      for (const step of item.steps) {
        const stepErr = validateTextField(step, label + ' step');
        if (stepErr) return stepErr;
      }
    } else if (section === 'layers') {
      for (const key of ['input', 'reply', 'when', 'timeOfDay', 'topic', 'stage']) {
        const err = validateTextField(item[key], label + ' ' + key);
        if (err) return err;
      }
      if (item.reply.length > LAYER_BOUNDS.maxText) return label + ' reply is too long.';
      if (item.when.length > LAYER_BOUNDS.maxWhen) return label + ' when text is too long.';
      if (item.input.length > 600) return label + ' input text is too long.';
    } else if (section === 'words') {
      const err = validateTextField(item.word, label + ' word');
      if (err) return err;
      if (!item.word.trim() || item.word.length > 200) return label + ' word is invalid.';
      if (!['learned', 'category'].includes(item.kind)) return label + ' kind is invalid.';
    } else if (section === 'pins') {
      if (!isKnowledgePinId(item.id)) return label + ' id is invalid.';
      if (!['taught', 'fixed', 'fact', 'chain', 'conversation', 'word', 'unknown'].includes(item.kind)) return label + ' kind is invalid.';
      const err = validateTextField(item.title, label + ' title');
      if (err) return err;
      if (i > 0 && list.slice(0, i).some(other => other && other.id === item.id)) return 'The pins list has duplicate ids.';
    } else if (section === 'conversation') {
      if (!['user', 'brain'].includes(item.role)) return label + ' role is invalid.';
      for (const key of ['text', 'at', 'kind']) {
        const err = validateTextField(item[key], label + ' ' + key);
        if (err) return err;
      }
      if (item.at.length > 80) return label + ' time text is too long.';
      if (item.kind.length > 40) return label + ' kind text is too long.';
    } else if (section === 'dreams') {
      for (const key of ['id', 'title', 'topic', 'createdAt', 'updatedAt']) {
        const err = validateTextField(item[key], label + ' ' + key);
        if (err) return err;
      }
      if (!/^dream_\d+$/.test(item.id) || item.id.length > DREAM_BOUNDS.maxIdLength) return label + ' id is invalid.';
      if (item.title.length > DREAM_BOUNDS.maxTitleLength) return label + ' title is too long.';
      if (item.topic.length > DREAM_BOUNDS.maxTopicLength) return label + ' topic is too long.';
      if (item.createdAt.length > DREAM_BOUNDS.maxTimeLength || item.updatedAt.length > DREAM_BOUNDS.maxTimeLength) return label + ' timestamp is too long.';
      if (typeof item.notice !== 'boolean') return label + ' notice must be true or false.';
      if (item.notice && (item.title !== '' || item.topic !== '')) return label + ' notice dream cannot carry a title or topic.';
      if (!item.notice && (!item.title || !item.topic)) return label + ' title and topic are required.';
      if (!Array.isArray(item.sources) || item.sources.length > DREAM_BOUNDS.maxSources) return label + ' sources are invalid.';
      if (!item.notice && !item.sources.length) return label + ' sources are required.';
      for (const source of item.sources) {
        const err = validateTextField(source, label + ' source');
        if (err) return err;
        if (!source || source.length > DREAM_BOUNDS.maxSourceLabelLength + DREAM_BOUNDS.maxSourceKindLength + 2) return label + ' source is too long.';
        const sep = source.indexOf(': ');
        if (sep < 1 || !DREAM_SOURCE_KINDS.includes(source.slice(0, sep))) return label + ' source is invalid.';
      }
      if (!Array.isArray(item.messages) || !item.messages.length || item.messages.length > DREAM_BOUNDS.maxMessagesPerDream) return label + ' thread length is invalid.';
      if (item.messages.length > DREAM_BOUNDS.maxMessagesPerDream) return label + ' has too many messages.';
      totalDreamMessages += item.messages.length;
      if (totalDreamMessages > DREAM_BOUNDS.maxTotalMessages) return 'dreams have too many messages. The limit is ' + DREAM_BOUNDS.maxTotalMessages + '.';
      for (const message of item.messages) {
        if (!checkPlainObject(message)) return label + ' message must be an object.';
        const extraMsg = unknownKeys(message, ['role', 'text', 'at', 'kind', 'dream']);
        if (extraMsg.length) return 'Unknown field in ' + label + ' message: ' + extraMsg[0] + '.';
        for (const req of ['role', 'text', 'at', 'kind', 'dream']) if (!(req in message)) return 'Missing field in ' + label + ' message: ' + req + '.';
        if (message.role !== 'user' && message.role !== 'brain') return label + ' message role is invalid.';
        const err = validateTextField(message.text, label + ' message text');
        if (err) return err;
        if (!message.text.trim() || message.text.length > DREAM_BOUNDS.maxMessageLength) return label + ' message text is invalid.';
        if (typeof message.at !== 'string' || message.at.length > DREAM_BOUNDS.maxTimeLength) return label + ' message time is invalid.';
        if (typeof message.kind !== 'string' || message.kind.length > 40) return label + ' message kind is invalid.';
        if (typeof message.dream !== 'boolean') return label + ' message dream flag must be true or false.';
      }
    }
  }
  return null;
}

function validateCounts(counts) {
  if (!plain(counts)) return 'The counts field must be an object.';
  const extra = unknownKeys(counts, COUNT_KEYS);
  if (extra.length) return 'Unknown field in counts: ' + extra[0] + '.';
  for (const key of COUNT_KEYS) {
    if (key === 'dreams' && !(key in counts)) continue;
    if (!(key in counts)) return 'Missing field in counts: ' + key + '.';
    if (!Number.isInteger(counts[key]) || counts[key] < 0) return 'The count for ' + key + ' is invalid.';
  }
  return null;
}

function validateCoreShape(core) {
  if (!plain(core)) return 'The saved brain state must be an object.';
  const coreExtra = unknownKeys(core, CORE_KEYS);
  if (coreExtra.length) return 'Unknown field in the saved brain state: ' + coreExtra[0] + '.';
  for (const key of CORE_KEYS) if (key !== 'dreams' && !(key in core)) return 'Missing field in the saved brain state: ' + key + '.';
  if (core.format !== SAVE_FORMAT) return 'The saved brain state has an unsupported format.';
  if (core.version !== SAVE_VERSION) return 'The saved brain state has an unsupported schema version.';
  if (!plain(core.settings)) return 'The saved brain settings are invalid.';
  const settingsExtra = unknownKeys(core.settings, SETTINGS_KEYS);
  if (settingsExtra.length) return 'Unknown field in saved brain settings: ' + settingsExtra[0] + '.';
  if (!plain(core.settings.features)) return 'The saved feature flags are invalid.';
  const featureExtra = unknownKeys(core.settings.features, FEATURE_KEYS);
  if (featureExtra.length) return 'Unknown feature flag in the saved brain state: ' + featureExtra[0] + '.';
  if (!plain(core.tokenizer)) return 'The saved tokenizer is invalid.';
  const tokenizerExtra = unknownKeys(core.tokenizer, TOKENIZER_KEYS);
  if (tokenizerExtra.length) return 'Unknown field in the saved tokenizer: ' + tokenizerExtra[0] + '.';
  if (!plain(core.neural)) return 'The saved neural state is invalid.';
  const neuralExtra = unknownKeys(core.neural, NEURAL_KEYS);
  if (neuralExtra.length) return 'Unknown field in the saved neural state: ' + neuralExtra[0] + '.';
  if (!plain(core.experiences)) return 'The saved experiences are invalid.';
  const expExtra = unknownKeys(core.experiences, EXPERIENCE_SNAPSHOT_KEYS);
  if (expExtra.length) return 'Unknown field in the saved experience store: ' + expExtra[0] + '.';
  if (Array.isArray(core.experiences.records)) {
    for (let i = 0; i < core.experiences.records.length; i++) {
      const rec = core.experiences.records[i];
      if (!plain(rec)) return 'Saved experience ' + (i + 1) + ' is invalid.';
      const recExtra = unknownKeys(rec, RECORD_KEYS);
      if (recExtra.length) return 'Unknown field in saved experience ' + (i + 1) + ': ' + recExtra[0] + '.';
    }
  }
  if (core.dreams !== undefined) {
    if (!plain(core.dreams)) return 'Saved dreams are invalid.';
    const dreamError = validateDreamState(core.dreams);
    if (dreamError) return 'Saved dreams are invalid: ' + dreamError + '.';
  }
  if (core.knowledge !== undefined) {
    if (!plain(core.knowledge) || unknownKeys(core.knowledge, ['pins']).length) return 'Unknown field in saved knowledge pins.';
    if (!Array.isArray(core.knowledge.pins)) return 'Saved knowledge pins are invalid.';
  }
  if (core.history !== undefined && (!plain(core.history) || unknownKeys(core.history, ['nextId', 'entries']).length)) {
    return 'Unknown field in saved history.';
  }
  return null;
}

export function parseBrainFile(text) {
  try {
    if (typeof text !== 'string') return fail('invalid-file', 'Brain file is not text.');
    const sizeBytes = byteLength(text);
    if (sizeBytes > FILE_BOUNDS.maxFileBytes) {
      return fail('oversized', 'Brain file is too large. The limit is 2 MB.');
    }
    let file;
    try { file = JSON.parse(text); } catch { return fail('malformed-json', 'Brain file is not valid JSON.'); }
    if (!plain(file)) return fail('malformed-json', 'Brain file must contain a JSON object.');
    if (file.format !== BRAIN_FILE_FORMAT) {
      return fail('unsupported-format', 'Unsupported brain file format. This is not a readable brain file; use Import backup for old .pnb files.');
    }
    const extra = unknownKeys(file, TOP_KEYS);
    if (extra.length) return fail('unknown-field', 'Unknown field in brain file: ' + extra[0] + '.');
    for (const key of REQUIRED_TOP_KEYS) if (!(key in file)) return fail('missing-field', 'Missing field in brain file: ' + key + '.');
    if (!('dreams' in file)) file.dreams = [];
    if (plain(file.counts) && !('dreams' in file.counts)) file.counts.dreams = 0;
    if (file.schema !== BRAIN_FILE_SCHEMA) {
      return fail('unsupported-schema', 'Unsupported schema version ' + JSON.stringify(file.schema) + '. This app reads schema version ' + BRAIN_FILE_SCHEMA + '.');
    }
    if (typeof file.app !== 'string' || !file.app || file.app.length > 80) return fail('invalid-field', 'The app name in the brain file is invalid.');
    if (typeof file.appVersion !== 'string' || !file.appVersion || file.appVersion.length > 80) return fail('invalid-field', 'The app version in the brain file is invalid.');
    if (typeof file.exportedAt !== 'string' || !file.exportedAt || file.exportedAt.length > 40 || !Number.isFinite(Date.parse(file.exportedAt))) {
      return fail('invalid-field', 'The export time in the brain file is invalid.');
    }
    const countsError = validateCounts(file.counts);
    if (countsError) return fail('invalid-field', countsError);
    for (const section of SECTION_KEYS) {
      if (!(section in file)) return fail('missing-field', 'Missing field in brain file: ' + section + '.');
      const sectionError = validateSectionItems(section, file[section]);
      if (sectionError) return fail('invalid-field', sectionError);
      const countKey = SECTION_COUNT_KEY[section];
      if (file.counts[countKey] !== file[section].length) {
        return fail('invalid-field', 'The count for ' + countKey + ' does not match the ' + section + ' list.');
      }
    }
    const coreShapeError = validateCoreShape(file.exactState);
    if (coreShapeError) return fail('invalid-state', coreShapeError);
    let core;
    try { core = clone(file.exactState); } catch { return fail('invalid-state', 'The saved brain state could not be read.'); }
    const saveCheck = validateSave(core);
    if (!saveCheck.ok) return fail('invalid-state', 'The saved brain state is invalid: ' + saveCheck.error + '.');
    let candidate;
    try {
      candidate = Brain.fromSave(clone(core));
    } catch (err) {
      return fail('invalid-state', 'The saved brain state is invalid: ' + (err && err.message ? err.message : 'unknown error') + '.');
    }
    let rebuilt;
    try {
      rebuilt = buildReadableSections(candidate);
    } catch (err) {
      return fail('invalid-state', 'The saved brain state could not be rebuilt: ' + (err && err.message ? err.message : 'unknown error') + '.');
    }
    for (const section of SECTION_KEYS) {
      if (JSON.stringify(rebuilt[section]) !== JSON.stringify(file[section])) {
        return fail('readable-mismatch', 'The readable sections do not match the saved brain state.');
      }
    }
    for (const key of COUNT_KEYS) {
      if (rebuilt.counts[key] !== file.counts[key]) {
        return fail('readable-mismatch', 'The readable sections do not match the saved brain state.');
      }
    }
    return {
      ok: true,
      file,
      exactState: core,
      brain: candidate,
      summary: {
        format: file.format,
        schema: file.schema,
        app: file.app,
        appVersion: file.appVersion,
        exportedAt: file.exportedAt,
        counts: clone(file.counts),
        totalItems: COUNT_KEYS.reduce((sum, key) => sum + file.counts[key], 0),
        sizeBytes
      }
    };
  } catch (err) {
    return fail('invalid-file', 'Brain file could not be read: ' + (err && err.message ? err.message : 'unknown error') + '.');
  }
}

function remapPinId(pin, idMap, msgIdMap, baseChat, dreamIdMap = null) {
  if (typeof pin !== 'string') return null;
  if (pin.startsWith('exp:')) {
    const oldId = pin.slice(4);
    return idMap.has(oldId) ? 'exp:' + idMap.get(oldId) : null;
  }
  if (pin.startsWith('fact:')) {
    const m = /^fact:([^:]+):(\d+)$/.exec(pin);
    if (!m || !idMap.has(m[1])) return null;
    return 'fact:' + idMap.get(m[1]) + ':' + m[2];
  }
  if (pin.startsWith('turn:')) {
    let oldId;
    try { oldId = decodeURIComponent(pin.slice(5)); } catch { return null; }
    if (msgIdMap.has(oldId)) return 'turn:' + encodeURIComponent(msgIdMap.get(oldId)).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
    if (baseChat.some(m => m && m.id === oldId)) return pin;
    return null;
  }
  if (pin.startsWith('dream:')) {
    const id = pin.slice(6);
    return dreamIdMap && dreamIdMap.has(id) ? 'dream:' + dreamIdMap.get(id) : null;
  }
  if (pin.startsWith('word:') || pin.startsWith('chain:')) return pin;
  return null;
}

export function mergeBrainFile(currentBrain, parsed, { now = new Date().toISOString() } = {}) {
  if (!currentBrain || typeof currentBrain.snapshot !== 'function') return fail('invalid-current', 'There is no current brain to merge into.');
  if (!parsed || parsed.ok !== true || !parsed.exactState) return fail('invalid-file', 'The brain file is not valid.');
  const stamp = normalizeStamp(now);
  try {
    const beforeText = renderReadableFile(currentBrain, stamp);
    const countsBefore = brainFileCounts(currentBrain);
    const sizeBefore = byteLength(beforeText);
    const base = clone(currentBrain.snapshot());
    const incoming = clone(parsed.exactState);
    const clashes = [];
    const addedByKind = { taughtPairs: 0, fixedReplies: 0, layers: 0, conversationTurns: 0, pins: 0, dreams: 0 };
    let skippedDuplicates = 0;
    let skippedPins = 0;

    const baseExp = base.experiences && typeof base.experiences === 'object' ? base.experiences : { schema: 1, nextId: 1, order: [], records: [] };
    const records = Array.isArray(baseExp.records) ? baseExp.records.map(clone) : [];
    const order = Array.isArray(baseExp.order) ? baseExp.order.slice() : records.map(r => r.id);
    let nextId = Number.isInteger(baseExp.nextId) && baseExp.nextId >= 1 ? baseExp.nextId : 1;
    for (const rec of records) {
      const m = /^exp_(\d+)$/.exec(rec?.id || '');
      const n = m ? Number(m[1]) + 1 : 0;
      if (n > nextId) nextId = n;
    }
    const usedIds = new Set(records.map(r => r?.id).filter(Boolean));
    const idMap = new Map();
    const tokenizer = Tokenizer.from(base.tokenizer);
    const incomingTokenizer = Tokenizer.from(incoming.tokenizer);
    for (const token of incomingTokenizer.tokens) {
      if (token && token.kind === 'word' && typeof token.text === 'string' && !tokenizer.has(token.text)) tokenizer.addWord(token.text);
    }
    const incomingRecords = Array.isArray(incoming.experiences?.records) ? incoming.experiences.records : [];
    for (const rec of incomingRecords) {
      if (!rec || typeof rec !== 'object') continue;
      const key = normLower(rec.input);
      const clash = records.find(r => r && r.kind !== 'equivalence' && !r.withdrawn && normLower(r.input) === key);
      if (clash) {
        if (normLower(clash.reply) === normLower(rec.reply)) { skippedDuplicates++; continue; }
        clashes.push({
          kind: isFixedRecord(clash) || isFixedRecord(rec) ? 'fixed reply' : rec.kind === 'equivalence' ? 'word link' : 'taught pair',
          input: String(rec.input ?? ''),
          kept: String(clash.reply ?? ''),
          skipped: String(rec.reply ?? '')
        });
        continue;
      }
      let newId;
      do { newId = 'exp_' + nextId++; } while (usedIds.has(newId));
      const copy = clone(rec);
      const oldId = copy.id;
      copy.id = newId;
      usedIds.add(newId);
      if (oldId) idMap.set(oldId, newId);
      records.push(copy);
      order.push(newId);
      addedByKind[isFixedRecord(copy) ? 'fixedReplies' : 'taughtPairs']++;
      tokenizer.observe(copy.input);
      tokenizer.observe(copy.reply);
      for (const g of Array.isArray(copy.guidance) ? copy.guidance : []) {
        if (g && typeof g.text === 'string') tokenizer.observe(g.text);
      }
    }
    base.experiences = {
      schema: Number.isInteger(baseExp.schema) ? baseExp.schema : 1,
      nextId,
      order,
      records
    };

    // Merge conversation turns, keeping existing turns and remapping ids.
    const baseChat = Array.isArray(base.chat) ? base.chat.map(clone) : [];
    const incomingChat = Array.isArray(incoming.chat) ? incoming.chat : [];
    const usedMsgIds = new Set(baseChat.map(m => m?.id).filter(Boolean));
    let nextMsgNum = 1;
    for (const id of usedMsgIds) {
      const m = /^m(\d+)$/.exec(id);
      if (m) nextMsgNum = Math.max(nextMsgNum, Number(m[1]) + 1);
    }
    const msgIdMap = new Map();
    const seenTurns = new Set(baseChat.map(m => (m?.role === 'brain' ? 'brain' : 'user') + '\u0000' + normLower(m?.text)));
    let addedTurns = 0;
    for (const msg of incomingChat) {
      if (!msg || typeof msg !== 'object' || typeof msg.text !== 'string') continue;
      const role = msg.role === 'brain' ? 'brain' : 'user';
      const key = role + '\u0000' + normLower(msg.text);
      if (seenTurns.has(key)) { skippedDuplicates++; continue; }
      let newId;
      do { newId = 'm' + nextMsgNum++; } while (usedMsgIds.has(newId));
      const copy = clone(msg);
      const oldId = copy.id;
      copy.id = newId;
      usedMsgIds.add(newId);
      if (oldId) msgIdMap.set(oldId, newId);
      if (copy.experienceId && idMap.has(copy.experienceId)) copy.experienceId = idMap.get(copy.experienceId);
      if (Array.isArray(copy.provenance)) copy.provenance = copy.provenance.map(id => idMap.get(id) || id);
      baseChat.push(copy);
      seenTurns.add(key);
      addedTurns++;
      tokenizer.observe(copy.text);
    }
    base.chat = baseChat;
    addedByKind.conversationTurns = addedTurns;
    base.seq = Math.max(Number.isInteger(base.seq) ? base.seq : 1, baseChat.length + 1, (Number.isInteger(base.seq) ? base.seq : 1) + addedTurns);

    // Merge layer messages, keeping existing wording for the same input.
    const baseLayers = plain(base.layers) ? clone(base.layers) : { version: 1, nextId: 1, nextOrder: 1, messages: {} };
    if (!plain(baseLayers.messages)) baseLayers.messages = {};
    let nextLayerNum = Number.isInteger(baseLayers.nextId) && baseLayers.nextId > 1 ? baseLayers.nextId : 1;
    let nextOrderNum = Number.isInteger(baseLayers.nextOrder) && baseLayers.nextOrder > 1 ? baseLayers.nextOrder : 1;
    const layerIdMap = new Map();
    for (const entry of Object.values(baseLayers.messages)) {
      for (const layer of Array.isArray(entry?.layers) ? entry.layers : []) {
        const m = /^layer_(\d+)$/.exec(layer?.id || '');
        if (m) nextLayerNum = Math.max(nextLayerNum, Number(m[1]) + 1);
        if (Number.isInteger(layer?.order)) nextOrderNum = Math.max(nextOrderNum, layer.order + 1);
      }
    }
    const incomingLayers = plain(incoming.layers) && plain(incoming.layers.messages) ? incoming.layers.messages : {};
    for (const incomingKey of Object.keys(incomingLayers)) {
      const entry = incomingLayers[incomingKey];
      if (!plain(entry) || !Array.isArray(entry.layers)) continue;
      const input = String(entry.input || incomingKey);
      const keyNorm = normalizeLayerInput(input || incomingKey);
      if (!keyNorm) continue;
      const existing = baseLayers.messages[keyNorm];
      if (existing) {
        const existingText = (existing.layers || []).map(l => String(l?.text ?? '') + '|' + String(l?.when ?? '')).sort().join('\n');
        const incomingText = entry.layers.slice().sort((a, b) => (a?.order || 0) - (b?.order || 0)).map(l => String(l?.text ?? '') + '|' + String(l?.when ?? '')).sort().join('\n');
        if (existingText !== incomingText) {
          const alreadyListed = clashes.some(c => c.kind !== 'layer' && normLower(c.input) === normLower(input));
          if (!alreadyListed) {
            clashes.push({
              kind: 'layer',
              input,
              kept: (existing.layers || []).map(l => String(l?.text ?? '')).join(' / '),
              skipped: entry.layers.map(l => String(l?.text ?? '')).join(' / ')
            });
          }
        } else skippedDuplicates++;
        continue;
      }
      const layers = [];
      for (const layer of entry.layers.slice().sort((a, b) => (a?.order || 0) - (b?.order || 0))) {
        if (!layer || typeof layer.text !== 'string' || !layer.text.trim()) continue;
        const oldId = layer.id;
        const newId = 'layer_' + nextLayerNum++;
        if (oldId) layerIdMap.set(oldId, newId);
        const copy = clone(layer);
        copy.id = newId;
        copy.input = input;
        copy.inputKey = keyNorm;
        copy.order = nextOrderNum++;
        layers.push(copy);
        tokenizer.observe(copy.text);
        addedByKind.layers++;
      }
      if (layers.length) baseLayers.messages[keyNorm] = { input, layers };
    }
    baseLayers.version = Number.isInteger(baseLayers.version) ? baseLayers.version : 1;
    baseLayers.nextId = nextLayerNum;
    baseLayers.nextOrder = nextOrderNum;
    base.layers = baseLayers;

    // Merge dreams within the shared dream and message bounds.
    const baseDreamState = plain(base.dreams) ? clone(base.dreams) : { version: 1, nextId: 1, wording: '', dreams: [] };
    if (!Array.isArray(baseDreamState.dreams)) baseDreamState.dreams = [];
    let nextDreamNum = Number.isInteger(baseDreamState.nextId) && baseDreamState.nextId >= 1 ? baseDreamState.nextId : 1;
    for (const dream of baseDreamState.dreams) {
      const m = /^dream_(\d+)$/.exec(dream?.id || '');
      if (m) nextDreamNum = Math.max(nextDreamNum, Number(m[1]) + 1);
    }
    const seenDreamTopics = new Set(baseDreamState.dreams.map(d => (d.topic || '').toLowerCase()).filter(Boolean));
    const seenDreamIds = new Set(baseDreamState.dreams.map(d => d.id));
    const dreamIdMap = new Map();
    let totalDreamMessages = baseDreamState.dreams.reduce((n, d) => n + (Array.isArray(d.messages) ? d.messages.length : 0), 0);
    const incomingDreams = Array.isArray(incoming.dreams?.dreams) ? incoming.dreams.dreams : [];
    for (const dream of incomingDreams) {
      if (!plain(dream) || !Array.isArray(dream.messages) || !dream.messages.length) continue;
      const topicKey = String(dream.topic || '').toLowerCase();
      if (topicKey && seenDreamTopics.has(topicKey)) { skippedDuplicates++; continue; }
      if (baseDreamState.dreams.length >= DREAM_BOUNDS.maxDreams) break;
      if (totalDreamMessages + dream.messages.length > DREAM_BOUNDS.maxTotalMessages) break;
      const copy = clone(dream);
      const oldId = copy.id;
      let newId;
      do { newId = 'dream_' + nextDreamNum++; } while (seenDreamIds.has(newId));
      seenDreamIds.add(newId);
      copy.id = newId;
      if (oldId) dreamIdMap.set(oldId, newId);
      copy.messages = copy.messages.map(message => ({ ...message, dreamId: newId }));
      baseDreamState.dreams.push(copy);
      totalDreamMessages += copy.messages.length;
      if (topicKey) seenDreamTopics.add(topicKey);
      addedByKind.dreams++;
    }
    baseDreamState.nextId = Math.max(nextDreamNum, baseDreamState.nextId || 1);
    if (!baseDreamState.wording && typeof incoming.dreams?.wording === 'string') baseDreamState.wording = incoming.dreams.wording;
    base.dreams = baseDreamState;

    // Merge pins with remapped ids and the shared 8-pin cap.
    const basePins = Array.isArray(base.knowledge?.pins) ? base.knowledge.pins.slice() : [];
    const mergedPins = basePins.slice();
    const pinSet = new Set(mergedPins);
    const incomingPins = Array.isArray(incoming.knowledge?.pins) ? incoming.knowledge.pins : [];
    for (const pin of incomingPins) {
      const mapped = remapPinId(pin, idMap, msgIdMap, baseChat, dreamIdMap);
      if (!mapped || !isKnowledgePinId(mapped)) { skippedPins++; continue; }
      if (pinSet.has(mapped)) continue;
      if (mergedPins.length >= KNOWLEDGE_BOUNDS.maxPins) { skippedPins++; continue; }
      mergedPins.push(mapped);
      pinSet.add(mapped);
      addedByKind.pins++;
    }
    base.knowledge = { pins: mergedPins };

    if (base.history === undefined) base.history = { nextId: 1, entries: [] };
    if (base.knowledge === undefined) base.knowledge = { pins: [] };
    base.tokenizer = tokenizer.serialize();
    base.migration = { steps: [], migrated: false };

    const saveCheck = validateSave(base);
    if (!saveCheck.ok) return fail('merge-invalid', 'Could not merge the brain file: ' + saveCheck.error + '.');
    let mergedBrain;
    try { mergedBrain = Brain.fromSave(clone(base)); } catch (err) {
      return fail('merge-invalid', 'Could not merge the brain file: ' + (err && err.message ? err.message : 'invalid state') + '.');
    }
    let afterText;
    try { afterText = renderReadableFile(mergedBrain, stamp); } catch (err) {
      return fail('too-large', err && err.message ? err.message : 'The merged brain file is too large.');
    }
    const countsAfter = brainFileCounts(mergedBrain);
    const summary = {
      addedByKind,
      addedTotal: Object.values(addedByKind).reduce((a, b) => a + b, 0),
      clashes,
      skippedDuplicates,
      skippedPins,
      countsBefore,
      countsAfter,
      sizeBefore,
      sizeAfter: byteLength(afterText)
    };
    return { ok: true, brain: mergedBrain, summary };
  } catch (err) {
    return fail('merge-failed', 'Could not merge the brain file: ' + (err && err.message ? err.message : 'unknown error') + '.');
  }
}

export function replaceBrainFile(currentBrain, parsed, { confirmed = false, now = new Date().toISOString() } = {}) {
  if (!currentBrain || typeof currentBrain.snapshot !== 'function') return fail('invalid-current', 'There is no current brain to replace.');
  if (!parsed || parsed.ok !== true || !parsed.exactState) return fail('invalid-file', 'The brain file is not valid.');
  if (confirmed !== true) {
    return { ok: false, reason: 'confirm-required', message: 'Replace needs a second confirmation because it throws away the current brain.' };
  }
  const stamp = normalizeStamp(now);
  try {
    const beforeText = renderReadableFile(currentBrain, stamp);
    const countsBefore = brainFileCounts(currentBrain);
    const restored = Brain.fromSave(clone(parsed.exactState));
    let afterText;
    try { afterText = renderReadableFile(restored, stamp); } catch (err) {
      return fail('too-large', err && err.message ? err.message : 'The imported brain file is too large.');
    }
    const countsAfter = brainFileCounts(restored);
    return {
      ok: true,
      brain: restored,
      summary: {
        countsBefore,
        countsAfter,
        sizeBefore: byteLength(beforeText),
        sizeAfter: byteLength(afterText),
        clashes: []
      }
    };
  } catch (err) {
    return fail('replace-failed', 'Could not replace the brain: ' + (err && err.message ? err.message : 'unknown error') + '.');
  }
}
