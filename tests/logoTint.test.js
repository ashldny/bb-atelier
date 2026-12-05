import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createLogoTint } from '../src/content/logoTint.js';

test('the logo tint layer follows the logo Blackboard sets later', async () => {
  const { window } = new JSDOM(
    '<body><div class="banner__logo" style="background-image: url(&quot;placeholder.png&quot;)"></div></body>'
  );
  for (const key of ['document', 'getComputedStyle', 'MutationObserver', 'Node'])
    globalThis[key] =
      key === 'getComputedStyle' ? window.getComputedStyle.bind(window) : window[key];
  const tick = () => new Promise((resolve) => setTimeout(resolve, 40));
  const logo = window.document.querySelector('.banner__logo');
  const layer = () => logo.querySelector('.bb-logo-knockout');
  const tint = createLogoTint();
  try {
    tint.start();
    await tick();
    assert.match(layer().style.backgroundImage, /placeholder\.png/);

    logo.style.backgroundImage = 'url("logo.png")';
    await tick();
    assert.match(layer().style.backgroundImage, /logo\.png/);
    assert.equal(logo.querySelectorAll('.bb-logo-knockout').length, 1);

    logo.style.backgroundImage = '';
    await tick();
    assert.equal(layer(), null);
  } finally {
    tint.stop();
    for (const key of ['document', 'getComputedStyle', 'MutationObserver', 'Node'])
      delete globalThis[key];
  }
});
