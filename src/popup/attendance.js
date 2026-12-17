// Popup Attendance tab: turns attendance on or off (on by default), lists this semester's
// courses with their absences, and lets the user set their own limit for any course.
import {
  ATTENDANCE_ACCESS_KEY,
  ATTENDANCE_KEY,
  ATTENDANCE_PREFS_KEY,
  QWICKLY_ORIGINS,
  attendanceTerm,
  describeCourse,
  isRefreshing,
  normalizePrefs,
  parseLimit,
  timeAgo,
} from '../utils/attendance.js';
import { shortCourseNames } from '../utils/covers.js';
import { updateStored } from '../utils/storage.js';
import { showToast } from '../utils/ui.js';
import { sendToTab } from '../messaging/themeMessaging.js';

const $ = (id) => document.getElementById(id);
let state = { access: false, data: null, prefs: normalizePrefs() };

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function savePrefs(transform) {
  return updateStored('sync', ATTENDANCE_PREFS_KEY, (current) =>
    transform(normalizePrefs(current))
  );
}

function limitInput(course, value) {
  const input = el('input', 'att-limit');
  Object.assign(input, { type: 'number', min: 1, max: 200, step: 1, value: value ?? '' });
  input.id = `att-limit-${course.id}`;
  // Blank: Qwickly's limit (shown as the placeholder) applies.
  input.placeholder = course.limit != null ? String(course.limit) : '–';
  if (course.limit != null) input.title = `Qwickly's limit: ${course.limit}. Clear to use it.`;
  input.setAttribute('aria-label', `Most absences allowed in ${course.label}`);
  input.addEventListener('change', () => {
    const limit = parseLimit(input.value);
    if (input.value && limit == null) {
      showToast('Enter a whole number from 1 to 200', 'error');
      return;
    }
    savePrefs((prefs) => {
      const limits = { ...prefs.limits };
      if (limit == null) delete limits[course.id];
      else limits[course.id] = limit;
      return { ...prefs, limits };
    })
      .then(() =>
        showToast(
          limit != null
            ? 'Limit saved'
            : course.limit != null
              ? `Using Qwickly's limit (${course.limit})`
              : 'Limit cleared'
        )
      )
      .catch(() => showToast('Could not save the limit', 'error'));
  });
  return input;
}

function courseLabel(course, code) {
  const info = el('div', 'att-course');
  if (code) info.append(el('span', 'att-code', code));
  const name = el('span', 'att-name', course.label);
  name.title = course.name;
  info.append(name);
  return info;
}

// Absences, slash and limit sit in fixed-width slots so counts line up on the slash.
function countCell(view) {
  const cell = el('span', 'att-count');
  const num = el('span', 'att-num', view.absences ?? '–');
  const slash = el('span', 'att-of', '/');
  const max = el('span', 'att-max', view.limitText ?? '');
  if (view.absences == null) {
    num.classList.add('is-empty');
    slash.classList.add('is-ghost');
  }
  cell.append(num, slash, max);
  return cell;
}

function courseRow(course) {
  const view = describeCourse(course, state.prefs);
  const row = el('li', 'att-row');
  row.dataset.level = view.level;
  let status;
  if (view.pill) {
    status = el('span', 'att-pill', view.pill.text);
    status.dataset.tone = view.pill.tone;
    if (view.pill.title) status.title = view.pill.title;
  } else {
    // No limit yet: jump to this course's field under "Your limits".
    status = el('button', 'att-pill', 'Set limit');
    status.type = 'button';
    status.dataset.tone = 'action';
    status.addEventListener('click', () => $(`att-limit-${course.id}`)?.focus());
  }
  const track = el('div', 'att-bar');
  track.setAttribute('aria-hidden', 'true');
  if (view.fill != null) {
    const fill = el('span');
    fill.style.width = `${view.fill}%`;
    track.append(fill);
  }
  row.append(courseLabel(course, view.code), countCell(view), status, track);
  return row;
}

function named(courses) {
  const labels = shortCourseNames(courses);
  return courses.map((course, i) => ({ ...course, label: labels[i] }));
}

function renderList() {
  const { data } = state;
  const refreshing = isRefreshing(data);
  $('attendanceRefreshBtn').disabled = refreshing;
  $('attendanceRefreshBtn').classList.toggle('spinning', refreshing);
  // Just the time: "Updated" would push the semester out of the heading at popup width.
  $('attendanceUpdated').textContent = data?.updatedAt ? timeAgo(data.updatedAt) : '';
  $('attendanceUpdated').title = data?.updatedAt
    ? `Updated ${new Date(data.updatedAt).toLocaleString()}`
    : '';
  const term = attendanceTerm(data);
  $('attendanceTerm').textContent = term ? `· ${term}` : '';
  const courses = named(data?.courses || []);
  const list = $('attendanceList');
  list.replaceChildren(...courses.map(courseRow));
  if (!courses.length)
    list.append(
      el(
        'li',
        'att-empty',
        refreshing
          ? 'Loading your attendance from Qwickly…'
          : data?.error || 'Open Blackboard, then refresh, to load this semester’s courses.'
      )
    );
  else if (data.error && !refreshing)
    list.append(el('li', 'att-empty is-error', `Could not refresh: ${data.error}`));
}

let limitsShown = null;

/** One field per course with a record, whatever Qwickly says. Rebuilt only when that set
 * changes, so a background refresh does not take the field the user is typing in. */
function renderLimits() {
  const courses = named(state.data?.courses || []).filter((course) => course.absences != null);
  const key = courses.map((course) => `${course.id}:${course.label}:${course.limit}`).join();
  if (key === limitsShown) return;
  limitsShown = key;
  $('attendanceLimitsSection').hidden = !courses.length;
  $('attendanceLimits').replaceChildren(
    ...courses.map((course) => {
      const row = el('div', 'att-limit-row');
      const view = describeCourse(course, state.prefs);
      row.append(courseLabel(course, view.code), limitInput(course, state.prefs.limits[course.id]));
      return row;
    })
  );
}

function render() {
  $('attendanceToggle').checked = state.access;
  $('attendanceOff').hidden = state.access;
  $('attendanceOn').hidden = !state.access;
  if (!state.access) {
    limitsShown = null;
    return;
  }
  renderList();
  renderLimits();
}

async function refresh() {
  const response = await sendToTab({ action: 'refreshAttendance' }, { quiet: true });
  if (response?.success) return;
  // No Blackboard tab: re-read the courses already known.
  const result = await chrome.runtime.sendMessage({ action: 'refreshAttendance', force: true });
  if (!result?.data?.courses?.length) showToast('Open Blackboard to load your courses', 'info');
}

async function turnOn() {
  // Granted with the extension; asking again only prompts if it was somehow taken away.
  const granted = await chrome.permissions.request({ origins: QWICKLY_ORIGINS }).catch(() => false);
  if (!granted) {
    $('attendanceToggle').checked = false;
    showToast('Qwickly access was declined', 'error');
    return;
  }
  await savePrefs((prefs) => ({ ...prefs, disabled: false, dismissed: false }));
  await chrome.storage.local.set({ [ATTENDANCE_ACCESS_KEY]: true });
  refresh().catch(() => {});
}

async function turnOff() {
  // Qwickly access is part of the extension now, so "off" is a setting, not a revoked grant.
  await savePrefs((prefs) => ({ ...prefs, disabled: true }));
  await chrome.storage.local.set({ [ATTENDANCE_ACCESS_KEY]: false });
  await chrome.storage.local.remove(ATTENDANCE_KEY);
  // Turned off on purpose: do not bring the Activity Stream invitation back.
  await savePrefs((prefs) => ({ ...prefs, dismissed: true }));
  showToast('Attendance turned off');
}

export async function initAttendance() {
  const [local, sync, granted] = await Promise.all([
    chrome.storage.local.get(ATTENDANCE_KEY),
    chrome.storage.sync.get(ATTENDANCE_PREFS_KEY),
    chrome.permissions.contains({ origins: QWICKLY_ORIGINS }),
  ]);
  const prefs = normalizePrefs(sync[ATTENDANCE_PREFS_KEY]);
  state = {
    access: granted && !prefs.disabled,
    data: local[ATTENDANCE_KEY] || null,
    prefs,
  };
  render();
  // Chrome only asks for Qwickly access in answer to a click, which this change is.
  $('attendanceToggle').addEventListener('change', (event) =>
    (event.target.checked ? turnOn() : turnOff()).catch(console.warn)
  );
  $('attendanceRefreshBtn').addEventListener('click', () => refresh().catch(console.warn));
  chrome.storage.onChanged.addListener((changes, area) => {
    let changed = false;
    if (area === 'local' && ATTENDANCE_KEY in changes) {
      state.data = changes[ATTENDANCE_KEY].newValue || null;
      changed = true;
    }
    if (area === 'local' && ATTENDANCE_ACCESS_KEY in changes) {
      state.access = changes[ATTENDANCE_ACCESS_KEY].newValue === true;
      changed = true;
    }
    if (area === 'sync' && ATTENDANCE_PREFS_KEY in changes) {
      state.prefs = normalizePrefs(changes[ATTENDANCE_PREFS_KEY].newValue);
      // Only the list: rebuilding the limit fields would take focus from the one being edited.
      if (state.access) renderList();
    }
    if (changed) render();
  });
}
