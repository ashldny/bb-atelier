// Fallback reader for Qwickly records that a plain fetch could not reach. Each link is
// loaded in a hidden iframe inside an offscreen document: it follows the Blackboard
// sign-in hand-off like a click does, but the user never sees a tab. A content script,
// registered only while reading, sends the finished record page back.
import { parseQwicklyPage } from '../utils/attendance.js';

const FRAME_TIMEOUT = 25000;
const READER_ID = 'bb-atelier-qwickly-reader';
const HEADER_RULE_ID = 4801;
const RECORD_URL = /^https:\/\/[^/]*qwickly\.tools\/attendance\/takerecord\/\?(?:.*&)?code=/;

async function closeOffscreen() {
  const open = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (open.length) await chrome.offscreen.closeDocument().catch(() => {});
}

/**
 * Only for frames with no tab (the offscreen document): drop the headers that would stop
 * Blackboard's hand-off or Qwickly from loading inside a frame.
 */
async function allowFraming(domain) {
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [HEADER_RULE_ID],
    addRules: [
      {
        id: HEADER_RULE_ID,
        priority: 1,
        action: {
          type: 'modifyHeaders',
          responseHeaders: [
            { header: 'x-frame-options', operation: 'remove' },
            { header: 'content-security-policy', operation: 'remove' },
          ],
        },
        condition: {
          requestDomains: ['qwickly.tools', domain],
          resourceTypes: ['sub_frame'],
          tabIds: [chrome.tabs.TAB_ID_NONE],
        },
      },
    ],
  });
}

async function setUp(domain) {
  await closeOffscreen();
  await allowFraming(domain);
  const registered = await chrome.scripting.getRegisteredContentScripts({ ids: [READER_ID] });
  if (!registered.length)
    await chrome.scripting.registerContentScripts([
      {
        id: READER_ID,
        matches: ['https://*.qwickly.tools/attendance/takerecord/*'],
        js: ['src/content/qwicklyReader.js'],
        runAt: 'document_idle',
        allFrames: true,
        persistAcrossSessions: false,
      },
    ]);
}

async function tearDown() {
  await closeOffscreen();
  await chrome.scripting.unregisterContentScripts({ ids: [READER_ID] }).catch(() => {});
  await chrome.declarativeNetRequest
    .updateSessionRules({ removeRuleIds: [HEADER_RULE_ID] })
    .catch(() => {});
}

/** The record page the reader script sends from the hidden frame. */
function waitForPage() {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const error = new Error('Qwickly took too long');
      error.timedOut = true;
      finish(error);
    }, FRAME_TIMEOUT);
    function finish(error, page) {
      clearTimeout(timer);
      chrome.runtime.onMessage.removeListener(listener);
      if (error) reject(error);
      else resolve(page);
    }
    function listener(message, sender) {
      if (message?.action !== 'qwicklyPage' || sender.id !== chrome.runtime.id || sender.tab)
        return;
      const href = String(message.href || '');
      if (!RECORD_URL.test(href)) return;
      finish(null, { href, html: String(message.html || '') });
    }
    chrome.runtime.onMessage.addListener(listener);
  });
}

/**
 * Read each [courseId, url] in a hidden frame, one at a time.
 * @param {(url: string, html: string) => string} describe the failure note for a page
 * @returns {Promise<Map<string, { record: object|null, reason: string }>>}
 */
export async function readInFrames(urls, domain, describe) {
  const results = new Map();
  let stuck = null;
  try {
    await setUp(domain);
    for (const [courseId, url] of urls) {
      // When one record never loaded (sign-in did not carry through), the rest will not
      // either: do not wait another 25 seconds per course.
      if (stuck) {
        results.set(courseId, { record: null, reason: `frame: ${stuck}` });
        continue;
      }
      try {
        // Listen before loading so a fast redirect chain cannot finish unseen.
        const loaded = waitForPage();
        await closeOffscreen();
        await chrome.offscreen.createDocument({
          url: `offscreen.html?src=${encodeURIComponent(url)}`,
          reasons: ['IFRAME_SCRIPTING'],
          justification: 'Read the attendance record from Qwickly without opening a tab.',
        });
        const { href, html } = await loaded;
        results.set(courseId, {
          record: parseQwicklyPage(html),
          reason: `frame: ${describe(href, html)}`,
        });
      } catch (error) {
        results.set(courseId, { record: null, reason: `frame: ${error.message}` });
        if (error.timedOut) stuck = error.message;
      }
    }
  } catch (error) {
    for (const [courseId] of urls)
      if (!results.has(courseId))
        results.set(courseId, { record: null, reason: `frame: ${error.message}` });
  } finally {
    await tearDown();
  }
  return results;
}
