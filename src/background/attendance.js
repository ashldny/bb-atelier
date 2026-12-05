// Background attendance refresh. Each course's Qwickly link passes through Blackboard to
// sign in and lands on the student record page. A plain fetch is tried first; if Chrome
// does not carry the sign-in through it, the page is opened in a background tab instead,
// which follows the redirects exactly like a click does, read, and closed.
import {
  ATTENDANCE_ACCESS_KEY,
  ATTENDANCE_KEY,
  QWICKLY_ORIGINS,
  cleanTerm,
  isCourseId,
  isStale,
  parseQwicklyPage,
  qwicklyUrl,
} from '../utils/attendance.js';

const TAB_TIMEOUT = 25000;
let running = null;

const hasAccess = () => chrome.permissions.contains({ origins: QWICKLY_ORIGINS });

/** Content scripts cannot query permissions, so the grant is mirrored into storage. */
export async function syncAttendanceAccess() {
  const granted = await hasAccess();
  await chrome.storage.local.set({ [ATTENDANCE_ACCESS_KEY]: granted });
  if (!granted) await chrome.storage.local.remove(ATTENDANCE_KEY);
  return granted;
}

/**
 * Where a read ended up, for the row's tooltip when it fails: status, host and path of
 * the last page, and its title. Never the query string (it carries sign-in codes and ids).
 */
function describe(url, html, status) {
  let place = '';
  try {
    const parsed = new URL(url);
    place = parsed.hostname + parsed.pathname;
  } catch {
    place = 'unknown page';
  }
  const title = String(html || '')
    .match(/<title[^>]*>([^<]*)/i)?.[1]
    ?.trim()
    .slice(0, 60);
  return `${status ? `${status} ` : ''}${place}${title ? ` "${title}"` : ''}`;
}

async function viaFetch(url) {
  try {
    const response = await fetch(url, { credentials: 'include', redirect: 'follow' });
    const html = await response.text();
    const record = response.ok ? parseQwicklyPage(html) : null;
    return { record, reason: `fetch: ${describe(response.url, html, response.status)}` };
  } catch (error) {
    return { record: null, reason: `fetch: ${error.message}` };
  }
}

function waitForRecord(tabId) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const error = new Error('Qwickly took too long');
      error.timedOut = true;
      finish(error);
    }, TAB_TIMEOUT);
    function finish(error) {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listener);
      chrome.tabs.onRemoved.removeListener(closed);
      if (error) reject(error);
      else resolve();
    }
    function listener(id, info, tab) {
      if (id !== tabId || info.status !== 'complete') return;
      const url = tab.url || '';
      // Pages in between (Blackboard sign-in hand-off) also "complete"; wait for the record.
      if (/^https:\/\/[^/]*qwickly\.tools\/attendance\/takerecord\/\?code=/.test(url)) finish();
    }
    function closed(id) {
      if (id === tabId) finish(new Error('The attendance tab was closed'));
    }
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.onRemoved.addListener(closed);
  });
}

async function viaTab(urls) {
  const results = new Map();
  const tab = await chrome.tabs.create({ url: 'about:blank', active: false });
  let stuck = null;
  try {
    for (const [courseId, url] of urls) {
      // When one record never loaded (sign-in did not carry through), the rest will not
      // either: do not keep a tab open for another 25 seconds per course.
      if (stuck) {
        results.set(courseId, { record: null, reason: `tab: ${stuck}` });
        continue;
      }
      try {
        // Listen before navigating so a fast redirect chain cannot finish unseen.
        const loaded = waitForRecord(tab.id);
        await chrome.tabs.update(tab.id, { url });
        await loaded;
        const [injection] = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => [location.href, document.documentElement.outerHTML],
        });
        const [pageUrl, html] = injection?.result || [];
        results.set(courseId, {
          record: parseQwicklyPage(html || ''),
          reason: `tab: ${describe(pageUrl, html)}`,
        });
      } catch (error) {
        results.set(courseId, { record: null, reason: `tab: ${error.message}` });
        if (error.timedOut) stuck = error.message;
      }
    }
  } finally {
    await chrome.tabs.remove(tab.id).catch(() => {});
  }
  return results;
}

async function fetchAll({ domain, uuid, courses }) {
  const urls = courses.map((course) => [
    course.id,
    qwicklyUrl({ courseId: course.id, domain, uuid }),
  ]);
  const results = new Map();
  for (const [courseId, url] of urls) results.set(courseId, await viaFetch(url));
  const missing = urls.filter(([courseId]) => !results.get(courseId).record);
  if (missing.length)
    for (const [id, result] of await viaTab(missing)) {
      const reason = `${results.get(id).reason}; ${result.reason}`;
      results.set(id, { record: result.record, reason });
    }
  return courses.map((course) => {
    const { record, reason } = results.get(course.id);
    const base = { id: course.id, name: course.name };
    if (!record) {
      console.warn('[BbAtelier] Attendance: could not read', course.name, '-', reason);
      return { ...base, unavailable: true, reason: reason.slice(0, 300) };
    }
    if (record.notConfigured) return { ...base, notConfigured: true };
    return { ...base, absences: record.absences, limit: record.limit };
  });
}

function validRequest(message, cached) {
  const domain = typeof message.domain === 'string' ? message.domain : cached?.domain;
  const uuid = typeof message.uuid === 'string' ? message.uuid : cached?.uuid;
  const source = Array.isArray(message.courses) ? message.courses : cached?.courses;
  const courses = (source || [])
    .filter((course) => isCourseId(course?.id))
    .slice(0, 20)
    .map((course) => ({ id: course.id, name: String(course.name || course.id).slice(0, 160) }));
  if (!/^[a-z0-9.-]+$/i.test(domain || '') || !/^[a-f0-9]{32}$/i.test(uuid || '')) return null;
  const term = cleanTerm(typeof message.term === 'string' ? message.term : cached?.term);
  return { domain, uuid, term, courses };
}

/**
 * Refresh the stored attendance. Without `force`, fresh data for the same courses is kept.
 * @returns {Promise<object>} the stored attendance data
 */
export async function refreshAttendance(message = {}) {
  if (running) return running;
  running = (async () => {
    const { [ATTENDANCE_KEY]: cached } = await chrome.storage.local.get(ATTENDANCE_KEY);
    if (!(await hasAccess())) return { ...cached, needsAccess: true };
    const request = validRequest(message, cached);
    if (!request) return { ...cached, error: 'Open Blackboard to load your courses.' };
    const sameCourses =
      cached?.courses?.map((course) => course.id).join() ===
      request.courses.map((course) => course.id).join();
    if (!message.force && sameCourses && !isStale(cached)) return cached;
    const { refreshing: _r, refreshStartedAt: _s, error: _e, ...previous } = cached || {};
    await chrome.storage.local.set({
      [ATTENDANCE_KEY]: { ...previous, refreshing: true, refreshStartedAt: Date.now() },
    });
    let data;
    try {
      const courses = await fetchAll(request);
      data = { ...request, courses, updatedAt: Date.now() };
    } catch (failure) {
      data = { ...previous, error: failure.message };
    }
    // Turned off while reading: keep nothing.
    if (!(await hasAccess())) {
      await chrome.storage.local.remove(ATTENDANCE_KEY);
      return { needsAccess: true };
    }
    await chrome.storage.local.set({ [ATTENDANCE_KEY]: data });
    return data;
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Show the popup so the user can grant Qwickly access (only the popup may ask). */
export async function openAttendanceSetup() {
  await chrome.storage.local.set({ activeTab: 'attendance' });
  try {
    await chrome.action.openPopup();
  } catch {
    await chrome.windows.create({
      url: chrome.runtime.getURL('popup.html'),
      type: 'popup',
      width: 440,
      height: 640,
    });
  }
}
