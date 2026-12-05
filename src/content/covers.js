import { normalizeCoverEntry } from '../utils/covers.js';
import { cssUrl } from '../utils/sanitization.js';
import { beforeNextPaint, cancelBeforeNextPaint } from '../utils/frame.js';

const CARD = '.element-card, [class*="course-element"], [class*="course-card"], article';
const BANNER = '.course-banner';
const TITLES = ['.js-course-title-element', '.course-title', 'h4', '[class*="title"]'];
// The banner at the top of an open course's outline (Ultra's <course-banner> element).
const HERO = 'course-banner';
// Blackboard's own darkening under the course title, kept over the cover.
const HERO_SHADE =
  'linear-gradient(rgba(0,0,0,0) 0%,rgba(0,0,0,0) 55%,rgba(0,0,0,.6) 78%,rgb(0,0,0) 100%)';

function courseId(card) {
  const displayed = card.querySelector('.multi-column-course-id')?.textContent.trim();
  if (displayed) return displayed;
  const href =
    card.querySelector('a[href*="/course"], a[href*="/courses/"]')?.getAttribute('href') || '';
  return href.match(/(?:\/courses\/|\/ultra\/course\/)(_?\d+(?:_\d+)?)/)?.[1] || null;
}

// The open course's cover key. Cards key covers by the displayed course id
// ("Fall_2026_CMPS307_12824") or the URL id ("_203967_1"); the open course shows its URL
// id and, in brackets in the title, the course id plus section ("…_12824_L51").
function openCourseKey(covers) {
  const fromUrl = location.pathname.match(/\/ultra\/courses\/(_\d+_\d+)\//)?.[1];
  const titles = `${document.title} ${document.querySelector('course-page-header')?.textContent || ''}`;
  const codes = [...titles.matchAll(/\(([^()\s]+)\)/g)].map((match) => match[1]);
  return Object.keys(covers).find(
    (key) =>
      normalizeCoverEntry(covers[key]).imageUrl &&
      (key === fromUrl || codes.some((code) => code === key || code.startsWith(`${key}_`)))
  );
}

// The hero's painted layer is an unnamed (hashed) div: take the first one Blackboard
// gives a background image, so no class name is needed.
function heroLayer(host) {
  for (const div of host.querySelectorAll('div'))
    if (getComputedStyle(div).backgroundImage.includes('url(')) return div;
  return null;
}

function containingCourse(element) {
  let card = element.closest(CARD);
  while (card && !card.querySelector(BANNER)) card = card.parentElement?.closest(CARD);
  return card;
}

// Only course cards carry a banner, and covers only ever paint banners. Reading banners
// (not every card-like element) keeps activity-stream posts and forms out of the list.
export function scrapeCourses() {
  const courses = new Map();
  document.querySelectorAll(BANNER).forEach((banner) => {
    const card = containingCourse(banner);
    const id = card && courseId(card);
    if (!id || courses.has(id)) return;
    // Tried in order (a selector list would match by DOM order): the inner heading holds
    // just the name, while the title link around it also carries labels such as
    // "Original Course View".
    const name = TITLES.map((selector) => card.querySelector(selector)).find(Boolean)?.textContent;
    // Banner shape lets the popup draw a crop frame that matches this page's cards.
    const box = banner.getBoundingClientRect();
    const aspect =
      box.width && box.height ? Math.round((box.width / box.height) * 100) / 100 : null;
    courses.set(id, {
      id,
      name: name?.trim().replace(/\s+/g, ' ').slice(0, 120) || id,
      aspect,
    });
  });
  return [...courses.values()];
}

// Cropped covers draw the whole image on ::before, scaled so the frame's width fills the
// banner, then rotated about the banner centre: frame centre (x%, y%) lands in the middle.
// `shade` (the course-page hero) keeps a gradient over the image for the title on top.
function imageRule(selector, entry, shade = '') {
  const url = cssUrl(entry.imageUrl);
  const after = shade
    ? `${selector}::after{content:''!important;position:absolute!important;inset:0!important;background:${shade}!important;pointer-events:none!important;z-index:0!important;}`
    : `${selector}::after{background:none!important;}`;
  if (!entry.crop)
    return `${selector}{background:${shade ? `${shade},` : ''}${url} var(--bb-cover-position,50% 50%)/cover no-repeat!important;}
${selector} img{visibility:hidden!important;}
${selector}::before,${selector}::after{background:none!important;}`;
  return `${selector}{background:none!important;position:relative!important;overflow:hidden!important;}
${selector} img{visibility:hidden!important;}
${after}
${selector}::before{content:''!important;display:block!important;position:absolute!important;left:50%!important;top:50%!important;right:auto!important;bottom:auto!important;width:var(--bb-crop-w,100%)!important;height:auto!important;max-width:none!important;aspect-ratio:var(--bb-crop-ar,1.5)!important;background:${url} center/100% 100% no-repeat!important;transform-origin:0 0!important;transform:var(--bb-crop-t,translate(-50%,-50%))!important;opacity:1!important;pointer-events:none!important;z-index:0!important;}`;
}

function positionRule(selector, entry) {
  const crop = entry.crop;
  if (!crop) return `${selector}{--bb-cover-position:${entry.position};}`;
  return `${selector}{--bb-crop-w:${(10000 / crop.scale).toFixed(2)}%;--bb-crop-ar:${crop.aspect};--bb-crop-t:rotate(${-crop.rotate}deg) translate(${-crop.x}%,${-crop.y}%);}`;
}

export function createCoverController(styles) {
  let covers = {};
  let enabled = false;
  let timer = null;
  let renderedCovers;
  let renderedEnabled;
  let renderedBody;
  const pending = new Set();
  const styledIds = new Set();
  const appliedImages = new Map();
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'attributes' && containingCourse(mutation.target))
        pending.add(containingCourse(mutation.target));
      for (const node of mutation.addedNodes) {
        const element = node.nodeType === 1 ? node : node.parentElement;
        if (!element) continue;
        const card = containingCourse(element);
        if (card) pending.add(card);
        else if (
          element.matches?.(`${BANNER}, ${HERO}`) ||
          element.querySelector?.(`${BANNER}, ${HERO}`)
        )
          pending.add(element);
        else if (element.closest?.(HERO)) pending.add(element.closest(HERO));
      }
    }
    if (pending.size && !timer) timer = beforeNextPaint(flush);
  });

  function apply(root) {
    const banners = root.matches?.(BANNER) ? [root] : root.querySelectorAll(BANNER);
    for (const banner of banners) {
      const card = containingCourse(banner);
      const id = card && courseId(card);
      const entry = normalizeCoverEntry(covers[id]);
      if (id && entry.imageUrl) {
        if (banner.dataset.bbCover !== id) banner.dataset.bbCover = id;
      } else if (banner.hasAttribute('data-bb-cover')) banner.removeAttribute('data-bb-cover');
    }
    const hosts = root.matches?.(HERO) ? [root] : root.querySelectorAll(HERO);
    if (!hosts.length) return;
    const id = openCourseKey(covers);
    for (const host of hosts) {
      const layer = host.querySelector('[data-bb-cover-hero]') || heroLayer(host);
      if (!layer) continue;
      layer.setAttribute('data-bb-cover-hero', '');
      if (id) {
        if (layer.dataset.bbCover !== id) layer.dataset.bbCover = id;
      } else if (layer.hasAttribute('data-bb-cover')) layer.removeAttribute('data-bb-cover');
    }
  }

  function flush() {
    timer = null;
    if (enabled) for (const node of pending) if (node.isConnected) apply(node);
    pending.clear();
  }

  function update(nextCovers, active) {
    if (
      renderedCovers === nextCovers &&
      renderedEnabled === active &&
      renderedBody === document.body
    )
      return;
    renderedCovers = nextCovers;
    renderedEnabled = active;
    renderedBody = document.body;
    observer.disconnect();
    cancelBeforeNextPaint(timer);
    timer = null;
    pending.clear();
    enabled = active;
    covers = nextCovers || {};
    const nextIds = new Set();
    if (enabled)
      for (const [id, raw] of Object.entries(covers)) {
        const entry = normalizeCoverEntry(raw);
        if (!entry.imageUrl) continue;
        const styleId = `bb-cover-style-${encodeURIComponent(id)}`;
        const positionId = `bb-cover-position-${encodeURIComponent(id)}`;
        const card = `.course-banner[data-bb-cover="${CSS.escape(id)}"]`;
        const hero = `[data-bb-cover-hero][data-bb-cover="${CSS.escape(id)}"]`;
        // The heavy image rule only changes with the image or mode; drags rewrite the
        // small position rule.
        const key = `${entry.crop ? 'crop' : 'cover'}|${entry.imageUrl}`;
        if (appliedImages.get(styleId) !== key) {
          styles.set(
            styleId,
            `${imageRule(card, entry)}
${imageRule(hero, entry, HERO_SHADE)}`
          );
          appliedImages.set(styleId, key);
        }
        styles.set(positionId, positionRule(`${card},${hero}`, entry));
        nextIds.add(styleId);
        nextIds.add(positionId);
      }
    for (const id of styledIds)
      if (!nextIds.has(id)) {
        styles.remove(id);
        appliedImages.delete(id);
      }
    styledIds.clear();
    for (const id of nextIds) styledIds.add(id);
    if (!enabled || !nextIds.size) {
      document
        .querySelectorAll('[data-bb-cover]')
        .forEach((node) => node.removeAttribute('data-bb-cover'));
      return;
    }
    apply(document);
    if (document.body)
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['href'],
      });
  }

  return { update };
}
