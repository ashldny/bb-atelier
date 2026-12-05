// ═════════════════════════════════════════════════════════
//  Bb Atelier — Pasted near-black inline text colours
//
//  Instructors paste text from Word or Docs, and Learn Original's editor writes
//  their colour choice inline (style="color:#000000;"). On a dark theme that text
//  disappears. These selectors match only near-black inline colours, exactly (with
//  or without spaces/semicolon) so "#000" never catches "#0000ff". Elements that
//  set their own inline background fill keep their colours: the pair was chosen together.
// ═════════════════════════════════════════════════════════

const DARK_INLINE = [
  'color: rgb(0, 0, 0)',
  'color:rgb(0,0,0)',
  'color: #000000',
  'color:#000000',
  'color: #000;',
  'color:#000;',
  'color: black',
  'color:black',
  'windowtext',
  'color: rgb(33, 33, 33)',
  'color: #212121',
  'color: rgb(34, 34, 34)',
  'color: #222222',
  'color: rgb(38, 38, 38)',
  'color: #262626',
  'color: rgb(51, 51, 51)',
  'color: #333333',
];
const DARK_INLINE_ENDINGS = ['color: #000', 'color:#000', 'color: #333', 'color:#333'];
// A real inline fill (not Learn's own "background: transparent").
const OWN_BACKGROUND = [
  'background-color',
  'background: #',
  'background:#',
  'background: rgb',
  'background:rgb',
  'background: white',
  'background:white',
]
  .map((value) => `:not([style*="${value}" i])`)
  .join('');

/**
 * Selector for descendants of `scope` whose inline style sets a near-black text colour.
 * @param {string} scope a selector for the containers whose pasted text should follow the theme
 */
export function darkInlineSelector(scope) {
  const contains = DARK_INLINE.map((value) => `[style*="${value}" i]`);
  const endings = DARK_INLINE_ENDINGS.map((value) => `[style$="${value}" i]`);
  return `${scope} :is(${[...contains, ...endings].join(', ')})${OWN_BACKGROUND}`;
}
