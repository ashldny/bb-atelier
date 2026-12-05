import test from 'node:test';
import assert from 'node:assert/strict';
import { shortCourseName, shortCourseNames } from '../src/utils/covers.js';

test('course names drop the bracketed code and the section', () => {
  assert.equal(
    shortCourseName('(Fall_2026_CMAI480_16504_L52) Computer Vision L52'),
    'Computer Vision'
  );
  assert.equal(shortCourseName('Senior Project I L69'), 'Senior Project I');
  assert.equal(shortCourseName('Intro. to Proj. Manag. & Entr.'), 'Intro. to Proj. Manag. & Entr.');
  assert.equal(shortCourseName('(ONLY_A_CODE)'), '(ONLY_A_CODE)');
});

test('two sections of one course stay distinguishable', () => {
  const names = shortCourseNames([
    { name: '(Spring_2026_CMPS405_21722_L51) Operating Systems L51' },
    { name: '(Spring_2026_CMPS405_22146_B53) Operating Systems B53' },
    { name: '(Fall_2026_PHIL110_11693_L52) Introduction to Philosophy L52' },
  ]);
  assert.deepEqual(names, [
    'Operating Systems · Lecture',
    'Operating Systems · Lab',
    'Introduction to Philosophy',
  ]);
});

test('number-only sections are dropped and a tie of the same kind shows the section', () => {
  assert.equal(
    shortCourseName('(Spring_2024_ENGL203_24553_144) Engl Lang II Post Found 144'),
    'Engl Lang II Post Found'
  );
  assert.deepEqual(
    shortCourseNames([
      { name: '(Spring_2026_CMPS350_21716_B51) Web development Fundamentals B51' },
      { name: '(Spring_2026_CMPS350_22178_L52) Web development Fundamentals L52' },
      { name: '(Spring_2026_CMPS350_22179_L53) Web development Fundamentals L53' },
    ]),
    [
      'Web development Fundamentals · Lab',
      'Web development Fundamentals · L52',
      'Web development Fundamentals · L53',
    ]
  );
});

test('Original Course View cards give the plain course name', async (t) => {
  const { JSDOM } = await import('jsdom');
  const { scrapeCourses } = await import('../src/content/covers.js');
  const card = (id, name) => `<article class="element-card"><div class="course-banner"></div>
    <a class="course-title ellipsis" id="course-link-${id}"><h4 class="js-course-title-element">${name}</h4>
    <span class="course-type">Original Course View</span></a>
    <div class="multi-column-course-id">${id}</div></article>`;
  const dom = new JSDOM(
    `<body>${card('Fall_2024_CMPS303_10168', '(Fall_2024_CMPS303_10168_L51) Data Structures L51')}${card(
      'Fall_2024_CMPS303_12691',
      '(Fall_2024_CMPS303_12691_B51) Data Structures B51'
    )}</body>`
  );
  const saved = globalThis.document;
  globalThis.document = dom.window.document;
  t.after(() => {
    globalThis.document = saved;
  });
  const courses = scrapeCourses();
  assert.deepEqual(
    courses.map((course) => course.name),
    [
      '(Fall_2024_CMPS303_10168_L51) Data Structures L51',
      '(Fall_2024_CMPS303_12691_B51) Data Structures B51',
    ]
  );
  assert.deepEqual(shortCourseNames(courses), [
    'Data Structures · Lecture',
    'Data Structures · Lab',
  ]);
  assert.equal(
    shortCourseName('(Fall_2024_CMPS200_15060_L51) Computer Ethics L51 Original Course View'),
    'Computer Ethics'
  );
});
