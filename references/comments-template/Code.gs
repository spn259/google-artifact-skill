var ARTIFACT_TITLE = 'Google Artifact';
var FAVICON_URL = 'https://raw.githubusercontent.com/spn259/google-artifact-skill/main/assets/favicon.png';
var THREADS_KEY = 'ARTIFACT_THREADS_V1';
var APPROVALS_KEY = 'ARTIFACT_APPROVALS_V1';
var REV_CURR_KEY = 'ARTIFACT_REV_CURR_V1';
var REV_PREV_KEY = 'ARTIFACT_REV_PREV_V1';
var PRESENCE_KEY = 'ARTIFACT_PRESENCE_V1';
var PRESENCE_TTL_MS = 45000;
var AVATAR_COLORS = ['#4f46e5', '#047857', '#0369a1', '#b45309', '#be185d', '#6d28d9', '#0f766e'];

function doGet(e) {
  if (e && e.parameter && e.parameter.format === 'json') {
    return ContentService.createTextOutput(JSON.stringify(_readThreads_()))
      .setMimeType(ContentService.MimeType.JSON);
  }
  return HtmlService.createTemplateFromFile('Index')
    .evaluate()
    .setTitle(ARTIFACT_TITLE)
    .setFaviconUrl(FAVICON_URL)
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function doPost(e) {
  var body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { body = {}; }
  var email = '';
  try { email = Session.getActiveUser().getEmail() || ''; } catch (err) { email = ''; }
  if (!email) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'workspace auth required' }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  var props = PropertiesService.getScriptProperties();
  if (body.action === 'set_config') {
    if (typeof body.geminiApiKey === 'string') props.setProperty('GEMINI_API_KEY', body.geminiApiKey.trim());
    if (typeof body.openaiApiKey === 'string') props.setProperty('OPENAI_API_KEY', body.openaiApiKey.trim());
    if (typeof body.neonEmbedUrl === 'string') props.setProperty('NEON_EMBED_URL', body.neonEmbedUrl.trim());
    if (typeof body.geminiModel === 'string') props.setProperty('GEMINI_MODEL', body.geminiModel.trim());
    if (typeof body.voicePopoutUrl === 'string') props.setProperty('VOICE_POPOUT_URL', body.voicePopoutUrl.trim());
    return ContentService.createTextOutput(JSON.stringify({
      ok: true,
      hasGemini: Boolean(props.getProperty('GEMINI_API_KEY')),
      hasOpenAI: Boolean(props.getProperty('OPENAI_API_KEY'))
    })).setMimeType(ContentService.MimeType.JSON);
  }
  return ContentService.createTextOutput(JSON.stringify({ ok: false, error: 'unknown action' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function _colorFor_(seed) {
  var s = String(seed || 'guest');
  var h = 0;
  for (var i = 0; i < s.length; i++) {
    h = ((h << 5) - h) + s.charCodeAt(i);
    h = h & h;
  }
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length];
}

function _formatNameFromEmail_(email) {
  if (!email) return '';
  var local = String(email).split('@')[0] || '';
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map(function(part) { return part.charAt(0).toUpperCase() + part.slice(1); })
    .join(' ');
}

function _getViewer_(fallbackName) {
  var email = '';
  try { email = Session.getActiveUser().getEmail() || ''; } catch (err) { email = ''; }
  var name = email ? _formatNameFromEmail_(email) : String(fallbackName || '').trim();
  if (!name) name = 'Guest';
  return {
    email: email,
    name: name.slice(0, 80),
    initial: (name.charAt(0) || 'G').toUpperCase(),
    color: _colorFor_(email || name),
    isGoogleAccount: Boolean(email)
  };
}

function _readJsonProp_(key, fallback) {
  var raw = PropertiesService.getScriptProperties().getProperty(key);
  if (!raw) return fallback;
  try { return JSON.parse(raw); } catch (err) { return fallback; }
}

function _saveJsonProp_(key, val) {
  PropertiesService.getScriptProperties().setProperty(key, JSON.stringify(val));
}

function _readThreads_() {
  var res = _readJsonProp_(THREADS_KEY, []);
  return Array.isArray(res) ? res : [];
}

function _saveThreads_(threads) {
  _saveJsonProp_(THREADS_KEY, threads);
}

function _readApprovals_() {
  var res = _readJsonProp_(APPROVALS_KEY, []);
  return Array.isArray(res) ? res : [];
}

function _getConfig_() {
  var props = PropertiesService.getScriptProperties();
  return {
    neonEmbedUrl: props.getProperty('NEON_EMBED_URL') || '',
    voicePopoutUrl: props.getProperty('VOICE_POPOUT_URL') || 'https://spn259.github.io/google-artifact-skill/voice.html',
    openaiKey: props.getProperty('OPENAI_API_KEY') || '',
    geminiKey: props.getProperty('GEMINI_API_KEY') || '',
    geminiModel: props.getProperty('GEMINI_MODEL') || 'gemini-4-neon',
    geminiTtsModel: props.getProperty('GEMINI_TTS_MODEL') || 'gemini-3.8-flash-lite-tts'
  };
}

function _touchPresence_(viewer, sessionId, removeOnly) {
  var now = Date.now();
  var key = viewer.email || String(sessionId || 'anon');
  var cache = CacheService.getScriptCache();
  var lock = LockService.getScriptLock();
  try { lock.waitLock(3000); } catch (e) { return []; }
  try {
    var raw = cache.get(PRESENCE_KEY);
    var map = {};
    if (raw) { try { map = JSON.parse(raw) || {}; } catch (err) { map = {}; } }
    var pruned = {};
    Object.keys(map).forEach(function(k) {
      if (map[k] && (now - (map[k].lastSeen || 0)) <= PRESENCE_TTL_MS) pruned[k] = map[k];
    });
    if (removeOnly) {
      delete pruned[key];
    } else {
      pruned[key] = {
        key: key, name: viewer.name, email: viewer.email,
        initial: viewer.initial, color: viewer.color, lastSeen: now
      };
    }
    cache.put(PRESENCE_KEY, JSON.stringify(pruned), 120);
    return Object.keys(pruned)
      .map(function(k) { return pruned[k]; })
      .sort(function(a, b) {
        if (a.key === key) return -1;
        if (b.key === key) return 1;
        return String(a.name || '').localeCompare(String(b.name || ''));
      });
  } finally {
    lock.releaseLock();
  }
}

function heartbeat(sessionId) {
  var viewer = _getViewer_('');
  return { viewer: viewer, viewers: _touchPresence_(viewer, sessionId, false) };
}

function leavePresence(sessionId) {
  var viewer = _getViewer_('');
  _touchPresence_(viewer, sessionId, true);
  return true;
}

function getInitialState(sessionId) {
  var viewer = _getViewer_('');
  return {
    viewer: viewer,
    threads: _readThreads_(),
    approvals: _readApprovals_(),
    viewers: _touchPresence_(viewer, sessionId, false),
    config: _getConfig_()
  };
}

function _buildAgentSuggestionReply_(thread, instruction) {
  var original = thread.quote || thread.anchorLabel || '';
  var simplified = original;
  if (/short|concise|punch|tight/i.test(instruction) && original.length > 120) {
    simplified = original.split(/[.!?]/)[0].trim() + '.';
  }
  return {
    id: 'r_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
    authorName: 'Agent',
    authorEmail: 'queued-for-agent',
    authorInitial: '✦',
    authorColor: '#4f46e5',
    text: 'Queued for @agent ("' + instruction + '") — run --read-comments to apply in-place, or preview below:',
    isAgentSuggestion: true,
    beforeText: original,
    afterText: simplified,
    createdAt: new Date().toISOString()
  };
}

function createThread(payload) {
  var text = String((payload && payload.text) || '').trim();
  if (!text) throw new Error('Comment cannot be empty.');
  if (text.length > 2000) text = text.slice(0, 2000);

  var viewer = _getViewer_(payload && payload.fallbackAuthor);
  var anchorId = String((payload && payload.anchorId) || 'blk-0').slice(0, 64);
  var anchorLabel = String((payload && payload.anchorLabel) || 'Document').slice(0, 140);
  var quote = String((payload && payload.quote) || '').trim().slice(0, 280);

  var thread = {
    id: 't_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
    anchorId: anchorId,
    anchorLabel: anchorLabel,
    quote: quote,
    authorName: viewer.name,
    authorEmail: viewer.email,
    authorInitial: viewer.initial,
    authorColor: viewer.color,
    text: text,
    createdAt: new Date().toISOString(),
    resolved: false,
    resolvedBy: '',
    replies: []
  };

  if (/^@agent\b/i.test(text)) {
    thread.replies.push(_buildAgentSuggestionReply_(thread, text.replace(/^@agent\b[:\s]*/i, '')));
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var threads = _readThreads_();
    threads.push(thread);
    _saveThreads_(threads);
    return { viewer: viewer, threads: threads, createdId: thread.id };
  } finally {
    lock.releaseLock();
  }
}

function addReply(payload) {
  var threadId = String((payload && payload.threadId) || '');
  var text = String((payload && payload.text) || '').trim();
  if (!threadId || !text) throw new Error('Reply cannot be empty.');
  if (text.length > 2000) text = text.slice(0, 2000);

  var viewer = _getViewer_(payload && payload.fallbackAuthor);
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var threads = _readThreads_();
    for (var i = 0; i < threads.length; i++) {
      if (threads[i].id === threadId) {
        if (!Array.isArray(threads[i].replies)) threads[i].replies = [];
        threads[i].replies.push({
          id: 'r_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
          authorName: viewer.name,
          authorEmail: viewer.email,
          authorInitial: viewer.initial,
          authorColor: viewer.color,
          text: text,
          createdAt: new Date().toISOString()
        });
        if (/^@agent\b/i.test(text)) {
          threads[i].replies.push(_buildAgentSuggestionReply_(threads[i], text.replace(/^@agent\b[:\s]*/i, '')));
        }
        break;
      }
    }
    _saveThreads_(threads);
    return { viewer: viewer, threads: threads };
  } finally {
    lock.releaseLock();
  }
}

function toggleResolveThread(threadId) {
  var viewer = _getViewer_('');
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var threads = _readThreads_();
    for (var i = 0; i < threads.length; i++) {
      if (threads[i].id === threadId) {
        threads[i].resolved = !threads[i].resolved;
        threads[i].resolvedBy = threads[i].resolved ? (viewer.email || viewer.name) : '';
        break;
      }
    }
    _saveThreads_(threads);
    return { viewer: viewer, threads: threads };
  } finally {
    lock.releaseLock();
  }
}

function deleteThread(threadId) {
  var viewer = _getViewer_('');
  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var threads = _readThreads_().filter(function(t) { return t.id !== threadId; });
    _saveThreads_(threads);
    return { viewer: viewer, threads: threads };
  } finally {
    lock.releaseLock();
  }
}

function setApproval(payload) {
  var status = String((payload && payload.status) || 'approved');
  var note = String((payload && payload.note) || '').trim().slice(0, 300);
  var viewer = _getViewer_(payload && payload.fallbackAuthor);
  var key = viewer.email || viewer.name;

  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var list = _readApprovals_().filter(function(a) { return a.key !== key; });
    if (status === 'approved' || status === 'changes_requested') {
      list.push({
        key: key,
        name: viewer.name,
        email: viewer.email,
        initial: viewer.initial,
        color: viewer.color,
        status: status,
        note: note,
        updatedAt: new Date().toISOString()
      });
    }
    _saveJsonProp_(APPROVALS_KEY, list);
    return { viewer: viewer, approvals: list };
  } finally {
    lock.releaseLock();
  }
}

function syncSnapshot(blocks) {
  if (!Array.isArray(blocks) || !blocks.length) return { previousBlocks: null };
  var compact = blocks.slice(0, 80).map(function(b) {
    return { id: String(b.id || ''), text: String(b.text || '').slice(0, 350) };
  });
  var sig = JSON.stringify(compact);
  var lock = LockService.getScriptLock();
  try { lock.waitLock(3000); } catch (e) { return { previousBlocks: null }; }
  try {
    var curr = _readJsonProp_(REV_CURR_KEY, null);
    var prev = _readJsonProp_(REV_PREV_KEY, null);
    if (!curr) {
      _saveJsonProp_(REV_CURR_KEY, { sig: sig, blocks: compact, updatedAt: new Date().toISOString() });
    } else if (curr.sig !== sig) {
      prev = { blocks: curr.blocks, updatedAt: curr.updatedAt };
      _saveJsonProp_(REV_PREV_KEY, prev);
      _saveJsonProp_(REV_CURR_KEY, { sig: sig, blocks: compact, updatedAt: new Date().toISOString() });
    }
    return {
      previousBlocks: prev ? prev.blocks : null,
      prevUpdatedAt: prev ? prev.updatedAt : ''
    };
  } finally {
    lock.releaseLock();
  }
}

function askDoc(payload) {
  var question = String((payload && payload.question) || '').trim().slice(0, 800);
  var docText = String((payload && payload.docText) || '').slice(0, 14000);
  if (!question) throw new Error('Please ask a question.');

  var words = question.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(function(w) { return w.length > 2; });
  var paragraphs = docText.split(/\n+/).map(function(p) { return p.trim(); }).filter(function(p) { return p.length > 35; });
  var scored = paragraphs.map(function(p) {
    var low = p.toLowerCase();
    var score = 0;
    words.forEach(function(w) { if (low.indexOf(w) !== -1) score += 1; });
    return { p: p, score: score };
  }).sort(function(a, b) { return b.score - a.score; });

  var best = scored.length && scored[0].score > 0
    ? scored.slice(0, 2).map(function(x) { return x.p; }).join('\n\n')
    : (paragraphs[0] || '');
  return {
    answer: best,
    mode: 'extractive'
  };
}
