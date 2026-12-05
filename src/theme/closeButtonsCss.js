// ═════════════════════════════════════════════════════════
//  Bb Atelier — One close (X) button design everywhere (Tier 2)
//
//  Blackboard draws its close buttons several ways: a dark rounded square
//  with an SVG X in content headers, a bare "×" glyph with a maroon
//  -webkit-text-stroke on side panels, a folded-ribbon tab on peek panels,
//  and library icon buttons in MUI and Fluent UI dialogs. They all become the
//  same control: a rounded square in the accent, a thin light outline and a
//  white X.
//
//  Hooks (read from the live site; no hashed classes):
//    • button[data-analytics-id$=".header.exit"] — content header Exit (SVG X)
//    • .bb-offcanvas-panel .bb-close — side panel and peek panel X ("×" glyph)
//    • MUI IconButton / Fluent UI close buttons — stable library classes,
//      MUI only when its aria-label says Close
//  !important: the CDN and hashed CSS-in-JS rules (and their Tier 3 mirrors)
//  win otherwise.
// ═════════════════════════════════════════════════════════

const PANEL_X = '.bb-offcanvas-panel-wrap > .bb-close-offset > .bb-close';
const CLOSE_BUTTONS = [
  'button[data-analytics-id$=".header.exit"]',
  PANEL_X,
  'button.MuiIconButton-root:is([aria-label="Close" i], [aria-label^="Close " i])',
  '.ms-Panel-closeButton',
  '.ms-Dialog-button--close',
].join(',\n');

export function buildCloseButtonsCss() {
  return `
:is(${CLOSE_BUTTONS}) {
  box-sizing: border-box !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  width: 32px !important;
  height: 32px !important;
  min-width: 32px !important;
  padding: 0 !important;
  border: 1px solid rgb(255 255 255 / 0.4) !important;
  border-radius: 7px !important;
  background: var(--accent-surface) !important;
  box-shadow: 0 1px 3px rgb(0 0 0 / 0.25) !important;
  color: #ffffff !important;
  -webkit-text-fill-color: #ffffff !important;
  -webkit-text-stroke: 0 transparent !important;
  text-shadow: none !important;
  opacity: 1 !important;
}
:is(${CLOSE_BUTTONS}) :is(svg, i, span) {
  color: #ffffff !important;
  fill: currentColor;
}
:is(${CLOSE_BUTTONS}) svg {
  width: 18px !important;
  height: 18px !important;
}
:is(${CLOSE_BUTTONS}):is(:hover, :focus-visible) {
  background: color-mix(in srgb, var(--accent-surface), #000000 18%) !important;
  border-color: rgb(255 255 255 / 0.65) !important;
}
:is(${CLOSE_BUTTONS}):focus-visible {
  outline: 2px solid var(--accent-on-page) !important;
  outline-offset: 2px !important;
}
/* Side/peek panel X: its "×" is a small text glyph (and peek panels hang a folded
   ribbon off ::after). Hide the glyph and draw the same two-stroke X as the SVG icons. */
${PANEL_X} {
  font-size: 0 !important;
}
${PANEL_X}::before,
${PANEL_X}::after {
  content: '' !important;
  display: block !important;
  position: absolute !important;
  left: 50% !important;
  top: 50% !important;
  width: 16px !important;
  height: 2px !important;
  margin: 0 !important;
  border: 0 !important;
  border-radius: 1px !important;
  background: #ffffff !important;
  transform: translate(-50%, -50%) rotate(45deg) !important;
}
${PANEL_X}::after {
  transform: translate(-50%, -50%) rotate(-45deg) !important;
}
`;
}
