// Declarative fact layer.
// Extracts a small, general set of typed facts (subject, relation, object)
// from plain-English statements and from taught question/answer pairs. Facts
// are attached to experience records so the existing store and save format
// keep ownership, provenance, withdrawal and correction history together.

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'of', 'on', 'in', 'at', 'to', 'by', 'with', 'from', 'for',
  'that', 'which', 'who', 'whom', 'whose', 'what', 'where', 'when', 'why', 'how',
  'this', 'these', 'those', 'there', 'here', 'it', 'its', 'he', 'she', 'him', 'her',
  'they', 'them', 'their', 'we', 'us', 'our', 'you', 'your', 'i', 'my', 'me',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am', 'do', 'does', 'did',
  'have', 'has', 'had', 'having', 'could', 'would', 'should', 'will', 'shall',
  'may', 'might', 'must', 'and', 'or', 'but', 'so', 'as', 'if', 'than', 'then',
  'not', 'no', 'yes', 'also', 'very', 'some', 'any', 'all', 'each', 'every', 'both',
  'about', 'into', 'onto', 'over', 'under', 'near', 'beside', 'along', 'through',
  'across', 'around', 'above', 'below', 'between', 'among', 'inside', 'outside',
  'up', 'down', 'out', 'off', 'next', 'please', 'tell', 'say', 'know', 'one'
]);

const COLOR_WORDS = new Set([
  'red', 'blue', 'green', 'yellow', 'white', 'black', 'brown', 'gray', 'grey',
  'orange', 'pink', 'purple', 'violet', 'silver', 'gold', 'golden', 'copper',
  'brass', 'tan', 'beige', 'cream', 'dark', 'light'
]);

const MATERIAL_WORDS = new Set([
  'wood', 'wooden', 'metal', 'stone', 'glass', 'paper', 'plastic', 'cloth',
  'leather', 'straw', 'tin', 'copper', 'brass', 'iron', 'steel', 'silver', 'gold',
  'rubber', 'clay', 'brick', 'cotton', 'wool', 'cardboard', 'ceramic'
]);

const SHAPE_WORDS = new Set([
  'round', 'square', 'rectangular', 'oval', 'flat', 'triangular', 'circular', 'curved'
]);

const DIRECTION_RE = /^(north|south|east|west|northeast|northwest|southeast|southwest)\b/i;

export const FACT_RELATIONS = Object.freeze([
  'capital', 'color', 'material', 'shape', 'location', 'time', 'quantity',
  'duration', 'owner', 'name', 'property', 'topic', 'origin'
]);

function surface(text) {
  return String(text ?? '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s"'`]+|[\s"'`?.!,;:]+$/g, '')
    .trim();
}

function lower(text) {
  return surface(text).toLowerCase();
}

function singular(tok) {
  if (tok.length > 3 && tok.endsWith('ies')) return tok.slice(0, -3) + 'y';
  if (tok.length > 3 && tok.endsWith('s') && !tok.endsWith('ss')) return tok.slice(0, -1);
  return tok;
}

export function contentTokens(text) {
  const cleaned = lower(text).replace(/'s\b/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (!cleaned) return [];
  const out = [];
  for (const raw of cleaned.split(' ')) {
    if (!raw || STOP_WORDS.has(raw)) continue;
    const tok = singular(raw);
    if (tok && !STOP_WORDS.has(tok)) out.push(tok);
  }
  return out;
}

export function entityKey(text) {
  return [...new Set(contentTokens(text))].sort().join(' ');
}

function makeFact(subject, relation, object, wording, kind) {
  const s = surface(subject);
  const o = surface(object);
  if (!s || !o || !relation) return null;
  if (STOP_WORDS.has(s.toLowerCase()) || STOP_WORDS.has(o.toLowerCase())) return null;
  return {
    subject: s,
    relation,
    object: o,
    wording: surface(wording),
    kind,
    subjectKey: entityKey(s)
  };
}

function factFromStatement(text) {
  const w = surface(text);
  if (!w) return null;
  if (/\?\s*$/.test(String(text || '').trim())) return null;
  if (/^(?:what|which|where|when|who|whom|whose|why|how|is|are|was|were|do|does|did|could|would|should|will|has|have)\b/i.test(w)) return null;
  const rules = [
    [/^(?:the )?capital(?: city)? of (.+?) is (.+)$/i, m => makeFact(m[1], 'capital', m[2], w, 'statement')],
    [/^(.+?)'s capital(?: city)? is (.+)$/i, m => makeFact(m[1], 'capital', m[2], w, 'statement')],
    [/^(.+?) is the capital(?: city)? of (.+)$/i, m => makeFact(m[2], 'capital', m[1], w, 'statement')],
    [/^(?:the )?name of (.+?) is (.+)$/i, m => makeFact(m[1], 'name', m[2], w, 'statement')],
    [/^(.+?)'s name is (.+)$/i, m => makeFact(m[1], 'name', m[2], w, 'statement')],
    [/^(.+?) is called (.+)$/i, m => makeFact(m[1], 'name', m[2], w, 'statement')],
    [/^(?:the )?material of (.+?) is (.+)$/i, m => makeFact(m[1], 'material', m[2], w, 'statement')],
    [/^(.+?)'s material is (.+)$/i, m => makeFact(m[1], 'material', m[2], w, 'statement')],
    [/^(.+?) is made (?:of|from|out of) (.+)$/i, m => makeFact(m[1], 'material', m[2], w, 'statement')],
    [/^(.+?) is built (?:of|from|out of) (.+)$/i, m => makeFact(m[1], 'material', m[2], w, 'statement')],
    [/^(?:the )?colou?r of (.+?) is (.+)$/i, m => makeFact(m[1], 'color', m[2], w, 'statement')],
    [/^(.+?)'s colou?r is (.+)$/i, m => makeFact(m[1], 'color', m[2], w, 'statement')],
    [/^(.+?) is (.+?) in colou?r$/i, m => makeFact(m[1], 'color', m[2], w, 'statement')],
    [/^(?:the )?shape of (.+?) is (.+)$/i, m => makeFact(m[1], 'shape', m[2], w, 'statement')],
    [/^(.+?)'s shape is (.+)$/i, m => makeFact(m[1], 'shape', m[2], w, 'statement')],
    [/^(.+?) is (.+?) in shape$/i, m => makeFact(m[1], 'shape', m[2], w, 'statement')],
    [/^(.+?) belongs to (.+)$/i, m => makeFact(m[1], 'owner', m[2], w, 'statement')],
    [/^(.+?) is owned by (.+)$/i, m => makeFact(m[1], 'owner', m[2], w, 'statement')],
    [/^(?:the )?owner of (.+?) is (.+)$/i, m => makeFact(m[1], 'owner', m[2], w, 'statement')],
    [/^(.+?)'s owner is (.+)$/i, m => makeFact(m[1], 'owner', m[2], w, 'statement')],
    [/^(.+?) (?:is located|is kept|is found|is situated|stands|sits|lives|lies|hides|swims) (?:in|at|on|near|by|beside|under|inside|outside|next to) (.+)$/i, m => makeFact(m[1], 'location', m[2], w, 'statement')],
    [/^(.+?) (?:is|stands|sits|lives|lies|hides|swims) ((?:north|south|east|west|northeast|northwest|southeast|southwest)\b.*)$/i, m => makeFact(m[1], 'location', (DIRECTION_RE.exec(m[2]) || [m[2]])[1], w, 'statement')],
    [/^(?:the )?time of (.+?) is (.+)$/i, m => makeFact(m[1], 'time', m[2], w, 'statement')],
    [/^(.+?) (?:starts|begins|opens|closes|ends|leaves|arrives|wakes|works|barks|rings|falls|sleeps) (?:at|in|on) (.+)$/i, m => makeFact(m[1], 'time', m[2], w, 'statement')],
    [/^(.+?) lasts (?:for )?(\S+)(?: \S+)?$/i, m => makeFact(m[1], 'duration', m[2], w, 'statement')],
    [/^there (?:are|is) (\S+) (.+)$/i, m => /^(?:a|an|the|some|many|few|no)$/i.test(m[1]) ? null : makeFact(m[2], 'quantity', m[1], w, 'statement')],
    [/^(.+?) (?:holds|has|have|contains) (\S+) (\S+)$/i, m => /^(?:a|an|the|some|many|few|no)$/i.test(m[2]) ? null : makeFact(m[1] + ' ' + m[3], 'quantity', m[2], w, 'statement')],
    [/^(.+?) (?:eats|adds|carries|makes|sees|brings|buys|sells) (\S+) (\S+)$/i, m => /^(?:a|an|the|some|many|few|no)$/i.test(m[2]) ? null : makeFact(m[1] + ' ' + m[3], 'quantity', m[2], w, 'statement')],
    [/^(.+?) is (.+)$/i, m => {
      // Generic description: the object word selects a common attribute relation
      // when it is a plain color, material or shape word; otherwise it stays a
      // generic property.
      const objTokens = contentTokens(m[2]);
      const last = objTokens[objTokens.length - 1] || '';
      const relation = COLOR_WORDS.has(last) ? 'color' : (MATERIAL_WORDS.has(last) ? 'material' : (SHAPE_WORDS.has(last) ? 'shape' : 'property'));
      return makeFact(m[1], relation, m[2], w, 'statement');
    }]
  ];
  for (const [re, build] of rules) {
    const m = re.exec(w);
    if (m) return build(m);
  }
  return null;
}

// Extract a typed fact from a plain statement such as "the capital of X is Y".
export function extractFactFromStatement(text) {
  const w = surface(text);
  if (!w) return null;
  const fact = factFromStatement(w);
  return fact && FACT_RELATIONS.includes(fact.relation) ? fact : null;
}

function addQuery(out, subject, relation, pattern) {
  const s = surface(subject);
  if (!s) return;
  if (!FACT_RELATIONS.includes(relation)) return;
  out.push({ subject: s, relation, subjectKey: entityKey(s), pattern });
}

// Extract one or more (relation, subject) queries from a question. The list is
// ordered from most specific to most general; lookup uses relation + subject
// keys and never edits the wording into a fake taught example.
export function extractQuestionQueries(text) {
  const raw = surface(text);
  const out = [];
  if (!raw) return out;
  const core = raw.replace(/^(?:please\s+)?(?:(?:can|could|would|will)\s+you\s+(?:tell\s+me|say)|do\s+you\s+know|tell\s+me)\s+/i, '').trim();
  let m;

  // capital
  if ((m = /^(?:what|which)(?: city| town| place)? is the capital(?: city)? of (.+)$/i.exec(core))) addQuery(out, m[1], 'capital', 'capital-of');
  if ((m = /^where is the capital(?: city)? of (.+)$/i.exec(core))) addQuery(out, m[1], 'capital', 'capital-of');
  if ((m = /^(?:what|which)(?: city| town| place)? is (.+?)'s capital(?: city)?$/i.exec(core))) addQuery(out, m[1], 'capital', 'capital-possessive');

  // color
  if ((m = /^what colou?r (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'color', 'color-is');
  if ((m = /^which colou?r (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'color', 'color-is');
  if ((m = /^what colou?r (?:does|do) (.+?) have$/i.exec(core))) addQuery(out, m[1], 'color', 'color-have');
  if ((m = /^which colou?r (?:does|do) (.+?) have$/i.exec(core))) addQuery(out, m[1], 'color', 'color-have');
  if ((m = /^which colou?r (?:does|do) (.+?) show(?: .+)?$/i.exec(core))) addQuery(out, m[1], 'color', 'color-show');
  if ((m = /^(.+?) (?:is|are) what colou?r$/i.exec(core))) addQuery(out, m[1], 'color', 'color-reordered');
  if ((m = /^[^,]+,\s*(?:the )?(.+?) (?:is|are) what colou?r$/i.exec(core))) addQuery(out, m[1], 'color', 'color-reordered');
  if ((m = /^(?:the )?colou?r of (.+)$/i.exec(core))) addQuery(out, m[1], 'color', 'color-of');

  // material
  if ((m = /^what (?:is|are) (.+?) made (?:of|from|out of)$/i.exec(core))) addQuery(out, m[1], 'material', 'material-made');
  if ((m = /^which (?:material|metal) (?:is|are) (.+?) made (?:of|from|out of)$/i.exec(core))) addQuery(out, m[1], 'material', 'material-made');
  if ((m = /^what (?:material|metal) (?:is|are) (.+?) made (?:of|from|out of)$/i.exec(core))) addQuery(out, m[1], 'material', 'material-made');
  if ((m = /^(?:which|what) (?:material|metal) (?:is used to make|makes|forms) (.+)$/i.exec(core))) addQuery(out, m[1], 'material', 'material-forms');
  if ((m = /^which (?:metal|material) forms (.+)$/i.exec(core))) addQuery(out, m[1], 'material', 'material-forms');
  if ((m = /^(?:which|what) (?:material|metal) (?:does|do) (.+?) use (?:for|to make) (.+)$/i.exec(core))) addQuery(out, m[1] + ' ' + m[2], 'material', 'material-use');
  if ((m = /^what (?:is|are) (.+?) built (?:of|from|out of)$/i.exec(core))) addQuery(out, m[1], 'material', 'material-built');
  if ((m = /^which (?:material|metal) (?:is|are) (.+?) built (?:of|from|out of)$/i.exec(core))) addQuery(out, m[1], 'material', 'material-built');
  if ((m = /^made (?:of|from) what (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'material', 'material-reordered');
  if ((m = /^(.+?) (?:is|are) made (?:of|from) what$/i.exec(core))) addQuery(out, m[1], 'material', 'material-reordered');

  // shape
  if ((m = /^what shape (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'shape', 'shape-is');
  if ((m = /^which shape (?:does|do) (.+?) have$/i.exec(core))) addQuery(out, m[1], 'shape', 'shape-have');
  if ((m = /^what shape (?:does|do) (.+?) have$/i.exec(core))) addQuery(out, m[1], 'shape', 'shape-have');
  if ((m = /^(.+?) (?:is|are) what shape$/i.exec(core))) addQuery(out, m[1], 'shape', 'shape-reordered');

  // origin before generic location
  if ((m = /^where (?:does|do) (.+?) come from$/i.exec(core))) addQuery(out, m[1], 'origin', 'origin-come-from');
  if ((m = /^which (?:farm|place|country|town|city|village) (?:does|do) (.+?) come from$/i.exec(core))) addQuery(out, m[1], 'origin', 'origin-come-from');

  // location
  if ((m = /^where (?:is|are) (.+?) (?:kept|located|found|situated)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-is');
  if ((m = /^where (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-is');
  if ((m = /^where (?:does|do) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-does');
  if ((m = /^in which direction (?:from .+? )?(?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-direction');
  if ((m = /^in which (?:place|room|building|water|area|country|city|town|storage space) (?:is|are) (.+?) (?:kept|located|found|situated)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-in-which-is');
  if ((m = /^in which (?:place|room|building|water|area|country|city|town|storage space) (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-in-which-is');
  if ((m = /^in which (?:place|room|building|water|area|country|city|town|storage space) (?:does|do) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-in-which-does');
  if ((m = /^which (?:place|building|landmark|room|opening|piece of furniture|water) (?:is|are|lies|stands|sits|lies) (?:near|next to|beside|by|in|at|inside|under|on|to) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-which-near');
  if ((m = /^(?:which|what) (?:place|building|landmark|room|opening|piece of furniture|water) (?:holds|has|contains) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-which-holds');
  if ((m = /^which (?:place|room|building|water|area|country|city|town) (?:does|do) (.+?) (?:in|at|on)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-which-in');
  if ((m = /^from which direction (?:does|do) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-from-direction');
  if ((m = /^(?:which|what) (?:town|city|place|name) (?:does|do) (.+?) show$/i.exec(core))) addQuery(out, m[1], 'name', 'name-shown');
  if ((m = /^(?:which|what) (?:town|city|place|name) is shown (?:on|in) (.+)$/i.exec(core))) addQuery(out, m[1], 'name', 'name-shown');
  if ((m = /^on which (?:piece of furniture|shelf|table|desk|stand|surface) (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-on-which');
  if ((m = /^on what (?:does|do) (.+?) (?:lie|sit|stand)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-on-what');
  if ((m = /^(?:under|in|on|by|near|beside|at|inside) which (?:part of the room|part|place|room|water|side) (?:does|do) (.+)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-preposition-which');
  if ((m = /^which (?:water|place) (?:does|do) (.+?) (?:cross|pass|swim|flow through)$/i.exec(core))) addQuery(out, m[1], 'location', 'where-which-water');
  if ((m = /^what does (.+?) cross$/i.exec(core))) addQuery(out, m[1], 'location', 'where-cross');

  // time
  if ((m = /^(?:at )?what time(?: of day)? (?:does|do|is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'time', 'time-what');
  if ((m = /^(?:at )?which hour (?:does|do|is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'time', 'time-hour');
  if ((m = /^when (?:does|do|is|are|did|will) (.+)$/i.exec(core))) addQuery(out, m[1], 'time', 'time-when');
  if ((m = /^(?:in|at|on) which (?:season|month|day|year|time|part of the day) (?:does|do|is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'time', 'time-which-period');

  // duration before quantity ("for what number of hours")
  if ((m = /^how long (?:does|do|is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'duration', 'duration-how-long');
  if ((m = /^for what number of (?:hours|days|minutes|weeks|months|years) (?:does|do|is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'duration', 'duration-how-many');

  // quantity
  if ((m = /^how many (.+)$/i.exec(core))) addQuery(out, m[1], 'quantity', 'quantity-how-many');
  if ((m = /^(?:for )?what number of (.+)$/i.exec(core))) addQuery(out, m[1], 'quantity', 'quantity-what-number');

  // owner
  if ((m = /^who owns (.+)$/i.exec(core))) addQuery(out, m[1], 'owner', 'owner-who-owns');
  if ((m = /^who does (.+?) belong to$/i.exec(core))) addQuery(out, m[1], 'owner', 'owner-belong');
  if ((m = /^whose (.+?) (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'owner', 'owner-whose');

  // name
  if ((m = /^what (?:is|are) (.+?) called$/i.exec(core))) addQuery(out, m[1], 'name', 'name-called');
  if ((m = /^what name (?:does|do) (.+?) have$/i.exec(core))) addQuery(out, m[1], 'name', 'name-have');
  if ((m = /^what (?:is|are) the name of (.+)$/i.exec(core))) addQuery(out, m[1], 'name', 'name-of');
  if ((m = /^what (?:place|name) does (.+?) name$/i.exec(core))) addQuery(out, m[1], 'name', 'name-does-name');
  if ((m = /^which (?:place|name) is named in (.+)$/i.exec(core))) addQuery(out, m[1], 'name', 'name-named-in');

  // topic
  if ((m = /^what (?:is|are) (.+?) about$/i.exec(core))) addQuery(out, m[1], 'topic', 'topic-about');
  if ((m = /^which subject (?:does|do) (.+?) cover$/i.exec(core))) addQuery(out, m[1], 'topic', 'topic-cover');

  // property and description
  if ((m = /^what (?:is|are) (.+?) like$/i.exec(core))) addQuery(out, m[1], 'property', 'property-like');
  if ((m = /^how (?:is|are) (.+?) (?:kept|stored|served)$/i.exec(core))) addQuery(out, m[1], 'property', 'property-condition');
  if ((m = /^what condition (?:does|do) (.+?) stay in$/i.exec(core))) addQuery(out, m[1], 'property', 'property-condition');
  if ((m = /^how (?:does|do) (.+?) (?:taste|feel|look|sound|smell)$/i.exec(core))) addQuery(out, m[1], 'property', 'property-taste');
  if ((m = /^how (?:wide|tall|big|small|long|deep|old|far|heavy|fast|slow) (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'property', 'property-measure');
  if ((m = /^how (?:is|are) (.+)$/i.exec(core))) addQuery(out, m[1], 'property', 'property-how');
  if ((m = /^how would you describe (.+)$/i.exec(core))) addQuery(out, m[1], 'property', 'property-describe');
  if ((m = /^what kind of ([a-z]+) (?:does|do) (.+?) make$/i.exec(core))) addQuery(out, m[2] + ' ' + m[1], 'property', 'property-kind-make');
  if ((m = /^what kind of ([a-z]+) (?:is|are) there (?:in|at|on) (.+)$/i.exec(core))) addQuery(out, m[1] + ' ' + m[2], 'property', 'property-kind-there');

  // generic "what is the <relation word> of X"
  if (!out.length) {
    const meta = [
      [/^what (?:is|are) the colou?r of (.+)$/i, 'color'],
      [/^what (?:is|are) the material of (.+)$/i, 'material'],
      [/^what (?:is|are) the shape of (.+)$/i, 'shape'],
      [/^what (?:is|are) the name of (.+)$/i, 'name'],
      [/^what (?:is|are) the time of (.+)$/i, 'time'],
      [/^which (?:place|room|building|water) is (.+)$/i, 'location']
    ];
    for (const [re, relation] of meta) {
      const mm = re.exec(core);
      if (mm) { addQuery(out, mm[1], relation, 'meta-of'); break; }
    }
  }
  return out;
}

// Extract a typed fact from a taught question/answer pair. The question supplies
// the relation and subject; the taught reply supplies the object. This is the
// main path for ordinary question/answer teaching.
export function extractFactFromQuestion(text, answer) {
  const ans = surface(answer);
  if (!ans) return null;
  const queries = extractQuestionQueries(text);
  if (!queries.length) return null;
  const q = queries[0];
  return makeFact(q.subject, q.relation, ans, text, 'question');
}

// Extract a typed fact from any taught pair. Statements are parsed directly
// (the stated object wins); otherwise the question wording supplies the
// subject/relation and the reply supplies the object.
export function extractFactFromPair(input, replyText) {
  const statement = extractFactFromStatement(input);
  if (statement) {
    const ans = surface(replyText);
    if (ans && statement.relation === 'property' && lower(statement.object) !== lower(ans) && lower(statement.object).endsWith(' ' + lower(ans))) {
      return { ...statement, object: ans };
    }
    return statement;
  }
  return extractFactFromQuestion(input, replyText);
}

export function collectFacts(recordsOrStore) {
  const records = Array.isArray(recordsOrStore) ? recordsOrStore : (recordsOrStore?.all ? recordsOrStore.all() : []);
  const out = [];
  for (const rec of records) {
    if (!rec || rec.kind === 'equivalence' || rec.withdrawn) continue;
    const fact = rec.fact || extractFactFromPair(rec.input, rec.reply);
    if (!fact || !fact.subject || !fact.relation || !fact.object) continue;
    out.push({
      recordId: rec.id,
      subject: fact.subject,
      relation: fact.relation,
      object: fact.object,
      wording: fact.wording || rec.input,
      kind: fact.kind || 'statement',
      subjectKey: fact.subjectKey || entityKey(fact.subject),
      support: Math.max(1, Number(rec.support) || 1),
      source: rec.provenance?.origin || 'teach'
    });
  }
  return out;
}

function factMatchScore(queryTokens, subjectTokens) {
  if (!queryTokens.size || !subjectTokens.size) return 0;
  let shared = 0;
  for (const t of queryTokens) if (subjectTokens.has(t)) shared++;
  if (!shared) return 0;
  const minSize = Math.min(queryTokens.size, subjectTokens.size);
  const containment = shared / minSize;
  if (containment < 0.66) return 0;
  const union = queryTokens.size + subjectTokens.size - shared;
  const jaccard = shared / Math.max(1, union);
  return +(0.75 * containment + 0.25 * jaccard).toFixed(4);
}

// Look up active recorded facts for a question. Returns matches ranked by
// subject-key agreement; multiple matches are kept so the generator can use its
// normal candidate selection and confidence path instead of overwriting facts.
export function lookupFacts(facts, text) {
  const queries = extractQuestionQueries(text);
  if (!queries.length) return [];
  const matches = [];
  const seen = new Set();
  for (const query of queries) {
    const qTokens = new Set(contentTokens(query.subject));
    if (!qTokens.size) continue;
    for (const fact of facts) {
      if (fact.relation !== query.relation) continue;
      const fTokens = new Set(contentTokens(fact.subject));
      const score = factMatchScore(qTokens, fTokens);
      if (!score) continue;
      const key = fact.recordId + '|' + query.relation + '|' + fact.object;
      if (seen.has(key)) continue;
      seen.add(key);
      matches.push({ ...fact, queryPattern: query.pattern, querySubject: query.subject, score });
    }
  }
  matches.sort((a, b) => b.score - a.score || b.support - a.support || a.recordId.localeCompare(b.recordId));
  return matches;
}

export function isQuestionLike(text) {
  const t = surface(text);
  if (!t) return false;
  if (/\?\s*$/.test(String(text || '').trim())) return true;
  return /^(?:what|which|where|when|who|whom|whose|why|how|is|are|was|were|do|does|did|can|could|would|should|will|has|have)\b/i.test(t);
}
