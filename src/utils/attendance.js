// Pure attendance helpers shared by the content script, background worker and popup.
// Attendance comes from Qwickly: each course's student record page shows
// "Absences: 9.00" and, when the instructor set one, "Course Absence Limit: 9,10,11".
// The last number of that list is the most absences allowed before FB (fail barred).
// The user may set their own limit for any course; it wins over Qwickly's.

export const QWICKLY_ORIGINS = ['https://*.qwickly.tools/*'];
export const ATTENDANCE_KEY = 'attendance'; // chrome.storage.local: fetched data
export const ATTENDANCE_ACCESS_KEY = 'attendanceAccess'; // local: Qwickly access granted
export const ATTENDANCE_PREFS_KEY = 'attendancePrefs'; // chrome.storage.sync: user choices
export const ATTENDANCE_MAX_AGE = 3 * 60 * 60 * 1000;
// A refresh still marked running after this long was cut short (its worker was stopped).
const REFRESH_TIMEOUT = 5 * 60 * 1000;
export const WARN_LEFT = 2;
const MAX_LIMIT = 200;

// disabled: turned off in the popup (attendance is on by default).
export const DEFAULT_ATTENDANCE_PREFS = { collapsed: false, disabled: false, limits: {} };

export function normalizePrefs(value) {
  const prefs = {
    ...DEFAULT_ATTENDANCE_PREFS,
    ...(value && typeof value === 'object' ? value : {}),
  };
  const limits = {};
  for (const [id, limit] of Object.entries(prefs.limits || {})) {
    const valid = parseLimit(limit);
    if (isCourseId(id) && valid != null) limits[id] = valid;
  }
  return {
    collapsed: prefs.collapsed === true,
    dismissed: prefs.dismissed === true,
    disabled: prefs.disabled === true,
    limits,
  };
}

export function isCourseId(value) {
  return typeof value === 'string' && /^_\d+_\d+$/.test(value);
}

/** A whole number of absences between 1 and MAX_LIMIT, or null. */
export function parseLimit(value) {
  const number = typeof value === 'number' ? value : Number(String(value ?? '').trim());
  return Number.isInteger(number) && number >= 1 && number <= MAX_LIMIT ? number : null;
}

export function qwicklyUrl({ courseId, domain, uuid }) {
  const url = new URL('https://www.qwickly.tools/attendance/takerecord/');
  url.searchParams.set('request_lms', 'BlackboardLearn');
  url.searchParams.set('id', courseId);
  url.searchParams.set('domain', domain);
  url.searchParams.set('initial_request', 'initial');
  url.searchParams.set('initial_user_id', uuid);
  return url.href;
}

function pageText(html) {
  return String(html)
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ');
}

/**
 * Read a Qwickly student record page (HTML string, so it also works in the worker).
 * @returns {{ absences: number, limit: number|null } | { notConfigured: true } | null}
 *   absences 0 when the record has no counter (Qwickly hides it at zero); notConfigured
 *   when the instructor has not set attendance up; null when it is not a Qwickly
 *   attendance page at all (e.g. sign-in did not carry through)
 */
export function parseQwicklyPage(html) {
  const text = pageText(html);
  if (/Attendance Not Configured/i.test(text)) return { notConfigured: true };
  const absences = text.match(/Absences:\s*(\d+(?:\.\d+)?)/i);
  // Qwickly leaves the counter out while there are none: a record page without one is 0.
  const isRecord = absences || /studentRecordTable|Attendance Record|Absence Limit:/i.test(html);
  if (!isRecord) return null;
  const list = text.match(/Absence Limit:\s*([\d.,\s]+)/i)?.[1] || '';
  const numbers = list
    .split(',')
    .map((part) => parseLimit(Math.round(Number(part.trim()))))
    .filter((number) => number != null);
  return {
    absences: absences ? Number(absences[1]) : 0,
    limit: numbers.length ? numbers.at(-1) : null,
  };
}

const SEASONS = ['Winter', 'Spring', 'Summer', 'Fall'];
// Roughly when each term's classes begin ([month from 0, day]). Blackboard's terms carry no
// dates, so the calendar tells the running term from next term's early enrolment.
const TERM_STARTS = [
  [0, 1],
  [0, 20],
  [5, 1],
  [7, 15],
];

function termKey(name) {
  // Not \b: course names write "(Fall_2026_PHIL110…)", and "_" counts as a word character.
  const match = String(name || '').match(
    /(?<![a-z])(winter|spring|summer|fall)[\s_-]+(\d{4})(?!\d)/i
  );
  if (!match) return null;
  const season = SEASONS.findIndex((s) => s.toLowerCase() === match[1].toLowerCase());
  return Number(match[2]) * 10 + season;
}

const termLabel = (key) => `${SEASONS[key % 10]} ${Math.floor(key / 10)}`;

/** The key of the latest term whose classes have begun by `now`. */
function startedTermKey(now) {
  const date = new Date(now);
  const year = date.getFullYear();
  for (let season = SEASONS.length - 1; season >= 0; season--) {
    const [month, day] = TERM_STARTS[season];
    if (date >= new Date(year, month, day)) return year * 10 + season;
  }
  return (year - 1) * 10 + SEASONS.length - 1;
}

/**
 * This semester from Blackboard memberships: the latest "Season YYYY" term that has begun
 * (so next term's courses, enrolled early, wait their turn), else the latest of all.
 * Skips organisations, surveys and courses that are closed or unavailable.
 * @returns {{ term: string, courses: { id: string, name: string }[] }} term '' when none
 */
export function currentTerm(memberships, now = Date.now()) {
  const candidates = (memberships || [])
    .map((membership) => membership?.course)
    .filter(
      (course) =>
        course &&
        isCourseId(course.id) &&
        !course.isOrganization &&
        !course.isClosed &&
        course.isAvailable !== false &&
        !/^\s*survey\b/i.test(course.term?.name || course.name || '')
    )
    .map((course) => ({
      id: course.id,
      name: String(course.name || course.id).slice(0, 160),
      key: termKey(course.term?.name) ?? termKey(course.name),
    }))
    .filter((course) => course.key != null);
  if (!candidates.length) return { term: '', courses: [] };
  const started = startedTermKey(now);
  const keys = candidates.map((course) => course.key);
  const begun = keys.filter((key) => key <= started);
  const latest = Math.max(...(begun.length ? begun : keys));
  return {
    term: termLabel(latest),
    courses: candidates
      .filter((course) => course.key === latest)
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export function pickCurrentCourses(memberships, now) {
  return currentTerm(memberships, now).courses;
}

/** A semester label in its stored form ("Fall 2026"), or '' for anything else. */
export function cleanTerm(value) {
  const key = termKey(value);
  return key == null ? '' : termLabel(key);
}

/** The semester for headings: stored with the data, else read from a course name. */
export function attendanceTerm(data) {
  if (data?.term) return cleanTerm(data.term);
  const key = (data?.courses || []).map((course) => termKey(course.name)).find((k) => k != null);
  return key == null ? '' : termLabel(key);
}

/** Whether a refresh is under way; one left marked by a stopped worker does not count. */
export function isRefreshing(data, now = Date.now()) {
  return Boolean(data?.refreshing) && now - (data.refreshStartedAt || 0) < REFRESH_TIMEOUT;
}

/** The catalogue code inside a Blackboard course name: "(Fall_2026_PHIL110_11693_L52) …" → "PHIL110". */
export function courseCode(name) {
  const bracket = String(name || '').match(/^\s*\(([^)]*)\)/)?.[1] || '';
  return bracket.split('_').find((part) => /^[A-Z]{2,6}\d{3,4}[A-Z]?$/.test(part)) || '';
}

/** The limit that applies: the user's own wins over Qwickly's official one. */
export function effectiveLimit(course, prefs) {
  const custom = prefs?.limits?.[course?.id];
  if (custom != null) return { limit: custom, custom: true };
  return { limit: course?.limit ?? null, custom: false };
}

/**
 * @returns {{ left: number|null, level: 'none'|'ok'|'warn'|'limit'|'over' }}
 * "left" rounds down, so half absences never show more room than there is.
 */
export function attendanceStatus(absences, limit) {
  if (limit == null || !Number.isFinite(absences)) return { left: null, level: 'none' };
  if (absences > limit) return { left: 0, level: 'over' };
  const left = Math.floor(limit - absences);
  return { left, level: left <= 0 ? 'limit' : left <= WARN_LEFT ? 'warn' : 'ok' };
}

export function formatAbsences(value) {
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
}

/** Text for a course without a record, or '' when it has one. */
export function missingLabel(course) {
  if (course.notConfigured) return 'Attendance not set up';
  if (course.unavailable) return 'Could not read Qwickly';
  return '';
}

export function statusLabel({ left, level }) {
  if (level === 'over') return 'Over limit';
  if (level === 'limit') return 'None left';
  if (level === 'none') return '';
  return `${left} left`;
}

export function timeAgo(timestamp, now = Date.now()) {
  if (!timestamp) return 'never';
  const minutes = Math.max(0, Math.round((now - timestamp) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export function isStale(data, now = Date.now()) {
  return !data?.updatedAt || now - data.updatedAt > ATTENDANCE_MAX_AGE;
}

const PILL_TONES = { ok: 'ok', warn: 'warn', limit: 'bad', over: 'over' };

/**
 * Everything a course row shows, so the Activity Stream card and the popup stay identical.
 * @returns {{ code: string, level: string, absences: string|null, limitText: string|null,
 *   limit: number|null, official: number|null, custom: boolean, fill: number|null,
 *   pill: { text: string, tone: string, title?: string } | null }}
 *   absences null: no record; limitText '–' and pill null: no limit yet (offer to set one)
 */
export function describeCourse(course, prefs) {
  const code = courseCode(course.name);
  const missing = missingLabel(course);
  if (missing) {
    const text = course.notConfigured ? 'Not set up' : 'Unavailable';
    return {
      code,
      level: 'none',
      absences: null,
      limitText: null,
      limit: null,
      official: null,
      custom: false,
      fill: null,
      pill: { text, tone: 'muted', title: course.reason || missing },
    };
  }
  const { limit, custom } = effectiveLimit(course, prefs);
  const official = course.limit ?? null;
  const absences = formatAbsences(course.absences);
  if (limit == null)
    return {
      code,
      level: 'none',
      absences,
      limitText: '–',
      limit,
      official,
      custom,
      fill: null,
      pill: null,
    };
  const status = attendanceStatus(course.absences, limit);
  return {
    code,
    level: status.level,
    absences,
    limitText: String(limit),
    limit,
    official,
    custom,
    fill: Math.min(100, (course.absences / limit) * 100),
    pill: {
      text: statusLabel(status),
      tone: PILL_TONES[status.level],
      title: status.level === 'over' ? 'Over the absence limit: FB' : undefined,
    },
  };
}
