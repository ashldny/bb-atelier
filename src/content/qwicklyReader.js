// Registered by the background worker only while it reads attendance. Runs on Qwickly
// record pages, but reports only from the hidden frame in the extension's own offscreen
// document, never from a page the user opened.
(() => {
  const origin = new URL(chrome.runtime.getURL('')).origin;
  const ancestors = location.ancestorOrigins || [];
  if (window === window.top || ancestors[ancestors.length - 1] !== origin) return;
  if (!/[?&]code=/.test(location.search)) return; // still on the sign-in hand-off
  const send = () =>
    chrome.runtime.sendMessage({
      action: 'qwicklyPage',
      href: location.href,
      html: document.documentElement.outerHTML,
    });
  if (document.readyState === 'complete') send();
  else window.addEventListener('load', send, { once: true });
})();
