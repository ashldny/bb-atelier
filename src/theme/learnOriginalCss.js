// ═════════════════════════════════════════════════════════
//  Bb Atelier — Learn Original (old-UI courses) (Tier 2)
//
//  Past-semester courses open the classic Learn Original UI inside Ultra
//  (/ultra/courses/<id>/cl/outline → iframe.classic-learn-iframe, same origin).
//  The content script runs there too (all_frames), and Tier 3 already remaps
//  its same-origin theme.css/shared.css. What is left, read from the live site:
//    • body text has no colour rule at all, so it falls back to black;
//    • course-menu panels are #333, which Tier 3 reads as a "dark emphasis
//      fill" and turns into the accent: the menu becomes a solid accent slab.
//      It is the old UI's sidebar, so it takes the navbar colours instead;
//    • headings and titles carry pasted inline black (style="color:#000000;");
//    • light literal box-shadows on buttons and My Grades totals (not a Tier 3 prop).
//
//  Hooks: #learn-oe-body (Learn Original's <body>), and its stable ids/classes
//  #courseMenuPalette, .navigationPane, .menuWrap, #pageTitleText,
//  .contentList, .announcementList, .portlet. No hashed classes.
//  !important where Learn's own theme.css uses ids or !important.
// ═════════════════════════════════════════════════════════

import { darkInlineSelector } from './inlineInk.js';

const BODY = '#learn-oe-body';
const MENU = `${BODY} #courseMenuPalette`;
// Collapsed panes are transparent on purpose (only the puller tab shows).
const MENU_PANELS = `${BODY} :is(.navigationPane:not(.navcollapsed), .navigationPane:not(.navcollapsed) :is(.menuWrap, .menuWrap-inner), #courseMenuPalette, #courseMenuPalette ul, #courseMenuPalette .navPaletteContent)`;

export function buildLearnOriginalCss() {
  return `
/* Learn Original: page text follows the theme (there is no site rule, so it was black). */
${BODY} {
  color: var(--page-text-1);
}
${BODY} :is(h1, h2, h3, h4, h5, h6, .moduleTitle, #pageTitleText) {
  color: var(--page-text-1);
}

/* Course menu: the old UI's sidebar, in the navbar's colours like Ultra's own. */
${MENU_PANELS} {
  background-color: var(--navbar-bg) !important;
}
/* Refresh / "Display Course Menu in a Window" buttons above the menu (#333 in theme.css,
   which Tier 3 turned into an accent strip): part of the sidebar, a step darker on hover. */
${MENU} ul.nav > li.secondaryButton > a {
  background-color: transparent !important;
  border-color: transparent !important;
}
${MENU} ul.nav > li.secondaryButton > a:is(:hover, :focus-visible) {
  background-color: var(--navbar-hover) !important;
}
${BODY} .navigationPane:not(.navcollapsed) {
  border-right: 1px solid var(--navbar-bg-darker) !important;
}
${MENU} :is(a, span, h3) {
  color: var(--navbar-text) !important;
}
${MENU} #courseMenuPalette_contents > li.divider {
  border-bottom-color: color-mix(in srgb, var(--navbar-text) 22%, var(--navbar-bg)) !important;
}
${MENU} #courseMenuPalette_contents > li > a {
  border-radius: 6px;
}
${MENU} #courseMenuPalette_contents > li > a:is(:hover, :focus-visible) {
  background-color: var(--navbar-hover) !important;
}
/* Learn rings every focused link (a:focus), so a mouse click flashes an outline until
   the next page loads. Keyboard focus keeps the hover fill above instead. */
${MENU} a:focus,
${MENU} a:focus-visible {
  outline: none !important;
}
/* Current page (marked by content/learnMenu.js): the accent fill Ultra uses for its own active sidebar item. */
${MENU} #courseMenuPalette_contents > li:is(.active, [data-bb-current]) > a {
  background-color: var(--accent-surface) !important;
  /* Ultra's light left marker: still visible when the sidebar is the accent colour.
     Square on the marker side so it sits flush with the sidebar's edge. */
  box-shadow: inset 3px 0 0 #ffffff;
  border-radius: 0 6px 6px 0;
}
${MENU} #courseMenuPalette_contents > li:is(.active, [data-bb-current]) > a * {
  color: #ffffff !important;
}

/* Buttons and grade totals: Learn draws them with literal light box-shadows
   (#dadada button ring, #e2f9fe glow on My Grades' calculated rows), which Tier 3
   does not remap: a hairline ring and a raised surface instead. */
${BODY} :is(.genericButton, .actionMenuButton) {
  box-shadow: inset 0 0 0 1px var(--page-border) !important;
}
/* Text fields keep the browser's white default (no site rule): page-toned instead. */
${BODY} :is(input:not([type]), input[type='text'], input[type='search'], input[type='number'], input[type='email'], input[type='password'], select, textarea) {
  background-color: var(--page-bg-lighter);
  color: var(--page-text-1);
  border-color: var(--page-border);
}
${BODY} .sortable_item_row.calculatedRow {
  box-shadow: none !important;
  background-color: var(--page-bg-lighter) !important;
}

/* Instructor-written titles and text with pasted inline black. */
${darkInlineSelector(BODY)} {
  color: var(--page-text-1) !important;
}
`;
}
