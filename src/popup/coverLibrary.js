import { imageSizeLimit, validateFileSize, sanitizeUrl } from '../utils/sanitization.js';
import { updateStored } from '../utils/storage.js';
import { showToast } from '../utils/ui.js';
import { confirmDialog } from './dialog.js';

export async function readImage(file) {
  if (!/^image\/(png|jpe?g|gif|webp|avif)$/i.test(file.type))
    throw new Error('Choose a PNG, JPG, GIF, WebP or AVIF image.');
  const limit = imageSizeLimit(file.type);
  if (!validateFileSize(file.size, limit))
    throw new Error(`Choose an image under ${limit / (1024 * 1024)} MB.`);
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read this image. Try another file.'));
    reader.readAsDataURL(file);
  });
  return dataUrl;
}

export function addToLibrary(dataUrl) {
  return updateStored('local', 'coverLibrary', (items = []) =>
    items.some((item) => item.dataUrl === dataUrl)
      ? items
      : [...items, { id: crypto.randomUUID(), dataUrl }]
  );
}

const SVG = 'http://www.w3.org/2000/svg';
function closeIcon() {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', 'M18 6 6 18M6 6l12 12');
  svg.appendChild(path);
  return svg;
}

// The library is one sideways-scrolling row under the cover editor, led by an Add tile.
export function initCoverLibrary(getCourse, saveCover) {
  let library = [];
  const strip = document.getElementById('libraryStrip');
  function render() {
    const grid = document.getElementById('libraryGrid');
    grid.replaceChildren();
    document.getElementById('clearLibraryBtn').disabled = !library.length;
    if (!library.length) {
      const empty = document.createElement('p');
      empty.className = 'library-empty';
      empty.textContent = 'Save images here to reuse them on any course.';
      grid.appendChild(empty);
      return;
    }
    library.forEach((item, index) => {
      const url = sanitizeUrl(item.dataUrl, { imageOnly: true });
      if (!url) return;
      const wrapper = document.createElement('div');
      wrapper.className = 'library-item';
      wrapper.setAttribute('role', 'listitem');
      const choose = document.createElement('button');
      choose.type = 'button';
      choose.className = 'library-choose';
      choose.setAttribute('aria-label', `Use image ${index + 1} as cover`);
      const image = document.createElement('img');
      image.src = url;
      image.alt = '';
      image.loading = 'lazy';
      choose.appendChild(image);
      choose.addEventListener('click', async () => {
        if (!getCourse()) return showToast('Select a course first.', 'error');
        await saveCover(url);
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'remove-library';
      remove.title = 'Remove from library';
      remove.setAttribute('aria-label', `Remove image ${index + 1} from library`);
      remove.appendChild(closeIcon());
      remove.addEventListener('click', () =>
        updateStored('local', 'coverLibrary', (items = []) =>
          items.filter((entry) => entry.id !== item.id)
        ).catch(() => showToast('Could not remove the image.', 'error'))
      );
      wrapper.append(choose, remove);
      grid.appendChild(wrapper);
    });
  }
  // A mouse wheel scrolls the row sideways while it can; at either end the page scrolls.
  strip.addEventListener(
    'wheel',
    (event) => {
      if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      const max = strip.scrollWidth - strip.clientWidth;
      const next = Math.min(max, Math.max(0, strip.scrollLeft + event.deltaY));
      if (next === strip.scrollLeft) return;
      strip.scrollLeft = next;
      event.preventDefault();
    },
    { passive: false }
  );
  chrome.storage.local.get('coverLibrary').then((data) => {
    library = data.coverLibrary || [];
    render();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.coverLibrary) {
      const next = changes.coverLibrary.newValue || [];
      const added = next.length > library.length;
      library = next;
      render();
      // New images go on the end of the row: bring them into view.
      if (added) strip.scrollLeft = strip.scrollWidth;
    }
  });
  const input = document.getElementById('libraryUpload');
  document.getElementById('uploadLibraryBtn').addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const files = [...input.files];
    input.value = '';
    for (const file of files) {
      try {
        await addToLibrary(await readImage(file));
      } catch (error) {
        showToast(error.message, 'error');
      }
    }
  });
  document.getElementById('clearLibraryBtn').addEventListener('click', async () => {
    if (!library.length) return;
    const confirmed = await confirmDialog({
      title: 'Clear the image library?',
      message:
        'All saved images will be removed. Covers already set on your courses stay as they are.',
      confirmLabel: 'Clear library',
    });
    if (!confirmed) return;
    await chrome.storage.local.set({ coverLibrary: [] });
  });
}
