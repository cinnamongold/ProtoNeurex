// Browser UI. Thin layer over Brain: no learning logic lives here.
import { Brain } from './brain.js';
import { BrainStorage, MemoryBackend, importBackup, SAVE_VERSION } from './persistence.js';
import { parseGuidance, guidanceLineMask, formatGuidanceForDisplay } from './guidance.js';
import { parseSeeds, messageLabel, isCorrectable, buildDiagnosticsReport, setLearningMenuOpen, composerSubmission, loadNotice, capDiagnosticText, serializeDiagnosticsReport, lastAnswerRoute, lastAnswerLineage } from './ui-helpers.js';
import { createSyncClient } from './sync.js';
import { createFeaturePanel } from './feature-panel.js';
import { FEATURE_PANEL_ITEMS } from './feature-catalog.js';
import { historyEntryText } from './history.js';
import { KNOWLEDGE_BOUNDS } from './knowledge.js';
import { CHANGELOG, formatChangelogDate, isChangelogUnread, readSeenChangelogId, markChangelogSeen } from './changelog.js';
import { iconMarkup } from './icons.js';
import { exportBrainFile, parseBrainFile, mergeBrainFile, replaceBrainFile, brainFileItemCounts } from './brainfile.js';

const $ = id => document.getElementById(id);

function makeBackend() {
  try {
    const probe = '__pnz_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return new MemoryBackend();
  }
}

let storage = new BrainStorage(makeBackend());
let brain = new Brain();
let pendingBrainFile = null;
let pendingBrainFileName = '';
let selectedCell = 0;
let zoom = 1, panX = 0, panY = 0, dragState = null, mapOpen = false;
let fixTargetId = null;
let fixTargetDreamId = null;
let activeDreamId = null;
let debugSeed = null;
let syncClient = null;
let featuresPanel = null;
let historyConfirmId = null;
let knowledgeTimer = null;
let knowledgeSelectedId = null;
let knowledgeKind = 'all';
let knowledgeWarningsOnly = false;
const featureNames = new Map(FEATURE_PANEL_ITEMS.map(item => [item.key, item.name]));

// ---------- Guidance editor (live gray highlight, DOM never rebuilt) --------
class GuidanceEditor {
  constructor(host) {
    this.host = host;
    host.replaceChildren();
    this.mirror = document.createElement('pre');
    this.mirror.className = 'g-mirror';
    this.mirror.setAttribute('aria-hidden', 'true');
    this.input = document.createElement('textarea');
    this.input.className = 'g-input';
    this.input.rows = 5;
    this.input.spellcheck = true;
    this.input.setAttribute('autocapitalize', 'sentences');
    this.input.setAttribute('aria-label', 'Reply text with guidance comments');
    host.append(this.mirror, this.input);
    this.input.addEventListener('input', () => this.sync());
    this.input.addEventListener('scroll', () => { this.mirror.scrollTop = this.input.scrollTop; });
    this.sync();
  }
  sync() {
    const value = this.input.value;
    const mask = guidanceLineMask(value);
    const lines = value.split('\n');
    const frag = document.createDocumentFragment();
    lines.forEach((line, i) => {
      const span = document.createElement('span');
      span.className = 'gl' + (mask[i] ? ' guidance' : '');
      span.textContent = line === '' ? ' ' : line;
      frag.append(span);
    });
    this.mirror.replaceChildren(frag);
    this.mirror.scrollTop = this.input.scrollTop;
  }
  get value() { return this.input.value; }
  set value(v) { this.input.value = String(v ?? ''); this.sync(); }
  focus() { this.input.focus(); }
}
let teachEditor, fixEditor;

// ---------- Notices ---------------------------------------------------------
let noticeTimer = null;
function notify(text, ms = 3200) {
  const el = $('notice');
  el.textContent = capDiagnosticText(text);
  el.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { el.hidden = true; }, ms);
}

// ---------- Persistence glue ------------------------------------------------
function persist() {
  const res = storage.save(brain.snapshot());
  updateStatus();
  if (!res.ok && res.reason !== 'less-developed') notify('Save failed: ' + (res.error || res.reason));
  if (syncClient) syncClient.scheduleSync();
  return res;
}

function countWord(n, one, many = one + 's') {
  return n === 1 ? one : many;
}
function plural(n, one, many = one + 's') {
  return n + ' ' + countWord(n, one, many);
}

function updateStatus() {
  const s = brain.stats();
  $('statusLine').textContent = capDiagnosticText(s.experiences === 0
    ? 'untrained · no learned language'
    : plural(s.experiences, 'experience') + ' · ' + plural(s.corrections, 'fix', 'fixes') + ' · ' + plural(s.guideLines, 'guidance line'));
  const st = $('storageLine');
  if (st) st.textContent = capDiagnosticText('Saved locally in this browser (schema v' + SAVE_VERSION + '). Vocabulary ' + s.vocabulary + ' tokens · ' + s.merges + ' learned subwords.');
}

// ---------- Chat rendering --------------------------------------------------
function findDreamMessage(messageId, dreamId = null) {
  for (const dream of brain.dreams()) {
    if (dreamId && dream.id !== dreamId) continue;
    const index = dream.messages.findIndex(m => m.id === messageId);
    if (index >= 0) return { dream, message: dream.messages[index], index };
  }
  return null;
}

function promptForMessage(messageId) {
  const index = brain.chat.findIndex(m => m.id === messageId);
  if (index >= 0) {
    for (let i = index - 1; i >= 0; i--) {
      if (brain.chat[i].role === 'user') return brain.chat[i].text;
    }
    return '';
  }
  const found = findDreamMessage(messageId);
  if (!found) return '';
  for (let i = found.index - 1; i >= 0; i--) {
    if (found.dream.messages[i].role === 'user') return found.dream.messages[i].text;
  }
  return '';
}

function openLayersDialog(messageId) {
  const prompt = promptForMessage(messageId);
  const msg = brain.chat.find(m => m.id === messageId) || null;
  const layers = prompt ? brain.layersFor(prompt) : [];
  const host = $('layersList');
  host.replaceChildren();
  $('layersPromptLine').textContent = prompt ? 'Message: ' + prompt : '';
  $('layersInfo').textContent = '';
  if (!layers.length) {
    $('layersInfo').textContent = 'No layers are stored for this message.';
  }
  for (const layer of layers) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'layer-row';
    row.dataset.layerId = layer.id;
    if (msg?.layerUsed?.id === layer.id) row.dataset.current = 'true';
    const wording = document.createElement('b');
    wording.textContent = layer.text;
    const meta = document.createElement('small');
    meta.textContent = layer.label + (layer.source ? ' · ' + layer.source : '') + (msg?.layerUsed?.id === layer.id ? ' · used now' : '');
    row.append(wording, meta);
    row.addEventListener('click', () => {
      const res = brain.useLayer(layer.id);
      if (!res.ok) { $('layersInfo').textContent = 'Could not use that layer (' + (res.reason || 'unknown') + ').'; return; }
      if (res.message) appendMessage(res.message);
      persist();
      $('layersDialog').close();
      notify('Layer used: ' + res.layer.label);
    });
    host.append(row);
  }
  $('layersDialog').showModal();
}

function buildMessageElement(msg) {
  const div = document.createElement('div');
  div.className = 'message ' + (msg.role === 'user' ? 'user' : 'brain') +
    (msg.kind === 'status' ? ' status' : msg.kind === 'teaching' ? ' teaching' : msg.kind === 'tool' ? ' tool' : msg.kind === 'corrected' ? ' corrected' : '');
  div.dataset.id = msg.id;
  const notice = msg.systemNotice && typeof msg.systemNotice === 'object' ? msg.systemNotice : null;
  const text = document.createElement('span');
  text.className = 'msg-text';
  text.textContent = msg.text;
  if (notice && msg.text === notice.text) {
    const n = document.createElement('span');
    n.className = 'system-notice';
    n.textContent = notice.text;
    div.append(n);
  } else {
    div.append(text);
    if (notice) {
      const n = document.createElement('span');
      n.className = 'system-notice';
      n.textContent = String(notice.text || '');
      div.append(n);
    }
  }
  if (msg.role === 'brain' && brain.settings.features.layeredreplies && !['teaching', 'tool'].includes(msg.kind)) {
    const prompt = promptForMessage(msg.id);
    const layers = prompt ? brain.layersFor(prompt) : [];
    if (msg.layerUsed || layers.length) {
      const note = document.createElement('span');
      note.className = 'layer-note';
      if (msg.layerUsed) {
        const used = document.createElement('span');
        used.textContent = 'Layer: ' + (msg.layerUsed.label || msg.layerUsed.when || 'default');
        note.append(used);
      }
      if (layers.length) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'layer-open';
        btn.innerHTML = iconMarkup('layers') + '<span>Layers (' + layers.length + ')</span>';
        btn.setAttribute('aria-label', 'Show ' + layers.length + ' reply layers for this message');
        btn.title = 'Show ' + layers.length + ' reply layers for this message';
        btn.addEventListener('click', ev => { ev.stopPropagation(); openLayersDialog(msg.id); });
        note.append(btn);
      }
      div.append(note);
    }
  }
  if (msg?.dream) {
    const badge = document.createElement('span');
    badge.className = 'dream-badge dream-message-badge';
    badge.innerHTML = iconMarkup('sparkles') + '<span>Dream</span>';
    div.append(badge);
  }
  if (msg?.dream && Array.isArray(msg.sources) && msg.sources.length) {
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'dream-where-from';
    toggle.textContent = 'where from';
    toggle.title = 'Show where this dream came from';
    toggle.setAttribute('aria-label', 'Show where this dream came from');
    const list = document.createElement('span');
    list.className = 'dream-sources';
    list.hidden = true;
    list.textContent = msg.sources.map(s => (s.kind || '') + ': ' + (s.label || '')).join(' · ');
    toggle.addEventListener('click', ev => { ev.stopPropagation(); list.hidden = !list.hidden; toggle.textContent = list.hidden ? 'where from' : 'hide sources'; });
    div.append(toggle, list);
  }
  const label = messageLabel(msg);
  if (label) {
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = label;
    div.append(meta);
  }
  if (msg.role === 'brain' && isCorrectable(msg)) {
    div.dataset.correctable = 'true';
    div.tabIndex = 0;
    div.title = 'Double-click, double-tap, or press Enter to fix this answer';
    div.setAttribute('aria-label', 'Brain reply: ' + msg.text.slice(0, 120) + '. Press Enter to fix this answer.');
    if (notice) div.title = 'Double-click, double-tap, or press Enter to teach the wording for this reply';
    bindFixGestures(div, msg.id);
  }
  return div;
}

function updateMessageElement(msg) {
  const old = $('messages').querySelector('[data-id="' + msg.id + '"]');
  if (!old) return;
  const fresh = buildMessageElement(msg);
  old.replaceWith(fresh);
}

function appendMessage(msg, scroll = true) {
  const empty = $('messages').querySelector('.empty');
  if (empty) empty.remove();
  const el = buildMessageElement(msg);
  $('messages').append(el);
  while ($('messages').querySelectorAll('.message').length > 150) {
    $('messages').querySelector('.message').remove();
  }
  if (scroll) $('messages').scrollTop = $('messages').scrollHeight;
  return el;
}

function renderChat() {
  const host = $('messages');
  host.replaceChildren();
  if (!brain.chat.length) {
    const note = document.createElement('div');
    note.className = 'empty';
    note.textContent = 'No messages yet. Use the add button to teach an example, then talk to it.';
    host.append(note);
    return;
  }
  for (const msg of brain.chat) host.append(buildMessageElement(msg));
  host.scrollTop = host.scrollHeight;
}

// ---------- Dream topics and dream threads -----------------------------------
function syncDreamAction() {
  const button = $('dreamOpen');
  if (!button) return;
  const enabled = brain.settings.features.dreamTopics !== false;
  button.hidden = !enabled;
  button.setAttribute('aria-hidden', String(!enabled));
  brain.onDreamsChanged = () => {
    if (featuresPanel) featuresPanel.paint();
  };
}

function buildDreamMessageElement(dream, msg) {
  const div = document.createElement('div');
  div.className = 'message ' + (msg.role === 'user' ? 'user' : 'brain') +
    (msg.kind === 'status' ? ' status' : msg.kind === 'corrected' ? ' corrected' : '') + ' dream-message';
  div.dataset.id = msg.id;
  const notice = msg.systemNotice && typeof msg.systemNotice === 'object' ? msg.systemNotice : null;
  if (msg.role === 'brain') {
    const badge = document.createElement('span');
    badge.className = 'dream-badge dream-message-badge';
    badge.innerHTML = iconMarkup('sparkles') + '<span>Dream</span>';
    div.append(badge);
  }
  if (notice && msg.text === notice.text) {
    const n = document.createElement('span');
    n.className = 'system-notice';
    n.textContent = notice.text;
    div.append(n);
  } else {
    const text = document.createElement('span');
    text.className = 'msg-text';
    text.textContent = msg.text;
    div.append(text);
    if (notice) {
      const n = document.createElement('span');
      n.className = 'system-notice';
      n.textContent = String(notice.text || '');
      div.append(n);
    }
  }
  if (msg.role === 'brain' && msg.dreamTopic) {
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = 'Dream topic · mixed from learned material';
    div.append(meta);
  }
  if (msg.role === 'brain' && !msg.dreamTopic && isCorrectable(msg)) {
    div.dataset.correctable = 'true';
    div.tabIndex = 0;
    div.title = notice ? 'Double-click, double-tap, or press Enter to teach the wording for this reply' : 'Double-click, double-tap, or press Enter to fix this answer';
    div.setAttribute('aria-label', 'Dream reply: ' + msg.text.slice(0, 120) + '. Press Enter to fix this answer.');
    bindFixGestures(div, msg.id);
  }
  return div;
}

function renderDreamDialog() {
  const dialog = $('dreamDialog');
  const dreams = brain.dreams();
  const dream = dreams.find(d => d.id === activeDreamId) || null;
  const host = $('dreamThreadMessages');
  if (!dream) {
    host.replaceChildren();
    if (dialog.open) dialog.close();
    return;
  }
  $('dreamTitle').textContent = dream.title || 'Dream';
  $('dreamMeta').textContent = (dream.notice ? 'Waiting for phrasing' : plural(dream.messages.length, 'message')) +
    ' · ' + plural(dreams.length, 'dream') + ' stored';
  const sources = dream.sources.map(source => source.kind + ': ' + source.label);
  $('dreamSources').textContent = sources.length ? 'Mixed from learned material: ' + sources.join(' · ') : '';
  host.replaceChildren();
  for (const msg of dream.messages) host.append(buildDreamMessageElement(dream, msg));
  if (!dream.notice && !dream.messages.some(m => m.role === 'user')) {
    const hint = document.createElement('p');
    hint.className = 'muted dream-hint';
    hint.textContent = 'Reply to keep this dream going. Normal learning, answers and abstention rules apply.';
    host.append(hint);
  }
  host.scrollTop = host.scrollHeight;
  $('dreamDeleteConfirm').hidden = true;
}

function closeOtherPanels(keep) {
  const ids = ['neuronPanel', 'teachDialog', 'seedDialog', 'fixDialog', 'layersDialog', 'memoryDialog', 'historyDialog', 'knowledgeDialog', 'featuresDialog', 'settingsDialog', 'accountDialog', 'labDialog', 'dreamDialog', 'brainImportDialog', 'changelogDialog'];
  for (const id of ids) {
    if (id === keep) continue;
    const el = document.getElementById(id);
    if (!el) continue;
    if (id === 'neuronPanel') { mapOpen = false; el.hidden = true; }
    else if (typeof el.close === 'function' && el.open) el.close();
  }
}

function openDreamThread(dreamId) {
  closeOtherPanels('dreamDialog');
  activeDreamId = dreamId;
  $('dreamInfo').textContent = '';
  $('dreamReplyInput').value = '';
  renderDreamDialog();
  if (!$('dreamDialog').open) $('dreamDialog').showModal();
}

function dreamUpAndOpen() {
  setLearningMenuOpen($('extras'), $('moreButton'), false);
  const started = performance.now();
  const res = brain.dreamUp();
  const tookMs = performance.now() - started;
  if (!res.dream) {
    notify(res.message || 'Could not dream right now.');
    return res;
  }
  persist();
  $('dreamDialog').dataset.lastDreamMs = tookMs.toFixed(1);
  $('dreamDialog').dataset.dreamCount = String(brain.dreams().length);
  if (brain.settings.features.dreamsInSeparateMenu === true) {
    openDreamThread(res.dream.id);
    if (!res.ok && res.message) $('dreamInfo').textContent = res.message;
    if (res.ok) $('dreamReplyInput').focus();
  } else {
    renderChat();
    if (!res.ok && res.message) notify(res.message);
  }
  return res;
}

$('dreamOpen').addEventListener('click', () => { dreamUpAndOpen(); });
$('dreamAnother').addEventListener('click', () => { dreamUpAndOpen(); });
$('dreamReplyForm').addEventListener('submit', ev => {
  ev.preventDefault();
  if (!activeDreamId) return;
  const input = $('dreamReplyInput');
  const text = input.value.trim();
  if (!text) { $('dreamInfo').textContent = 'Type a reply first.'; return; }
  const res = brain.respondInDream(activeDreamId, text);
  if (!res.ok) { $('dreamInfo').textContent = res.message || 'Could not reply in this dream.'; return; }
  input.value = '';
  $('dreamInfo').textContent = '';
  persist();
  renderDreamDialog();
  if (featuresPanel) featuresPanel.paint();
  input.focus();
});
$('dreamDelete').addEventListener('click', () => {
  if (!activeDreamId) return;
  $('dreamDeleteConfirm').hidden = false;
  $('dreamInfo').textContent = 'Confirm deleting this dream.';
  $('dreamDeleteConfirmButton').focus();
});
$('dreamDeleteCancel').addEventListener('click', () => {
  $('dreamDeleteConfirm').hidden = true;
  $('dreamInfo').textContent = '';
});
$('dreamDeleteConfirmButton').addEventListener('click', () => {
  if (!activeDreamId) return;
  const res = brain.deleteDream(activeDreamId, { confirmed: true });
  if (!res.ok) { $('dreamInfo').textContent = res.message || 'Could not delete this dream.'; return; }
  activeDreamId = null;
  $('dreamDeleteConfirm').hidden = true;
  $('dreamDialog').close();
  persist();
  if (featuresPanel) featuresPanel.paint();
  if ($('knowledgeDialog').open) runKnowledgeSearch();
  notify(res.message || 'Dream deleted.');
});
$('dreamDialog').addEventListener('close', () => {
  activeDreamId = null;
  $('dreamDeleteConfirm').hidden = true;
});

// Double-click (desktop), double-tap (touch), Enter (keyboard).
function bindFixGestures(el, messageId) {
  // A browser double-click selects the word under the pointer before the
  // event fires, so selection itself is not a blocker here. Only interactive
  // controls are ignored. Touch taps guard against drags and prior selections.
  el.addEventListener('dblclick', ev => {
    if (ev.target.closest('a,button,input,textarea')) return;
    openFix(messageId);
  });
  el.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' && !ev.target.closest('button') && ev.target === el) {
      ev.preventDefault();
      openFix(messageId);
    }
  });
  let lastTap = 0, lastX = 0, lastY = 0, downX = 0, downY = 0, moved = false, tracking = false, blockTap = false;
  el.addEventListener('pointerdown', ev => {
    if (ev.pointerType !== 'touch' || !ev.isPrimary) return;
    tracking = true; moved = false; downX = ev.clientX; downY = ev.clientY;
    // A selection that existed before the tap sequence means the user is
    // selecting text, not double-tapping.
    if (performance.now() - lastTap > 450) blockTap = !!window.getSelection()?.toString();
  });
  el.addEventListener('pointermove', ev => {
    if (!tracking) return;
    if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 10) moved = true;
  });
  el.addEventListener('pointercancel', () => { tracking = false; lastTap = 0; });
  el.addEventListener('pointerup', ev => {
    if (!tracking || ev.pointerType !== 'touch') return;
    tracking = false;
    if (moved || Math.hypot(ev.clientX - downX, ev.clientY - downY) > 10) { lastTap = 0; return; }
    const now = performance.now();
    if (now - lastTap < 420 && Math.hypot(ev.clientX - lastX, ev.clientY - lastY) < 32) {
      lastTap = 0;
      if (!blockTap) openFix(messageId);
    } else {
      lastTap = now; lastX = ev.clientX; lastY = ev.clientY;
    }
  });
}

// ---------- Chat input ------------------------------------------------------
$('composerForm').addEventListener('submit', ev => {
  ev.preventDefault();
  const input = $('text');
  const submission = composerSubmission(input.value);
  if (submission.error) { notify(submission.error); return; }
  const text = submission.text;
  input.value = '';
  try {
    const seed = debugSeed === null ? null : debugSeed;
    const reply = brain.respond(text, seed === null ? {} : { seed });
    if (!reply) return;
    const userMsg = brain.chat[brain.chat.length - 2];
    appendMessage(userMsg);
    appendMessage(reply);
    persist();
  } catch (err) {
    notify('Turn failed: ' + err.message);
  }
});

$('moreButton').addEventListener('click', () => {
  setLearningMenuOpen($('extras'), $('moreButton'), $('extras').hidden);
});
document.addEventListener('click', ev => {
  if (!$('extras').hidden && !ev.target.closest('#extras,#moreButton')) {
    setLearningMenuOpen($('extras'), $('moreButton'), false);
  }
});

// ---------- Fix this answer modal ---------------------------------------------
function openFix(messageId) {
  if ($('fixDialog').open && fixTargetId === messageId) return;
  const index = brain.chat.findIndex(m => m.id === messageId);
  let msg = null;
  let prompt = '';
  let priorUser = '';
  fixTargetDreamId = null;
  if (index >= 0) {
    msg = brain.chat[index];
    if (!isCorrectable(msg)) return;
    let promptIndex = -1;
    for (let i = index - 1; i >= 0; i--) if (brain.chat[i].role === 'user') { promptIndex = i; break; }
    for (let i = promptIndex - 1; i >= 0; i--) if (brain.chat[i].role === 'user') { priorUser = brain.chat[i].text; break; }
    prompt = promptIndex >= 0 ? brain.chat[promptIndex].text : '';
  } else {
    const found = findDreamMessage(messageId);
    if (!found) return;
    msg = found.message;
    if (!isCorrectable(msg)) return;
    fixTargetDreamId = found.dream.id;
    let promptIndex = -1;
    for (let i = found.index - 1; i >= 0; i--) if (found.dream.messages[i].role === 'user') { promptIndex = i; break; }
    for (let i = promptIndex - 1; i >= 0; i--) if (found.dream.messages[i].role === 'user') { priorUser = found.dream.messages[i].text; break; }
    prompt = promptIndex >= 0 ? found.dream.messages[promptIndex].text : (found.dream.topic || '');
  }
  fixTargetId = messageId;
  $('fixPromptLine').textContent = 'Message: ' + prompt;
  $('fixPriorLine').textContent = priorUser ? 'Previous message: ' + priorUser : '';
  $('fixScopeLine').hidden = !priorUser;
  $('fixScope').checked = false;
  $('fixPriorPreview').textContent = priorUser;
  $('fixInfo').textContent = '';
  if ($('fixWhenLine')) $('fixWhenLine').hidden = !brain.settings.features.layeredreplies;
  if ($('fixWhen')) $('fixWhen').value = '';
  $('fixSave').disabled = false;
  const rec = msg.experienceId ? brain.store.get(msg.experienceId) : null;
  const prefill = msg.layerUsed ? msg.text : (rec ? rec.reply + (rec.guidance.length ? '\n' + formatGuidanceForDisplay(rec.guidance) : '') : (msg.systemNotice ? '' : msg.text));
  fixEditor.value = prefill;
  $('fixDialog').showModal();
  fixEditor.focus();
  const ta = fixEditor.input;
  ta.setSelectionRange(ta.value.length, ta.value.length);
}

function closeFix() {
  fixTargetId = null;
  fixTargetDreamId = null;
  if ($('fixDialog').open) $('fixDialog').close();
}

$('fixCancel').addEventListener('click', closeFix);
$('fixDialog').addEventListener('close', () => { fixTargetId = null; fixTargetDreamId = null; });
$('fixDialog').addEventListener('cancel', () => { fixTargetId = null; fixTargetDreamId = null; });

$('fixSave').addEventListener('click', () => {
  if (!fixTargetId) return;
  const messageId = fixTargetId;
  const dreamId = fixTargetDreamId;
  const scope = $('fixScope').checked;
  const text = fixEditor.value;
  const when = $('fixWhen') ? $('fixWhen').value.trim() : '';
  $('fixSave').disabled = true;
  try {
    const res = brain.fixAnswer({ messageId, text, scopeToPrevious: scope, when, ...(dreamId ? { dreamId } : {}) });
    if (!res.ok) {
      $('fixInfo').textContent = capDiagnosticText(res.reason === 'guidance-only'
        ? 'Guidance lines were kept separate, but no corrected dialogue was given.'
        : res.reason === 'empty-dialogue' ? 'Write the corrected answer first.' : 'This reply cannot be corrected (' + res.reason + ').');
      $('fixSave').disabled = false;
      return;
    }
    if (res.changed) {
      if (dreamId) {
        renderDreamDialog();
        persist();
        if (featuresPanel) featuresPanel.paint();
      } else {
        const msg = brain.chat.find(m => m.id === messageId);
        if (msg) updateMessageElement(msg);
        persist();
      }
    }
    closeFix();
  } catch (err) {
    $('fixInfo').textContent = capDiagnosticText('Could not save: ' + err.message);
    $('fixSave').disabled = false;
  }
});

// ---------- Teach modal -------------------------------------------------------
function openTeach() {
  setLearningMenuOpen($('extras'), $('moreButton'), false);
  closeOtherPanels('teachDialog');
  $('teachInput').value = '';
  if ($('teachWhen')) $('teachWhen').value = '';
  if ($('teachWhenLine')) $('teachWhenLine').hidden = !brain.settings.features.layeredreplies;
  teachEditor.value = '';
  $('teachInfo').textContent = '';
  $('teachSave').disabled = false;
  $('teachDialog').showModal();
  $('teachInput').focus();
}
$('teachOpen').addEventListener('click', () => { setLearningMenuOpen($('extras'), $('moreButton'), false); openTeach(); });
$('teachSave').addEventListener('click', () => {
  const input = $('teachInput').value.trim();
  const replyText = teachEditor.value;
  if (!input) { $('teachInfo').textContent = 'Write the user message first.'; return; }
  const when = $('teachWhen') ? $('teachWhen').value.trim() : '';
  const res = brain.teach({ input, replyText, source: 'teach', when });
  if (!res.ok) {
    $('teachInfo').textContent = capDiagnosticText((res.reason === 'fact-conflict' || res.reason === 'comparison-cycle' || res.reason === 'category-loop' || res.reason === 'category-conflict') ? res.message
      : res.reason === 'guidance-only'
        ? 'Guidance needs a dialogue reply. Nothing was learned.'
        : res.reason === 'empty-dialogue' ? 'Write a reply before saving.' : 'Could not save: ' + res.reason);
    return;
  }
  persist();
  $('teachDialog').close();
  notify('Learned example ' + res.record.id + (res.deduped ? ' (confirmation added)' : '') + (res.record.guidance.length ? ' with ' + plural(res.record.guidance.length, 'guidance line') : ''));
});

// ---------- Seeds modal -------------------------------------------------------
$('seedOpen').addEventListener('click', () => {
  setLearningMenuOpen($('extras'), $('moreButton'), false);
  $('seedText').value = '';
  $('seedInfo').textContent = '';
  $('seedDialog').showModal();
});
$('seedSave').addEventListener('click', () => {
  const { rows, errors } = parseSeeds($('seedText').value);
  let learned = 0, skipped = 0;
  for (const row of rows) {
    const res = brain.teach({ input: row.input, replyText: row.replyText, context: row.context, source: 'seed' });
    if (res.ok) learned++; else skipped++;
  }
  persist();
  $('seedInfo').textContent = capDiagnosticText('Learned ' + learned + ' example' + (learned === 1 ? '' : 's') + (skipped ? ', skipped ' + skipped : '') + (errors.length ? '. ' + errors[0] : '') + '.');
  if (learned) notify('Seeds learned: ' + learned);
});

// ---------- Generic close buttons --------------------------------------------
for (const btn of document.querySelectorAll('[data-close]')) {
  btn.addEventListener('click', () => {
    const dlg = $(btn.dataset.close);
    if (dlg?.tagName === 'DIALOG') dlg.close();
    else if (dlg) dlg.hidden = true;
  });
}

// ---------- Memory browser ----------------------------------------------------
function memRow(text, meta) {
  const row = document.createElement('div');
  row.className = 'mem-row';
  row.textContent = text;
  if (meta) {
    const s = document.createElement('small');
    s.textContent = meta;
    row.append(s);
  }
  return row;
}

function renderMemory() {
  const host = $('memoryList');
  const query = $('memoryFilter').value.trim().toLowerCase();
  const match = (...parts) => !query || parts.join(' ').toLowerCase().includes(query);
  host.replaceChildren();
  const section = (title, rows) => {
    if (!rows.length) return;
    const h = document.createElement('h3');
    h.textContent = title + ' (' + rows.length + ')';
    host.append(h);
    for (const r of rows) host.append(r);
  };
  const active = brain.store.all().filter(r => r.kind !== 'equivalence').reverse();
  const experiences = active.filter(r => match(r.input, r.reply, r.id, r.kind))
    .map(r => memRow(r.reply, r.id + ' · ' + r.kind + ' · support ' + r.support + ' · rev ' + r.revisions.length + ((r.corrections?.length || 0) ? ' · ' + r.corrections.length + ' correction analyses' : '') + (r.context?.after ? ' · only after “' + r.context.after + '”' : '') + (r.guidance.length ? ' · ' + r.guidance.length + ' guidance' : '') + ' · in: ' + r.input));
  section('Experiences', experiences);
  const revisions = [];
  for (const r of active) {
    if (r.revisions.length < 2) continue;
    r.revisions.forEach((rev, i) => {
      const line = 'rev ' + (i + 1) + ' [' + rev.reason + '] ' + rev.reply;
      if (match(line, r.id, r.input)) revisions.push(memRow(line, r.id + ' · ' + rev.at));
    });
  }
  section('Revision history (original kept)', revisions);
  const analyses = [];
  for (const r of active) {
    for (const c of (r.corrections || [])) {
      const a = c.analysis;
      if (!a) continue;
      const spans = (a.spans || []).map(sp => sp.type + ' ' + JSON.stringify(sp.oldText ?? (sp.oldKeys || []).join(' ')) + ' → ' +
        JSON.stringify(sp.newText ?? (sp.newKeys || []).join(' ')) + ' (left ' + (sp.left === null || sp.left === undefined ? 'start' : sp.left) +
        ', right ' + (sp.right === null || sp.right === undefined ? 'end' : sp.right) + ')').join('; ');
      const line = a.from + ' → ' + a.to;
      if (match(line, spans, r.id, a.magnitude)) {
        analyses.push(memRow(line, r.id + ' · ' + a.magnitude + ' · similarity ' + a.similarity + ' · spans ' + (a.spans || []).length + (spans ? ' · ' + spans : '')));
      }
    }
  }
  section('Differential correction evidence', analyses);
  const guidance = [];
  for (const r of active) {
    for (const g of r.guidance) {
      const line = '#' + (g.text ? ' ' + g.text : '');
      if (match(line, r.id)) guidance.push(memRow(line, r.id + ' · after dialogue line ' + (g.afterDialogueLine + 1)));
    }
  }
  section('Guidance records (never dialogue)', guidance);
  const rules = (brain.language.editRules || []).filter(r => match(r.oldText, r.newText, r.left ?? '', r.right ?? '', r.kind))
    .map(r => memRow(r.oldText + ' → ' + r.newText,
      r.id + ' · ' + r.kind + ' · count ' + r.count + ' · confidence ' + r.confidence.toFixed(3) +
      ' · left ' + (r.left === null ? 'start' : r.left) + ' · right ' + (r.right === null ? 'end' : r.right) +
      (r.conflicted ? ' · conflicted' : '')));
  section('Learned rewrite rules', rules);
  const unfamiliar = [...brain.unfamiliar.values()].filter(e => match(e.surface, e.key))
    .map(e => memRow(e.surface, 'seen ' + e.count + ' · observations only, no definition' + ((e.contexts || []).length ? ' · ' + e.contexts.length + ' context(s)' : '')));
  section('Unfamiliar terms (observations only)', unfamiliar);
  section('Equivalences', brain.store.all().filter(r => r.kind === 'equivalence' && match(r.a, r.b))
    .map(r => memRow(r.a + ' ↔ ' + r.b, r.id + ' · support ' + r.support)));
  const toks = brain.tokenizer.tokens.filter(t => t.kind !== 'special' && match(t.text, t.kind))
    .slice(0, 300).map(t => memRow(t.text, '#' + t.id + ' · ' + t.kind));
  section('Learned vocabulary', toks);
  section('Learned subword merges', brain.tokenizer.merges.filter(m => match(m.text)).map(m => memRow(m.text, '#' + m.id + ' = #' + m.a + ' + #' + m.b + ' · seen ' + m.count)));
  const readout = [...brain.neural.readout.keys()].filter(id => match(brain.tokenizer.get(id)?.text || '', 'readout', String(id)))
    .map(id => memRow(brain.tokenizer.get(id)?.text || '#' + id, 'readout weights · token #' + id));
  section('Neural readout tokens', readout);
  section('Recent outputs', brain.recentOutputs.slice().reverse().filter(s => match(s)).map(s => memRow(s, 'recent output (repetition context)')));
  const diag = brain.lastDiagnostics;
  if (diag && diag.candidates) {
    const rows = diag.candidates.filter(c => match(c.text, c.kind)).map(c => memRow(c.text,
      c.kind + ' · final ' + c.final + ' · base ' + c.base + ' · neural ' + c.neural + ' · guidance ' + c.guidance +
      ' · correction ' + c.correction + ' · context ' + c.context + ' · repetition ×' + c.repetition + (c.verbatim ? ' · verbatim' : '')));
    section('Last generation candidates', rows);
    if (diag.guidance?.keys?.length) {
      const gRows = diag.guidance.keys.filter(k => match(k.key)).map(k => memRow(k.key,
        'weight ' + k.weight + ' · docs ' + k.docs + ' · idf ' + k.idf + ' · reliability ' + k.reliability +
        ' · consistency ' + k.consistency + (k.conflicted ? ' · conflicted' : '')));
      section('Last guidance evidence', gRows);
    }
    if (diag.correctionRules?.length) {
      const cRows = diag.correctionRules.filter(r => match(r.from, r.to, r.id)).map(r => memRow(r.from + ' → ' + r.to,
        r.id + ' · ' + r.kind + ' · count ' + r.count + ' · confidence ' + r.confidence +
        ' · left ' + r.left + ' · right ' + r.right + (r.conflicted ? ' · conflicted' : '')));
      section('Last correction evidence', cRows);
    }
  }
  if (!host.childElementCount) host.textContent = 'No matching memories.';
}

$('memoryButton').addEventListener('click', () => {
  closeOtherPanels('memoryDialog');
  $('memoryFilter').value = '';
  renderMemory();
  $('memoryDialog').showModal();
});
$('memoryFilter').addEventListener('input', renderMemory);

// ---------- History panel -------------------------------------------------------
function historyKindIcon(kind) {
  switch (kind) {
    case 'teach': return 'pencil';
    case 'fix': return 'layers';
    case 'guidance': return 'list';
    case 'feature': return 'features';
    case 'import': return 'memory';
    case 'restore': return 'reset';
    default: return 'map';
  }
}

function historyTimeText(at) {
  if (!at) return '';
  const m = /T(\d\d:\d\d)/.exec(at);
  return m ? m[1] : '';
}

function makeHistoryButton(className, icon, label, title, ariaLabel) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.innerHTML = iconMarkup(icon) + '<span>' + label + '</span>';
  button.title = title;
  button.setAttribute('aria-label', ariaLabel);
  return button;
}

function doHistoryUndo(entryId) {
  const res = brain.undoHistory(entryId);
  historyConfirmId = null;
  if (!res.ok) {
    notify(res.message || 'Cannot undo this action.');
    renderHistory();
    return;
  }
  persist();
  renderChat();
  syncSettingsControls();
  if (featuresPanel) featuresPanel.paint();
  renderHistory();
  notify(res.message || 'Undid last learning action');
}

function renderHistory() {
  const host = $('historyList');
  if (!host) return;
  host.replaceChildren();
  const entries = brain.historyList();
  const newestActive = entries.find(e => e.status === 'active');
  const summary = $('historySummary');
  if (summary) {
    const bounds = brain.historySummary().bounds;
    summary.textContent = 'Newest first · ' + entries.length + ' of ' + bounds.maxEntries + ' kept';
  }
  if (!entries.length) {
    host.textContent = 'No learning actions yet.';
    return;
  }
  for (const entry of entries) {
    const row = document.createElement('div');
    row.className = 'history-row';
    row.dataset.entryId = entry.id;
    row.dataset.kind = entry.kind;
    row.dataset.status = entry.status;
    const main = document.createElement('div');
    main.className = 'history-main';
    const head = document.createElement('div');
    head.className = 'history-head';
    const icon = document.createElement('span');
    icon.className = 'history-icon';
    icon.innerHTML = iconMarkup(historyKindIcon(entry.kind));
    const text = document.createElement('span');
    text.className = 'history-text';
    const featureName = entry.kind === 'feature' && entry.reply !== 'features' ? (featureNames.get(entry.reply) || entry.reply) : null;
    text.textContent = historyEntryText(entry, featureName);
    head.append(icon, text);
    const meta = document.createElement('div');
    meta.className = 'history-meta';
    const time = historyTimeText(entry.at);
    meta.textContent = (entry.status === 'undone' ? 'Undone' : entry.kind === 'auto' ? 'Automatic' : 'Changed') + ': ' + entry.detail + (time ? ' · ' + time : '');
    main.append(head, meta);
    row.append(main);
    if (entry.status === 'undone') {
      const badge = document.createElement('span');
      badge.className = 'history-badge';
      badge.textContent = 'Undone';
      row.append(badge);
      host.append(row);
      continue;
    }
    const check = brain.historyUndoCheck(entry.id);
    const actions = document.createElement('div');
    actions.className = 'history-actions';
    if (check.ok && historyConfirmId === entry.id) {
      const confirmBtn = makeHistoryButton('history-confirm', 'check', 'Confirm undo', 'Confirm undo of this action', 'Confirm undo');
      confirmBtn.dataset.historyConfirm = entry.id;
      confirmBtn.addEventListener('click', () => doHistoryUndo(entry.id));
      const cancelBtn = makeHistoryButton('history-cancel', 'close', 'Cancel', 'Keep this action', 'Cancel undo');
      cancelBtn.addEventListener('click', () => { historyConfirmId = null; renderHistory(); });
      actions.append(confirmBtn, cancelBtn);
    } else {
      const undo = makeHistoryButton('history-undo', 'undo', 'Undo', check.ok ? 'Undo this action' : check.message, check.ok ? 'Undo this action' : check.message);
      undo.dataset.historyUndo = entry.id;
      undo.disabled = !check.ok;
      if (!check.ok) undo.dataset.reason = check.reason;
      undo.addEventListener('click', () => { if (check.ok) { historyConfirmId = entry.id; renderHistory(); } });
      actions.append(undo);
      if (!check.ok) {
        const reason = document.createElement('small');
        reason.className = 'history-reason';
        reason.textContent = check.message;
        actions.append(reason);
      }
    }
    row.append(actions);
    host.append(row);
  }
  void newestActive;
}

function openHistory() {
  setLearningMenuOpen($('extras'), $('moreButton'), false);
  closeOtherPanels('historyDialog');
  historyConfirmId = null;
  renderHistory();
  $('historyDialog').showModal();
}
$('historyButton').addEventListener('click', openHistory);
$('historyOpenFromMenu').addEventListener('click', openHistory);
$('historyDialog').addEventListener('close', () => { historyConfirmId = null; });
$('historyDialog').addEventListener('click', ev => {
  const dialog = $('historyDialog');
  if (ev.target !== dialog || !dialog.open) return;
  const rect = dialog.getBoundingClientRect();
  if (ev.clientX < rect.left || ev.clientX > rect.right || ev.clientY < rect.top || ev.clientY > rect.bottom) dialog.close();
});

// ---------- Knowledge panel -----------------------------------------------------
function knowledgeKindIcon(kind) {
  switch (kind) {
    case 'taught': return 'pencil';
    case 'fixed': return 'layers';
    case 'fact': return 'list';
    case 'chain': return 'map';
    case 'conversation': return 'memory';
    case 'word': return 'book';
    case 'dream': return 'sparkles';
    default: return 'book';
  }
}

function knowledgeTimeMeta(item) {
  const parts = [];
  if (item.turn != null) parts.push('Turn ' + item.turn);
  if (item.at) {
    const time = historyTimeText(item.at);
    parts.push(time || item.at.slice(0, 10));
  }
  return parts.join(' · ');
}

function makeKnowledgeButton(className, icon, label, title, ariaLabel) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.innerHTML = iconMarkup(icon) + '<span>' + label + '</span>';
  button.title = title;
  button.setAttribute('aria-label', ariaLabel);
  return button;
}

function renderKnowledgeFilters() {
  for (const button of document.querySelectorAll('.knowledge-filter[data-kind]')) {
    button.setAttribute('aria-pressed', String(button.dataset.kind === knowledgeKind));
  }
  const warn = $('knowledgeWarnFilter');
  if (warn) warn.setAttribute('aria-pressed', String(knowledgeWarningsOnly));
}

function knowledgePinButton(item, pinned) {
  const button = makeKnowledgeButton(
    'knowledge-pin', pinned ? 'unpin' : 'pin', pinned ? 'Unpin' : 'Pin',
    pinned ? 'Unpin this item' : 'Pin this item',
    pinned ? 'Unpin ' + item.title : 'Pin ' + item.title
  );
  button.dataset.knowledgePin = item.id;
  button.dataset.pinned = String(pinned);
  button.addEventListener('click', () => doKnowledgePin(item.id));
  return button;
}

function renderKnowledgeRow(item, pinnedSet) {
  const pinned = pinnedSet.has(item.id);
  const row = document.createElement('article');
  row.className = 'knowledge-row';
  row.dataset.itemId = item.id;
  row.dataset.kind = item.kind;
  row.dataset.pinned = String(pinned);
  row.dataset.warning = String(!!item.warning);
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'knowledge-open';
  open.title = 'Open this learned item';
  open.setAttribute('aria-label', 'Open ' + item.title);
  const icon = document.createElement('span');
  icon.className = 'knowledge-row-icon';
  icon.innerHTML = iconMarkup(knowledgeKindIcon(item.kind));
  const main = document.createElement('span');
  main.className = 'knowledge-row-main';
  const head = document.createElement('span');
  head.className = 'knowledge-row-head';
  const type = document.createElement('span');
  type.className = 'knowledge-type';
  type.textContent = item.typeLabel;
  head.append(type);
  if (pinned) {
    const badge = document.createElement('span');
    badge.className = 'knowledge-badge';
    badge.textContent = 'Pinned';
    head.append(badge);
  }
  if (item.warning) {
    const badge = document.createElement('span');
    badge.className = 'knowledge-badge knowledge-badge-warn';
    badge.textContent = item.warningReasons[0] || 'Warning';
    head.append(badge);
  }
  const title = document.createElement('span');
  title.className = 'knowledge-row-title';
  title.textContent = item.title;
  const preview = document.createElement('span');
  preview.className = 'knowledge-row-preview';
  preview.textContent = item.preview;
  const meta = document.createElement('span');
  meta.className = 'knowledge-row-meta';
  meta.textContent = [item.typeLabel, knowledgeTimeMeta(item)].filter(Boolean).join(' · ');
  main.append(head, title, preview, meta);
  open.append(icon, main);
  open.addEventListener('click', () => openKnowledgeItem(item.id));
  const actions = document.createElement('div');
  actions.className = 'knowledge-row-actions';
  actions.append(knowledgePinButton(item, pinned));
  row.append(open, actions);
  return row;
}

function renderKnowledgeResults(res, query) {
  const host = $('knowledgeResults');
  host.replaceChildren();
  knowledgeSelectedId = null;
  const summary = $('knowledgeSummary');
  const pinnedSet = new Set(brain.knowledgePins());
  summary.textContent = res.total + ' ' + (res.total === 1 ? 'result' : 'results') + ' · ' +
    pinnedSet.size + ' of ' + res.bounds.maxPins + ' pinned' +
    (res.shown < res.total ? ' · showing first ' + res.shown : '');
  if (!res.items.length) {
    host.textContent = 'No learned items match "' + query + '". Try a shorter word or another filter.';
    return;
  }
  for (const item of res.items) host.append(renderKnowledgeRow(item, pinnedSet));
}

function renderKnowledgeDetail(item) {
  const host = $('knowledgeResults');
  host.replaceChildren();
  knowledgeSelectedId = item.id;
  const pinnedSet = new Set(brain.knowledgePins());
  const pinned = pinnedSet.has(item.id);
  const detail = document.createElement('div');
  detail.className = 'knowledge-detail';
  detail.dataset.itemId = item.id;
  const back = makeKnowledgeButton('knowledge-back', 'chevron-left', 'Back to results', 'Back to search results', 'Back to search results');
  back.addEventListener('click', () => {
    knowledgeSelectedId = null;
    if ($('knowledgeSearch').value.trim() || knowledgeKind === 'dream') runKnowledgeSearch();
    else resetKnowledgePanel();
  });
  const head = document.createElement('div');
  head.className = 'knowledge-detail-head';
  const icon = document.createElement('span');
  icon.className = 'knowledge-row-icon';
  icon.innerHTML = iconMarkup(knowledgeKindIcon(item.kind));
  const headMain = document.createElement('div');
  headMain.className = 'knowledge-row-main';
  const badges = document.createElement('div');
  badges.className = 'knowledge-row-head';
  const type = document.createElement('span');
  type.className = 'knowledge-type';
  type.textContent = [item.typeLabel, knowledgeTimeMeta(item)].filter(Boolean).join(' · ');
  badges.append(type);
  if (pinned) {
    const badge = document.createElement('span');
    badge.className = 'knowledge-badge';
    badge.textContent = 'Pinned';
    badges.append(badge);
  }
  if (item.warning) {
    const badge = document.createElement('span');
    badge.className = 'knowledge-badge knowledge-badge-warn';
    badge.textContent = 'Warning';
    badges.append(badge);
  }
  const title = document.createElement('div');
  title.className = 'knowledge-detail-title';
  title.textContent = item.title;
  headMain.append(badges, title);
  head.append(icon, headMain);
  const actions = document.createElement('div');
  actions.className = 'knowledge-row-actions';
  actions.append(back, knowledgePinButton(item, pinned));
  let dreamConfirmSection = null;
  if (item.kind === 'dream' && item.dreamId) {
    const openDreamButton = makeKnowledgeButton('knowledge-dream-open', 'sparkles', 'Open dream', 'Open this dream thread', 'Open dream ' + item.title);
    openDreamButton.id = 'knowledge-dream-open';
          openDreamButton.addEventListener('click', () => {
        $('knowledgeDialog').close();
        if (brain.settings.features.dreamsInSeparateMenu === true) {
          openDreamThread(item.dreamId);
        } else {
          const msg = (brain.chat || []).find(m => m?.dreamId === item.dreamId);
          const el = msg ? document.querySelector('[data-id="' + msg.id + '"]') : null;
          if (el) el.scrollIntoView({ block: 'center' });
        }
      });
    const deleteDreamButton = makeKnowledgeButton('knowledge-dream-delete', 'trash', 'Delete dream', 'Delete this dream after a confirm', 'Delete dream ' + item.title);
    deleteDreamButton.id = 'knowledge-dream-delete';
    deleteDreamButton.addEventListener('click', () => {
      if (dreamConfirmSection) {
        dreamConfirmSection.hidden = false;
        const yes = dreamConfirmSection.querySelector('.knowledge-dream-delete-confirm');
        if (yes) yes.focus();
      }
    });
    actions.append(openDreamButton, deleteDreamButton);
    dreamConfirmSection = document.createElement('section');
    dreamConfirmSection.className = 'knowledge-section dream-knowledge-confirm';
    dreamConfirmSection.hidden = true;
    const confirmText = document.createElement('p');
    confirmText.className = 'muted';
    confirmText.textContent = 'Delete this dream? This removes its whole thread and cannot be undone.';
    const confirmActions = document.createElement('div');
    confirmActions.className = 'knowledge-row-actions';
    const confirmDelete = makeKnowledgeButton('knowledge-dream-delete-confirm', 'trash', 'Confirm delete dream', 'Confirm deleting this dream', 'Confirm delete dream ' + item.title);
    confirmDelete.id = 'knowledge-dream-delete-confirm';
    const keepDream = makeKnowledgeButton('knowledge-dream-delete-cancel', 'close', 'Keep dream', 'Cancel deleting this dream', 'Keep dream ' + item.title);
    keepDream.id = 'knowledge-dream-delete-cancel';
    keepDream.addEventListener('click', () => { dreamConfirmSection.hidden = true; });
    confirmDelete.addEventListener('click', () => {
      const res = brain.deleteDream(item.dreamId, { confirmed: true });
      if (!res.ok) { notify(res.message || 'Could not delete this dream.'); return; }
      persist();
      if (featuresPanel) featuresPanel.paint();
      knowledgeSelectedId = null;
      runKnowledgeSearch();
      notify(res.message || 'Dream deleted.');
    });
    confirmActions.append(confirmDelete, keepDream);
    dreamConfirmSection.append(confirmText, confirmActions);
  }
  detail.append(head, actions);

  const addSection = (heading, className, text) => {
    const section = document.createElement('section');
    section.className = 'knowledge-section';
    const h = document.createElement('h3');
    h.textContent = heading;
    if (className === 'list') {
      if (!text.length) return;
      const ul = document.createElement('ul');
      ul.className = 'knowledge-list';
      for (const line of text) {
        const li = document.createElement('li');
        li.textContent = line;
        ul.append(li);
      }
      section.append(h, ul);
    } else {
      const p = document.createElement('p');
      p.className = className;
      p.textContent = text;
      section.append(h, p);
    }
    detail.append(section);
  };
  addSection('Learned wording', 'knowledge-full', item.fullText || item.title);
  if (item.warningReasons.length) addSection('Warnings and conflicts', 'list', item.warningReasons);
  if (item.builtFrom.length) addSection('Built from', 'list', item.builtFrom);
  if (item.layers.length) {
    addSection('Layers', 'list', item.layers.map(layer => '"' + layer.text + '"' + (layer.when ? ' when ' + layer.when : '') + ' (' + layer.source + ')'));
  }
  addSection('Why it answers this way', 'knowledge-why', item.why);
  if (dreamConfirmSection) detail.append(dreamConfirmSection);
  const historySection = document.createElement('section');
  historySection.className = 'knowledge-section';
  const historyHeading = document.createElement('h3');
  historyHeading.textContent = 'History';
  historySection.append(historyHeading);
  if (!item.history.length) {
    const none = document.createElement('p');
    none.className = 'muted';
    none.textContent = 'No learning history entries for this item.';
    historySection.append(none);
  } else {
    for (const entry of item.history) {
      const row = document.createElement('div');
      row.className = 'knowledge-history-row';
      const featureName = entry.kind === 'feature' && entry.reply !== 'features' ? (featureNames.get(entry.reply) || entry.reply) : null;
      const line = document.createElement('span');
      line.textContent = historyEntryText(entry, featureName);
      const meta = document.createElement('small');
      const time = historyTimeText(entry.at);
      meta.textContent = (entry.status === 'undone' ? 'Undone' : entry.kind === 'auto' ? 'Automatic' : 'Changed') + ': ' + entry.detail + (time ? ' · ' + time : '');
      row.append(line, meta);
      historySection.append(row);
    }
  }
  detail.append(historySection);
  host.append(detail);
}

function openKnowledgeItem(itemId) {
  const item = brain.knowledgeItem(itemId);
  if (!item) {
    $('knowledgeInfo').textContent = 'That item is no longer in your learned knowledge.';
    runKnowledgeSearch();
    return;
  }
  $('knowledgeSummary').textContent = 'Item details · ' + $('knowledgeSummary').textContent.split(' · ')[0];
  $('knowledgeInfo').textContent = '';
  renderKnowledgeDetail(item);
}

function doKnowledgePin(itemId) {
  const pinned = brain.knowledgePins().includes(itemId);
  const res = pinned ? brain.unpinKnowledge(itemId) : brain.pinKnowledge(itemId);
  const info = $('knowledgeInfo');
  if (!res.ok) {
    info.textContent = res.message || 'Could not pin that item.';
    notify(info.textContent);
    return;
  }
  info.textContent = res.message || (pinned ? 'Unpinned.' : 'Pinned.');
  persist();
  if (featuresPanel) featuresPanel.paint();
  if (knowledgeSelectedId) {
    const item = brain.knowledgeItem(knowledgeSelectedId);
    if (item) renderKnowledgeDetail(item);
    else { knowledgeSelectedId = null; runKnowledgeSearch(); }
  } else {
    runKnowledgeSearch();
  }
}

function runKnowledgeSearch() {
  const input = $('knowledgeSearch');
  const clipped = input ? input.value.slice(0, KNOWLEDGE_BOUNDS.maxQueryLength) : '';
  if (input && input.value !== clipped) input.value = clipped;
  const query = clipped.replace(/\s+/g, ' ').trim();
  const host = $('knowledgeResults');
  const summary = $('knowledgeSummary');
  const info = $('knowledgeInfo');
  const dialog = $('knowledgeDialog');
  knowledgeSelectedId = null;
  if (!query && knowledgeKind !== 'dream') {
    host.replaceChildren();
    summary.textContent = 'Type to search what the brain learned.';
    info.textContent = '';
    delete dialog.dataset.lastSearchMs;
    return;
  }
  const started = performance.now();
  const res = brain.knowledgeSearch({ query, kind: knowledgeKind, warningOnly: knowledgeWarningsOnly, limit: KNOWLEDGE_BOUNDS.maxResults });
  const wallMs = performance.now() - started;
  dialog.dataset.lastSearchMs = wallMs.toFixed(1);
  dialog.dataset.searchItems = String(res.total || 0);
  if (!res.ok) {
    host.replaceChildren();
    summary.textContent = 'Knowledge search is off.';
    info.textContent = res.message || 'Turn it on in Features to search.';
    return;
  }
  info.textContent = '';
  renderKnowledgeResults(res, query);
}

function resetKnowledgePanel() {
  if (knowledgeTimer) { clearTimeout(knowledgeTimer); knowledgeTimer = null; }
  knowledgeSelectedId = null;
  knowledgeKind = 'all';
  knowledgeWarningsOnly = false;
  const input = $('knowledgeSearch');
  if (input) input.value = '';
  renderKnowledgeFilters();
  const host = $('knowledgeResults');
  if (host) host.replaceChildren();
  $('knowledgeSummary').textContent = 'Type to search what the brain learned.';
  $('knowledgeInfo').textContent = '';
  delete $('knowledgeDialog').dataset.lastSearchMs;
}

function openKnowledge() {
  setLearningMenuOpen($('extras'), $('moreButton'), false);
  closeOtherPanels('knowledgeDialog');
  resetKnowledgePanel();
  $('knowledgeDialog').showModal();
  $('knowledgeSearch').focus();
}
$('knowledgeButton').addEventListener('click', openKnowledge);
$('knowledgeOpenFromMenu').addEventListener('click', openKnowledge);
for (const button of document.querySelectorAll('.knowledge-filter[data-kind]')) {
  button.addEventListener('click', () => {
    if (knowledgeTimer) { clearTimeout(knowledgeTimer); knowledgeTimer = null; }
    knowledgeKind = button.dataset.kind;
    renderKnowledgeFilters();
    if ($('knowledgeSearch').value.trim() || knowledgeKind === 'dream') runKnowledgeSearch();
    else {
      $('knowledgeResults').replaceChildren();
      $('knowledgeSummary').textContent = 'Type to search what the brain learned.';
      $('knowledgeInfo').textContent = '';
    }
  });
}
$('knowledgeWarnFilter').addEventListener('click', () => {
  if (knowledgeTimer) { clearTimeout(knowledgeTimer); knowledgeTimer = null; }
  knowledgeWarningsOnly = !knowledgeWarningsOnly;
  renderKnowledgeFilters();
  if ($('knowledgeSearch').value.trim() || knowledgeKind === 'dream') runKnowledgeSearch();
});
$('knowledgeSearch').addEventListener('input', () => {
  const input = $('knowledgeSearch');
  const clipped = input.value.slice(0, KNOWLEDGE_BOUNDS.maxQueryLength);
  if (input.value !== clipped) input.value = clipped;
  if (knowledgeTimer) clearTimeout(knowledgeTimer);
  knowledgeTimer = null;
  if (!input.value.trim()) {
    knowledgeSelectedId = null;
    if (knowledgeKind === 'dream') { runKnowledgeSearch(); return; }
    $('knowledgeResults').replaceChildren();
    $('knowledgeSummary').textContent = 'Type to search what the brain learned.';
    $('knowledgeInfo').textContent = '';
    delete $('knowledgeDialog').dataset.lastSearchMs;
    return;
  }
  knowledgeTimer = setTimeout(() => { knowledgeTimer = null; runKnowledgeSearch(); }, KNOWLEDGE_BOUNDS.debounceMs);
});
$('knowledgeDialog').addEventListener('close', () => {
  if (knowledgeTimer) { clearTimeout(knowledgeTimer); knowledgeTimer = null; }
  knowledgeSelectedId = null;
});
$('knowledgeDialog').addEventListener('click', ev => {
  const dialog = $('knowledgeDialog');
  if (ev.target !== dialog || !dialog.open) return;
  const rect = dialog.getBoundingClientRect();
  if (ev.clientX < rect.left || ev.clientX > rect.right || ev.clientY < rect.top || ev.clientY > rect.bottom) dialog.close();
});

// ---------- Features panel ------------------------------------------------------
function openFeatures() {
  setLearningMenuOpen($('extras'), $('moreButton'), false);
  closeOtherPanels('featuresDialog');
  if (!featuresPanel) {
    featuresPanel = createFeaturePanel({
      document, host: $('featuresList'), brain,
      countEl: $('featuresCount'), resetButton: $('featuresReset'),
      onChange: (key) => {
        persist();
        syncDreamAction();
        if (key === 'dreamsInSeparateMenu') {
          if (!brain.settings.features.dreamsInSeparateMenu && $('dreamDialog').open) $('dreamDialog').close();
        } else if ($('dreamDialog').open) {
          renderDreamDialog();
        }
      }
    });
  } else {
    featuresPanel.paint();
  }
  $('featuresDialog').showModal();
}
$('featuresButton').addEventListener('click', openFeatures);
$('featuresDialog').addEventListener('click', ev => {
  const dialog = $('featuresDialog');
  if (ev.target !== dialog || !dialog.open) return;
  const rect = dialog.getBoundingClientRect();
  if (ev.clientX < rect.left || ev.clientX > rect.right || ev.clientY < rect.top || ev.clientY > rect.bottom) dialog.close();
});

// ---------- What's new (changelog) ---------------------------------------------
function updateChangelogDot() {
  const unread = isChangelogUnread(readSeenChangelogId(storage.backend));
  for (const id of ['settingsUnreadDot', 'changelogOpenDot']) {
    const dot = $(id);
    if (dot) dot.hidden = !unread;
  }
  const settings = $('settingsButton');
  if (settings) {
    settings.setAttribute('aria-label', unread ? "Settings, new What's new entries" : 'Settings');
    settings.title = unread ? "Open settings and What's new (new entries)" : "Open settings and What's new";
  }
  const open = $('changelogOpen');
  if (open) {
    open.setAttribute('aria-label', unread ? "What's new, new entries" : "What's new");
    open.title = unread ? "Read the changelog: new entries are waiting" : "Read the changelog: what changed and when";
  }
  return unread;
}

function renderChangelog() {
  const list = $('changelogList');
  list.replaceChildren();
  for (const entry of CHANGELOG) {
    const item = document.createElement('li');
    item.className = 'changelog-entry';
    const head = document.createElement('div');
    head.className = 'changelog-head';
    const title = document.createElement('h3');
    title.textContent = entry.title;
    const time = document.createElement('time');
    time.dateTime = entry.date;
    time.textContent = formatChangelogDate(entry.date);
    head.append(title, time);
    item.append(head);
    for (const line of entry.lines) {
      const p = document.createElement('p');
      p.textContent = line;
      item.append(p);
    }
    list.append(item);
  }
}

function openChangelog() {
  renderChangelog();
  markChangelogSeen(storage.backend);
  if ($('settingsDialog').open) $('settingsDialog').close();
  $('changelogDialog').showModal();
  updateChangelogDot();
}
$('changelogOpen').addEventListener('click', openChangelog);
$('changelogDialog').addEventListener('close', updateChangelogDot);

// ---------- Settings & backups -------------------------------------------------
function syncSettingsControls() {
  $('neuralMode').value = brain.settings.neuralMode;
  $('neuralGain').value = String(brain.settings.neuralGain);
  $('guidanceGain').value = String(brain.settings.guidanceGain);
  $('dreamsInSeparateMenu').checked = brain.settings.features.dreamsInSeparateMenu === true;
  updateStatus();
}
$('settingsButton').addEventListener('click', () => { closeOtherPanels('settingsDialog'); updateChangelogDot(); syncSettingsControls(); $('backupStatus').textContent = ''; $('settingsDialog').showModal(); });
$('neuralMode').addEventListener('change', () => { brain.setNeuralMode($('neuralMode').value); persist(); });
$('neuralGain').addEventListener('input', () => { brain.setSetting('neuralGain', $('neuralGain').value); persist(); });
$('guidanceGain').addEventListener('input', () => { brain.setSetting('guidanceGain', $('guidanceGain').value); persist(); });
$('dreamsInSeparateMenu').addEventListener('change', () => {
  brain.setFeature('dreamsInSeparateMenu', $('dreamsInSeparateMenu').checked);
  persist();
  syncDreamAction();
  if (!brain.settings.features.dreamsInSeparateMenu && $('dreamDialog').open) $('dreamDialog').close();
});
$('saveNow').addEventListener('click', () => {
  const res = storage.save(brain.snapshot(), { force: true });
  $('backupStatus').textContent = capDiagnosticText(res.ok ? 'Saved locally (' + (res.current || 0) + ' development points).' : 'Save failed: ' + (res.error || res.reason));
  updateStatus();
});

function download(name, text, type) {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('exportBackup').addEventListener('click', () => {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  download('protoneuronz-next-' + stamp + '.pnb', brain.toBackupJSON(), 'application/json');
  $('backupStatus').textContent = 'Backup exported (.pnb).';
});
$('importBackup').addEventListener('click', () => $('backupFile').click());
$('backupFile').addEventListener('change', async ev => {
  const file = ev.target.files?.[0];
  ev.target.value = '';
  if (!file) return;
  try {
    const text = await file.text();
    const existing = brain.snapshot();
    const guarded = storage.importText(text, existing);
    if (!guarded.ok) {
      $('backupStatus').textContent = capDiagnosticText(guarded.reason === 'less-developed'
        ? 'Import refused: the backup is less developed than the current brain (not overwritten).'
        : 'Import refused: ' + (guarded.error || guarded.reason));
      notify('Import refused: ' + (guarded.reason === 'less-developed' ? 'less-developed save' : guarded.reason || 'invalid'));
      return;
    }
    const restored = Brain.fromSave(guarded.save);
    restored.recordHistoryEvent({ kind: 'import', input: file.name, reply: '', detail: 'backup imported' });
    brain = restored;
    renderChat();
    syncDreamAction();
    const saved = storage.save(brain.snapshot());
    syncSettingsControls();
    if (featuresPanel) featuresPanel.paint();
    const steps = guarded.steps?.length ? ' · migrated: ' + guarded.steps.join(', ') : '';
    $('backupStatus').textContent = capDiagnosticText('Backup imported' + steps + (saved.ok ? ' and saved.' : ' (' + saved.reason + ').'));
    notify('Backup imported');
  } catch (err) {
    $('backupStatus').textContent = capDiagnosticText('Import failed; current brain unchanged. ' + err.message);
  }
});
// ---------- Readable brain file export and import -------------------------------
const BRAIN_COUNT_ROWS = [
  ['taughtPairs', 'taught pairs'], ['fixedReplies', 'fixed replies'], ['facts', 'facts'],
  ['categories', 'categories'], ['quantities', 'quantities'], ['comparisons', 'comparisons'],
  ['chains', 'chains'], ['layers', 'layers'], ['words', 'words'], ['pins', 'pins'],
  ['conversationTurns', 'conversation turns'], ['dreams', 'dreams']
];

function fileSizeText(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / (1024 * 1024)).toFixed(2) + ' MB';
}

function brainCountsText(counts) {
  return BRAIN_COUNT_ROWS.map(([key, label]) => label + ' ' + (Number(counts?.[key]) || 0)).join(', ');
}

function brainCountsTotal(counts) {
  return BRAIN_COUNT_ROWS.reduce((sum, [key]) => sum + (Number(counts?.[key]) || 0), 0);
}

function brainFileSize(brainToMeasure) {
  try { return new TextEncoder().encode(exportBrainFile(brainToMeasure, { now: new Date().toISOString() })).length; }
  catch { return 0; }
}

function currentBrainFileLine(prefix) {
  const counts = brainFileItemCounts(brain).counts;
  const readable = brain.settings.features.readableBrainFile !== false;
  const kind = readable ? 'readable file' : 'old blob';
  return prefix + ': ' + brainCountsTotal(counts) + ' items, ' + kind + ' ' + fileSizeText(brainFileSize(brain)) + ' (' + brainCountsText(counts) + ') \u00b7 stored total ' + brainCountsTotal(counts) + ' across kinds';
}

function clashSummaryText(clashes) {
  if (!Array.isArray(clashes) || !clashes.length) return '';
  const lines = ['Clashes (your existing wording was kept): ' + clashes.length];
  clashes.slice(0, 12).forEach((c, i) => {
    lines.push((i + 1) + '. ' + c.kind + ' "' + c.input + '": kept "' + c.kept + '", skipped "' + c.skipped + '"');
  });
  if (clashes.length > 12) lines.push('...and ' + (clashes.length - 12) + ' more clashes.');
  return '\n' + lines.join('\n');
}

function adoptBrainFileBrain(nextBrain, notice) {
  brain = nextBrain;
  renderChat();
  syncDreamAction();
  const saved = storage.save(brain.snapshot());
  syncSettingsControls();
  if (featuresPanel) featuresPanel.paint();
  updateStatus();
  if (saved && !saved.ok && saved.reason !== 'less-developed') notify('Save failed: ' + (saved.error || saved.reason));
  else notify(notice);
}

function setBrainImportButtons(enabled) {
  $('brainImportMerge').disabled = !enabled;
  $('brainImportReplace').disabled = !enabled;
  if (!enabled) $('brainReplaceConfirm').hidden = true;
}

$('exportBrainFile').addEventListener('click', () => {
  try {
    const now = new Date().toISOString();
    const readableOn = brain.settings.features.readableBrainFile !== false;
    const text = exportBrainFile(brain, { now });
    const bytes = new TextEncoder().encode(text).length;
    const stamp = now.replace(/[:.]/g, '-');
    const ext = readableOn ? '.pnz.json' : '.pnb';
    download('protoneuronz-next-' + stamp + ext, text, 'application/json');
    const itemCounts = brainFileItemCounts(brain);
    const status = readableOn
      ? 'Readable brain exported (.pnz.json, ' + fileSizeText(bytes) + ', ' + itemCounts.total + ' item counts: ' + brainCountsText(itemCounts.counts) + ').'
      : 'Readable format is off. Old backup blob exported (.pnb, ' + fileSizeText(bytes) + ').';
    $('backupStatus').textContent = capDiagnosticText(status);
    notify(readableOn ? 'Brain file exported (' + fileSizeText(bytes) + ')' : 'Old backup exported');
  } catch (err) {
    $('backupStatus').textContent = capDiagnosticText('Export failed; current brain unchanged. ' + (err && err.message ? err.message : 'unknown error'));
    notify('Export failed');
  }
});

$('importBrainFile').addEventListener('click', () => $('brainFileInput').click());
$('brainFileInput').addEventListener('change', async ev => {
  const file = ev.target.files?.[0];
  ev.target.value = '';
  if (!file) return;
  pendingBrainFile = null;
  pendingBrainFileName = file.name || 'brain file';
  $('brainImportCounts').textContent = '';
  $('brainImportBefore').textContent = currentBrainFileLine('Current brain before import');
  $('brainImportResult').textContent = '';
  $('brainReplaceConfirm').hidden = true;
  setBrainImportButtons(false);
  let text;
  try { text = await file.text(); }
  catch (err) {
    $('brainImportSummary').textContent = 'Import refused. The file could not be read.';
    if (!$('brainImportDialog').open) $('brainImportDialog').showModal();
    notify('Import refused');
    return;
  }
  const parsed = parseBrainFile(text);
  if (!$('brainImportDialog').open) $('brainImportDialog').showModal();
  if (!parsed.ok) {
    pendingBrainFile = null;
    $('brainImportSummary').textContent = 'Import refused. ' + parsed.message;
    setBrainImportButtons(false);
    notify('Import refused');
    return;
  }
  pendingBrainFile = parsed;
  const s = parsed.summary;
  $('brainImportSummary').textContent = 'File: ' + pendingBrainFileName + ' (' + fileSizeText(s.sizeBytes) + ') \u00b7 made ' + s.exportedAt + ' \u00b7 app ' + s.app + ' ' + s.appVersion + ' \u00b7 schema ' + s.schema + ' \u00b7 ' + s.totalItems + ' item counts';
  $('brainImportCounts').textContent = 'In this file: ' + brainCountsText(s.counts);
  setBrainImportButtons(true);
});

$('brainImportMerge').addEventListener('click', () => {
  if (!pendingBrainFile || !pendingBrainFile.ok) return;
  const merged = mergeBrainFile(brain, pendingBrainFile, { now: new Date().toISOString() });
  if (!merged.ok) {
    $('brainImportResult').textContent = capDiagnosticText('Merge refused. ' + merged.message);
    notify('Merge refused');
    return;
  }
  const sum = merged.summary;
  const added = sum.addedByKind;
  const afterLine = 'Current brain after import: ' + brainCountsTotal(sum.countsAfter) + ' items (' + brainCountsText(sum.countsAfter) + ') \u00b7 file ' + fileSizeText(sum.sizeAfter);
  const resultText = 'Merged "' + pendingBrainFileName + '". Added ' + sum.addedTotal + ' items (taught pairs ' + added.taughtPairs + ', fixed replies ' + added.fixedReplies + ', layers ' + added.layers + ', conversation turns ' + added.conversationTurns + ', pins ' + added.pins + ')' + (sum.skippedDuplicates ? '; skipped ' + sum.skippedDuplicates + ' duplicates' : '') + (sum.skippedPins ? '; skipped ' + sum.skippedPins + ' pins' : '') + '.\nBefore: ' + brainCountsTotal(sum.countsBefore) + ' items, ' + fileSizeText(sum.sizeBefore) + '. After: ' + brainCountsTotal(sum.countsAfter) + ' items, ' + fileSizeText(sum.sizeAfter) + '.' + clashSummaryText(sum.clashes);
  adoptBrainFileBrain(merged.brain, 'Brain file merged');
  $('brainImportBefore').textContent = afterLine;
  $('brainImportResult').textContent = capDiagnosticText(resultText, 8000);
  setBrainImportButtons(false);
});

$('brainImportReplace').addEventListener('click', () => {
  if (!pendingBrainFile || !pendingBrainFile.ok) return;
  $('brainReplaceConfirm').hidden = false;
  $('brainConfirmReplace').focus();
});
$('brainReplaceCancel').addEventListener('click', () => {
  $('brainReplaceConfirm').hidden = true;
  $('brainImportReplace').focus();
});
$('brainConfirmReplace').addEventListener('click', () => {
  if (!pendingBrainFile || !pendingBrainFile.ok) return;
  const replaced = replaceBrainFile(brain, pendingBrainFile, { confirmed: true, now: new Date().toISOString() });
  if (!replaced.ok) {
    $('brainImportResult').textContent = capDiagnosticText('Replace refused. ' + replaced.message);
    notify('Replace refused');
    return;
  }
  const sum = replaced.summary;
  const resultText = 'Replaced the brain with "' + pendingBrainFileName + '".\nBefore: ' + brainCountsTotal(sum.countsBefore) + ' items, ' + fileSizeText(sum.sizeBefore) + '. After: ' + brainCountsTotal(sum.countsAfter) + ' items, ' + fileSizeText(sum.sizeAfter) + '.';
  const afterLine = 'Current brain after import: ' + brainCountsTotal(sum.countsAfter) + ' items (' + brainCountsText(sum.countsAfter) + ') \u00b7 file ' + fileSizeText(sum.sizeAfter);
  adoptBrainFileBrain(replaced.brain, 'Brain replaced');
  $('brainImportBefore').textContent = afterLine;
  $('brainImportResult').textContent = capDiagnosticText(resultText, 8000);
  setBrainImportButtons(false);
});
$('brainImportDialog').addEventListener('close', () => {
  pendingBrainFile = null;
  pendingBrainFileName = '';
  $('brainReplaceConfirm').hidden = true;
});

$('exportDiagnostics').addEventListener('click', () => {
  const report = buildDiagnosticsReport({
    stats: brain.stats(), lastDiagnostics: brain.lastDiagnostics, settings: brain.settings,
    chat: brain.chat, includeChat: $('diagChat').checked, tokenizer: brain.tokenizer, experiences: brain.store.all()
  });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  download('protoneuronz-next-' + stamp + '.pnz', serializeDiagnosticsReport(report), 'application/json');
  $('diagChat').checked = false;
  notify('Diagnostics exported');
});

// ---------- Optional account sync ---------------------------------------------
function formatSyncTime(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? String(iso) : date.toLocaleString();
}

function renderAccount(stateArg) {
  const state = stateArg || (syncClient ? syncClient.getState() : {
    signedIn: false, status: 'signed-out', message: '', busy: false,
    email: '', pendingEmail: '', lastSyncAt: null, revision: 0,
    direction: null, lastDirection: null, lastReason: null
  });
  const signedIn = !!state.signedIn;
  $('accountSummary').textContent = signedIn
    ? 'Signed in'
    : state.status === 'check-email' ? 'Check your email' : 'Signed out';
  $('accountSignedOut').hidden = signedIn;
  $('accountSignedIn').hidden = !signedIn;
  $('checkEmailNote').hidden = state.status !== 'check-email';
  if (state.status === 'check-email' && state.pendingEmail) $('accountEmail').value = state.pendingEmail;
  $('accountEmailLine').textContent = capDiagnosticText(signedIn ? 'Signed in as ' + (state.email || 'your account') : '');
  $('lastSyncLine').textContent = capDiagnosticText(signedIn
    ? (state.lastSyncAt ? 'Last sync: ' + formatSyncTime(state.lastSyncAt) + ' · revision ' + (state.revision || 0) : 'Not synced yet.')
    : '');
  $('syncDirectionLine').textContent = capDiagnosticText(state.lastDirection
    ? 'Last sync: ' + (state.lastDirection === 'pull' ? 'loaded newer cloud state' : 'pushed local state') +
      (state.lastReason ? ' (' + String(state.lastReason).replace(/-/g, ' ') + ')' : '') + '.'
    : '');
  $('accountInfo').textContent = capDiagnosticText(state.message || '');
  $('sendLink').disabled = !!state.busy;
  $('syncNow').disabled = !!state.busy || !signedIn;
  $('signOut').disabled = !signedIn;
}

function openAccountDialog() {
  closeOtherPanels('accountDialog');
  renderAccount();
  $('accountDialog').showModal();
}
$('accountButton').addEventListener('click', openAccountDialog);
$('sendLink').addEventListener('click', async () => {
  if (!syncClient) return;
  await syncClient.sendMagicLink($('accountEmail').value);
  renderAccount();
});
$('accountEmail').addEventListener('keydown', ev => {
  if (ev.key === 'Enter') {
    ev.preventDefault();
    if (!$('sendLink').disabled) $('sendLink').click();
  }
});
$('syncNow').addEventListener('click', async () => {
  if (!syncClient) return;
  await syncClient.syncNow();
  renderAccount();
});
$('signOut').addEventListener('click', () => {
  if (!syncClient) return;
  syncClient.signOut();
  renderAccount();
  notify('Signed out');
});

// ---------- Advanced Lab -------------------------------------------------------
function renderLab() {
  const s = brain.stats();
  const grid = $('labStats');
  grid.replaceChildren();
  const add = (label, value) => {
    const d = document.createElement('div');
    const b = document.createElement('b'); b.textContent = String(value);
    d.append(b, document.createTextNode(label));
    grid.append(d);
  };
  add(countWord(s.experiences, 'experience'), s.experiences);
  add(countWord(s.corrections, 'correction'), s.corrections);
  add(countWord(s.guideLines, 'guidance line'), s.guideLines);
  add(countWord(s.vocabulary, 'vocabulary token'), s.vocabulary);
  add(countWord(s.merges, 'subword merge'), s.merges);
  add(countWord(s.neural.neurons, 'neuron'), s.neural.neurons);
  add(countWord(s.neural.spikes, 'spike'), s.neural.spikes);
  add('dopamine', s.neural.dopamine.toFixed(2));
  add(countWord(s.neural.readoutTokens, 'readout token'), s.neural.readoutTokens);
  const lastReply = [...brain.chat].reverse().find(m => m.role === 'brain') || null;
  const routeEl = $('lastRoute');
  if (routeEl) {
    const routeLine = 'Last route: ' + lastAnswerRoute(lastReply, brain.lastDiagnostics);
    const lineage = lastAnswerLineage(lastReply, brain.lastDiagnostics);
    routeEl.textContent = capDiagnosticText(lineage ? routeLine + ' · ' + lineage : routeLine);
  }
  const diag = $('labDiagnostics');
  diag.replaceChildren();
  if (!brain.lastDiagnostics) {
    diag.textContent = 'No turn yet.';
  } else {
    const d = brain.lastDiagnostics;
    const head = document.createElement('div');
    head.className = 'cand';
    head.textContent = 'seed ' + d.seed + ' · status ' + d.status + ' · neural ' + (d.neural?.mode || '?') +
      (d.guidanceKeys?.length ? ' · guidance keys ' + d.guidanceKeys.join(', ') : '');
    diag.append(head);
    for (const c of d.candidates.slice(0, 8)) {
      const row = document.createElement('div');
      row.className = 'cand';
      const b = document.createElement('b');
      b.textContent = c.final.toFixed(3);
      row.append(b, document.createTextNode(' ' + c.text + ' — ' + c.kind + ' · base ' + c.base + ' · neural ' + c.neural + ' · guidance ' + c.guidance + ' · rep ×' + c.repetition + (c.verbatim ? ' · verbatim' : '')));
      diag.append(row);
    }
    const diagText = [...diag.children].map(el => el.textContent).join('\n');
    const capped = capDiagnosticText(diagText);
    if (capped !== diagText) diag.textContent = capped;
  }
  $('labInfo').textContent = '';
  if (document.activeElement?.id !== 'debugSeed') $('debugSeed').value = debugSeed === null ? '' : String(debugSeed);
}
function openLab() {
  setLearningMenuOpen($('extras'), $('moreButton'), false);
  closeOtherPanels('labDialog');
  renderLab();
  $('labDialog').showModal();
}
$('openLab').addEventListener('click', openLab);
$('labOpenFromMenu').addEventListener('click', openLab);
$('debugSeed').addEventListener('input', () => {
  const v = $('debugSeed').value.trim();
  debugSeed = v === '' ? null : (Number(v) >>> 0);
});
$('induceSubwords').addEventListener('click', () => {
  const created = brain.induceSubwords({ minFrequency: 3, maxMerges: 8 });
  persist();
  $('labInfo').textContent = capDiagnosticText(created.length
    ? 'New subwords: ' + created.map(c => '“' + c.text + '” (#' + c.id + ')').join(', ')
    : 'No token pair reached the frequency threshold yet.');
  renderLab();
  $('labInfo').textContent = capDiagnosticText(created.length ? 'New subwords: ' + created.map(c => '“' + c.text + '” (#' + c.id + ')').join(', ') : 'No token pair reached the frequency threshold yet.');
  scrollLabToStatus();
});
$('liveNeural').addEventListener('click', () => {
  brain.neural.step(12, { plastic: false });
  drawNeuronMap();
  showCell(selectedCell);
  $('labInfo').textContent = capDiagnosticText('Stepped 12 ticks. Spikes ' + brain.neural.spikes + ', activity energy ' + brain.neural.activityEnergy().toFixed(2) + '.');
  scrollLabToStatus();
});
function scrollLabToStatus() {
  const inner = $('labDialog').querySelector('.sheet-inner');
  if (inner) inner.scrollTop = inner.scrollHeight;
}

// ---------- Neuron map ---------------------------------------------------------
function openNeuronPanel() {
  mapOpen = true;
  $('neuronPanel').hidden = false;
  const sel = $('cellSelect');
  if (sel.options.length !== brain.neural.n) {
    sel.replaceChildren();
    for (let i = 0; i < brain.neural.n; i++) sel.add(new Option('#' + i, String(i)));
  }
  if (selectedCell >= brain.neural.n) selectedCell = 0;
  sel.value = String(selectedCell);
  drawNeuronMap();
  showCell(selectedCell);
}
$('mapButton').addEventListener('click', () => {
  if (mapOpen) { mapOpen = false; $('neuronPanel').hidden = true; }
  else openNeuronPanel();
});

function mapGeometry() {
  const canvas = $('neuronCanvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const width = canvas.clientWidth || 640, height = canvas.clientHeight || 300;
  if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr);
  if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const net = brain.neural;
  const cols = 32, rows = Math.ceil(net.n / cols);
  const spacing = Math.min((width - 24) / cols, (height - 24) / rows) * zoom;
  const points = Array.from({ length: net.n }, (_, id) => ({
    id,
    x: width / 2 + panX + (id % cols - (cols - 1) / 2) * spacing,
    y: height / 2 + panY + (Math.floor(id / cols) - (rows - 1) / 2) * spacing
  }));
  return { canvas, ctx, width, height, spacing, points };
}

function drawNeuronMap() {
  if (!mapOpen) return;
  const { ctx, width, height, spacing, points } = mapGeometry();
  const net = brain.neural;
  ctx.fillStyle = '#0f0f15';
  ctx.fillRect(0, 0, width, height);
  const color = id => id < 96 ? '#b9adff' : net.kind[id] === 1 ? '#ffac8d' : '#7fd6c2';
  const root = points[selectedCell];
  if (root) {
    for (let k = 0; k < 12; k++) {
      const slot = selectedCell * 12 + k;
      const target = points[net.targets[slot]];
      if (!target) continue;
      ctx.strokeStyle = color(selectedCell);
      ctx.globalAlpha = 0.25 + Math.min(0.5, net.weights[slot] * 0.08);
      ctx.lineWidth = Math.min(3, 0.5 + net.weights[slot] * 0.3);
      ctx.beginPath(); ctx.moveTo(root.x, root.y); ctx.lineTo(target.x, target.y); ctx.stroke();
    }
  }
  for (const p of points) {
    if (p.x < -10 || p.x > width + 10 || p.y < -10 || p.y > height + 10) continue;
    const act = Math.min(1, net.trace[p.id]);
    const r = Math.min(6, Math.max(1.6, spacing * 0.24)) + act * 2.5;
    ctx.globalAlpha = p.id === selectedCell ? 1 : 0.55 + act * 0.45;
    ctx.fillStyle = color(p.id);
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#c9c7d8';
  ctx.font = '11px system-ui';
  if (root) ctx.fillText('#' + selectedCell, Math.min(width - 30, root.x + 8), Math.max(12, root.y - 6));
  $('mapScale').textContent = capDiagnosticText(net.n + ' neurons · ' + Math.round(zoom * 100) + '%');
}

function showCell(id) {
  const info = brain.neural.cellInfo(id);
  if (!info) return;
  const out = info.outgoing.slice().sort((a, b) => b.weight - a.weight).slice(0, 5)
    .map(o => '#' + o.to + ' w ' + o.weight.toFixed(2) + (brain.neural.kind[id] === 1 ? ' (inhibits)' : ' (excites)')).join(' · ');
  const inc = info.incoming.slice().sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)).slice(0, 5)
    .map(i => '#' + i.from + ' w ' + i.weight.toFixed(2)).join(' · ');
  const words = [];
  for (const [tokenId, w] of brain.neural.readout) {
    if (Math.abs(w[id] || 0) > 0.05) words.push((brain.tokenizer.get(tokenId)?.text || '#' + tokenId) + ' ' + w[id].toFixed(2));
    if (words.length >= 5) break;
  }
  $('cellInfo').textContent = capDiagnosticText(
    '#' + id + ' · ' + info.role + ' · voltage ' + info.voltage.toFixed(3) + ' · trace ' + info.trace.toFixed(3) + ' · rate ' + info.rate.toFixed(4) + '\n' +
    'Outgoing (top): ' + (out || 'none') + '\n' +
    'Incoming (top): ' + (inc || 'none') + '\n' +
    'Readout weights: ' + (words.join(' · ') || 'none yet') + '\n' +
    'The readout turns this activity into token scores during reply building.');
}

function pickCell(ev) {
  const canvas = $('neuronCanvas');
  const box = canvas.getBoundingClientRect();
  const x = ev.clientX - box.left, y = ev.clientY - box.top;
  const { points } = mapGeometry();
  let best = null, bestD = 16;
  for (const p of points) {
    const d = Math.hypot(p.x - x, p.y - y);
    if (d < bestD) { bestD = d; best = p; }
  }
  if (best) {
    selectedCell = best.id;
    $('cellSelect').value = String(selectedCell);
    drawNeuronMap();
    showCell(selectedCell);
  }
}

$('neuronCanvas').addEventListener('pointerdown', ev => {
  if (!ev.isPrimary || ev.button !== 0) return;
  dragState = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, panX, panY, moved: false };
  $('neuronCanvas').setPointerCapture(ev.pointerId);
});
$('neuronCanvas').addEventListener('pointermove', ev => {
  if (!dragState || dragState.id !== ev.pointerId) return;
  const dx = ev.clientX - dragState.x, dy = ev.clientY - dragState.y;
  if (Math.hypot(dx, dy) > 5) dragState.moved = true;
  if (zoom === 1 || !dragState.moved) return;
  panX = dragState.panX + dx; panY = dragState.panY + dy;
  drawNeuronMap();
});
$('neuronCanvas').addEventListener('pointerup', ev => {
  if (!dragState || dragState.id !== ev.pointerId) return;
  const wasDrag = dragState.moved;
  dragState = null;
  if (!wasDrag) pickCell(ev);
});
$('neuronCanvas').addEventListener('pointercancel', () => { dragState = null; });
$('neuronCanvas').addEventListener('keydown', ev => {
  if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
    ev.preventDefault();
    selectedCell = (selectedCell + (ev.key === 'ArrowLeft' ? -1 : 1) + brain.neural.n) % brain.neural.n;
    $('cellSelect').value = String(selectedCell);
    drawNeuronMap(); showCell(selectedCell);
  }
});
$('zoomIn').addEventListener('click', () => { zoom = Math.min(6, zoom * 1.4); if (zoom === 1) { panX = 0; panY = 0; } drawNeuronMap(); });
$('zoomOut').addEventListener('click', () => { zoom = Math.max(1, zoom / 1.4); if (zoom === 1) { panX = 0; panY = 0; } drawNeuronMap(); });
$('zoomFit').addEventListener('click', () => { zoom = 1; panX = 0; panY = 0; drawNeuronMap(); });
$('cellSelect').addEventListener('change', () => { selectedCell = Number($('cellSelect').value); drawNeuronMap(); showCell(selectedCell); });
$('prevCell').addEventListener('click', () => { selectedCell = (selectedCell - 1 + brain.neural.n) % brain.neural.n; $('cellSelect').value = String(selectedCell); drawNeuronMap(); showCell(selectedCell); });
$('nextCell').addEventListener('click', () => { selectedCell = (selectedCell + 1) % brain.neural.n; $('cellSelect').value = String(selectedCell); drawNeuronMap(); showCell(selectedCell); });
window.addEventListener('resize', () => { if (mapOpen) drawNeuronMap(); });

// ---------- Boot -----------------------------------------------------------------
function boot() {
  teachEditor = new GuidanceEditor($('teachEditorHost'));
  fixEditor = new GuidanceEditor($('fixEditorHost'));
  const loaded = storage.load();
  if (loaded.ok) {
    try {
      brain = Brain.fromSave(loaded.save);
    } catch (err) {
      brain = new Brain();
      notify('Saved brain could not be loaded: ' + err.message);
    }
  }
  syncClient = createSyncClient({
    storage: storage.backend,
    onState: renderAccount,
    getSnapshot: () => brain.exportSnapshot(),
    applySnapshot: (snapshot) => {
      const restored = Brain.importSnapshot(snapshot);
      brain = restored;
      brain.recordHistoryEvent({ kind: 'import', input: 'cloud backup', reply: '', detail: 'cloud state loaded' });
      renderChat();
      syncDreamAction();
      syncSettingsControls();
      if (featuresPanel) featuresPanel.paint();
      const saved = storage.save(brain.snapshot(), { force: true });
      updateStatus();
      if (!saved.ok) notify('Loaded cloud state, but local save failed: ' + (saved.error || saved.reason));
      else notify('Loaded newer cloud state');
    }
  });
  renderChat();
  syncDreamAction();
  updateStatus();
  updateChangelogDot();
  $('storageLine').textContent = capDiagnosticText(loaded.ok
    ? 'Loaded saved brain (schema v' + SAVE_VERSION + ').'
    : loaded.reason === 'corrupt' ? 'Saved brain was unreadable; starting fresh.' : 'Starting a fresh brain. Data stays in this browser.');
  const loadMessage = loadNotice(loaded);
  if (loadMessage) notify(loadMessage, loaded.ok ? 3200 : 6000);
  const redirect = syncClient.handleAuthRedirect();
  renderAccount();
  if (redirect.ok) {
    notify('Signed in. Syncing...');
    syncClient.syncNow().then(() => renderAccount()).catch(() => renderAccount());
  } else if (!redirect.ok && redirect.message && redirect.reason !== 'no-tokens') {
    notify(redirect.message);
  } else if (syncClient.getState().signedIn) {
    syncClient.syncNow().then(() => renderAccount()).catch(() => renderAccount());
  }
}

// Expose a small debug handle for manual inspection in the console.
window.__pnz = {
  get brain() { return brain; },
  get sync() { return syncClient; },
  storage, persist, parseGuidance
};

boot();
