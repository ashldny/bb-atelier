// Learn Original (old-UI courses) never marks the course-menu item for the page you
// are on. Mark it with data-bb-current so theme/learnOriginalCss.js can give it the
// accent fill Ultra's own sidebar uses. The menu item whose label starts with the
// breadcrumb's first page crumb wins ("Discussion Board" → "Discussion Board المناقشات");
// pages whose crumb differs from the menu label ("My Grades" for "Student Grades") fall
// back to the item last clicked in this course, remembered for the tab's session.
const MENU = '#courseMenuPalette_contents';
const ATTR = 'data-bb-current';

const normalize = (text) => String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();

function storageKey() {
  const course = new URLSearchParams(location.search).get('course_id');
  return course ? `bbAtelierMenu:${course}` : null;
}

function rememberClicks(menu) {
  menu.addEventListener('click', (event) => {
    const item = event.target.closest?.(`${MENU} > li[id]`);
    const key = storageKey();
    if (!item || !key) return;
    try {
      sessionStorage.setItem(key, item.id);
    } catch {
      /* storage blocked: the breadcrumb match still works */
    }
  });
}

function currentItem(menu) {
  const items = [...menu.querySelectorAll(':scope > li')];
  const crumb = normalize(document.getElementById('crumb_2')?.textContent);
  if (crumb) {
    const match = items.find((item) => {
      const label = normalize(item.querySelector('a')?.textContent);
      return label === crumb || label.startsWith(`${crumb} `);
    });
    if (match) return match;
  }
  const key = storageKey();
  let id = null;
  try {
    id = key && sessionStorage.getItem(key);
  } catch {
    /* storage blocked */
  }
  return id ? document.getElementById(id) : null;
}

/** Mark the current course-menu item once the menu exists (no-op outside Learn Original). */
export function markLearnMenu() {
  const menu = document.querySelector(MENU);
  if (!menu || menu.dataset.bbMenuMarked) return;
  menu.dataset.bbMenuMarked = 'true';
  rememberClicks(menu);
  currentItem(menu)?.setAttribute(ATTR, '');
}
