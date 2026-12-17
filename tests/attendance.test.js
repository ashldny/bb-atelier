import test from 'node:test';
import assert from 'node:assert/strict';
import {
  attendanceStatus,
  attendanceTerm,
  courseCode,
  currentTerm,
  effectiveLimit,
  isRefreshing,
  normalizePrefs,
  parseQwicklyPage,
  pickCurrentCourses,
  qwicklyUrl,
} from '../src/utils/attendance.js';

const record = (lines) => `<html><body><div id="absences-txt" class="flex-item width-50">
  <p class="subtitle-1 margin-bottom-none">
      Absences: 9.00
  </p>
  ${lines}
</div><table id="studentRecordTable"></table><script>var Absences = 'ignore';</script></body></html>`;

test('reads absences and the last number of the limit list', () => {
  const page = record('<p class="subtitle-1">Course Absence Limit: 9,10,11</p>');
  assert.deepEqual(parseQwicklyPage(page), { absences: 9, limit: 11 });
});

test('a course without a limit on Qwickly has a null limit', () => {
  assert.deepEqual(parseQwicklyPage(record('')), { absences: 9, limit: null });
});

test('a record without an absence counter means no absences', () => {
  // Qwickly hides "Absences:" while the count is zero.
  const page = `<html><body><p>Course Absence Limit: 3,5,10</p><h3>Attendance Record</h3>
<table id="studentRecordTable"><tr><td>Dec 01</td><td>Present</td></tr></table></body></html>`;
  assert.deepEqual(parseQwicklyPage(page), { absences: 0, limit: 10 });
});

test('a course whose instructor has not set attendance up is recognised', () => {
  const page = '<h2>Attendance Not Configured</h2><p>The instructor has not set up attendance.</p>';
  assert.deepEqual(parseQwicklyPage(page), { notConfigured: true });
});

test('pages that are not a student record are rejected', () => {
  assert.equal(parseQwicklyPage('<html><body>Please sign in</body></html>'), null);
});

test('status levels: ok, warn at 2 left, limit at 0 left, over past it', () => {
  assert.deepEqual(attendanceStatus(5, 11), { left: 6, level: 'ok' });
  assert.deepEqual(attendanceStatus(9, 11), { left: 2, level: 'warn' });
  assert.deepEqual(attendanceStatus(11, 11), { left: 0, level: 'limit' });
  assert.deepEqual(attendanceStatus(12, 11), { left: 0, level: 'over' });
  // Half absences never show more room than there is.
  assert.deepEqual(attendanceStatus(9.5, 11), { left: 1, level: 'warn' });
  assert.deepEqual(attendanceStatus(10.5, 11), { left: 0, level: 'limit' });
  assert.deepEqual(attendanceStatus(3, null), { left: null, level: 'none' });
});

test("the user's own limit wins over Qwickly's", () => {
  const prefs = normalizePrefs({ limits: { _1_1: 8, _2_1: 6, bad: 3, _3_1: 0 } });
  assert.deepEqual(prefs.limits, { _1_1: 8, _2_1: 6 });
  assert.deepEqual(effectiveLimit({ id: '_1_1', limit: 11 }, prefs), { limit: 8, custom: true });
  assert.deepEqual(effectiveLimit({ id: '_5_1', limit: 11 }, prefs), { limit: 11, custom: false });
  assert.deepEqual(effectiveLimit({ id: '_2_1', limit: null }, prefs), { limit: 6, custom: true });
  assert.deepEqual(effectiveLimit({ id: '_4_1', limit: null }, prefs), {
    limit: null,
    custom: false,
  });
});

test('current courses: latest term, no surveys, organisations or closed courses', () => {
  const course = (id, name, term, extra = {}) => ({
    course: { id, name, term: term && { name: term }, isAvailable: true, ...extra },
  });
  const picked = pickCurrentCourses([
    course('_1_1', 'Survey - Computer Vision', 'Survey Fall 2026'),
    course('_2_1', '(Fall_2026_CMAI480_16504_L52) Computer Vision L52', 'Fall 2026'),
    course('_3_1', '(Fall_2026_PHIL110_11693_L52) Introduction to Phil', 'Fall 2026'),
    course('_4_1', '(Summer_2026_ARAB100_30235_L53) Arabic', 'Summer 2026'),
    course('_5_1', 'CSE Senior Design Fall 2026', null, { isOrganization: true }),
    course('_6_1', '(Spring_2024_MATH231_21900_L53) Linear Algebra', null),
    course('_7_1', '(Fall_2026_X_1_L1) Closed', 'Fall 2026', { isClosed: true }),
  ]);
  assert.deepEqual(
    picked.map((c) => c.id),
    ['_2_1', '_3_1']
  );
});

test('the course list reads every page of memberships and picks the new semester', async (t) => {
  const { loadCourses } = await import('../src/content/attendance.js');
  const saved = { fetch: globalThis.fetch, location: globalThis.location };
  t.after(() => {
    globalThis.fetch = saved.fetch;
    if (saved.location === undefined) delete globalThis.location;
    else globalThis.location = saved.location;
  });
  globalThis.location = { origin: 'https://elearning.qu.edu.qa', hostname: 'elearning.qu.edu.qa' };
  const course = (id, name, term) => ({ course: { id, name, term: { name: term } } });
  const pages = {
    me: { id: '_9_1', uuid: 'ab'.repeat(16) },
    first: {
      results: [course('_1_1', '(Fall_2026_CMAI480_1_L52) Computer Vision L52', 'Fall 2026')],
      paging: { nextPage: '/learn/api/v1/users/_9_1/memberships?offset=200' },
    },
    second: {
      results: [course('_2_1', '(Spring_2027_CMPS405_2_L51) Operating Systems L51', 'Spring 2027')],
      paging: { nextPage: '' },
    },
  };
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(url);
    const body = url.endsWith('/users/me')
      ? pages.me
      : url.includes('offset=200')
        ? pages.second
        : pages.first;
    return { ok: true, json: async () => body };
  };
  const result = await loadCourses();
  assert.equal(urls.length, 3);
  assert.ok(urls.every((url) => url.startsWith('https://elearning.qu.edu.qa/learn/api/v1/')));
  // Run in Spring 2027's weeks, the new term wins as soon as its courses appear.
  if (Date.now() >= new Date(2027, 0, 20).getTime()) assert.equal(result.term, 'Spring 2027');
  else assert.equal(result.term, 'Fall 2026');
});

test('the Qwickly link matches the one Blackboard shows', () => {
  assert.equal(
    qwicklyUrl({ courseId: '_206300_1', domain: 'elearning.qu.edu.qa', uuid: 'abc123' }),
    'https://www.qwickly.tools/attendance/takerecord/?request_lms=BlackboardLearn&id=_206300_1&domain=elearning.qu.edu.qa&initial_request=initial&initial_user_id=abc123'
  );
});

const courses = [
  { id: '_1_1', name: '(Fall_2026_CMAI480_16504_L52) Computer Vision L52', absences: 9, limit: 11 },
  {
    id: '_2_1',
    name: '(Fall_2026_CMPS360_16506_L51) Data Science Fundamentals L51',
    absences: 2,
    limit: null,
  },
  { id: '_3_1', name: '(Fall_2026_CMPS493_16678_L69) Senior Project I L69', notConfigured: true },
  {
    id: '_4_1',
    name: '(Fall_2026_PHIL110_11693_L52) Introduction to Philosophy L52',
    absences: 10,
    limit: 10,
  },
];
const attendance = {
  domain: 'elearning.qu.edu.qa',
  uuid: 'a'.repeat(32),
  updatedAt: Date.now(),
  courses,
};

async function attendanceSetup(t, { local = {}, sync = {}, permission = true, html } = {}) {
  const { createDom, createHub, createBackground } = await import('./helpers.js');
  const hub = createHub(sync, local);
  hub.permission = permission;
  const background = await createBackground(hub);
  const page = await createDom(
    hub,
    html ? { html, url: 'https://elearning.qu.edu.qa/ultra/stream' } : { popup: true }
  );
  t.after(async () => {
    await new Promise((resolve) => setTimeout(resolve, 40));
    page.close();
    background.close();
  });
  return { hub, ...page, $: (id) => page.document.getElementById(id) };
}

test('popup lists absences and saves a limit for any course', async (t) => {
  const { waitFor, change } = await import('./helpers.js');
  const page = await attendanceSetup(t, { local: { attendance, attendanceAccess: true } });
  await waitFor(() => page.$('attendanceList').children.length === 4);
  assert.equal(page.$('attendanceOff').hidden, true);
  const rows = [...page.$('attendanceList').children].map((row) => row.textContent);
  assert.match(rows[0], /Computer Vision.*9.*11.*2 left/);
  assert.match(rows[2], /CMPS493.*Senior Project I.*Not set up/);
  assert.match(rows[3], /None left/);
  assert.equal(page.$('attendanceLimitsSection').hidden, false);
  // Every course with a record gets a field, those with a Qwickly limit included.
  assert.equal(page.$('attendanceLimits').querySelectorAll('input').length, 3);
  assert.equal(page.$('att-limit-_1_1').placeholder, '11');
  change(page.window, page.$('att-limit-_2_1'), '6');
  await waitFor(() => page.hub.values.sync.attendancePrefs?.limits?._2_1 === 6);
  // The list picks the new limit up straight away: 2 of 6 leaves 4.
  await waitFor(() =>
    /Data Science.*2.*6.*4 left/.test(page.$('attendanceList').children[1].textContent)
  );
  // And it overrides Qwickly's: 9 of 15 leaves 6.
  change(page.window, page.$('att-limit-_1_1'), '15');
  await waitFor(() =>
    /Computer Vision.*9.*15.*6 left/.test(page.$('attendanceList').children[0].textContent)
  );
  assert.deepEqual(page.errors, []);
});

test('popup offers to turn attendance on until Qwickly access is granted', async (t) => {
  const { waitFor } = await import('./helpers.js');
  const page = await attendanceSetup(t, { permission: false });
  await waitFor(() => page.$('attendanceOn').hidden === true);
  assert.equal(page.$('attendanceOff').hidden, false);
  assert.deepEqual(page.errors, []);
});

test('the Activity Stream card sits above the stream with one row per course', async (t) => {
  const { waitFor } = await import('./helpers.js');
  const html =
    '<!DOCTYPE html><html><head></head><body><div id="body-content"><div><div id="activity-stream"></div></div></div></body></html>';
  const page = await attendanceSetup(t, { html, local: { attendance, attendanceAccess: true } });
  await waitFor(() => page.document.querySelectorAll('#bb-attendance .bb-att-row').length === 4);
  const card = page.$('bb-attendance');
  assert.equal(card.nextElementSibling.id, 'activity-stream');
  const levels = [...card.querySelectorAll('.bb-att-row')].map((row) => row.dataset.level);
  assert.deepEqual(levels, ['warn', 'none', 'none', 'limit']);
  assert.equal(card.querySelector('.bb-att-code').textContent, 'CMAI480');
  // A course with Qwickly's limit can still get the user's own.
  assert.equal(card.querySelector('.bb-att-row .bb-att-link').textContent, 'Edit');
  assert.doesNotMatch(card.textContent, /out of absences/);
  assert.deepEqual(page.errors, []);
});

test('a card left by an earlier copy of the script is replaced, not doubled', async (t) => {
  const { waitFor } = await import('./helpers.js');
  const html =
    '<!DOCTYPE html><html><head></head><body><div id="body-content"><div><section id="bb-attendance">stale</section><div id="activity-stream"></div></div></div></body></html>';
  const page = await attendanceSetup(t, { html, local: { attendance, attendanceAccess: true } });
  await waitFor(() => page.document.querySelectorAll('#bb-attendance .bb-att-row').length === 4);
  assert.equal(page.document.querySelectorAll('#bb-attendance').length, 1);
  assert.doesNotMatch(page.$('bb-attendance').textContent, /stale/);
  // Once the extension reloads, this copy's context is gone: it removes its card and stops.
  delete page.window.chrome.runtime.id;
  page.document.body.append(page.document.createElement('div'));
  await waitFor(() => !page.$('bb-attendance'));
  assert.deepEqual(page.errors, []);
});

test('the card waits for the stream items to line up, or starts at the remembered spot', async (t) => {
  const { waitFor } = await import('./helpers.js');
  const html =
    '<!DOCTYPE html><html><head></head><body><div id="body-content"><div><div id="activity-stream"></div></div></div></body></html>';
  const page = await attendanceSetup(t, { html, local: { attendance, attendanceAccess: true } });
  await waitFor(() => page.$('bb-attendance')?.querySelectorAll('.bb-att-row').length === 4);
  // Nothing to measure yet: hidden (its space kept) rather than shown at a fallback edge.
  assert.equal(page.$('bb-attendance').hasAttribute('data-ready'), false);
  const icon = page.document.createElement('div');
  icon.className = 'stream-panel-activity-icon';
  icon.innerHTML = '<svg></svg>';
  page.$('activity-stream').append(icon);
  await waitFor(() => page.$('bb-attendance').hasAttribute('data-ready'));
  await waitFor(() => page.hub.values.local.attendanceIndent);
  assert.equal(page.hub.values.local.attendanceIndent.width, page.window.innerWidth);

  // Next visit: the remembered spot is used straight away.
  const again = await attendanceSetup(t, {
    html,
    local: {
      attendance,
      attendanceAccess: true,
      attendanceIndent: { width: page.window.innerWidth, indent: 40 },
    },
  });
  await waitFor(() => again.$('bb-attendance')?.hasAttribute('data-ready'));
  assert.equal(again.$('bb-attendance').style.getPropertyValue('--bb-att-indent'), '40px');
  assert.deepEqual([...page.errors, ...again.errors], []);
});

test('the course code comes from the bracket in the Blackboard name', () => {
  assert.equal(
    courseCode('(Fall_2026_PHIL110_11693_L52) Introduction to Philosophy L52'),
    'PHIL110'
  );
  assert.equal(courseCode('(Fall_2026_CMAI480_16504_L52) Computer Vision L52'), 'CMAI480');
  assert.equal(courseCode('CSE Senior Design Fall 2026'), '');
});

test("next term's early enrolment waits until its classes begin", () => {
  const course = (id, term) => ({ course: { id, name: `(${term}) x`, term: { name: term } } });
  const memberships = [
    course('_1_1', 'Fall 2026'),
    course('_2_1', 'Spring 2027'),
    course('_3_1', 'Summer 2026'),
  ];
  const december = currentTerm(memberships, new Date(2026, 11, 3).getTime());
  assert.equal(december.term, 'Fall 2026');
  assert.deepEqual(
    december.courses.map((c) => c.id),
    ['_1_1']
  );
  assert.equal(currentTerm(memberships, new Date(2027, 1, 2).getTime()).term, 'Spring 2027');
  // Only future courses: show them rather than nothing.
  assert.equal(
    currentTerm([course('_2_1', 'Spring 2027')], new Date(2026, 11, 3)).term,
    'Spring 2027'
  );
  assert.deepEqual(currentTerm([]), { term: '', courses: [] });
});

test('the semester label comes from the data, else from a course name', () => {
  assert.equal(attendanceTerm({ term: 'Fall 2026' }), 'Fall 2026');
  assert.equal(attendanceTerm({ term: '<b>x</b>' }), '');
  assert.equal(attendanceTerm({ courses }), 'Fall 2026');
  assert.equal(attendanceTerm(null), '');
});

test('a refresh left marked by a stopped worker no longer counts as running', () => {
  const now = Date.now();
  assert.equal(isRefreshing({ refreshing: true, refreshStartedAt: now - 1000 }, now), true);
  assert.equal(isRefreshing({ refreshing: true, refreshStartedAt: now - 600000 }, now), false);
  assert.equal(isRefreshing({ refreshing: true }, now), false);
  assert.equal(isRefreshing(null, now), false);
});

test('one switch at the top turns attendance on and off', async (t) => {
  const { waitFor, change } = await import('./helpers.js');
  const page = await attendanceSetup(t, { local: { attendance, attendanceAccess: true } });
  await waitFor(() => page.$('attendanceTerm').textContent === '· Fall 2026');
  const first = page.$('tab-attendance').querySelector('section');
  assert.ok(first.contains(page.$('attendanceToggle')));
  assert.equal(page.$('attendanceToggle').checked, true);
  assert.equal(page.$('attendanceOff').hidden, true);
  change(page.window, page.$('attendanceToggle'), false);
  await waitFor(() => page.hub.values.local.attendanceAccess === false);
  // Qwickly access ships with the extension: "off" is remembered as a setting.
  assert.equal(page.hub.values.sync.attendancePrefs.disabled, true);
  await waitFor(() => page.$('attendanceOn').hidden);
  assert.equal(page.$('attendanceOff').hidden, false);
  assert.equal(page.hub.values.local.attendance, undefined);
  assert.deepEqual(page.errors, []);
});

test('the card shows the semester and a failed refresh, and no stuck spinner', async (t) => {
  const { waitFor } = await import('./helpers.js');
  const html =
    '<!DOCTYPE html><html><head></head><body><div id="activity-stream"></div></body></html>';
  const stuck = { ...attendance, refreshing: true, refreshStartedAt: 1, error: 'Qwickly is down' };
  const page = await attendanceSetup(t, {
    html,
    local: { attendance: stuck, attendanceAccess: true },
  });
  await waitFor(() => page.document.querySelector('#bb-attendance .bb-att-row'));
  const card = page.$('bb-attendance');
  assert.equal(card.querySelector('.bb-att-term').textContent, 'Fall 2026');
  assert.equal(card.hasAttribute('data-refreshing'), false);
  assert.match(card.querySelector('.bb-att-note.is-error').textContent, /Qwickly is down/);
  assert.deepEqual(page.errors, []);
});

async function refreshWith(t, fetchPage) {
  const { createHub, createBackground } = await import('./helpers.js');
  const hub = createHub({}, {});
  hub.permission = true;
  const background = await createBackground(hub);
  t.after(() => background.close());
  background.window.fetch = async (url) => ({
    ok: true,
    status: 200,
    url,
    text: async () => fetchPage(hub),
  });
  const response = await background.window.chrome.runtime.sendMessage({
    action: 'refreshAttendance',
    force: true,
    domain: 'elearning.qu.edu.qa',
    uuid: 'a'.repeat(32),
    term: 'Fall 2026',
    courses: [{ id: '_1_1', name: '(Fall_2026_CMAI480_16504_L52) Computer Vision L52' }],
  });
  return { hub, response };
}

test('a refresh stores the semester and each course, with no running flag left', async (t) => {
  const { hub } = await refreshWith(t, () => record('<p>Course Absence Limit: 9,10,11</p>'));
  const stored = hub.values.local.attendance;
  assert.equal(stored.term, 'Fall 2026');
  assert.deepEqual(stored.courses[0], {
    id: '_1_1',
    name: '(Fall_2026_CMAI480_16504_L52) Computer Vision L52',
    absences: 9,
    limit: 11,
  });
  assert.equal(stored.refreshing, undefined);
});

test('turning attendance off during a refresh keeps nothing', async (t) => {
  const { hub } = await refreshWith(t, (hub) => {
    hub.permission = false;
    return record('');
  });
  assert.equal(hub.values.local.attendance, undefined);
});

test('attendance is on by default, stays off once turned off, and the card turns it back on', async (t) => {
  const { createHub, createBackground, waitFor } = await import('./helpers.js');
  const hub = createHub({ attendancePrefs: { disabled: true, dismissed: true } }, {});
  hub.permission = true;
  const background = await createBackground(hub);
  t.after(() => background.close());
  await waitFor(() => hub.values.local.attendanceAccess === false);
  await background.window.chrome.runtime.sendMessage({ action: 'openAttendanceSetup' });
  await waitFor(() => hub.values.local.attendanceAccess === true);
  assert.equal(hub.values.sync.attendancePrefs.disabled, false);
  assert.equal(hub.values.sync.attendancePrefs.dismissed, false);

  const fresh = createHub({}, {});
  fresh.permission = true;
  const second = await createBackground(fresh);
  t.after(() => second.close());
  await waitFor(() => fresh.values.local.attendanceAccess === true);
});
