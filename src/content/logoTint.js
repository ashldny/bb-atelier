// Institution-page logo tint. Blackboard shows the institution logo as an
// uploaded image (white crest on a solid dark disc) in `.banner__logo`. CSS
// cannot recolour part of a bitmap, so while the theme is active we add a
// knockout layer that keeps only the bright crest (SVG luminance → alpha
// filter) and paints it in the sidebar text colour; cssBuilder.js gives the
// disc itself the sidebar colour. Stopping removes every trace.

import { beforeNextPaint, cancelBeforeNextPaint } from '../utils/frame.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const DEFS_ID = 'bb-logo-knockout-defs';
const LAYER_CLASS = 'bb-logo-knockout';
const LOGO_SELECTOR = '.banner__logo';

function svg(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}

function ensureDefs() {
  if (document.getElementById(DEFS_ID) || !document.body) return;
  const root = svg('svg', {
    id: DEFS_ID,
    width: '0',
    height: '0',
    'aria-hidden': 'true',
    focusable: 'false',
    style: 'position:absolute;width:0;height:0;overflow:hidden',
  });
  const filter = svg('filter', {
    id: 'bb-logo-knockout-filter',
    'color-interpolation-filters': 'sRGB',
  });
  // alpha = 3 × luminance − 0.75: the dark disc (≈0.15) vanishes, the crest stays solid.
  filter.append(
    svg('feColorMatrix', {
      in: 'SourceGraphic',
      type: 'matrix',
      values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.64 2.15 0.22 0 -0.75',
      result: 'crest',
    }),
    svg('feFlood', { class: 'bb-logo-ink', result: 'ink' }),
    svg('feComposite', { in: 'ink', in2: 'crest', operator: 'in' })
  );
  root.append(filter);
  document.body.append(root);
}

// Blackboard sets the logo as an inline style, sometimes after the element is first
// rendered (an empty or placeholder URL first, the uploaded logo once its xid
// resolves). Read the inline value, which our own CSS never hides, so the layer can
// follow every change instead of freezing the first URL it saw.
function logoImage(logo) {
  const image = logo.style.backgroundImage || getComputedStyle(logo).backgroundImage;
  return image && /^url\(/.test(image) ? image : '';
}

function tintLogos(watch) {
  for (const logo of document.querySelectorAll(LOGO_SELECTOR)) {
    watch(logo);
    const image = logoImage(logo);
    let layer = logo.querySelector(`:scope > .${LAYER_CLASS}`);
    if (!image) {
      layer?.remove();
      continue;
    }
    if (!layer) {
      layer = document.createElement('span');
      layer.className = LAYER_CLASS;
      layer.setAttribute('aria-hidden', 'true');
      logo.append(layer);
    }
    if (layer.style.backgroundImage !== image) layer.style.backgroundImage = image;
  }
}

export function createLogoTint() {
  let observer = null;
  let timer = 0;
  // Logos are few: watch their own style attribute rather than every style change on the page.
  let watched = new WeakSet();

  function watch(logo) {
    if (watched.has(logo)) return;
    watched.add(logo);
    observer?.observe(logo, { attributes: true, attributeFilter: ['style'] });
  }
  function run() {
    timer = 0;
    ensureDefs();
    tintLogos(watch);
  }
  function schedule() {
    if (!timer) timer = beforeNextPaint(run);
  }

  return {
    start() {
      if (observer) return;
      observer = new MutationObserver(schedule);
      observer.observe(document.documentElement, { childList: true, subtree: true });
      schedule();
    },
    stop() {
      observer?.disconnect();
      observer = null;
      watched = new WeakSet();
      cancelBeforeNextPaint(timer);
      timer = 0;
      document.querySelectorAll(`.${LAYER_CLASS}`).forEach((el) => el.remove());
      document.getElementById(DEFS_ID)?.remove();
    },
  };
}
