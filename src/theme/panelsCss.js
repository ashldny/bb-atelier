// ═════════════════════════════════════════════════════════
//  Bb Atelier — Content headers, side panels & instructor text (Tier 2)
//
//  Read from the live site (assignment overview, submission view, Grade and
//  Feedback panel). These surfaces either take their colour from cross-origin
//  CDN rules Tier 3 cannot read, or from hashed rules Tier 3 remaps the wrong
//  way (#262626 bars read as "dark emphasis" and become the accent).
//
//  Hooks (no hashed classes):
//    • content-page-header header — assignment/test bar with breadcrumbs + Exit
//    • .base-header .base-header-select — narrow-window page title dropdown (CDN colour)
//    • header.black-panel-header — submission panel title bar (CDN black title)
//    • .ltipc-item .image-wrapper — Books & Course Tools icon frame (CDN #e5e5e5)
//    • .module-wrapper .html-editor > iframe — institution page HTML modules (S3 iframe)
//    • .submission-card .panel — "Your Grade" box in Grade and Feedback (CDN #f5f5f5)
//    • .ql-editor.bb-editor, .vtbegenerated — instructor-written rich text
//  !important: the CDN and hashed CSS-in-JS rules (and their Tier 3 mirrors)
//  win otherwise.
// ═════════════════════════════════════════════════════════

import { darkInlineSelector } from './inlineInk.js';

const CONTENT_HEADER = 'content-page-header header';
const PANEL_HEADER = 'header.black-panel-header';
const RICH_TEXT = ':is(.ql-editor.bb-editor, .vtbegenerated)';

export function buildPanelsCss() {
  return `
/* Assignment/test header bar and submission title bar: the navbar's colours,
   with its own text colour on every title, crumb and icon inside. */
${CONTENT_HEADER},
${PANEL_HEADER} {
  background-color: var(--navbar-bg) !important;
  border-bottom-color: var(--navbar-bg-darker) !important;
  color: var(--navbar-text) !important;
}
${CONTENT_HEADER} :is(h1, h2, h3, p, span, a, li, nav, ol, button),
${PANEL_HEADER} :is(h1, h2, h3, p, span, a, button) {
  color: var(--navbar-text) !important;
}

/* Narrow windows: the page title becomes a dropdown in the top bar (.base-header-select,
   shown below Ultra's large breakpoint). Its label comes out black on the themed bar, so
   it takes the page text; the open list keeps its own colours. */
.base-header .base-header-select :is(.select-wrapper, .filter-wrapper),
.base-header .base-header-select .select-wrapper > :not(.f-dropdown) {
  color: var(--page-text-1) !important;
}

/* Close (X) buttons in these bars and panels: see closeButtonsCss.js. */

/* Books & Course Tools panel: each tool icon sits in a frame with a literal #e5e5e5
   CDN border, harsh on dark pages. The page's own hairline instead. */
.ltipc-item .image-wrapper {
  border-color: var(--page-border) !important;
}

/* Institution page HTML modules ("Safety and Security Instructions", "Academic
   Integrity"): white pages in a cross-origin iframe (S3) the content script cannot
   reach. On dark themes the frame is difference-blended onto the page colour's inverse
   (see --page-embed-* in palette.js). The blend and the filter must sit on different
   elements: Chrome drops both when a cross-origin iframe carries them together. */
.module-wrapper .html-editor:has(> iframe) {
  isolation: isolate;
  background-color: var(--page-embed-backdrop);
  filter: var(--page-embed-filter);
}
.module-wrapper .html-editor > iframe {
  mix-blend-mode: var(--page-embed-blend);
}

/* Grade and Feedback: the "Your Grade" box sits on the panel, not on white. */
.submission-card .panel {
  background-color: var(--page-bg-lighter) !important;
  border-color: var(--page-border) !important;
  color: var(--page-text-1) !important;
}
.submission-card .panel.clickable-panel:is(:hover, :focus-within) {
  background-color: var(--page-bg-hover) !important;
}
.submission-card .panel .name,
.submission-card .panel .name * {
  color: var(--page-text-2) !important;
}

/* Instructions and descriptions: pasted near-black text follows the theme's text
   colour. Deliberate colours (red warnings, links, highlights) are left alone. */
${darkInlineSelector(RICH_TEXT)} {
  color: var(--page-text-1) !important;
}
`;
}
