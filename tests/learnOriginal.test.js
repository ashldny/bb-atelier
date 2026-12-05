import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { darkInlineSelector } from '../src/theme/inlineInk.js';
import { buildLearnOriginalCss } from '../src/theme/learnOriginalCss.js';
import { buildCloseButtonsCss } from '../src/theme/closeButtonsCss.js';
import { derivePalette } from '../src/theme/palette.js';

test('pasted inline black is matched unless the element sets its own fill', () => {
  const { document } = new JSDOM(`<body id="learn-oe-body">
    <span id="black" style="color:#000000;">a</span>
    <h3 id="transparent" style="color:#000000; cursor: default; background: transparent">b</h3>
    <span id="filled" style="color:#000000; background-color: #ffff00">c</span>
    <span id="blue" style="color:#0000ff">d</span>
  </body>`).window;
  const matches = [...document.querySelectorAll(darkInlineSelector('#learn-oe-body'))].map(
    (element) => element.id
  );
  assert.deepEqual(matches, ['black', 'transparent']);
});

test('Learn Original and close-button CSS use theme tokens only', () => {
  for (const css of [buildLearnOriginalCss(), buildCloseButtonsCss()]) {
    assert.match(css, /var\(--/);
    assert.doesNotMatch(css, /muiltr-|makeStyles|\.css-\d/);
  }
});

test('third-party icon filter follows the page text only on dark pages', () => {
  assert.equal(
    derivePalette('#1a1a1a', '#670d2f', null, '#e0e0e0').overrides['--page-icon-filter'],
    'brightness(0) invert(0.88)'
  );
  assert.equal(derivePalette('#ffffff', '#670d2f', null).overrides['--page-icon-filter'], 'none');
});

test('institution embeds blend onto the exact page colour only on dark pages', () => {
  const dark = derivePalette('#1a1a1a', '#670d2f', null, '#e0e0e0').overrides;
  assert.equal(dark['--page-embed-backdrop'], '#e5e5e5');
  assert.equal(dark['--page-embed-blend'], 'difference');
  assert.equal(dark['--page-embed-filter'], 'hue-rotate(180deg)');
  const light = derivePalette('#ffffff', '#670d2f', null).overrides;
  assert.equal(light['--page-embed-blend'], 'normal');
  assert.equal(light['--page-embed-filter'], 'none');
});
