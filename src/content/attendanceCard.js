// The Attendance card on the Activity Stream. Pure DOM building (no innerHTML): the
// controller (attendance.js) owns state and passes it in with callbacks for actions.
import {
  attendanceTerm,
  describeCourse,
  isRefreshing,
  qwicklyUrl,
  timeAgo,
} from '../utils/attendance.js';
import { shortCourseNames } from '../utils/covers.js';

export const CARD_ID = 'bb-attendance';
const SVG_NS = 'http://www.w3.org/2000/svg';

// Theme tokens (cssBuilder.js) with Blackboard-like fallbacks for when no theme is applied.
// Rows share one grid (subgrid), so numbers and pills line up across courses.
export const CARD_CSS = `
#${CARD_ID}{--bb-att-text:var(--page-text-1,#262626);--bb-att-muted:var(--page-text-2,#5c5c5c);--bb-att-line:color-mix(in srgb,var(--bb-att-text) 12%,transparent);--bb-att-ok:#2f9e6b;--bb-att-warn:#d98a00;--bb-att-bad:#d23b3b;
  --bb-att-room:calc(100% - var(--bb-att-indent,12px) - 12px);width:40%;min-width:min(360px,var(--bb-att-room));max-width:var(--bb-att-room);
  margin:0 12px 24px var(--bb-att-indent,12px);padding:16px 18px 14px;border:2px solid color-mix(in srgb,var(--bb-att-text) 16%,transparent);border-radius:12px;background:var(--page-bg-lighter,#fff);color:var(--bb-att-text);font-size:14px;line-height:1.4;box-shadow:0 1px 2px color-mix(in srgb,#000 6%,transparent);}
#${CARD_ID}:not([data-ready]){visibility:hidden;}
#${CARD_ID}[data-ready]{animation:bb-att-in .2s ease-out;transition:margin-left .25s ease,width .25s ease;}
@keyframes bb-att-in{from{opacity:0;transform:translateY(4px);}}
@media (prefers-reduced-motion:reduce){#${CARD_ID}[data-ready]{animation:none;transition:none;}}
#${CARD_ID} *{box-sizing:border-box;}
#${CARD_ID} button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer;}
#${CARD_ID} .bb-att-head{display:flex;align-items:center;gap:10px;}
#${CARD_ID} .bb-att-toggle{display:flex;align-items:center;gap:8px;flex:1;min-width:0;text-align:left;}
#${CARD_ID} .bb-att-title{margin:0;font-size:16px;font-weight:600;letter-spacing:-.01em;white-space:nowrap;}
#${CARD_ID} .bb-att-term{overflow:hidden;color:var(--bb-att-muted);font-size:14px;font-weight:500;text-overflow:ellipsis;white-space:nowrap;}
#${CARD_ID} .bb-att-updated{color:var(--bb-att-muted);font-size:12px;white-space:nowrap;}
#${CARD_ID} .bb-att-chevron{width:16px;height:16px;flex:none;transition:transform .2s;fill:none;stroke:currentColor;stroke-width:2;color:var(--bb-att-muted);}
#${CARD_ID}[data-collapsed] .bb-att-chevron{transform:rotate(-90deg);}
#${CARD_ID} .bb-att-icon-btn{display:grid;place-items:center;flex:none;width:28px;height:28px;border-radius:7px;color:var(--bb-att-muted);}
#${CARD_ID} .bb-att-icon-btn:hover,#${CARD_ID} .bb-att-icon-btn:focus-visible{background:var(--bb-att-line);color:var(--bb-att-text);}
#${CARD_ID} .bb-att-icon-btn svg{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;}
#${CARD_ID}[data-refreshing] .bb-att-refresh svg{animation:bb-att-spin 1s linear infinite;}
@keyframes bb-att-spin{to{transform:rotate(360deg);}}
#${CARD_ID} .bb-att-list{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:minmax(0,1fr) auto auto;column-gap:14px;}
#${CARD_ID}[data-collapsed] .bb-att-list,#${CARD_ID}[data-collapsed] .bb-att-note{display:none;}
#${CARD_ID} .bb-att-row{grid-column:1/-1;display:grid;grid-template-columns:subgrid;align-items:center;row-gap:8px;padding:12px 0 0;}
#${CARD_ID} .bb-att-course{display:flex;flex-direction:column;min-width:0;}
#${CARD_ID} .bb-att-name{color:inherit;text-decoration:none;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
#${CARD_ID} a.bb-att-name:hover .bb-att-label{text-decoration:underline;text-underline-offset:2px;}
#${CARD_ID} .bb-att-code{display:inline-block;min-width:4.6em;margin-right:6px;color:var(--bb-att-muted);font-weight:600;}
#${CARD_ID} .bb-att-sub{display:flex;gap:6px;color:var(--bb-att-muted);font-size:12px;}
#${CARD_ID} .bb-att-line{display:flex;align-items:baseline;gap:10px;min-width:0;}
#${CARD_ID} .bb-att-line .bb-att-name{min-width:0;}
#${CARD_ID} .bb-att-line .bb-att-sub{flex:none;}
#${CARD_ID} .bb-att-count{display:flex;align-items:baseline;justify-content:flex-end;gap:4px;white-space:nowrap;font-variant-numeric:tabular-nums;}
#${CARD_ID} .bb-att-num{min-width:2ch;text-align:right;font-size:20px;font-weight:650;line-height:1;}
#${CARD_ID} .bb-att-num.is-empty{color:var(--bb-att-muted);font-weight:500;}
#${CARD_ID} .bb-att-of{color:var(--bb-att-muted);font-size:13px;}
#${CARD_ID} .bb-att-max{min-width:2ch;color:var(--bb-att-muted);font-size:13px;text-align:left;}
#${CARD_ID} .bb-att-count .is-ghost{visibility:hidden;}
#${CARD_ID} .bb-att-pill{display:inline-flex;align-items:center;justify-content:center;gap:6px;width:100%;min-height:24px;padding:0 10px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap;
  --bb-att-tone:var(--bb-att-muted);background:color-mix(in srgb,var(--bb-att-tone) 13%,transparent);color:color-mix(in srgb,var(--bb-att-tone) 72%,var(--bb-att-text));}
#${CARD_ID} .bb-att-pill[data-tone=ok]{--bb-att-tone:var(--bb-att-ok);}
#${CARD_ID} .bb-att-pill[data-tone=warn]{--bb-att-tone:var(--bb-att-warn);}
#${CARD_ID} .bb-att-pill[data-tone=bad]{--bb-att-tone:var(--bb-att-bad);}
#${CARD_ID} .bb-att-pill[data-tone=warn]::before,#${CARD_ID} .bb-att-pill[data-tone=bad]::before{content:'';width:6px;height:6px;border-radius:50%;background:var(--bb-att-tone);}
#${CARD_ID} .bb-att-pill[data-tone=over]{background:var(--bb-att-bad);color:#fff;}
#${CARD_ID} .bb-att-pill[data-tone=action]{background:transparent;border:1px dashed color-mix(in srgb,var(--bb-att-text) 35%,transparent);color:var(--bb-att-muted);font-weight:500;}
#${CARD_ID} button.bb-att-pill[data-tone=action]:hover,#${CARD_ID} button.bb-att-pill[data-tone=action]:focus-visible{border-style:solid;color:var(--bb-att-text);}
#${CARD_ID} button.bb-att-pill[data-tone=save]{background:var(--accent,#262626);color:var(--accent-text,#fff);}
#${CARD_ID} .bb-att-bar{grid-column:1/-1;height:5px;border-radius:3px;background:var(--bb-att-line);overflow:hidden;}
#${CARD_ID} .bb-att-bar span{display:block;height:100%;border-radius:inherit;background:var(--bb-att-ok);}
#${CARD_ID} [data-level=warn] .bb-att-bar span{background:var(--bb-att-warn);}
#${CARD_ID} [data-level=limit] .bb-att-bar span,#${CARD_ID} [data-level=over] .bb-att-bar span{background:var(--bb-att-bad);}
#${CARD_ID} .bb-att-link{color:inherit;font-size:12px;text-decoration:underline;text-underline-offset:2px;}
#${CARD_ID} .bb-att-link:hover{color:var(--bb-att-text);}
#${CARD_ID} .bb-att-limit{width:46px;padding:1px 4px;border:1px solid var(--bb-att-line);border-radius:6px;background:transparent;color:inherit;font:inherit;font-size:14px;text-align:center;}
#${CARD_ID} .bb-att-note{margin:12px 0 0;color:var(--bb-att-muted);font-size:13px;}
#${CARD_ID} .bb-att-note.is-error{margin:10px 0 0;color:var(--bb-att-bad);font-size:12px;}
#${CARD_ID} .bb-att-actions{display:flex;gap:8px;margin-top:12px;}
#${CARD_ID} .bb-att-btn{padding:6px 14px;border-radius:7px;border:1px solid var(--bb-att-line)!important;font-weight:500;}
#${CARD_ID} .bb-att-btn.primary{background:var(--accent,#262626);color:var(--accent-text,#fff);border-color:transparent!important;}
`;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function icon(paths) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

function button(className, text, onClick, label) {
  const node = el('button', className, text);
  node.type = 'button';
  if (label) {
    node.setAttribute('aria-label', label);
    node.title = label;
  }
  node.addEventListener('click', onClick);
  return node;
}

function pill(text, tone, title) {
  const node = el('span', 'bb-att-pill', text);
  node.dataset.tone = tone;
  if (title) node.title = title;
  return node;
}

/** "9 / 11": the absences large, the limit (or a field to type one) small beside them. */
// Absences, slash and limit each get a fixed-width slot (2 digits, tabular figures), so
// counts line up on the slash whether they have one digit or two.
function countCell(absences, limit) {
  const cell = el('span', 'bb-att-count');
  const num = el('span', 'bb-att-num', absences ?? '–');
  const slash = el('span', 'bb-att-of', '/');
  const max = el('span', 'bb-att-max');
  if (limit instanceof Node) max.append(limit);
  else max.textContent = limit ?? '';
  if (absences == null) {
    num.classList.add('is-empty');
    slash.classList.add('is-ghost');
  }
  cell.append(num, slash, max);
  return cell;
}

function bar(fill) {
  const track = el('div', 'bb-att-bar');
  track.setAttribute('aria-hidden', 'true');
  if (fill != null) {
    const span = el('span');
    span.style.width = `${fill}%`;
    track.append(span);
  }
  return track;
}

function courseRow(course, state, actions) {
  const row = el('li', 'bb-att-row');
  const info = el('div', 'bb-att-course');
  const name = el('a', 'bb-att-name');
  const view = describeCourse(course, state.prefs);
  if (view.code) name.append(el('span', 'bb-att-code', view.code));
  name.append(el('span', 'bb-att-label', course.label));
  name.href = qwicklyUrl({ courseId: course.id, domain: state.data.domain, uuid: state.data.uuid });
  name.target = '_blank';
  name.rel = 'noopener';
  name.title = `${course.name} — open the full attendance record`;
  info.append(name);
  row.append(info);
  row.dataset.level = view.level;

  if (view.absences == null) {
    row.append(
      countCell(null, null),
      pill(view.pill.text, view.pill.tone, view.pill.title),
      bar(null)
    );
    return row;
  }
  if (state.editing === course.id) {
    const form = el('form');
    form.id = `bb-att-limit-${course.id}`;
    const input = el('input', 'bb-att-limit');
    Object.assign(input, {
      type: 'number',
      min: 1,
      max: 200,
      step: 1,
      value: view.limit ?? '',
      placeholder: view.official != null ? String(view.official) : '',
    });
    input.setAttribute('aria-label', `Most absences allowed in ${course.label}`);
    input.setAttribute('form', form.id);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') actions.editLimit(null);
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      actions.setLimit(course.id, input.value);
    });
    const save = button('bb-att-pill', 'Save', () => form.requestSubmit());
    save.dataset.tone = 'save';
    const hint =
      view.official != null
        ? `Most absences allowed · blank = Qwickly's ${view.official} · Esc to cancel`
        : 'Most absences allowed · Esc to cancel';
    info.append(el('span', 'bb-att-sub', hint), form);
    row.append(countCell(view.absences, input), save, bar(null));
    queueMicrotask(() => input.focus());
    return row;
  }
  if (!view.pill) {
    const set = button('bb-att-pill', 'Set limit', () => actions.editLimit(course.id));
    set.dataset.tone = 'action';
    row.append(countCell(view.absences, view.limitText), set, bar(null));
    return row;
  }
  // Any course's limit can be changed, Qwickly's included. On the name's line: the name
  // gives way (ellipsis) before "Your limit · Edit" does.
  const sub = el('span', 'bb-att-sub', view.custom ? 'Your limit' : null);
  sub.append(
    button(
      'bb-att-link',
      'Edit',
      () => actions.editLimit(course.id),
      view.custom ? 'Change your limit' : 'Set your own limit'
    )
  );
  const line = el('div', 'bb-att-line');
  line.append(name, sub);
  info.replaceChildren(line);
  row.append(
    countCell(view.absences, view.limitText),
    pill(view.pill.text, view.pill.tone, view.pill.title),
    bar(view.fill)
  );
  return row;
}

function introCard(card, actions) {
  card.append(el('h2', 'bb-att-title', 'Attendance'));
  card.append(
    el(
      'p',
      'bb-att-note',
      'See your absences and how many you have left in each course this semester, right here. Bb Atelier reads them from Qwickly Attendance.'
    )
  );
  const row = el('div', 'bb-att-actions');
  row.append(
    button('bb-att-btn primary', 'Turn on', actions.setup),
    button('bb-att-btn', 'Not now', actions.dismiss)
  );
  card.append(row);
}

/** Rebuild the card's contents for the given state. */
export function renderCard(card, state, actions) {
  card.replaceChildren();
  const refreshing = isRefreshing(state.data);
  card.toggleAttribute('data-refreshing', refreshing);
  if (!state.access) {
    card.removeAttribute('data-collapsed');
    introCard(card, actions);
    return;
  }
  const courses = state.data?.courses || [];
  const labels = shortCourseNames(courses);
  const named = courses.map((course, index) => ({ ...course, label: labels[index] }));
  card.toggleAttribute('data-collapsed', state.prefs.collapsed && courses.length > 0);

  const head = el('div', 'bb-att-head');
  const toggle = button('bb-att-toggle', null, actions.toggleCollapsed);
  toggle.setAttribute('aria-expanded', String(!state.prefs.collapsed));
  toggle.append(icon(['m6 9 6 6 6-6']));
  toggle.firstChild.classList.add('bb-att-chevron');
  toggle.append(el('h2', 'bb-att-title', 'Attendance'));
  const term = attendanceTerm(state.data);
  if (term) toggle.append(el('span', 'bb-att-term', term));
  head.append(toggle);
  if (state.data?.updatedAt)
    head.append(el('span', 'bb-att-updated', `Updated ${timeAgo(state.data.updatedAt)}`));
  head.append(
    button(
      'bb-att-icon-btn bb-att-refresh',
      null,
      actions.refresh,
      refreshing ? 'Refreshing attendance' : 'Refresh attendance'
    )
  );
  head.lastChild.append(icon(['M20 11a8 8 0 1 0-2.3 5.7', 'M20 4v7h-7']));
  card.append(head);

  if (!courses.length) {
    const text = refreshing
      ? 'Loading your attendance from Qwickly…'
      : state.data?.error || 'No courses found for this semester.';
    card.append(el('p', 'bb-att-note', text));
    return;
  }
  const list = el('ul', 'bb-att-list');
  for (const course of named) list.append(courseRow(course, state, actions));
  card.append(list);
  // The last refresh failed: the counts above are from the one before.
  if (state.data.error && !refreshing)
    card.append(el('p', 'bb-att-note is-error', `Could not refresh: ${state.data.error}`));
}
