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
  frame.src = src;
  document.body.append(frame);
}
