// Offscreen document: loads one Qwickly attendance link in a frame nobody sees.
// The background worker creates it with ?src=<link> and closes it once the page is read.
const src = new URLSearchParams(location.search).get('src') || '';

function isQwicklyLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && /(^|\.)qwickly\.tools$/.test(url.hostname);
  } catch {
    return false;
  }
}

if (isQwicklyLink(src)) {
  const frame = document.createElement('iframe');
  // No allow-popups / allow-top-navigation: whatever Blackboard's sign-in hand-off tries,
  // it can never open a tab or window while attendance is read in the background.
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
  frame.src = src;
  document.body.append(frame);
}
