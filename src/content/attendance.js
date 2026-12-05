// Attendance on the Activity Stream: loads this semester's courses from Blackboard,
// asks the background worker to read each one's Qwickly record, and shows the card above
// the stream. Runs in the top frame only; Qwickly access is granted from the popup.
import {
  ATTENDANCE_ACCESS_KEY,
  ATTENDANCE_KEY,
  ATTENDANCE_PREFS_KEY,
  currentTerm,
  isRefreshing,
  isStale,
  normalizePrefs,
  parseLimit,
} from '../utils/attendance.js';
import { updateStored } from '../utils/storage.js';
import { beforeNextPaint } from '../utils/frame.js';
import { CARD_CSS, CARD_ID, renderCard } from './attendanceCard.js';

const ANCHOR = '#activity-stream';
// The card's left edge lines up with the activity items' icons; before any activity has
// loaded, with the group heading. (Tried in order: a selector list would match by DOM order.)
const ITEM_EDGES = ['.stream-panel-activity-icon svg', '.activity-group-title'];
const STYLE_ID = 'bb-attendance-style';
// Where the card last lined up, per window width: a reload starts it there instead of
// at a fallback that jumps once the stream's items load.
const INDENT_KEY = 'attendanceIndent';
// How long a card with no remembered position waits, hidden, for the items to measure.
const ALIGN_WAIT = 1500;
// Blackboard is a single-page app that can stay open all day: re-check stale data at most
// this often, so a failing Qwickly is not retried every minute.
const RETRY_AFTER = 15 * 60 * 1000;
const MAX_PAGES = 5;

// Ultra sets <base> to its CDN, so relative API paths would leave Blackboard: use origin.
async function api(path) {
  const response = await fetch(location.origin + path, {
    credentials: 'include',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`Blackboard returned ${response.status}`);
  return response.json();
}

/** This semester's courses and the user's uuid, as Qwickly's links need them. */
export async function loadCourses() {
  const me = await api('/learn/api/v1/users/me');
  // Every page of memberships, so a long enrolment history never hides this semester.
  const results = [];
  let page = `/learn/api/v1/users/${encodeURIComponent(me.id)}/memberships?expand=course.term&limit=200`;
  for (let count = 0; page && count < MAX_PAGES; count++) {
    const memberships = await api(page);
    results.push(...(memberships.results || []));
    const next = memberships.paging?.nextPage || '';
    page = next.startsWith('/learn/api/v1/') ? next : '';
  }
  const { term, courses } = currentTerm(results);
  return {
    domain: location.hostname,
    uuid: String(me.uuid || '').replace(/-/g, ''),
    term,
    courses,
  };
}

export async function requestRefresh(force) {
  const request = await loadCourses();
  return chrome.runtime.sendMessage({ action: 'refreshAttendance', force, ...request });
}

export function createAttendanceCard(styles) {
  const state = { access: false, data: null, prefs: normalizePrefs(), editing: null };
  let card = null;
  let scheduled = null;
  let lastRequest = 0;
  let ticker = 0;
  let checked = false; // the course list was re-read since this page loaded
  let saved = null; // { width, indent } from the last visit
  let settled = false; // the card's position is final enough to show
  let waiting = 0;
  let saving = 0;

  const savePrefs = (transform) =>
    updateStored('sync', ATTENDANCE_PREFS_KEY, (current) =>
      transform(normalizePrefs(current))
    ).catch((error) => console.warn('[BbAtelier] Attendance:', error.message));

  function refresh(force) {
    lastRequest = Date.now();
    requestRefresh(force).catch((error) => {
      console.warn('[BbAtelier] Attendance:', error.message);
    });
  }

  const actions = {
    refresh: () => !isRefreshing(state.data) && refresh(true),
    setup: () => chrome.runtime.sendMessage({ action: 'openAttendanceSetup' }).catch(() => {}),
    dismiss: () => savePrefs((prefs) => ({ ...prefs, dismissed: true })),
    toggleCollapsed: () => savePrefs((prefs) => ({ ...prefs, collapsed: !prefs.collapsed })),
    editLimit(courseId) {
      state.editing = courseId;
      draw();
    },
    setLimit(courseId, value) {
      const limit = parseLimit(value);
      state.editing = null;
      savePrefs((prefs) => {
        const limits = { ...prefs.limits };
        if (limit == null) delete limits[courseId];
        else limits[courseId] = limit;
        return { ...prefs, limits };
      });
      draw();
    },
  };

  const visible = () => state.access || (!state.prefs.dismissed && state.loaded);

  function draw() {
    if (card) renderCard(card, state, actions);
  }

  // After the extension reloads or updates, this copy of the script keeps running in an
  // open tab while a fresh copy is injected. The stale copy hands the page over.
  function retire() {
    observer.disconnect();
    removeEventListener('resize', schedule);
    clearInterval(ticker);
    clearTimeout(waiting);
    clearTimeout(saving);
    card?.remove();
    card = null;
  }

  function place() {
    scheduled = null;
    if (!chrome.runtime?.id) return retire();
    // A card left by an earlier copy of the script: only one is ever shown.
    for (const other of document.querySelectorAll(`#${CARD_ID}`))
      if (other !== card) other.remove();
    const anchor = document.querySelector(ANCHOR);
    if (!anchor || !visible()) {
      if (card?.isConnected) card.remove();
      styles.remove(STYLE_ID);
      return;
    }
    styles.set(STYLE_ID, CARD_CSS);
    if (!card) {
      card = document.createElement('section');
      card.id = CARD_ID;
      card.setAttribute('aria-label', 'Attendance');
      draw();
    }
    if (anchor.previousElementSibling !== card) anchor.before(card);
    align(anchor);
    refreshIfStale();
  }

  // Only while the card is shown, and not more often than RETRY_AFTER. Once per page load
  // the course list is re-read even when the data is fresh (two Blackboard calls): that is
  // what moves the card to a new semester straight away. Qwickly is only asked again when
  // the courses changed or the data is old (the background compares).
  function refreshIfStale() {
    if (!state.access || isRefreshing(state.data) || Date.now() - lastRequest < RETRY_AFTER) return;
    if (!checked || isStale(state.data) || !state.data?.courses) {
      checked = true;
      refresh(false);
    }
  }

  // Line the card up with the activity items. Their indent is responsive, so it is
  // measured: against the item icons once they exist, else the remembered spot, else the
  // group heading after ALIGN_WAIT. The card stays hidden (keeping its space) until then.
  function align(anchor) {
    if (!card.parentElement) return;
    const icon = anchor.querySelector(ITEM_EDGES[0]);
    const edge = icon || anchor.querySelector(ITEM_EDGES[1]);
    const measured = edge
      ? Math.max(
          0,
          Math.round(
            edge.getBoundingClientRect().left - card.parentElement.getBoundingClientRect().left
          )
        )
      : null;
    let indent = measured;
    if (icon) {
      settled = true;
      remember(measured);
    } else if (saved?.width === innerWidth) {
      indent = saved.indent;
      settled = true;
    } else if (!settled && !waiting) {
      waiting = setTimeout(() => {
        settled = true;
        schedule();
      }, ALIGN_WAIT);
    }
    if (indent != null) {
      const value = `${indent}px`;
      if (card.style.getPropertyValue('--bb-att-indent') !== value)
        card.style.setProperty('--bb-att-indent', value);
    }
    if (settled && !card.hasAttribute('data-ready')) card.setAttribute('data-ready', '');
  }

  function remember(indent) {
    if (saved?.width === innerWidth && saved.indent === indent) return;
    saved = { width: innerWidth, indent };
    clearTimeout(saving);
    // Settles first: a window being resized would otherwise write on every frame.
    saving = setTimeout(() => {
      if (chrome.runtime?.id) chrome.storage.local.set({ [INDENT_KEY]: saved }).catch(() => {});
    }, 500);
  }

  function schedule() {
    scheduled ||= beforeNextPaint(place);
  }

  const observer = new MutationObserver(schedule);

  function update(changes) {
    if (ATTENDANCE_ACCESS_KEY in changes)
      state.access = changes[ATTENDANCE_ACCESS_KEY].newValue === true;
    if (ATTENDANCE_KEY in changes) state.data = changes[ATTENDANCE_KEY].newValue || null;
    if (ATTENDANCE_PREFS_KEY in changes)
      state.prefs = normalizePrefs(changes[ATTENDANCE_PREFS_KEY].newValue);
    // Rebuilding mid-edit would throw away what the user is typing; setLimit redraws.
    if (!state.editing) draw();
    schedule();
  }

  async function start() {
    if (window !== window.top) return;
    const [local, sync] = await Promise.all([
      chrome.storage.local.get([ATTENDANCE_ACCESS_KEY, ATTENDANCE_KEY, INDENT_KEY]),
      chrome.storage.sync.get(ATTENDANCE_PREFS_KEY),
    ]);
    state.access = local[ATTENDANCE_ACCESS_KEY] === true;
    state.data = local[ATTENDANCE_KEY] || null;
    const indent = local[INDENT_KEY];
    if (Number.isFinite(indent?.width) && Number.isFinite(indent?.indent)) saved = indent;
    state.prefs = normalizePrefs(sync[ATTENDANCE_PREFS_KEY]);
    state.loaded = true;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && (ATTENDANCE_ACCESS_KEY in changes || ATTENDANCE_KEY in changes))
        update(changes);
      if (area === 'sync' && ATTENDANCE_PREFS_KEY in changes) update(changes);
    });
    addEventListener('resize', schedule);
    const watch = () => {
      observer.observe(document.body, { childList: true, subtree: true });
      schedule();
    };
    // Keep "Updated 2h ago" honest while the stream stays open.
    ticker = setInterval(() => {
      if (!chrome.runtime?.id) return retire();
      if (!card?.isConnected) return;
      if (!state.editing) draw();
      refreshIfStale();
    }, 60000);
    if (document.body) watch();
    else document.addEventListener('DOMContentLoaded', watch, { once: true });
  }

  return { start };
}
