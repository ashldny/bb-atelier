// Both tab groups use the same ARIA and keyboard behavior.
export function initTabGroup(buttonSelector, panelSelector, attribute, initial) {
  const buttons = [...document.querySelectorAll(buttonSelector)];
  const panels = [...document.querySelectorAll(panelSelector)];
  function activate(button, focus = false) {
    buttons.forEach((item) => {
      const selected = item === button;
      item.classList.toggle('active', selected);
      item.setAttribute('aria-selected', String(selected));
      item.tabIndex = selected ? 0 : -1;
      item.id ||= `nav-${item.dataset[attribute]}`;
    });
    panels.forEach((panel) => {
      const selected = panel.dataset[attribute] === button.dataset[attribute];
      panel.classList.toggle('active', selected);
      panel.hidden = !selected;
      // A panel without a tab (About, opened from the header) keeps its own label.
      if (buttons.some((item) => item.dataset[attribute] === panel.dataset[attribute]))
        panel.setAttribute('aria-labelledby', `nav-${panel.dataset[attribute]}`);
    });
    // Slide the group's indicator (line or pill) under the active tab. Index-based CSS
    // math keeps it correct even while the group sits in a hidden panel.
    const nav = button.parentElement;
    delete nav.dataset.idle;
    nav.style.setProperty('--tab-count', String(buttons.length));
    nav.style.setProperty('--tab-index', String(buttons.indexOf(button)));
    if (focus) button.focus();
    document.dispatchEvent(
      new CustomEvent('bb-tab-change', {
        detail: { group: attribute, value: button.dataset[attribute] },
      })
    );
  }
  buttons.forEach((button, index) => {
    button.addEventListener('click', () => activate(button));
    button.addEventListener('keydown', (event) => {
      const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
      if (!keys.includes(event.key)) return;
      event.preventDefault();
      const next =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? buttons.length - 1
            : (index + (event.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
      activate(buttons[next], true);
    });
  });
  activate(buttons.find((button) => button.dataset[attribute] === initial) || buttons[0]);
  return {
    activate,
    get active() {
      return buttons.find((button) => button.classList.contains('active'));
    },
  };
}

// About opens from the info button beside the header logo. While it shows, no tab is
// selected; any tab (or the button again) brings the tabs back.
function initAbout(tabs) {
  const opener = document.getElementById('aboutBtn');
  const panel = document.getElementById('tab-about');
  if (!opener || !panel) return;
  let previous = null;
  function setOpen(open) {
    opener.setAttribute('aria-expanded', String(open));
    opener.classList.toggle('active', open);
  }
  opener.addEventListener('click', () => {
    if (!panel.hidden) {
      tabs.activate(previous || document.querySelector('.tab-btn'));
      return;
    }
    previous = tabs.active;
    document.querySelectorAll('.tab-btn').forEach((button) => {
      button.classList.remove('active');
      button.setAttribute('aria-selected', 'false');
    });
    document.querySelectorAll('.tab-content').forEach((item) => {
      item.classList.toggle('active', item === panel);
      item.hidden = item !== panel;
    });
    document.querySelector('.tab-nav').dataset.idle = '';
    setOpen(true);
  });
  document.addEventListener('bb-tab-change', (event) => {
    if (event.detail.group === 'tab') setOpen(false);
  });
}

export function initTabs(initial = 'theme') {
  initAbout(initTabGroup('.tab-btn', '.tab-content', 'tab', initial));
  document.addEventListener('bb-tab-change', (event) => {
    if (event.detail.group === 'tab')
      chrome.storage.local.set({ activeTab: event.detail.value }).catch(() => {});
  });
}
