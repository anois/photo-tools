/* photo-tools — the panel beside or below the photo.
 *
 * Which page is open and how high the panel is, the two menus, the Back
 * button, the on-screen keyboard, and moving through groups with the arrow
 * keys. Knows nothing about photos.
 */
(function () {
  'use strict';

  const TABS = ['edit', 'caption', 'stickers', 'collage'];
  const FIXED_HEIGHT = { export: 'high', crop: 'low' };
  const TEXT_FIELD = 'input:not([type=range]):not([type=checkbox]):not([type=color]):not([type=file]), select, textarea';
  const DRAG_PX = 24, PULL_PX = 40, EDGE_PX = 8;
  const KEYBOARD_PX = 120;   // less than this is a browser bar
  const ABOVE_PX = 6;        // over a control that was scrolled to
  const LIT_MS = 1200;

  // sideDock, phone: media queries, the same as in styles.css
  // hasPhotos(): something would be lost by leaving
  // leaving(): another page is about to open
  // back(): the Back button may first end something outside; true if it did
  // shown(page): it is open
  // say(key): shows a message
  function createPanel({ sideDock, phone, hasPhotos, leaving, back, shown, say }) {
    const root = document.getElementById('panel');
    const body = document.getElementById('panel-body');
    const tabBar = document.getElementById('panel-tabs');
    // Each has an arrow for the height and can be dragged up and down.
    const bars = [tabBar, root.querySelector('.panel-head[data-for="looks"]')];
    const data = document.body.dataset;
    const byKeys = () => data.nav === 'keys';

    // ─── Pages and heights ───────────────────────────────────────────────
    let page = 'edit';
    let height = 'low';      // only upright phones have two
    let before = null;       // what to go back to: { page, height }
    let croppedFrom = null;  // the page that crop was opened from: a tab, or another
    let opener = null;
    const scrolled = {};     // page → scroll position

    const twoHeights = () => phone.matches && !sideDock.matches;

    function paint() {
      const high = (FIXED_HEIGHT[page] || height) === 'high';
      data.page = page;
      data.panel = high ? 'high' : 'low';
      for (const b of root.querySelectorAll('.panel-size')) b.setAttribute('aria-expanded', high);
      for (const p of body.children) p.hidden = p.dataset.page !== page;
      for (const h of root.querySelectorAll('.panel-head')) h.hidden = h.dataset.for !== page;
      for (const t of tabBar.querySelectorAll('[role=tab]')) t.setAttribute('aria-selected', t.dataset.page === page);
    }
    function setHeight(next) {
      height = next;
      paint();
    }
    // There is more to do further down.
    function raise() { if (twoHeights()) setHeight('high'); }
    // keepHeight: from a page that is not a tab, too
    function show(next, { keepHeight = false } = {}) {
      if (next === page) return;
      leaving();
      closeMenu();
      scrolled[page] = body.scrollTop;
      const isTab = TABS.includes(next);
      if (!isTab && TABS.includes(page)) {
        before = { page, height };
        opener = document.activeElement;
      }
      if (next === 'crop') croppedFrom = page;
      if (isTab && before) {
        if (!keepHeight) height = before.height;
        before = null;
      }
      page = next;
      paint();
      body.scrollTop = scrolled[page] || 0;
      if (byKeys()) (isTab ? document.getElementById('tab-' + page) : document.getElementById('page-' + page)).focus();
      shown(page);
    }
    // Leaves a page that is not a tab. False when there is nothing to leave.
    function close() {
      if (!before) return false;
      show(page === 'crop' ? croppedFrom : before.page);
      if (byKeys() && !before && opener?.isConnected) opener.focus();
      return true;
    }
    // Opens the page of a control and scrolls to it: to its title, or only to
    // the control when there is no room for both. The panel keeps its height.
    let lit = null, litTimer = 0;
    function showControl(control, title) {
      show(control.closest('[data-page]').dataset.page, { keepHeight: true });
      const top = (e) => e.getBoundingClientRect().top;
      const above = title?.offsetParent && top(title) < top(control)
        && control.getBoundingClientRect().bottom - top(title) + 2 * ABOVE_PX <= body.clientHeight;
      body.scrollTop += top(above ? title : control) - top(body) - ABOVE_PX;
      clearTimeout(litTimer);
      lit?.classList.remove('is-lit');
      lit = title || null;
      if (!lit) return;
      void lit.offsetWidth;   // starts it again, also for the same one
      lit.classList.add('is-lit');
      litTimer = setTimeout(() => lit.classList.remove('is-lit'), LIT_MS);
    }

    let dragged = false;     // the click after a drag is no press
    let grip = null;
    for (const bar of bars) {
      bar.addEventListener('click', (e) => {
        if (dragged) return;
        const tab = e.target.closest('[role=tab]');
        if (tab && tab.dataset.page !== page) show(tab.dataset.page);
        else if (twoHeights() && (tab || e.target.closest('.panel-size'))) setHeight(height === 'high' ? 'low' : 'high');
      });
      bar.addEventListener('pointerdown', (e) => { grip = e.clientY; dragged = false; });
      bar.addEventListener('pointermove', (e) => {
        if (grip === null || Math.abs(e.clientY - grip) < DRAG_PX || !twoHeights()) return;
        setHeight(e.clientY < grip ? 'high' : 'low');
        grip = null;
        dragged = true;
      });
    }
    for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, () => { grip = null; });
    for (const b of root.querySelectorAll('.panel-close')) b.addEventListener('click', close);

    // Pulling the content down at its top lowers the panel.
    let pull = null;
    body.addEventListener('touchstart', (e) => {
      const free = e.touches.length === 1 && body.scrollTop <= 0 && !e.target.closest('input[type=range]');
      pull = free && twoHeights() && height === 'high' && !FIXED_HEIGHT[page] ? e.touches[0] : null;
    }, { passive: true });
    body.addEventListener('touchmove', (e) => {
      if (!pull) return;
      const dy = e.touches[0].clientY - pull.clientY;
      if (body.scrollTop > 0 || dy < 0) pull = null;
      else if (dy > PULL_PX && dy > 2 * Math.abs(e.touches[0].clientX - pull.clientX)) {
        pull = null;
        setHeight('low');
      }
    }, { passive: true });

    // ─── Menus ───────────────────────────────────────────────────────────
    let menu = null;         // { el, opener }

    // at: the button it belongs to, or a point { x, y }
    function openMenu(el, at, from = at) {
      closeMenu();
      el.hidden = false;
      menu = { el, opener: from };
      const w = el.offsetWidth, h = el.offsetHeight;
      const r = at.getBoundingClientRect?.() || { left: at.x, right: at.x + w, top: at.y, bottom: at.y };
      const left = r.left + w + EDGE_PX > innerWidth ? r.right - w : r.left;
      const end = innerHeight - EDGE_PX - (parseFloat(getComputedStyle(el).getPropertyValue('--safe-bottom')) || 0);
      const top = r.bottom + h > end ? r.top - h : r.bottom;
      el.style.left = Math.max(EDGE_PX, Math.min(left, innerWidth - w - EDGE_PX)) + 'px';
      el.style.top = Math.max(EDGE_PX, Math.min(top, end - h)) + 'px';
      if (from.hasAttribute('aria-haspopup')) from.setAttribute('aria-expanded', 'true');
      items(el)[0].focus();
    }
    function closeMenu() {
      if (!menu) return false;
      const { el, opener: from } = menu;
      const inside = el.contains(document.activeElement);
      menu = null;
      el.hidden = true;
      if (from.hasAttribute('aria-expanded')) from.setAttribute('aria-expanded', 'false');
      if (inside && from.isConnected) from.focus();
      return true;
    }
    function toggleMenu(el, button) {
      if (menu?.el === el) closeMenu();
      else openMenu(el, button);
    }
    // A button closes its own menu; a photo in the roll does not.
    document.addEventListener('pointerdown', (e) => {
      if (!menu || menu.el.contains(e.target)) return;
      if (!menu.opener.hasAttribute('aria-haspopup') || !menu.opener.contains(e.target)) closeMenu();
    }, true);
    // Closed before the entry acts, so that a dialog it opens gives the focus
    // back to the button and not to a hidden entry.
    document.addEventListener('click', (e) => {
      if (menu && menu.el.contains(e.target) && e.target.closest('button, a')) closeMenu();
    }, true);
    window.addEventListener('resize', closeMenu);

    // ─── Keys ────────────────────────────────────────────────────────────
    // A click leaves the focus on what was clicked. The arrow keys must not
    // act there until Tab says that the keyboard moves through the page.
    const GROUPS = '#panel [role=tablist], #panel [role=radiogroup], #thumb-rail, #gallery-grid';
    const items = (group) => [...group.querySelectorAll('button, a, [role=radio]')].filter((b) => !b.disabled && b.offsetParent);

    // Each group is one Tab stop: its chosen item, or the one with the focus.
    function oneStopPerGroup() {
      for (const group of document.querySelectorAll(GROUPS)) {
        const all = items(group);
        const stop = all.find((b) => b === document.activeElement)
          || all.find((b) => b.matches('[aria-current=true]'))   // of several selected photos the shown one
          || all.find((b) => b.matches('[aria-checked=true], [aria-selected=true]')) || all[0];
        for (const b of all) b.tabIndex = b === stop ? 0 : -1;
      }
    }
    document.addEventListener('pointerdown', () => { delete data.nav; }, true);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        closeMenu();
        data.nav = 'keys';
        oneStopPerGroup();
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const group = menu?.el.contains(e.target) ? menu.el : byKeys() ? e.target.closest?.(GROUPS) : null;
      const all = group ? items(group) : [];
      const at = all.indexOf(e.target);
      if (at < 0) return;
      const to = {
        ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1
      }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      all[(to + all.length) % all.length].focus();
    }, true);

    // ─── The on-screen keyboard ──────────────────────────────────────────
    // It may take half the screen. Then only the photo and the page are left,
    // inside what is still visible.
    let isTyping = false;
    // Where the panel was before the keyboard came: some browsers shrink the
    // page for it, and an upright tablet then counts as landscape.
    let beside = sideDock.matches;

    function typing(visible, top = 0) {
      isTyping = visible != null;
      if (!isTyping) {
        delete data.typing;
        window.scrollTo(0, 0);
        const field = document.activeElement;
        if (body.contains(field)) field.scrollIntoView({ block: 'nearest' });
        return;
      }
      data.typing = beside ? 'beside' : 'below';
      document.body.style.setProperty('--vvh', visible + 'px');
      document.body.style.setProperty('--vvt', top + 'px');
      reveal(document.activeElement);
    }
    function reveal(field) {
      if (!isTyping || !body.contains(field)) return;
      const row = (field.closest('.field-row, label') || field).getBoundingClientRect();
      const box = body.getBoundingClientRect();
      body.scrollTop += row.top - box.top - Math.max(0, (box.height - row.height) / 2);
    }
    const view = window.visualViewport;
    if (view) {
      const coarse = matchMedia('(pointer: coarse)');
      let full = 0, width = 0;
      // Off when the height comes back, not on blur: the panel must not jump
      // away under a finger that goes for the next control.
      const measure = () => {
        const now = view.height * view.scale;
        if (width !== innerWidth) { width = innerWidth; full = now; }
        full = Math.max(full, now);
        const covered = full - now > KEYBOARD_PX;
        if (!covered) beside = sideDock.matches;
        const field = document.activeElement;
        if (covered && (isTyping || (coarse.matches && body.contains(field) && field.matches(TEXT_FIELD)))) typing(view.height, view.offsetTop);
        else if (isTyping) typing(null);
      };
      measure();
      view.addEventListener('resize', measure);
      view.addEventListener('scroll', () => { if (isTyping) measure(); });
    }
    body.addEventListener('focusin', (e) => reveal(e.target));

    // ─── The Back button ─────────────────────────────────────────────────
    // Leaving the page loses the photos. One extra history entry catches the
    // first press; both entries are marked, because opening a link with a
    // hash also ends in popstate.
    let guarded = false;

    function guard() {
      if (guarded || !hasPhotos()) return;
      history.replaceState({ guard: 'under' }, '');
      history.pushState({ guard: 'top' }, '');
      guarded = true;
    }
    function goBack() {
      const dialog = [...document.querySelectorAll('dialog[open]')].at(-1);
      if (dialog) { dialog.requestClose?.(); return true; }
      if (closeMenu() || close() || back()) return true;
      if (!twoHeights() || height !== 'high') return false;
      setHeight('low');
      return true;
    }
    window.addEventListener('popstate', () => {
      if (!guarded || history.state?.guard !== 'under') return;
      guarded = false;
      if (!hasPhotos()) history.back();
      else if (goBack()) guard();
      else say('panel.leaving');
    });
    for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, guard, true);
    window.addEventListener('beforeunload', (e) => { if (hasPhotos()) e.preventDefault(); });

    paint();
    return {
      show, showControl, close, setHeight, raise, typing, openMenu, closeMenu, toggleMenu, guard,
      menuOpen: () => !!menu,
      page: () => page
    };
  }

  window.createPanel = createPanel;
})();
