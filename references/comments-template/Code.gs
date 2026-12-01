var ARTIFACT_TITLE = 'Google Artifact';
var FAVICON_URL = 'https://raw.githubusercontent.com/spn259/google-artifact-skill/main/assets/favicon.png';
var THREADS_KEY = 'ARTIFACT_THREADS_V1';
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
    .map(function(part) {
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(' ');
}

function _getViewer_(fallbackName) {
  var email = '';
  try {
    email = Session.getActiveUser().getEmail() || '';
  } catch (err) {
    email = '';
  }
  var name = email ? _formatNameFromEmail_(email) : String(fallbackName || '').trim();
  if (!name) name = 'Guest';
  var initial = name.charAt(0).toUpperCase() || 'G';
  return {
    email: email,
    name: name.slice(0, 80),
    initial: initial,
    color: _colorFor_(email || name),
    isGoogleAccount: Boolean(email)
  };
}

function _readThreads_() {
  var raw = PropertiesService.getScriptProperties().getProperty(THREADS_KEY);
  if (!raw) return [];
  try {
    var parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    return [];
  }
}

function _saveThreads_(threads) {
  PropertiesService.getScriptProperties().setProperty(THREADS_KEY, JSON.stringify(threads));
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
    viewers: _touchPresence_(viewer, sessionId, false)
  };
}

function createThread(payload) {
  var text = String((payload && payload.text) || '').trim();
  if (!text) throw new Error('Comment cannot be empty.');
  if (text.length > 2000) text = text.slice(0, 2000);

  var viewer = _getViewer_(payload && payload.fallbackAuthor);
  var anchorId = String((payload && payload.anchorId) || 'blk-0').slice(0, 64);
  var anchorLabel = String((payload && payload.anchorLabel) || 'Document').slice(0, 120);
  var quote = String((payload && payload.quote) || '').trim().slice(0, 240);

  var lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    var threads = _readThreads_();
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
