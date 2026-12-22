/* photo-tools — one short message on the photo.
 *
 * Every message owns its time: no caller has to clear it, and nothing old can
 * close something newer. A message about a step that undo can take back gets
 * an Undo button.
 */
(function () {
  'use strict';

  const T = (key, vars) => window.I18N.t(key, vars);
  const SHORT_MS = 3000;
  const LONG_MS = 6000;         // errors, 'long' messages, anything with a button
  const BUSY_DELAY_MS = 300;    // quick work shows nothing

  const UNDOABLE = new Set([
    'status.appliedFrame', 'status.appliedExif', 'status.presetApplied',
    'status.photoRemoved', 'status.photoReset',
    'status.sealRemoved', 'status.customBgRemoved', 'status.collagePartnerRemoved'
  ]);

  // newest(): the last undo step or null. undo(): takes it back.
  function createToast({ el, newest, undo }) {
    const text = el.querySelector('.toast-text');
    const button = el.querySelector('.toast-undo');
    let message = null;   // on screen: { key, vars, mode, step }
    let waiting = null;   // busy, not on screen yet
    let hideTimer = 0, busyTimer = 0;

    // The key is kept, so a change of language repaints the message. A text
    // that is no key (an error from the browser) stays as it is.
    function repaint() {
      if (!message) return;
      text.textContent = T(message.key, message.vars);
      el.classList.toggle('busy', message.mode === 'busy');
      el.classList.toggle('err', message.mode === 'err');
      button.hidden = !message.step;
    }
    function hide() {
      message = null;
      clearTimeout(hideTimer);
      el.hidden = true;
      el.hidePopover?.();
    }
    function hideAfter(ms) {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(hide, ms);
    }
    function present(next) {
      drop();
      message = next;
      el.hidden = false;
      // Shown again each time: that puts it above a dialog opened since.
      if (el.showPopover) { el.hidePopover(); el.showPopover(); }
      repaint();
      if (next.mode === 'busy') clearTimeout(hideTimer);
      else hideAfter(next.mode ? LONG_MS : SHORT_MS);
    }
    function drop() {
      waiting = null;
      clearTimeout(busyTimer);
    }

    // mode: 'busy' stays until the next message or settle(), 'err', 'long', or none.
    function show(key, mode, vars) {
      const next = { key, vars, mode, step: null };
      if (mode === 'busy' && message?.mode !== 'busy') {
        if (!waiting) busyTimer = setTimeout(() => present(waiting), BUSY_DELAY_MS);
        waiting = next;
        return;
      }
      present(next);
      if (!UNDOABLE.has(key)) return;
      // The step is recorded once the caller is done. The same newest step as
      // before means that nothing changed, so there is nothing to take back.
      const before = newest();
      setTimeout(() => {
        const step = newest();
        if (message !== next || !step || step === before) return;
        next.step = step;
        repaint();
        hideAfter(LONG_MS);
      });
    }

    button.addEventListener('click', undo);

    return {
      show,
      repaint,
      settle() { drop(); if (message?.mode === 'busy') hide(); },
      // With another step on top, the button would take back something else.
      stepsChanged() {
        if (!message?.step || message.step === newest()) return;
        message.step = null;
        repaint();
      }
    };
  }

  window.createToast = createToast;
})();
