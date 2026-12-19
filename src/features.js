// Shared defaults and small pure helpers for the intelligence features
// (01-06). All feature state is derived from the experience store and
// tokenizer; these flags only choose which derived paths are active.

export const FEATURE_KEYS = Object.freeze([
  'subwordInduction',
  'distributionalConcepts',
  'senseSeparation',
  'conceptAbstraction',
  'typedRelations',
  'compositionalBinding',
  'phraseDiscovery',
  'latentRoles',
  'agreementInduction',
  'analogyMapping',
  'multiHopAggregation',
  'contradictionDetection',
  'beliefRevision',
  'sourceReliability'
]);

export const FEATURE_DEFAULTS = Object.freeze({
  subwordInduction: true,
  distributionalConcepts: true,
  senseSeparation: true,
  conceptAbstraction: true,
  typedRelations: true,
  compositionalBinding: true,
  phraseDiscovery: true,
  latentRoles: true,
  agreementInduction: true,
  analogyMapping: true,
  multiHopAggregation: true,
  contradictionDetection: true,
  beliefRevision: true,
  sourceReliability: true
});

export function normalizeFeatureFlags(raw) {
  const out = { ...FEATURE_DEFAULTS };
  if (raw && typeof raw === 'object') {
    for (const k of FEATURE_KEYS) if (typeof raw[k] === 'boolean') out[k] = raw[k];
  }
  return out;
}

export function sparseCosine(a, b) {
  if (!a || !b || !a.size || !b.size) return 0;
  let dot = 0, na = 0, nb = 0;
  for (const [k, v] of a) {
    na += v * v;
    if (b.has(k)) dot += v * b.get(k);
  }
  for (const v of b.values()) nb += v * v;
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

export function topEntries(map, limit = 5) {
  if (!map) return [];
  const list = map instanceof Map ? [...map] : Object.entries(map);
  return list.sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0, limit);
}

export function featureFlagsEqual(a, b) {
  for (const k of FEATURE_KEYS) if (Boolean(a?.[k]) !== Boolean(b?.[k])) return false;
  return true;
}
