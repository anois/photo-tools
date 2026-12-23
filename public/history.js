/* photo-tools — undo and redo.
 *
 * Controls don't report what they change. note() runs after every user action
 * (requestRender and renderRail in app.js call it), compares all photos with
 * the last known state and keeps whatever differs as one step. A change that
 * nobody noted is picked up with the next one, so it can't get lost or be
 * overwritten by an undo.
 *
 * A slot is what a photo looked like: { cfg, look, partners }. Slots are never
 * modified, and unchanged photos share theirs between states, so a long
 * history of a large roll stays small. File objects and data-URL strings are
 * kept by reference. In memory only; ends with the page.
 */
(function () {
  'use strict';

  const LIMIT = 100;
  const KEY_PAUSE_MS = 1000;   // arrow keys on a slider: a longer pause starts a new step

  const isObj = (v) => v !== null && typeof v === 'object';
  function same(a, b) {
    if (a === b) return true;
    if (!isObj(a) || !isObj(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((k) => same(a[k], b[k]));
  }
  // File objects have no own keys to compare, only identity.
  const sameFiles = (a, b) => a.length === b.length && a.every((f, i) => (f || null) === (b[i] || null));

  // state:    { files, activeIdx, draftCfg, draftLook, ratio }, see app.js
  // paused(): true while cfg holds values that are only being tried out
  // forget(entry): the photo is gone from the roll and from every step
  // changed(): canUndo / canRedo may be different now
  function createHistory({ state, cloneCfg, paused, forget, changed }) {
    let undoSteps = [], redoSteps = [];
    let present;
    let action = 0;   // one pointer press, click or focused field; see merge()
    let held = false;

    const activeEntry = () => state.files[state.activeIdx] || null;

    function slot(cfg, look, partners, old) {
      if (old && same(cfg, old.cfg) && same(look || null, old.look) && sameFiles(partners, old.partners)) return old;
      return { cfg: cloneCfg(cfg), look: look || null, partners: [...partners] };
    }
    function capture() {
      const old = present || { slots: new Map() };
      const slots = new Map(state.files.map((f) => [f, slot(f.cfg, f.look, f.partnerFiles || [], old.slots.get(f))]));
      return { files: [...state.files], slots, draft: slot(state.draftCfg, state.draftLook, [], old.draft), ratio: state.ratio, active: activeEntry() };
    }

    // What differs between two states: { added, removed, photos, keys, draft }.
    // keys: changed cfg fields, plus 'look', 'partners', and 'given' where the
    // look is the same and only what was given to the photo with it is not.
    // Contents count, not identity: a slider dragged back to its start leaves an
    // equal, new slot. The ratio for later photos goes along with a step, but
    // is none.
    function diff(a, b) {
      const keys = new Set();
      const differ = (x, y) => {
        if (x === y) return false;
        const found = [...new Set([...Object.keys(x.cfg), ...Object.keys(y.cfg)])].filter((k) => !same(x.cfg[k], y.cfg[k]));
        if (!same(x.look, y.look)) found.push(same({ ...x.look, given: null }, { ...y.look, given: null }) ? 'given' : 'look');
        if (!sameFiles(x.partners, y.partners)) found.push('partners');
        found.forEach((k) => keys.add(k));
        return found.length > 0;
      };
      const photos = b.files.filter((f) => a.slots.has(f) && differ(a.slots.get(f), b.slots.get(f)));
      // The draft only matters by itself while there is no photo to edit.
      const draft = !a.files.length && !b.files.length && differ(a.draft, b.draft);
      return {
        added: b.files.filter((f) => !a.slots.has(f)),
        removed: a.files.filter((f) => !b.slots.has(f)),
        photos, keys: [...keys].sort(), draft
      };
    }

    // One drag, or one stay in a text field, is one step. A later event may
    // touch less than the first: the margin slider clears the edge margins once.
    function merge(step) {
      const last = undoSteps[undoSteps.length - 1];
      if (!last || redoSteps.length || last.action !== step.action) return false;
      const d = step.diff, e = last.diff;
      if (d.added.length || d.removed.length || e.added.length || e.removed.length) return false;
      if (d.draft !== e.draft || !d.photos.every((f) => last.photos.has(f)) || !d.keys.every((k) => last.keys.has(k))) return false;
      const field = document.activeElement;
      if (field && field.type === 'range' && !held && step.at - last.at > KEY_PAUSE_MS) return false;
      last.after = step.after;
      last.at = step.at;
      last.diff = diff(last.before, last.after);
      if (!last.diff.keys.length) undoSteps.pop();   // back where it began
      return true;
    }

    function note() {
      if (paused()) return;
      const before = present;
      const after = capture();
      const d = diff(before, after);
      if (!d.added.length && !d.removed.length && !d.photos.length && !d.draft) { adopt(after); return; }
      present = after;
      // photos, keys: everything the action touched, also what is back at its start.
      const step = { before, after, diff: d, action, at: Date.now(), photos: new Set(d.photos), keys: new Set(d.keys) };
      if (!merge(step)) {
        undoSteps.push(step);
        const dropped = redoSteps;
        redoSteps = [];
        if (undoSteps.length > LIMIT) dropped.push(undoSteps.shift());
        release(dropped);
      }
      changed();
    }
    // What is there now replaces the last known state without being a step: a
    // look was saved or deleted and the photos carry the new name, or another
    // photo is shown. The steps next to it must lead to the new state.
    function adopt(now) {
      const old = present;
      present = now;
      const last = undoSteps[undoSteps.length - 1], next = redoSteps[redoSteps.length - 1];
      if (last && last.after === old) last.after = present;
      if (next && next.before === old) next.before = present;
    }
    let queued = false;
    function noteSoon() {
      if (queued) return;
      queued = true;
      queueMicrotask(() => { queued = false; note(); });
    }

    function release(steps) {
      const kept = new Set(state.files);
      for (const s of [...undoSteps, ...redoSteps]) for (const f of [...s.before.files, ...s.after.files]) kept.add(f);
      const gone = new Set();
      for (const s of steps) for (const f of [...s.before.files, ...s.after.files]) if (!kept.has(f)) gone.add(f);
      gone.forEach(forget);
    }

    // Returns the diff that was undone / redone and the photo to show, or null.
    function move(from, to, target, other) {
      note();   // anything not recorded yet becomes a step of its own first
      const step = from().pop();
      if (!step) return null;
      to().push(step);
      const goal = step[target], origin = step[other];
      const shown = activeEntry();
      state.files = [...goal.files];
      for (const f of goal.files) {
        const s = goal.slots.get(f);
        if (origin.slots.get(f) === s) continue;
        f.cfg = cloneCfg(s.cfg);
        f.look = s.look;
        f.partnerFiles = [...s.partners];
      }
      if (goal.draft !== origin.draft) {
        state.draftCfg = cloneCfg(goal.draft.cfg);
        state.draftLook = goal.draft.look;
      }
      if (goal.ratio !== origin.ratio) state.ratio = goal.ratio;
      const back = goal.files.filter((f) => !origin.slots.has(f));
      const { photos } = step.diff;
      // Show what changed: photos that came back, or the one photo edited.
      const show = back.length ? (back.includes(goal.active) ? goal.active : back[0])
        : photos.length === 1 ? photos[0]
        : goal.slots.has(shown) ? shown
        : goal.slots.has(goal.active) ? goal.active : goal.files[0] || null;
      present = goal;
      adopt(capture());
      changed();
      return { diff: step.diff, show };
    }

    // Capture phase: before any handler of the control itself runs.
    addEventListener('pointerdown', () => { held = true; action++; }, true);
    for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => { held = false; }, true);
    for (const type of ['click', 'focusin']) addEventListener(type, () => { action++; }, true);

    present = capture();
    return {
      noteSoon,
      // What changes next is a step of its own, for input that comes without a
      // press: the wheel.
      begin() { note(); action++; },
      // The newest step, only to compare it with an earlier answer.
      top: () => undoSteps[undoSteps.length - 1] || null,
      adopt: () => adopt(capture()),
      undo: () => move(() => undoSteps, () => redoSteps, 'before', 'after'),
      redo: () => move(() => redoSteps, () => undoSteps, 'after', 'before'),
      canUndo: () => undoSteps.length > 0,
      canRedo: () => redoSteps.length > 0,
      // Everything so far is the starting point, not something to undo.
      clear() { undoSteps = []; redoSteps = []; present = capture(); changed(); }
    };
  }

  window.createHistory = createHistory;
})();
