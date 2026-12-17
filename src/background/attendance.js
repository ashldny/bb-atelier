// Background attendance refresh. Each course's Qwickly link passes through Blackboard to
// sign in and lands on the student record page. A plain fetch is tried first; if Chrome
// does not carry the sign-in through it, the link is loaded in a hidden frame instead
// (see qwicklyFrame.js), which follows the redirects like a click does. No tab is opened.
import {
  ATTENDANCE_ACCESS_KEY,
  ATTENDANCE_KEY,
  ATTENDANCE_PREFS_KEY,
  QWICKLY_ORIGINS,
  cleanTerm,
  isCourseId,
  isStale,
  normalizePrefs,
  parseQwicklyPage,
  qwicklyUrl,
} from '../utils/attendance.js';
import { updateStored } from '../utils/storage.js';
import { readInFrames } from './qwicklyFrame.js';

let running = null;

const hasPermission = () => chrome.permissions.contains({ origins: QWICKLY_ORIGINS });

async function isDisabled() {
  const { [ATTENDANCE_PREFS_KEY]: prefs } = await chrome.storage.sync.get(ATTENDANCE_PREFS_KEY);
  return normalizePrefs(prefs).disabled;
}

/** On by default: Qwickly access ships with the extension, so only the user's "off" stops it. */
const hasAccess = async () => (await hasPermission()) && !(await isDisabled());

/** Content scripts cannot query permissions, so "attendance is on" is mirrored into storage. */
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

async function fetchAll({ domain, uuid, courses }) {
  const urls = courses.map((course) => [
    course.id,
    qwicklyUrl({ courseId: course.id, domain, uuid }),
  ]);
  const results = new Map();
  for (const [courseId, url] of urls) results.set(courseId, await viaFetch(url));
  const missing = urls.filter(([courseId]) => !results.get(courseId).record);
  if (missing.length)
    for (const [id, result] of await readInFrames(missing, domain, describe)) {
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

/**
 * "Turn on" from the Activity Stream card. With Qwickly access already granted it just
 * switches attendance back on; otherwise the popup is shown so the user can grant it
 * (only the popup may ask).
 */
export async function openAttendanceSetup() {
  if (await hasPermission()) {
    await updateStored('sync', ATTENDANCE_PREFS_KEY, (current) => ({
      ...normalizePrefs(current),
      disabled: false,
      dismissed: false,
    }));
    await syncAttendanceAccess();
    return;
  }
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
