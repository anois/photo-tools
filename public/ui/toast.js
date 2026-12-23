/* photo-tools — one short message on the photo.
 *
 * Every message owns its time: no caller has to clear it, and nothing old can
 * close something newer. A message about a step that undo can take back gets
 * an Undo button. The caller can add a button of its own.
 */
(function () {
  'use strict';

  const T = (key, vars) => window.I18N.t(key, vars);
  const SHORT_MS = 3000;
  const LONG_MS = 6000;         // errors, 'long' messages, anything with a button
  const BUSY_DELAY_MS = 300;    // quick work shows nothing

  const UNDOABLE = new Set([
    'status.appliedFrame', 'status.appliedFrameSome', 'status.appliedExif',
    'status.ratioAll', 'status.presetApplied', 'status.presetAppliedAll', 'status.presetAppliedSome',
    'status.photoRemoved', 'status.photosRemoved', 'status.photoReset',
    'status.sealRemoved', 'status.customBgRemoved', 'status.collagePartnerRemoved'
  ]);

  // newest(): the last undo step or null. undo(): takes it back.
  function createToast({ el, newest, undo }) {
    const text = el.querySelector('.toast-text');
    const button = el.querySelector('.toast-undo');
    const own = el.querySelector('.toast-action');
    let message = null;   // on screen: { key, vars, mode, action, step, at }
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
      own.hidden = !message.action;
      own.textContent = message.action ? T(message.action.key, message.action.vars) : '';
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
      else hideAfter(next.mode || next.action ? LONG_MS : SHORT_MS);
    }
    function drop() {
      waiting = null;
      clearTimeout(busyTimer);
    }

    // mode: 'busy' stays until the next message or settle(), 'err', 'long', or none.
    // action: a button, { key, vars, run }
    function show(key, mode, vars, action = null) {
      const next = { key, vars, mode, action, step: null };
      if (mode === 'busy' && message?.mode !== 'busy') {
        if (!waiting) busyTimer = setTimeout(() => present(waiting), BUSY_DELAY_MS);
        waiting = next;
        return;
      }
      present(next);
      // The step is recorded once the caller is done. The same newest step as
      // before means that nothing changed, so there is nothing to take back.
      const before = newest();
      setTimeout(() => {
        next.at = newest();
        if (message !== next || !UNDOABLE.has(key) || !next.at || next.at === before) return;
        next.step = next.at;
        repaint();
        hideAfter(LONG_MS);
      });
    }

    button.addEventListener('click', undo);
    own.addEventListener('click', () => {
      const { run } = message.action;
      hide();
      run();
    });

    return {
      show,
      repaint,
      // The undo keys mean the message on screen, when it has an undo of its own.
      pressUndo() {
        if (message?.action?.key !== 'history.undo') return false;
        own.click();
        return true;
      },
      takeBack(key) { if (message?.key === key) hide(); },   // it is no longer true
      settle() { drop(); if (message?.mode === 'busy') hide(); },
      // With another step on top, the buttons would act on something else.
      stepsChanged() {
        if (!message || message.at === undefined || message.at === newest()) return;
        message.step = message.action = null;
        repaint();
      }
    };
  }

  window.createToast = createToast;
})();
