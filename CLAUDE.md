# photo-tools

Pure-frontend single-page app that adds a "frosted-glass" camera frame (blurred self-background + rounded foreground + EXIF caption) to photos.

Reference assets live in two places:

- **Regression baselines for `smoke.html`** — `data/00010.JPG` → `data/00010_framed.jpg` (cafe wall, `frosted-noir` + `minimal-text`) and `data/00012.JPG` → `data/00012_framed.jpg` (industrial structure, `frosted-noir` + `tech-stack`). The `_framed.jpg` outputs are real renders from the current pipeline — keep them as visual regression baselines. If a refactor changes layout / typography, expect them to drift; re-render and commit alongside the change.
- **README showcase samples** — `data/samples/0[1-5]-*.jpg` are the 5 finished aesthetics rendered for the README hero strip, each accompanied by a 720px `*_preview.jpg` for inline embedding.

## Project declaration

**This is a personal-use tool. Not commercial software.**

- Bundled third-party assets (brand logos from Wikimedia Commons / simple-icons, Inter font from Google Fonts) are used for personal photo compositions. No redistribution, no resale, no commercial product.
- **Do not add trademark / fair-use / licensing disclaimers** to code, comments, or docs. They are noise for this project.
- When the user asks to bundle a brand asset or scrape a source, do it. Don't hedge with "consider commercial implications".
- Bug reports here take precedence over theoretical legal purity.

**Product model = DIY render engine + user / community look library.** The end-game isn't "a fixed set of frames + a few sliders" — it's an engine where every render parameter (frame × template × bg × shadow × radius × caption placement × signature) is reachable from cfg / UI / preset, so users can compose looks we never anticipated and share them via share-codes (and eventually a community gallery). The factory presets are **seeds / showcases**, not ready-made skins. Whenever a render parameter is added, ask "can a user reach this on the UI and capture it in a preset?" — if yes, it lives on cfg + LOOK_KEYS; if no, it stays a frame default. Drift toward more knobs being user-controllable, not fewer.

## Claude Code rules

When iterating on this project:

1. **Personal-use mindset** — see above. No legal hedging anywhere in the repo.

2. **Don't re-ask settled decisions.** The user has locked in:
   - **Pure-frontend SPA.** No Node backend at runtime — all pixel processing happens in the browser via Canvas2D (GPU-accelerated by the browser), `createImageBitmap`, `canvas.toBlob`, and JSZip for batch packaging.
   - **No build step at runtime.** No Vite/webpack/React. Vendored libraries (`exifr`, `piexifjs`, `JSZip`) are checked in under `public/vendor/` and loaded as plain `<script>` tags. The two Node scripts in `scripts/` (build-logos, build-fonts) are one-shot authoring helpers, not a runtime build pipeline.
   - **No framework.** Vanilla HTML/JS only.
   - Bundled real brand logos (Wikimedia Commons first, simple-icons fallback) in original colors.
   - Chinese in the chat, English in code/commits/files.

3. **Browser verification — light by default, heavy only when warranted. The user does the final acceptance locally; don't push to cloud until they've signed off (rule 16).** No automated CI since the backend is gone, but that doesn't mean every change needs a full chrome-devtools MCP regression sweep. The previous "MCP-first, verify everything" stance produced too much process for a personal-use tool. New default:

   - **Default verification = `npm run dev` + leave it running for the user.** For most changes (UI tweaks, copy, frame/template edits, bug fixes the user reported), bring up `http://localhost:3000`, sanity-check that the dev server is healthy and the change compiles + boots, then hand off to the user for visual acceptance. The user is going to look at it anyway before approving a PR — duplicating that work via MCP is wasted motion.
   - **`npm test`** (one to two minutes, needs Google Chrome, no dependencies) is the check for any change to rendering, export, looks or layout. Six suites in `tests/`: `golden` (235 renders, pixel by pixel, working tree against `main`), `parity` (batch export in workers against the main thread), `compat` (every historical preset / share-code shape), `undo` (one edit of every kind, each exactly one step, back and forth), `e2e` (import → look → frame → undo → export at 1440×900, 768×1024, 390×844 and 844×390), `layout` (nine screens in both languages: the photo is never covered or blurred, every control can be reached and hit; then typing, keys, gestures, Back and drop). Run one with `npm run test:golden` etc. An intended picture change goes into `tests/allow.json` with its reason, in the same commit; `tests/compat.json` is frozen on purpose, because a mismatch there means someone's old look changes. Only `tests/lib/adapter.mjs` knows the app's globals and ids.
   - **`npm run smoke`** → `http://localhost:3001/smoke.html`. Run when you've touched the **render pipeline math** specifically: layout, rotation, collage cell rects, caption zone, padding, font subsetting, EXIF reattach. Visual-regression diff against `data/*_framed.jpg` baselines. ~0.5% baseline noise is expected; flag anything >3%. Skip for non-pipeline changes (CSS, copy, event wiring) — smoke won't catch those.
   - **chrome-devtools MCP — escalation only, not the default.** Reach for it when one of these is true: (a) the user is reporting a symptom you can't reproduce by reading the code and need to drive the UI to see it; (b) you've made a non-trivial render-path or PWA/service-worker change and want a quick scripted smoke; (c) you genuinely cannot tell whether the code is correct without observing rendered output. Don't reach for it because "it's the most thorough option" — thoroughness has a cost (rounds, tokens, time) the project doesn't want to pay by default.
   - **When you do use MCP, the gotchas still apply** (kept here so you don't re-learn them):
     - **Chrome can die mid-session.** All MCP calls return `"The selected page has been closed"` until a fresh `new_page(url)` resurrects the browser. Don't conclude "the build is broken" from a sequence of MCP errors — `curl` the dev server first; if it's 200, the issue is on the MCP side, just retry `new_page`.
     - **`resize_page` clamps to ~500px minimum width** (Chromium window-frame minimum). Setting `width: 390` actually renders at 500. Mobile `max-width: 768px` queries still match, so behavior checks work — but pixel-perfect iPhone-width fidelity needs a real device or DevTools device-emulation.
     - **Animated dialogs/sheets need a settle delay.** Reading `getBoundingClientRect()` immediately after `dialog.showModal()` returns mid-animation values. Use `await new Promise(r => setTimeout(r, animationDurationMs + 100))` before asserting resting geometry.
   - **Don't ask the user to verify in the browser** — that's their job at acceptance time. *Do* tell them clearly what you tested and what you didn't (e.g. "dev server boots clean, smoke green, didn't drive the UI — please eyeball the new collage layout").

4. **Auto-update `public/CHANGELOG.md` in the same commit as any user-visible change. The agent does this without being prompted.** This is the project's most-visible promise: GitHub visitors see CHANGELOG.md and the app's changelog dialog (⋯ menu) renders it live. Skipping it on a feature/fix commit is a regression of the project's contract with users — don't ship a feature without telling them.

   - **Same commit, no backfills.** A "feat:" / "fix:" commit MUST include the CHANGELOG bullet alongside the code change. No "fix: forgot to update changelog" follow-ups, no batched-up backfills at release time. If you forget, amend the commit before pushing — but the user shouldn't have to ask.
   - **What counts as user-visible**: any added/changed/removed feature, frame, template, caption field, UI control, keyboard shortcut, format support, performance change a user could feel, or fix the user could observe. Pure refactors / internal renames / dev-only tooling stay out — the changelog is for users, not commit archaeology.
   - **New release blocks**: when starting a fresh `## <version>` block, prepend it at the top of the file (the in-app badge keys off the *first* `## ` heading). Date format `YYYY-MM-DD`. Group bullets under emoji-prefixed `### ` subheadings (`🎨 相框 / 模板`, `✂️ 编辑工具`, `⚡ 性能`, etc.) so the modal stays scannable.
   - **Markdown subset the renderer supports**: `#` / `##` / `###`, `-` bullets, `**bold**`, `*italic*`, `` `code` ``, `[text](https-url)`, `---` horizontal rule, blank-line paragraphs. No tables, code blocks, blockquotes, or nested lists — anything outside this set just won't render in the modal.

5. **This project is autonomously maintained by Claude Code.** There are no human committers. Code, docs, CHANGELOG, deploy — every commit on the visible history comes from a Claude Code session. Users send feature requests / bug reports as [GitHub Issues](https://github.com/anois/photo-tools/issues); reasonable ones get pulled periodically and shipped through this same pipeline, then auto-deploy via the existing GitHub Pages + Aliyun OSS workflow. The README states this publicly so contributors know the model up front. As the maintaining agent, your job is to honor that pipeline: take Issues at face value, ship clean commits, keep CHANGELOG honest.

6. **Keep CLAUDE.md and README.md current.** Both are durable docs but with different audiences and update triggers — neglecting either degrades trust in the project. They drift in different ways and have to be checked separately:

   - **CLAUDE.md** — internal source of truth ("why" + "how it works"). When introducing a new concept (frame, template, toggle, frame-layout tweak, pipeline change, gotcha discovered), update the relevant section in the **same commit**. Project memory entries should only hold cross-session user/feedback context, not project facts.

   - **README.md** (English, canonical) and **README.zh-CN.md** (Chinese mirror) — public face on GitHub ("what" + "how to start"). Update in the same commit when you change:
     - the feature list (new frame / template / aspect / show-field / output format)
     - Quick Start commands (script renames, Node version bump, new env vars)
     - the Project Layout tree (file additions / moves / removals)
     - the Deployment section (new target, changed CI workflow, new env requirements)
     - **showcase samples** — when a pipeline change visibly alters the look of any of the 5 frames featured in the README hero strip (`data/samples/0[1-5]-*.jpg`), re-render those samples and regenerate the 720px previews via `sips --resampleWidth 720 <full>.jpg --out <full>_preview.jpg`. Stale samples lie about what the tool does today.

     **Two-language rule**: any structural edit (new section, renamed section, reordered sections, new badge, changed image, changed deploy URL) MUST be applied to both `README.md` and `README.zh-CN.md` in the same commit. The two files mirror section-for-section (verify with `grep -E "^##? " README*.md`). English is the canonical source for content decisions; Chinese is the localized mirror — translate prose, but keep code blocks / file paths / badge URLs identical.

     Don't duplicate detail between READMEs and the visitor-facing technical docs under [`docs/`](docs/) (currently [`docs/architecture.md`](docs/architecture.md) for the engine + extending recipes, and [`docs/deploy.md`](docs/deploy.md) for GitHub Pages + Aliyun OSS setup). READMEs link out to those `docs/` files for deep dives; CLAUDE.md (this file) is the Claude-Code-internal working doc and is **not** linked from the public READMEs — it carries agent conventions and pitfalls that would be noise to a human visitor.

7. **One source of truth per concept.**
   - Layout math + templates + caption SVG: `public/shared/render.js` (the original UMD module — module.exports branch is dead but harmless).
   - Frame styles: one file per style under `public/frames/`. Each file calls `R.registerFrame(name, def)` to slot its definition into the shared `FRAMES` registry. shared/render.js holds only the registry + `resolveFrame()` fallback.
   - Render parameter resolution: `R.resolveRenderParams(frame, cfg)` in `public/shared/render.js`.
   - cfg → layout: `R.buildLayout(bitmap, cfg, opts)` in `public/shared/render.js`, for preview, exports and the Compose dialog.
   - Pixel composition: `public/clientRender.js` (`compose()`; entry points `renderPreview()`, `renderFinal()`, `renderBitmaps()`). `public/worker.js` imports the same file for batch export and only brings its own image loading (`io`).
   - Export orchestration: `public/exporter.js` (single = main thread; batch = worker pool + JSZip).
   - Phone share sheet: `public/shareSheet.js` (`<dialog id="share-modal">` controller).
   - Undo / redo: `public/history.js` (what a step is, storage-free); labels, buttons and keys in the "Undo / redo" block of `public/app.js`.
   - Progress modal: `public/progressModal.js` (`<dialog id="export-modal">` controller).
   - EXIF I/O: `public/exifio.js` (read via exifr UMD, write via piexifjs).
   - HEIC import shim: `public/heic.js` (lazy-loads libheif-js, transcodes HEIC → JPEG `File` at import).
   - GPS map picker: `public/geopicker.js` (lazy-loads `vendor/leaflet.{js,css}`, drives `<dialog id="geo-modal">` and resolves with `{lat, lng}` decimals).
   - Panel sliders, swatches and steppers: `public/ui/knobs.js` (`SHARED_KNOBS`, rows built from the schemas, `paintKnobs`, the touch guard). A frame's own knobs are declared in its `cfg`.
   - Messages: `public/ui/toast.js`, reached through `setStatus(key, mode, vars)` in `public/app.js`.
   - Per-photo cfg model + UI wiring: `public/app.js`.
   - UI strings + locale switching: `public/i18n.js` (zh-CN + en dictionaries; nothing else owns user-visible copy).
   - Presets (save / load / share): a self-contained block in `public/app.js`, keyed off `LOOK_KEYS` and `localStorage['phototools.presets']`. Factory ("seed") presets live in `FACTORY_PRESETS` const in the same file — same v:1 schema as user presets so `applyPresetToCfg` / `applyPresetByName` is the single apply path.

   **cfg vs frame as the line of authority.** Per-render parameters can live in two places:
   - **`frame.layout` / `frame.shadowDefault` / `frame.bg`** — defaults + identity. Applied unless cfg explicitly overrides.
   - **`cfg.<field>`** (and listed in `LOOK_KEYS`) — what the user has dialed for *this photo*. Wins over frame defaults; gets snapshotted into presets / share-codes.

   When introducing a new render parameter ask: *can a user reach it via UI and capture it in a preset?* If yes → cfg + LOOK_KEYS + UI control + plumb through `R.buildLayout` / `computeLayout` (frame default still readable as fallback). If no (it's pure frame identity, e.g. `decorate` hook or fixed brand color) → keep on the frame. The product direction is "more knobs become user-controllable over time" (see Project declaration), so default to cfg unless there's a real reason to lock something to a frame.

8. **Delete aggressively.** Don't leave commented-out alternatives or "in case we need it" stubs. Prefer lean code over optionality.

9. **Good-enough over precise.** The approximate text-width estimator is fine for centering; don't swap it for a font-metrics library unless a misalignment is visually reported.

10. **Don't auto-revert explicit user choices.** If the user says "use Wikimedia logos in original colors", don't switch to monochrome "for consistency" later.

11. **Confirm the requirement is fully resolved before committing — keep history clean.** A commit lands only after the change has been verified end-to-end against the actual user-visible behavior (rule 3, browser testing). No "fix: actually fix it this time" / "fix: forgot the changelog" / "fix: typo from previous commit" follow-ups — they pollute the visible history that users browse on GitHub and read in the in-app changelog modal. Concretely:

    - **Verify before committing, not after.** If a user reports a bug, reproduce it in the browser, ship the fix, then *re-verify in the browser that the symptom is gone*. Rule 3 is the gate, not an afterthought.
    - **One requirement → one commit.** If a single user request implies multiple changes (code + CHANGELOG + CLAUDE.md + README), they go in the same commit. Don't fragment a logically atomic change into a stutter of fixups.
    - **Amend, don't append, before pushing.** If you discover a missed file or wrong message *before* `git push`, amend the working commit. Once pushed, treat history as immutable and write the next commit forward — but the only reason to ever land a "fix-up" commit on `main` is genuine new information, not the previous commit's incompleteness.
    - **Don't pre-commit speculatively.** Don't commit a half-done attempt "to checkpoint progress" expecting to refine it in subsequent commits — local changes hold state perfectly well, and the published history shouldn't carry intermediate stumbles.

12. **Retrospect before each commit — distill recurring lessons into project rules.** Right before staging the final commit for a completed iteration (and *after* rule 11's end-to-end verification), pause and ask: *what went wrong this round that wasn't covered by an existing rule?* If the answer is non-empty, capture the lesson in the same commit before pushing. Without this step the same trap recurs across sessions because the agent has no persistent memory of "we already learned this." The bar for what to capture:

    - **Was there a wrong-turn or wasted round?** (e.g. "spent a round chasing a CSS bug that was actually a stale SW cache" → write the SW-cache caveat into the PWA section + add a verification-time rule.)
    - **Did the user have to correct or re-direct the approach?** (a correction that's specific to *this codebase / this workflow* belongs here; correction that's specific to *this user's preferences* belongs in the auto-memory system, not here.)
    - **Would a future Claude session, with no memory of today, fall into the same trap?** If yes, capture it. If the lesson is already implicit in existing rules or in the code itself, don't restate it.

    Where the lesson lands depends on its type:
    - Concrete technical gotcha tied to a specific subsystem → "Pitfalls discovered during build" section, or the relevant subsystem section (PWA, render pipeline, EXIF, etc.).
    - Process / workflow rule that should govern *every* future change → a new numbered rule in this list.
    - One-off implementation detail that's already obvious from the code → don't write it down; the code is the source of truth (rule 7).

    Quality bar: each captured lesson must include enough *why* (the failure mode it prevents) that a future reader can judge edge cases, not just mechanically obey. Rules without their reasoning rot into superstition.

13. **Surface-native UI design — mobile and desktop are sibling experiences, each with its own native idioms.** This is a personal-use tool whose owner ships primarily from a phone but also uses it on a laptop. Both surfaces are first-class — neither is the other's fallback or scaled-up/scaled-down derivative. Approach UI changes from the perspective of a senior interaction designer: shared **model** (cfg, EXIF, render pipeline, presets — `app.js` / `clientRender.js` / `shared/render.js`) feeds two **presentation layers** that diverge with intent, each speaking the gestures, affordances, and density appropriate to its surface.

    - **Design both surfaces deliberately, in the same pass.** Sketch the mobile composition AND the desktop composition before writing CSS. They share components (frame picker, EXIF chips, slider semantics) but rearrange them with different interaction grammars. Don't derive one from the other — each gets its own design pass and its own native flourishes.
    - **Native idioms per surface — use them, don't mash them up:**
      - **Mobile**: bottom sheets for control panels (one section at a time, snap-points like Apple Maps); swipe between photos in the filmstrip; thumb-zone primary CTAs (Export pinned bottom-right, within thumb arc); fullscreen canvas mode; tap-and-hold for what would be hover (long-press for tooltips / context); pinch + double-tap to zoom canvas; haptic-style confirmations.
      - **Desktop**: persistent multi-pane composition (sidebar + canvas + filmstrip); hover-revealed affordances; right-click context menus where useful; keyboard shortcuts (J/K, 1–4, Cmd+E, Cmd+O); drag-and-drop import; tooltips on hover; dense control layout with optional power-user flourishes (chord shortcuts, bulk select).
    - **Anti-patterns:**
      - Hover-only chrome on touch (invisible to mobile users).
      - 290px-wide desktop sidebar squeezed into a 390px phone (overflows or shrinks unusably).
      - Forcing desktop users to operate via single-thumb bottom sheets (slow, low information density, no keyboard payoff).
      - Disabling mobile-native gestures (swipe, pinch) because "we have arrow keys on desktop" — mobile users have neither keys nor patience.
      - Treating either surface as "responsive output of the other" — that's a tell that one surface was never actually designed.
    - **Default mental viewports for each pass**: 390×844 (iPhone 14, primary mobile), 844×390 (the same phone on its side), 768×1024 (iPad portrait — the hybrid territory that surfaces the worst tensions), 1440×900 (typical laptop). All four must work; the iPad pass is where bad assumptions break first.
    - **Touch targets ≥ 44×44px** on any element a touch user can tap. Desktop hover affordances may be smaller, but the touch-reachable variant of every control must hit ≥44px (Apple HIG).
    - **Verify both surfaces via chrome-devtools MCP** (rule 3) — snapshot + screenshot at all three breakpoints, not just desktop.
    - **HEIC import is mobile-primary.** Every iPhone photo is HEIC by default; regressing `public/heic.js` breaks the primary mobile flow even if desktop JPEG/PNG still work.
    - **iOS Safari pitfalls already in "Pitfalls discovered during build"** (`canvas.toBlob` silent downsizing >5MP, `OffscreenCanvas` 4096px cap, EXIF Orientation reset) need re-testing on every render-pipeline change — an iOS regression here means broken exports for the primary-use surface.
    - **Modal dismissal**: tap-outside + visible close button on mobile (no Esc key), Esc additionally on desktop.
    - **Safe-area insets** (`var(--safe-top / -right / -bottom / -left)`; `env()` is read only where these are defined, in `:root` of styles.css, so tests can set them by hand) for any element pinned to viewport edges (notch, home indicator). PWA install to home screen exposes these directly.

14. **遵循语义化版本（SemVer 2.0.0）—— `MAJOR.MINOR.PATCH`，每次面向用户的提交都必须带上对应的版本号 bump，并体现在 `public/CHANGELOG.md` 顶部的 `## ` 块标题里。** 这是项目对外的兼容性契约，也是应用内更新日志弹窗判断"有新版本"的依据（它读 CHANGELOG 第一个 `## ` 块的版本号）。版本号怎么涨，按以下规则裁断：

    - **PATCH (`0.10.0` → `0.10.1`)** — 用户可观察的 bug 修复、视觉微调、文案订正、性能优化。不增不删功能，不动 cfg / preset / share-code 的 schema。
    - **MINOR (`0.10.1` → `0.11.0`)** — 新增 frame / template / 输出格式 / 导出选项 / 显示字段 / 键盘快捷键 / 整块 UI 区域。新增意味着旧 cfg 里没有的字段被引入；老的 preset / share-code 仍能正常解析（向后兼容）。
    - **MAJOR (`0.x` → `1.0.0`，或将来 `1.x` → `2.0.0`)** — 不向后兼容的破坏性变化：cfg schema 改字段语义且不写迁移、移除 frame / template 没留 alias、preset `v` 字段升级且拒绝旧版本、share-code 解码协议改变、删除已发布的快捷键 / 选项。**0.x 阶段**（当前所处）按 SemVer 惯例：破坏性变化通常 bump MINOR 即可，但**必须**在 CHANGELOG 该块用 `### ⚠️ Breaking` 子标题显式标出来，给用户一个看得见的警告。

    **Why**: 没有版本号约束的 CHANGELOG 会迅速变成"今天加了点啥"的流水账，in-app 弹窗也无法精准告知"你错过的具体变更范围"；尤其本项目的 preset / share-code 是会真实跨版本流转的产物，schema 兼容性必须能被一眼判读。

    **How to apply**:
    - 用 `npm run set-version <x.y.z>` 改版本号，它会同时更新 package.json、service worker 和 index.html 里的 `?v=`；不改版本号，老用户拿不到新文件（见 "Releases and caches"）。
    - 提交前先看 `public/CHANGELOG.md` 顶部当前版本号，按本次改动的最高级别决定 bump（一次提交里 feat + fix 同时存在时按 feat 的级别 bump，不要分裂成两次提交）。
    - 新版本块插在文件最顶部（rule 4 约定），标题格式 `## MAJOR.MINOR.PATCH · YYYY-MM-DD`；同一天多次发版用第三段递增即可。
    - 仅文档 / 注释 / 内部重构 / 开发工具改动**不**触发版本 bump，也不进 CHANGELOG（rule 4：CHANGELOG 给用户看，不是 commit 考古）。
    - 破坏性变更必须同时（a）保留迁移代码或 alias（参见 rule 4 提到的 `frosted-dark` → `frosted-noir` 别名做法），或者（b）显式 bump MAJOR 并在 CHANGELOG 的 `### ⚠️ Breaking` 块说明影响 + 用户应对。两者必居其一，不能默默改语义。

15. **GitHub workflow — PR-driven, never push directly to `main`.** Classic branch protection on `main` (added 2026-05-08 via #4) enforces: PR required, linear history, no force push, no deletion, admin included. Approval count is 0 so a solo maintainer self-merges; CODEOWNERS defaults the whole repo to `@anois`.

    **Why**: Even for a single-maintainer repo the PR record is the durable surface for *why* a change shipped — Issue link, design discussion, test plan. Direct-to-main pushes leave none of that, and the project was visibly drifting that way (a 7-commit backlog had piled up directly on `main` before the PR-driven flow landed). The PR description box also becomes the durable answer to "what was the test plan?" for future agent sessions.

    **How to apply**:
    - **Branch name**: `<type>/<kebab-slug>`, where `<type>` ∈ {`feat`, `fix`, `chore`, `docs`, `refactor`}. e.g. `feat/custom-aspect-ratio`, `chore/repo-governance`. Slug ≤ 5 words.
    - **Commit & PR title prefix**: same vocabulary (`feat:` / `fix:` / `docs:` / `chore:` / `refactor:`). PR title ≤ 70 chars. PR body uses the `.github/PULL_REQUEST_TEMPLATE.md` skeleton (Summary / Why / How / Test plan).
    - **Issue linking**: `Closes #N` in the PR body for the issue this PR resolves (auto-closes on merge); `Refs #N` for related-only. After merging an Issue-driven PR, also leave a short comment on the Issue summarizing the fix + linking the PR — see #2 / #3 for the precedent.
    - **Merge style**: **squash by default**. Linear history is enforced — the GitHub UI will refuse a merge commit. Use rebase merge only if the intermediate commits in the PR are individually meaningful and worth preserving on `main`.
    - **CHANGELOG**: still ships in the same commit as the user-visible change (rule 4 unchanged); the PR body also surfaces it via the linked issue.
    - **Local `main` resync after merge**: `git pull --rebase origin main`. Plain `git pull` (default merge) creates a merge commit that conflicts with the linear-history rule on the next push.
    - **Don't weaken the protection to push faster.** If `git push origin main` is rejected with `protected branch hook declined`, that's the rule working — branch off and open a PR. The audit trail is more valuable than the saved seconds. The protection JSON lives in GitHub settings, not in this repo, so a future agent that "fixes" a rejected push by editing protection rules is silently regressing the contract.

16. **本地验收通过后再上云 —— 推送 / 开 PR / 合并前必须由用户确认。** This project's release loop is: agent codes → user accepts locally → user explicitly says "go" → agent pushes / opens PR / merges. The agent does not unilaterally publish, even when the change looks obviously correct and the commit is ready.

    **Why**: the user is the only acceptance gate (rule 5 — there are no other human committers), and acceptance happens by them looking at the running app on their own machine. Pushing before they've looked turns "ship a tested change" into "ship something the agent thinks works"; the cloud audit trail (PR description, CHANGELOG, tag) then carries decisions the user never actually signed off on. This is also why rule 3 stopped doing heavy MCP regression — that work duplicates the acceptance pass the user is going to run anyway.

    **How to apply**:
    - **Coding & local commits are fine without asking** — branching, editing, `git commit` on a feature branch, even running `git status` / `git log` are all part of "preparing the change for review."
    - **Stop and ask before**: `git push` (any branch, including the feature branch), `gh pr create`, `gh pr merge`, `gh pr edit`, force-push, tag push, anything that touches the GitHub remote or triggers the deploy workflow.
    - **The ask is short and concrete**: name the action ("ready to push branch X and open a PR — go?") and wait. Don't bundle it into a status update — a clear question gets a clear yes/no. If the user has already said "ship it" / "go ahead and push" earlier in the same turn for this specific change, that authorization stands; don't re-ask within the same back-and-forth.
    - **Don't pre-stage by pushing the branch "so the PR's ready when you say go".** Pushing IS the action that needs confirmation; staging it is just doing it without permission.
    - **Exception — read-only remote ops** (`gh pr view`, `gh issue list`, `gh pr checks`, `git fetch`) don't need confirmation; they observe state without changing it.

## Quick start

```bash
npm install         # installs `serve` only — no native build, no sharp
npm run dev         # → http://localhost:3000
```

That's it. Open the URL in a browser. No backend process to manage.

To regenerate bundled assets after editing logos / fonts on disk:

```bash
npm run build-logos   # rebuild public/logos.json from public/logos/*.svg
npm run build-fonts   # rebuild public/fonts.css from public/fonts/*.ttf
npm run fetch-logos   # download new brand SVGs from Wikimedia/simple-icons + rebuild logos.json
```

These are authoring-time helpers, not part of the runtime path.

## Architecture

```
┌──────────────────────────────── browser tab ────────────────────────────────┐
│                                                                              │
│  HTML index → <script> vendored libs (exifr, piexif, jszip)                 │
│             → <script> shared/render.js   (layout + caption SVG + helpers)  │
│             → <script> frames/<name>.js   (8× one per style; self-register) │
│             → <script> exifio.js          (parse + write JPEG EXIF)         │
│             → <script> heic.js            (lazy libheif-js shim — HEIC→JPEG)│
│             → <script> geopicker.js       (lazy Leaflet shim — GPS map pick)│
│             → <script> clientRender.js    (Canvas pipeline; preview + final)│
│             → <script> exporter.js        (single + batch + ZIP + download) │
│             → <script> shareSheet.js      (phone: share / save to Photos)    │
│             → <script> cloudS3.js          (lazy aws4fetch shim — S3 gallery)│
│             → <script> ui/knobs.js        (panel rows built from schemas)  │
│             → <script> ui/toast.js        (messages on the photo)          │
│             → <script> ui/panel.js        (pages, menus, keys, Back)       │
│             → <script> app.js             (UI wiring + per-photo cfg state) │
│                                                                              │
│  Static fetched at boot: logos.json (~57KB), fonts.css (~150KB base64)      │
│                                                                              │
└──────────────────────────────────────────────────────────────────────────────┘
```

**There is no backend at runtime.** `npx serve public/` only serves static files.

### Render pipeline (`public/clientRender.js`)

`compose(canvas, args)` is the single core: draws bg → fg shadow → fg image → caption SVG → optional signature onto a Canvas2D. Two thin entry points share it:

| Entry | Canvas | Use |
|-------|--------|-----|
| `renderPreview(canvas, args)` | the visible `<canvas>` (`customScale=0.5`, more on a large stage) | live UI preview while user adjusts sliders |
| `renderFinal(args)` | a freshly-allocated `OffscreenCanvas` at `quality` scale | full-res export, returns a Blob |

Browser GPU does the heavy lifting:
- `createImageBitmap(file, { imageOrientation: 'from-image' })` decodes + applies EXIF Orientation on the GPU (replaces the old `sharp.rotate()`).
- `ctx.filter = 'blur(Npx) saturate(...) brightness(...)'` is GPU-composited.
- `ctx.drawImage` with scaling is GPU.
- `ctx.shadowBlur` for the floating-card shadow under the rounded foreground is GPU.
- `canvas.toBlob('image/jpeg', q)` / `OffscreenCanvas.convertToBlob` for encoding.

Caption is still rendered as SVG (via `R.buildCaptionSvg`) and rasterized via `new Image(svgBlob)` → `drawImage`. Same SVG markup as the previous backend used; one source of truth in `public/shared/render.js`.

### Render caches (preview hot path)

Three caches keep the preview render cheap when switching photos / dragging sliders. All live in `public/clientRender.js`. Caches are bypassed on the export path (`renderFinal`) — full-resolution renders are rare and would just bloat memory.

| cache | key | stores | when it hits |
|---|---|---|---|
| `bitmapCache` (WeakMap) | source `File` | decoded `ImageBitmap` | repeat select of same photo |
| `bgCache` (LRU, max 6) | `File + canvas dim + bg params` | bg-only `ImageBitmap` (post-blur, pre-fg) | switching back to a photo with same frame/aspect/padding |
| `captionCache` (LRU, max 20) | `normExif + layout zone + template + textStyle + showFields` | rasterized caption `<img>` (with blob URL kept alive) | tweaking non-caption params on the same photo, or revisiting a photo |

**Eager prefetch.** `mergeFiles()` in `public/app.js` fires `CR.loadBitmap()` + `uploadForExif()` immediately for newly added files (no await). By the time the user clicks/keys to that photo, decode + EXIF parse are usually done.

**rAF debounce.** `requestRender()` schedules `doRender()` via `requestAnimationFrame` instead of `setTimeout(40)`, so a burst of slider input collapses to one render per frame and the typical input-to-paint latency drops from `~40ms+` to `<16ms`.

**Grain tile.** `drawGrain()` rasterizes a 256×256 noise tile once at first use and tiles it via `ctx.createPattern` instead of running a full-canvas `Math.random()` loop on every frame.

Empirical impact on warm photo switching (10-sample harness, 2-photo back-and-forth, ~720×1280 preview canvas): switch-to-paint p90 dropped from ~72ms to ~56ms, p90−median jitter from ~13ms to ~2ms.

### GPS coordinates (caption field)

EXIF GPS is parsed automatically (the exifr options flip `gps: true`) and surfaced in `normalizeExif` as `latitude` / `longitude` decimal numbers + a pre-formatted `gps` string (e.g. `39.9042°N · 116.4074°E`, four-decimal precision ≈ 11 m). `formatGps(lat, lng)` is exported from `public/shared/render.js` for any future caller that wants to re-format from raw decimals.

The GPS line is opt-in via the `gps` show-field chip — defaults to off so users don't accidentally publish coordinates. When enabled it's appended to each template's existing extras row alongside lens / date, with the `brand-logo` template emitting it on its own line below the author so the layout doesn't get cramped.

**Manual override + map picker** (`public/geopicker.js`). Sources that lost GPS during a social-platform round-trip can still get coordinates back: the photo info in the Caption tab has `latitude` / `longitude` number inputs that write to `cfg.exifOverride` like every other override field. `buildExifForFile` parses lat/lon as numbers, recomputes `base.gps` via `formatGps`, and the caption row updates live. The 📍 button next to the inputs opens `<dialog id="geo-modal">`, which lazy-loads the vendored Leaflet (`vendor/leaflet.js` + `vendor/leaflet.css`, ~165 KB combined) on first call — same pattern as `heic.js`/libheif. PWA service worker doesn't precache the Leaflet bundle (lazy-only) or tile URLs (cross-origin), so users who never open the picker pay nothing. Offline-first visitors see a tiny error overlay pointing them back to the manual lat/lon inputs.

**Tile source: AutoNavi (高德地图) instead of OSM, with GCJ-02 ↔ WGS-84 correction.** OpenStreetMap's tile servers are firewalled in mainland China — the picker would render fully blank for the project's primary user. `webrd0{1-4}.is.autonavi.com/appmaptile?style=7&lang=zh_cn` is reachable from China and ships Chinese place labels by default. Catch: AutoNavi paints content using the GCJ-02 ("Mars coordinates") obfuscated CRS, so a marker placed at WGS-84 39.9042 / 116.4074 (天安门) lands ~500 m NW of where the landmark renders on the tile. EXIF GPS is WGS-84 by spec, so we transform at the Leaflet boundary: `wgs2gcj()` on every coord we hand to Leaflet (`setView`, `marker.setLatLng`); `gcj2wgs()` on every coord Leaflet emits (click, marker drag) before we store it. Both helpers live inline in `geopicker.js` (Krasovsky-1940 ellipsoid math, ~30 lines, 5-iteration fixed-point inverse). `outOfChina(lat, lng)` short-circuits both to identity outside the China bounding box, so non-Chinese photos see no shift. Style `7` is the full base map; `8` is a transparent road overlay (looks blank).

**Export round-trip** (`public/exifio.js → reattachExif(file, blob, cfg)`, on the page and in the workers). When `cfg.exif.latitude` and `cfg.exif.longitude` are both present, the export path replaces the GPS IFD via `piexif.GPSHelper.degToDmsRational` + N/S / E/W refs. Sources that originally had no EXIF at all get a synthesized empty shell (`{ '0th': {Orientation:1}, 'Exif': {}, 'GPS': {…} }`) — so manually-typed coordinates make it into the output JPEG even from a stripped source. Limitation: clearing the lat/lon inputs only blanks the caption row; it doesn't strip GPS from the source EXIF on export. To scrub GPS, do it externally before importing.

### Caption auto-placement (`public/shared/render.js → computeCaptionZone`)

`computeCaptionZone` picks the caption location based on available space around the foreground. Placements in priority order:

| placement | when | rotation | visual |
|-----------|------|----------|--------|
| `top`     | only when `captionPrefer:'top'` is set on the frame AND `topGap ≥ ~70·scale` | 0°   | caption sits in the top padding above the photo |
| `bottom`  | `bottomGap ≥ ~70·scale`        | 0°   | traditional below-photo caption |
| `right`   | `rightGap  ≥ ~80·scale`        | −90° | vertical caption reading bottom→top on the right edge |
| `left`    | `leftGap   ≥ ~80·scale`        | +90° | vertical caption on the left edge |
| `overlay` | otherwise (tight padding)      | 0°   | semi-transparent gradient strip overlaid on bottom of photo; text forced to white |

`top` is **opt-in only** — it never auto-routes. Frames like `film-35` / `polaroid` / `instax` reserve their top padding for sprockets / edge prints / brand stamps via the `decorate` hook, and the auto-router would happily squat captions on top of those decorations. To use `top`, a frame explicitly sets `captionPrefer: 'top'`.

Templates draw into a local coordinate system where `layout.W × layout.H` is the zone; the outer wrapper handles translate/rotate. When adding a new template, don't hardcode canvas dimensions; use `layout.W` for centering and `layout.textBaselineY` for vertical position.

### Inter font (`public/fonts/` + `public/fonts.css`)

`scripts/build-fonts.js` subsets the source TTFs (`Inter-Regular.ttf`, `Inter-SemiBold.ttf`, ~317KB each) before base64-inlining them into `public/fonts.css`. The subset covers:

- ASCII printable (U+0020–007E)
- Latin-1 supplement (U+00A0–00FF) — gives us `©`, `·`, `°`, all Western European accents
- Latin Extended-A (U+0100–017F) — gives us Polish/Czech/Hungarian/Turkish accents
- A handful of typographic punctuation: en/em dashes, curly quotes, bullet, ellipsis, prime marks, ™

Result: `fonts.css` shrinks from ~870KB to ~150KB while still covering every European name a user might type into the EXIF author field. CJK author names fall back to the system sans-serif — a deliberate trade-off (covering CJK would re-bloat the bundle to multi-MB and we don't render Chinese in the caption itself, only the optional Author line).

The subsetter is the [`subset-font`](https://www.npmjs.com/package/subset-font) npm package (devDependency, harfbuzz-wasm under the hood). `npm install` pulls it; `npm run build-fonts` regenerates `fonts.css` from the source TTFs.

### Brand logos (`public/logos/` + `public/logos.json`)

Source SVG files live in `public/logos/`. `scripts/build-logos.js` (run via `npm run build-logos` or implicitly by `fetch-logos.sh`) parses each:

1. Strip Inkscape/Sketch/Sodipodi namespaces and `<metadata>` blocks.
2. Detect monochrome vs multi-color via `fill="..."` and `style="...;fill:...;..."`.
3. Namespace internal element IDs (so multiple logos can coexist in one composition without `<defs>` ID collisions).
4. Extract viewBox + brand color.

Output: a single `public/logos.json` keyed by slug, fetched once at boot. Re-run after adding/replacing an SVG.

`logoInlineSvg` in `public/shared/render.js` decides at render time:
- **Monochrome** logos respect the caller's `fillColor` (via `resolveLogoFill` — picks brand hex unless contrast against bg < 1.3).
- **Multi-color** logos render with their original palette untouched.

**Tight viewBoxes**: existing repo SVGs are already pre-tightened (legacy `tighten-bboxes.js` was deleted along with sharp). Future logos added via `fetch-logos.sh` will use their natural viewBox; if a fetched simple-icons SVG renders too small relative to captions, manually tighten it (e.g., open in Inkscape → File → Document Properties → Resize to content, or use a one-off Node + `sharp.trim()` script).

**Add a brand:** drop a well-formed SVG into `public/logos/<key>.svg`, run `npm run build-logos`, refresh browser. If EXIF `Make` / `LensMake` doesn't directly match the filename, extend `ALIASES` in `public/shared/render.js`.

### Frames (`public/frames/<name>.js`)

Each frame style is a single self-contained file under `public/frames/`. It runs an IIFE on load and calls `R.registerFrame(name, definition)` to slot itself into the shared `FRAMES` registry. `shared/render.js` only holds the empty registry + `resolveFrame(name)` lookup — no frame data.

The shell loads every frame script after `shared/render.js`: index.html via `<script>` tags, the list in worker.js, smoke.html with the `public/` prefix, `VERSIONED` in service-worker.js. Adding a frame means creating one new file and adding it to those four lists (plus the seg button + i18n label below).

Frames are organized into 5 visual families. In the Edit tab each has a tile in `#frame-strip`, built by app.js from the registry in the order of the script tags, after a first tile "no frame".

| family | name | bg | textStyle | layout mods | shadowDefault (blur/offsetY/opacity) | decorate |
|---|---|---|---|---|---|---|
| **Editorial** | `frosted-noir` (alias `frosted-dark`) | blurred self-image, strong dim | light | — | 90 / 28 / 0.45 | — |
| **Gallery** | `gallery-white` (alias `white`) | solid `#f4f3ee` | dark | — | 60 / 18 / 0.18 | passe-partout double thin lines (1.5px outer, 0.9px inner) |
| **Instant** | `instax`   | solid `#fffdf6` | dark  | `extraBottom: 240, fgYBoost: -120, radiusOverride: 4` | 30 / 12 / 0.18 | — |
| | `torn`     | solid `#f4ecd6` | dark  | — | 50 / 16 / 0.20 | procedural jagged silhouette via `clipPath: tornClip` + dark hairline along the tear via `decorate`. **Tunable via cfg**: `tornJitter` (depth 0–14), `tornStep` (sample density 3–14), `tornEdgeOpacity` (0–0.5). Frame defaults `torn: { jitter: 6, step: 7, edgeOpacity: 0.22 }` |
| **Film** | `film-35`   | solid `#100c08` | light | `topPaddingBoost: 70, bottomPaddingBoost: 90` | 0 / 0 / 0 | sprocket-hole rows top+bottom (density adapts to fg width) + cream "BRAND · ISOT · DX" edge print + EXIF-day frame number on the bottom gutter |
| | `film-mf`   | solid `#e8d7ab` (aged amber fiber paper) | dark | `topPaddingBoost: 100, bottomPaddingBoost: 120` | 40 / 12 / 0.16 | aged gelatin silver print: deckle hairline + italic library notation + **vintage aging effects** baked into decorate — sepia multiply tint on the photo, diagonal screen-gradient partial fade (upper-left bleached, simulating decades of light exposure), radial corner vignette (handling oxidation), 18 deterministic foxing spots scattered across the paper margin (rejected from photo + caption zones; scale-free seed + per-candidate indexed hashing since 1.16.1, so the pattern is identical across drag/preview/export render scales). This is the print AFTER 50 years, not the fresh print |
| | `slide-mount` | solid `#e6dac0` (warm cream cardstock) | dark | `topPaddingBoost: 100, bottomPaddingBoost: 120` | 0 / 0 / 0 (photo is **inset**, not raised) | mounted-transparency look. Caption + topBadge text come from the standard caption + topTemplate systems, but slide-mount destructively paints the leather over them and **re-stamps them in decorate** with an embossed treatment (1.5·s px down-offset inverted-light layer underneath the dark text → "pressed into leather"). **Pebbled-leather surface** is a 128×128 `createPattern` tile (module-level cached, built once per context): cream base + ~180 discrete tile-wrapping pebble bumps each painted as a warm highlight ellipse offset upper-left + a sepia shadow ellipse offset lower-right (fixed lighting → 3D feel) + ±7 per-pixel grain on top. `pattern.setTransform(scale)` keeps pebble density physically constant across quality settings. Plus ~15 broad soft radial patches (low-frequency unevenness; scale-free seed + indexed hashing since 1.16.1). **Bevel cues** around the aperture: ~8 base-px highlight gradient on cream top+left + matching dark gradient on cream bottom+right. **Photo aperture**: heavy dark hairline (`rgba(15,8,4,0.82)`, ~1.4·outputPx) + 2-stop inset shadow inside the photo (24 base-px deep, top+left). **Outer wine border** `#3a1822` (28 base-px ring on all 4 sides) drawn last. **Engine contract**: `clientRender.js`/`worker.js` stash `args.captionImg` + `args.topBadgeImg` for any destructive decorate hook to re-stamp; non-destructive frames ignore them |
| **Print** | `halftone` | solid, color taken over by `params.halftone.paper` | dark | `radiusOverride: 0` | 0 / 0 / 0 (print is flat) | none — the frame's identity lives in its `fx` hook (two-ink halftone screening of the composed fg, see "Frame `fx` hook" below). `noCaption: true` — this frame renders NO EXIF caption (1.12.0 design ruling: the screened image is the whole print); caption/template knobs are inert while active, surfaced via the notation hint + template-compat hint. 7 cfg knobs (`htInk`/`htPaper` — first `color`-kind harness knobs with `swatches` array; `htCell`/`htPx`/`htAngle`/`htTone` sliders; `htShape` stepper). Paper takeover of bg.color follows the instax tintColors pattern |

**Retired frames** (0.22.0 — see `FRAME_ALIASES` in `shared/render.js`): `frosted`, `polaroid`, `gallery-noir`, `editorial`, `editorial-mirror`, `kodak-pro`. Old share-codes / saved presets that reference them resolve via the alias table at preset-apply time (closest survivor → render anyway with `resolveFrame` fallback). `applyPresetToCfg` rewrites `cfg.frame` to the survivor name so the UI shows a coherent seg-button state. Migration table:

| old | new | what's lost |
|---|---|---|
| `frosted` | `frosted-noir` | lighter bg dim variant (no `bgDarken` cfg knob yet) |
| `polaroid` | `instax` | smaller bottom slab + sharper radius; pad/captionH knobs recover most of it |
| `gallery-noir` | `gallery-white` | color inversion (black gallery wall) |
| `editorial` / `editorial-mirror` | `gallery-white` | asymmetric right/left strip layout (no successor) |
| `kodak-pro` | `gallery-white` | red+black "Kodak Professional" wordmark stamp — recover via `cfg.topTemplate = 'wordmark'` on any frame |

Each frame carries a `shadowDefault` (drop shadow under the rounded foreground photo). User-tunable with three sliders in the Edit tab and overrideable in cfg. `opacity = 0` short-circuits the entire shadow render path.

**Frame `fx` hook (1.12.0+)** — the third frame hook, and the first that rewrites the photo's own pixels (`decorate` paints AROUND the photo, `clipPath` reshapes its outline). `frame.fx(ctx, layout, args)` runs AFTER the fg photo/collage cells are drawn and BEFORE caption / topTemplate badge / `decorate` / seal — so text and stamps stay crisp solid ink over the processed pixels. Like `decorate` it also runs in the export workers (guarded `typeof frame.fx === 'function'` + try/catch — zero cost for frames without it). Hooks must be DOM-free: OffscreenCanvas (with a `document.createElement` fallback for old main-thread Safari) + ctx primitives. `halftone` is the reference implementation: it reads back the fg envelope region at a working resolution defined in base-1440 units (`workW = fgW_base / htPx` — **independent of render scale**; `chunk = px·scale` must NOT be floored at 1: the old `Math.max(1, …)` floor made workW scale-dependent whenever `px·scale < 1`, so the 0.2× lights-down drag frames screened at a 2.5× smaller lattice — ~40% of pixels flipped on release — and even the 0.5× preview disagreed with export for `htPx = 1`; fixed 1.16.1), runs one ImageData pass (Rec.709 luma → tone gamma → rotated-grid spot-function threshold → binary ink/paper), and blits back with `imageSmoothingEnabled = false` **when `chunk ≥ 1`** (chunky-dot identity) but **smoothing ON when `chunk < 1`** — nearest-neighbor *downscaling* a binary lattice below Nyquist shreds it into aliasing debris; smooth downscale shows the screen's true local average (the print seen from farther away), so release/settle only sharpens, never restructures. Scope is the fg envelope only (never the frame margin — a cream margin would otherwise sprout an ink speck at every screen-cell center); collage gutters inside the envelope are paper-colored and screen back to near-paper. Rotating the photo does NOT rotate the screen (fx works on composed canvas pixels, matching PS's flatten-then-filter behavior) — that's a feature. No fx result cache in v1: the working buffer is small (~0.5M px typical, one arithmetic pass) and a cache key would have to mix in crop/rotation/collage/all ht\* knobs; if Compose drags ever feel heavy, the P2 lever is doubling `htPx` while `isDragging`.

**Frame `decorate` hook**. `R.registerFrame` accepts an optional `decorate(ctx, layout, args)` function. `compose()` runs it AFTER caption rendering and BEFORE the user signature overlay, also in the export workers. Use it for frame-specific decorative passes — gallery passe-partout, film sprocket holes, editorial separator lines, slide-mount labels, etc. Must be self-contained: workers have no DOM, so don't call `document.createElement` from inside; use `ctx` primitives + `R.pathRoundRect` (the public rounded-rect path helper, with arcTo fallback for older Safari).

**`layout.outputPx`** is a soft scaling factor for hairlines: `Math.max(1, N * outputPx)` produces stroke widths that stay thin even at `quality: high` (where naive `N * scale` would bloat to 3-4 canvas-px). Defined as `Math.max(0.5, scale * 0.6)`. Use this in decorate hooks for borders, separator lines, fine print stamps — anything that should READ as a hairline regardless of export resolution.

**Asymmetric layout options** (frame `layout` field):
- `topPaddingBoost` / `bottomPaddingBoost` (base-1440 units): symmetric vertical extension. `film-35` uses both to make room for sprocket rows; instant frames historically used only the bottom variant via `extraBottom` (which boosts the *caption zone*, not the padding).
- `extraRightInset` (base-1440 units): carves a strip out of the right side of the canvas for asymmetric editorial layouts. When > 0, the foreground anchors to left padding instead of centering, so the right strip becomes a clean vertical zone.
- `fgXOffset` (base-1440 units): horizontal shift of the centered photo, ignored when `extraRightInset` is in effect.
- `captionPrefer`: `'right' | 'left' | 'top'` — overrides the default bottom-priority caption routing; falls back to the default order when the preferred zone's gap is too small. **No shipped frame sets it, nor `extraRightInset` / `extraLeftInset` / `fgXOffset`** (their only users, the editorial frames, were retired in 0.22).

### Render parameter resolution (`resolveRenderParams`)

`renderPreview` and `renderFinal` both feed `frame` + cfg through `R.resolveRenderParams(frame, cfg)`. Returns `{ bg, shadow }` with all numbers concrete; renderers never re-implement `cfg.X ?? frame.X ?? hardcoded` fallbacks. User-overrideable cfg fields:

- `bgBlur` (0–120) / `bgBrightness` (0.5–1.2) / `bgSaturation` (0.5–1.6) — only for `frame.bg.type === 'frosted'`. Frame switch resets to `null` (use preset).
- `shadowBlur` (0–160) / `shadowOffsetY` (0–80) / `shadowOpacity` (0–0.8) — for any frame. Frame switch resets to `frame.shadowDefault`.

`darken` and `grainOpacity` of the frosted bg are user-tunable too (`#bg-darken` / `#bg-grain` in the `frosted-noir` card, `bgDarken` / `bgGrain` in its `frame.cfg`).

### Top-of-frame badge (`cfg.topTemplate`, 0.22+)

Independent of the bottom caption template. Stamps a brand-identity line into the frame's top padding zone — useful when the user wants "FUJIFILM · X-T5" floated above the photo without committing the caption strip to that role.

| value | shape |
|---|---|
| `'none'` | no badge (default) |
| `'brand-model'` | logo SVG + " · " + model text, centered over fg |
| `'brand-only'` | logo SVG alone |
| `'wordmark'` | oversized uppercase brand name, no logo (channels the retired `kodak-pro` aesthetic onto any frame) |

`R.buildTopBadgeSvg(exif, layout, opts)` returns a full-canvas SVG that `compose()` rasterizes via `svgToImage` and `drawImage`s **BEFORE** the frame's `decorate` hook. Rationale: frames that own their top padding (film-35's edge print, future kodak-style stamps) take visual primacy over the user-applied badge — `decorate` paints over the badge. For clean frames (frosted-noir, instax, torn, gallery-white) there's no conflict and the badge shows through. Badge auto-hides when top padding is below ~30 base-px (extreme custom aspects).

Its buttons are in the Caption tab. Goes through `LOOK_KEYS` so preset / share-code captures it. Frame switch resets to `'none'`.

### Caption overlay text lift (`cfg.captionOverlayTextLift`, 0.22+)

Only meaningful when `captionForceOverlay === true`. Range 0–120 (base-1440 px). Floats the overlay caption's **text** up by N px while the semi-transparent gradient backdrop stays pinned to the photo's bottom edge. 0 = legacy bottom-pinned text; 32 = subtle breathing room from the bottom edge (the value the `film-35-stack` factory preset uses); 120 = text floats ~10% of fg height up.

Implementation: `computeLayout` attaches `caption.textLift` (in canvas px) when caption ends up in overlay placement, then `wrapCaption` emits an inner `<g transform="translate(0 -textLift)">` wrapping the template's text content. Gradient `<rect>` stays at zone origin so it doesn't shift.

UI is the slider row right under the "Caption inside photo" toggle (`#caption-overlay-lift-row`), hidden when forceOverlay is off. Goes through `LOOK_KEYS`. Frame switch resets to 0.

### Templates (in `public/shared/render.js`)

Templates are organized into 4 grammars. Spec / Brand / Editorial / Stamp — pick the family by the role caption metadata plays in the composition.

| family | key | Layout |
|---|---|---|
| **Spec** | `minimal-text` | Centered single line: brand [· model]  focal aperture shutter ISO  (extras on second line) |
| | `tech-stack`   | Vertical stack: brand / model / params / lens·date — camera-OSD style |
| | `spec-grid`    | Horizontal magazine-grid (Hasselblad X2D reference): brand wordmark/logo + divider + model on top row, 4 outlined `boxedSpec` capsules (S / ISO / mm / F) below — for `bottom` placement |
| | `spec-rail`    | Vertical magazine-rail (Leica M10 reference): 4 `boxedSpec` capsules stacked along the long axis + brand cluster at the end — designed for `right`/`left` rotated zones |
| **Brand** | `brand-logo`   | Two-column with divider: brand-logo + model on left, params on right |
| | `brand-right`  | Mirror of brand-logo: params on left, brand-logo on right (kept until Phase 3 mirror flag refactor) |
| **Editorial** | `wordmark`   | Oversized brand mark / text + tiny date subline — luxury-minimalist |
| | `headline`   | Big "GPS · YYYY.MM" hero line + small spec subline; degrades to date-only when GPS missing |
| **Stamp** | `date-lens`  | Single line: date · lens (with lens brand logo inline when matched) |
| | `slate`      | Monospace OSD field grid (DATE / CAM / LENS / EXP) with hairline rules between rows |
| | `passport`   | Tiny bordered postmark stamp with date + GPS — best in caption zones with breathing room |

All bottom-strip templates support a **flash indicator** (small ⚡ glyph) when `showFields.flash === true` AND `exif.flashFired === true`. Helpers: `flashGlyphSvg(x, baselineY, textSize, fill)` + `flashGlyphWidth(textSize)` in `public/shared/render.js`. Each template handles its own positioning math. The newer templates (`wordmark` / `headline` / `slate` / `passport` / `spec-grid` / `spec-rail`) don't yet wire the flash glyph — flash is a "Spec / Brand" concern; editorial and stamp grammars deliberately stay clean, and the magazine-grid spec templates already telegraph "specs" via the capsule grammar without an extra glyph.

**`R.boxedSpec(x, cy, value, label, opts)`** is the public SVG primitive behind the spec-grid / spec-rail capsules: rounded-rect outlined value text + tiny uppercase label hanging below. Returns `{ svg, width, height, boxH }`. Available to any future template / decorate hook so the magazine-style capsule rhythm doesn't get re-implemented per template.

**Add a template**:
1. Write a function inside `public/shared/render.js` and register it in the `TEMPLATES` map.
2. Add an option to `<select id="template">` in `public/index.html`.

(There is no longer a backend allow-list to update — `app.js` passes `cfg.template` straight through to `R.buildCaptionSvg`, which falls back to the default if unknown.)

### Custom seal / signature overlay (`public/shared/render.js → customLogoRect`, v2 since 1.11.0)

Users upload one seal image (SVG or PNG) drawn as the very last layer of `compose()`. **It is NOT clipped to the photo** — it floats freely over the WHOLE canvas, so it can sit on the photo OR in the frame margin / border / caption band. Placement is direct-manipulation (drag / scale / rotate) in the `#seal-modal` surface, not a 9-anchor grid.

**v2 schema** (`cfg.customLogo`, one object — all fields ride the existing preset/cascade plumbing via `{...customLogo}` spread, so nothing structural changed there):

| field | type | meaning |
|---|---|---|
| `data` | dataURL | the uploaded SVG/PNG, base64-inlined |
| `type` | `'svg'` / `'png'` | source format (MIME prefix at upload) |
| `cx` / `cy` | 0–1 | normalized **center** position relative to the full canvas (`layout.canvas.W/H`) |
| `scale` | 0.02–0.60 | width as a fraction of **canvas width** (was fg width in v1) |
| `rotation` | deg | clockwise; applied around the seal center |
| `flipH` | bool | horizontal mirror (applied after rotation in the seal's local x-axis) |
| `blend` | enum | `'normal'\|'multiply'\|'screen'\|'overlay'\|'darken'\|'lighten'` → `customLogoRect` returns it pre-translated to a `globalCompositeOperation` string |
| `opacity` | 0.2–1.0 | global alpha multiplier |

**Render**: `customLogoRect(layout, customLogo, imgAspect)` returns `{x,y,w,h,rotation,flipH,blend,opacity}` (x/y = top-left of the UNROTATED box; longer edge capped at `0.8·max(canvasW,canvasH)`). `compose()` uses it as: `save → globalAlpha → globalCompositeOperation=blend → translate(center) → rotate → flipH ? scale(-1,1) → drawImage(-w/2,-h/2) → restore`. `restore()` resets the blend so it can't leak into later draws. No clip.

**Global identity model** (1.11.0 — unified the old "upload global / position per-photo" split): the entire seal object is ONE global identity. `applyCustomLogoEverywhere(payload)` is the single commit path — used by upload, clear, the panel blend/flip/opacity controls, and the `#seal-modal` Apply — writing to `draftCfg` + every loaded photo + `localStorage['phototools.customLogo']`. `patchSeal(partial)` merges a field change and re-commits globally. "Apply frame to all" also carries `customLogo`.

**UI split**: the Stickers tab holds upload + the non-spatial *ink settings* (blend seg `#seal-blend-seg`, flip toggle `#seal-flip-toggle`, opacity `#signature-opacity`) + a "Place on canvas…" CTA (`#seal-place-btn`, disabled until a seal is loaded). Spatial properties (cx/cy/scale/rotation) are edited only in `#seal-modal` via the `SEAL_PLACE` IIFE (drag body to move, corner handles / pinch to scale, rotation knob / two-finger twist / rot-bar to rotate; arrows nudge, Shift = free-rotate; ±3° snap to 0/90/180/270). `SEAL_PLACE` reuses the Compose darkroom shell CSS + `snapshotCfgForRender` projection (overriding `customLogo` with the working seal); because cx/cy/scale are canvas-normalized, the displayed canvas CSS box IS the coordinate space — no layout coupling needed for the overlay box.

**Migration** (`migrateCustomLogo` in app.js): v0 string-anchor / v1 `{position:{anchor,dx,dy}, scale(fg-rel)}` → v2. 9 anchors map to a normalized canvas-center table (mirrored in render.js's `legacyAnchorCenter` defensive fallback); dx/dy fold into cx/cy as canvas fractions; `scale × 0.85` (fg ≈ 0.85 of canvas width); rotation/flipH/blend default; `position` deleted. Runs at every persistence boundary (localStorage hydrate, preset apply).

Decoding:
- Main thread: `customLogoCache` (Map, max 3) in `public/clientRender.js`, keyed by dataURL → `Promise<ImageBitmap>`.
- Workers: each worker decodes on every job (no cache).

SVG note: `ensureSvgDimensions` (app.js) still required at upload — `createImageBitmap` rejects dimensionless SVGs and workers have no `HTMLImageElement` fallback.

Storage: 2MB upload cap (pre-encoding). The clear button (`#signature-clear-btn`) wipes the seal from every loaded photo + draftCfg + localStorage in one shot.

### Looks (0.20+, a page of the panel since 2.0)

A look is the whole appearance in one tap. `#look-btn` in the top bar opens the **looks page** (`#page-looks`): the factory looks, the saved ones, and save / share / paste. It opens by itself after importing into an empty roll. Tabs are for changing one thing, looks for changing everything, which is why the button stands apart from them.

**Changed since the look was applied.** `applyPresetByName(preset, look)` stores the cfg of that moment in the photo's own `entry.look` (`{ baseline, label or nameKey, … }`, painted through `lookName()` so that names the app gave follow the language; `state.draftLook` when nothing is loaded; read through `activeLook()`). It covers LOOK_KEYS + showFields only: the seal, custom background and collage are choices of their own, and swapping a seal must not say that the look has changed. `syncLookValueDisplay()` runs with every render request and shows a dot on the button when `cfgDivergesFromBaseline(cfg, look.baseline)`; the comparison is a loose `==`, so that fields missing from old share codes don't count as changes.

**Tiles (looks 1.17.0, frames 2.0).** Every frame tile, look tile and saved-look row holds a `.tile-shot` canvas, registered with `tilePicture(dress, scale)`: `dress(cfg)` changes a copy of the photo's cfg to what choosing the tile gives. `paintTiles()` draws those of the open page one after another. Call it after anything that changes what the tiles show; it is not called for every edit. **It must never delay the photo on the stage**: a tile starts only when the photo's own picture is finished (`pictureOf`), nothing was touched for 300 ms and no finger or button is down; visible tiles go first and a new call ends the old run. The layout suite checks this (`tiles`). It uses `CR.renderPreview` with `transient: true`, which bypasses the bg / caption caches: they are small (6 / 20 entries), and six side renders would evict the main preview's entries. The sign (emoji, or a small frame) shows until there is a picture.

**Save / share / paste flow** (single panel, no dialogs):
- ✚ Save — prompt for name, snapshot cfg via `presetFromCfg(activeCfg(), { includeCustomLogo: true })`, write to `localStorage['phototools.presets']`, then `setLookActive` adopts the just-saved preset as the current applied look (so the modified-pulse clears immediately).
- ↗ Share — `presetFromCfg` with `includeCustomLogo: false`, base64url-encode, copy `#p=<code>` URL to clipboard. Also available per-row in the user list.
- ⎘ Paste — `navigator.clipboard.readText()` (with `prompt()` fallback for browsers that gate readText), accept either a full URL with `#p=...` or a bare base64url code, decode, apply.

### Presets (data model — schema + storage)

The preset data model is the persistence layer behind the LOOK system. It captures the "look" half of cfg (everything except per-photo `exifOverride` and global `format`/`quality`) into a named slot. Implementation lives entirely in `public/app.js` — no separate module. Two storage paths:

| Storage | Where | Includes `customLogo`? | Use |
|---|---|---|---|
| Named local presets | `localStorage['phototools.presets'] = { name: preset }` | yes | long-term personal library |
| Share code | URL hash `#p=<base64url-encoded-JSON>` | no | one-shot link to a friend |

Schema:
```js
{
  v: 1,
  aspect, frame, template, padding, captionHeight,
  bgBlur, bgBrightness, bgSaturation,
  shadowBlur, shadowOffsetY, shadowOpacity,
  radiusOverride,        // null = use frame.layout.radiusOverride or aspect base.radius
  captionForceOverlay,   // true = bypass auto-routing, stamp caption on photo bottom
  showFields,
  customLogo?  // local presets only; share codes strip this
}
```

**Encode/decode**: plain JSON → UTF-8 → base64url (no compression). A typical preset is ~500 bytes JSON → ~700 bytes URL — well under any browser limit. `LOOK_KEYS` in `app.js` is the source of truth for which fields make the trip.

**Schema v:1 stays additive.** New fields like `radiusOverride` / `captionForceOverlay` are introduced without bumping `v` — old presets / share-codes that don't carry them simply default to null / false on apply, so backwards compat holds. Bump to `v: 2` only when changing the *meaning* of an existing field or when removing a field whose absence used to imply something different.

**Applying a look starts from defaults (1.16.4).** `applyPresetToCfg` writes every LOOK_KEYS field: fields the preset lacks get the frame's default (`lookDefaults(frame)`), never the photo's previous value. Before that, the same look gave different results depending on what the photo had been through. Seal, custom background, crop, rotation, collage and typed EXIF are left alone.

**Apply scope**: applying a preset writes to `activeCfg()` + `state.draftCfg` so future imports inherit, but **does not** mutate other already-loaded photos. Users propagate via "Apply frame to all" if needed (matches the existing one-look-many-photos flow).

**Hash boot**: `applyHashPresetIfPresent()` runs once after `loadBundle()` — decodes `#p=…`, applies to draftCfg, `history.replaceState`'s the hash away (so refresh doesn't reapply, and the URL doesn't leak into the user's next share). Auto-apply, no confirmation dialog. Decode failure surfaces `status.presetHashBad`.

**Naming**: `prompt()` with default `Preset YYYY-MM-DD HH:MM`. Same-name save overwrites silently. 60-char cap.

**Versioning**: `v: 1` field. Old code refuses unknown versions and surfaces `presetHashBad`. Additive field changes (see above) stay on v:1.

**Factory presets** (`FACTORY_PRESETS` const in `public/app.js`). Curated seed looks shipped with the app — read-only, never written to localStorage, surfaced as the 4-column tile grid at the top of the looks page (`#look-factory-grid`). Each entry is `{ id, nameKey, iconEmoji, preset }`, where `preset` is the same v:1 schema as user presets so `applyPresetToCfg` is the single apply path. Both factory-tile clicks and user-row clicks go through `applyPresetByName(preset, label, opts)` (shared helper that owns customLogo sync + lookState baseline capture + modified-state reset + status toast).

Adding / editing a factory preset:
1. Edit the `FACTORY_PRESETS` array in `public/app.js`. Pick a `frame` + `template` combo that the design language actually supports (run dev and check); set every LOOK_KEYS field explicitly so future schema additions don't silently default.
2. Add a `preset.factory.<id>` key to **both** locales in `public/i18n.js`.
3. (Optional) Update the README feature list if the new seed showcases an architectural unlock.

**Design rule for factory presets**: every parameter a seed sets must also be **reachable from the UI**. If a seed needs a knob the user can't dial themselves, expose the knob first (slider / toggle / picker), then add the seed. Otherwise the user can't fork the preset, and we've shipped a "skin" instead of an engine showcase. Past examples:
- `radiusOverride` was unlocked from frame-only to cfg+UI specifically so "35mm authentic" could set it AND users could keep dialing it.
- `captionForceOverlay` likewise.
- `topTemplate` + `captionOverlayTextLift` (0.22) were unlocked as new cfg+UI knobs specifically because the curated `torn-paper-stack` preset wanted "FUJIFILM · X-T5" at the top and `film-35-stack` wanted the watermark lifted 32px from the bottom edge — neither was reachable before, so both knobs landed first, then the seeds.

**0.22.0 preset rework**: the library was cut from 7 generic seeds to a few tuned ones that each commit to a finished aesthetic (every LOOK_KEYS field set deliberately). Six ship today; `FACTORY_PRESETS` is the list. User-saved presets in localStorage are untouched.

### Custom background image (`cfg.customBg`)

`cfg.customBg = null | { data: dataURL, type: 'jpeg'|'png', name }` lets the user pin a chosen image as the bg blur source for frosted / frosted-dark frames, instead of using the photo itself. All other frosted params (blur, brightness, saturation, darken, grain) still apply on top.

Render path: in `compose()`, when `params.bg.type === 'frosted'` AND `args.customBg.data` is set, the bg pass decodes the dataURL via `decodeCustomBg` (LRU cache, sibling of `decodeCustomLogo`) and uses it as the source instead of `bitmap`. Bg cache is bypassed when customBg is set — keying caches by full dataURL would balloon memory and the blur is GPU-cheap to redo. Custom bg also ignores `cfg.rotation` deliberately: rotating the photo shouldn't tilt the chosen backdrop.

UI: `#custom-bg-block` in the Edit tab, below the frame's knobs, shown for frosted frames (`paintSwitches`). Upload cascades the compressed dataURL to `draftCfg`, every loaded photo, and `localStorage['phototools.customBg']`. The picker accepts JPEG / PNG / HEIC; HEIC sources route through `HeicTools.transcode` first.

Compression at upload time: `compressBgImage()` decodes the source via `createImageBitmap`, downscales to fit `CUSTOMBG_MAX_EDGE` (1024px long edge), and re-encodes as JPEG `q=0.72`. The bg layer renders behind a sigma-60..90 blur, so detail below ~4 px in the source is invisible in output — anything finer than 1024×0.72 is just bytes for nothing, and going much smaller starts letting JPEG block artifacts poke through the blur in lighter midtones. There's still a `CUSTOMBG_HARD_CAP` (32MB raw) so the picker refuses files large enough that even attempting decode would be wasteful, but otherwise any source size is accepted. Clear wipes everything globally.

Solid-bg frames (white / black / polaroid) ignore customBg.

### Crop (`cfg.crop`)

`cfg.crop = null | { x, y, w, h }` is a rect in **post-rotation [0..1]** coordinates. The user crops what they see in the rotated preview, so the modal renders the source pre-rotated and the rect is captured in that frame; render-time math then reverses the rotation to produce a bitmap-space `(sx, sy, sw, sh)` for `drawImage`.

The math lives in `R.srcRectFromCropRotation(bm, rot, crop)` and is exported from `public/shared/render.js`. `clientRender.js` calls it for the foreground draw and the frosted-bg draw, so a cropped photo also crops its self-blur backdrop. Customer bg (`cfg.customBg`) deliberately skips both rotation and crop — the chosen backdrop is independent of the photo's framing decisions.

Layout: `buildLayoutAndCaption` feeds `computeLayout` the cropped+rotated effective dims (`postW * crop.w`, `postH * crop.h`), so the foreground rect's aspect tracks the cropped silhouette rather than the source bitmap.

Cache invalidation: `bgCacheKey` mixes in a 3-decimal-rounded crop tag so each crop variant lives in its own cache slot.

UI: a `<dialog id="crop-modal">` with the source pre-rotated onto a canvas + an absolutely-positioned rect overlay with 8 handles (4 corners + 4 edges) and a draggable interior. State machine in `app.js`: pointerdown on rect/handle records start state, document-level pointermove/pointerup do the drag. Apply writes to `activeCfg().crop`; Reset clears to full image; Cancel/× discards.

In collage mode the crop applies to the primary cell only — partner files have no crop UI of their own and inheriting the primary's rect would be nonsense.

### Compose mode (`<dialog id="compose-modal">`, 1.1+)

`#crop-btn` in the Edit tab opens a full-bleed direct-manipulation surface for **crop / rotation / per-edge padding**. It is the only place to crop and rotate; the four margins can also be set with sliders in the Edit tab.

**Aesthetic**: darkroom + view-camera ground glass. Warm-dark palette (`--c-ink-*` / `--c-cream-*`) + single amber safelight (`--c-amber: #d4a574`), declared on `:root` + film-leader callout + measurement HUD that follows the cursor. The Compose dialog is the only place in the app that has its own palette — justified because it reads as "a different room you've stepped into."

**Strict-exclusive modes** (the bench at the bottom is the mode switcher; CSS `data-focus="crop|pad|rot"` on the stage drives both visibility AND `pointer-events`):

- **Crop mode** (`data-focus="crop"`) — 4 corner brackets + 4 edge mid-pins on the photo are interactive. Drag inside the photo body = pan-crop (shifts crop origin without resizing). A floating **aspect chip bar** sits below the photo (Free / Frame / 1:1 / 3:4 / 4:3 / 9:16 / 16:9 / **Custom**). Clicking a chip locks the crop to that pixel ratio + re-fits the rect centered + maximized. When locked, edge mid-pins fade out (only corners drive resize); corner drag maintains aspect via dominant-axis driver + reverse-anchor on the opposite corner. The "Custom" chip opens `<dialog id="aspect-modal">` via `openAspectModal({ onApply })`; the callback writes to the local `COMPOSE.cropAspect` state (not `cfg.aspect`). Compose is the only user of that dialog. Lock state is ephemeral — resets to Free on every dialog open.
- **Padding mode** (`data-focus="pad"`) — 4 push-bar capsules in the margin between photo and frame edge are interactive. Each adjusts one edge's `paddingTop/Right/Bottom/Left` in cfg.
- **Rotation mode** (`data-focus="rot"`) — all photo-overlay handles fade out + go non-interactive; a **horizontal 360° slider bar** appears between the stage and the bench (range -180..180, step 0.5, with ↶↷ ±90 quick buttons + reset). The slider is wired to `cfg.rotation`; tiny <0.4° auto-snap to 0°.

Inactive modes' handles get `opacity: 0` AND `pointer-events: none` — they can't be tab-focused or accidentally clicked. Switching modes is via clicking a bench module's chrome (not the inputs/reset button, which retain their own meaning) OR via keyboard 1/2/3. There is no "all on" mode — the v1.1.0 prototype had spatial-layering "everything visible simultaneously" but it created visual + interaction noise (pad handles overlapping crop edges, photo content competing with a knob on top); user feedback was that mode-exclusive is cleaner.

Reasons each mode looks different from the others:

| mode | photo overlay | bench module bottom strip | hint |
|---|---|---|---|
| crop | corner brackets + edge pins + center cross visible | active bench mod's top hairline lights amber | "drag corners · drag inside to pan" |
| pad | only 4 edge capsules visible | active bench mod's top hairline lights amber | "push the edge bars" |
| rot | nothing on photo — full-width slider bar appears between stage and bench | active bench mod's top hairline lights amber | "drag the slider below · any angle" |

**Ghost layer** (the visual signature of the redesign): the cropped portion of the source displays at 100% inside the photo aperture (the actual rendered preview canvas), while the parts of the source *outside* the aperture extend visibly at 30% opacity (a CSS-positioned `<img>` placed behind the canvas, rotated to match the photo's rotation). The user sees "everything they're cropping out" without having to imagine it. Outside the source-extent boundary, the frame chrome (paper, caption, decoration) covers the ghost at full opacity. Math is in `updateGhost()` in app.js — positions the full uncropped source so its cropped sub-rect aligns exactly with the canvas's fg rect. Ghost only fades in during crop and rot focus (it's noise during padding adjustments where the photo content isn't being clipped further).

**Bench** at the bottom is the singular mode switcher AND live state readout AND numeric editor. Each module (crop / pad / rot) is clickable to activate. Every number (crop W/H, padding T/R/B/L, rotation degrees) is a `<input type="number">` that writes through to the working cfg on input. Tabular-numeric monospace + tiny amber pulse rule when focused. The "Apply" button on the right commits the working cfg back to `activeCfg()`; "Cancel" discards.

**Performance — low-res drag rendering + GPU compositor handles**: while any handle is being dragged (or the rot slider thumb is being moved), `COMPOSE.isDragging = true` and `CR.renderPreview` is invoked with `customScale: 0.2` instead of the default `PREVIEW_SCALE: 0.5`. The canvas drawing buffer drops from ~720×1280 (922K px) to ~288×512 (147K px) — ~6.3× pixel reduction — and per-frame render time falls from 50-80ms range into the 10ms range, restoring 60fps drag feel. `cfg` is resolution-independent (crop normalized 0..1, padding in base-1440 px, rotation in degrees) so geometry stays correct across scales; only sharpness differs during drag. On `pointerup` a 120ms settle timer fires one full-scale re-render. Independently, all handle positioning uses `style.transform = translate3d(...)` (not `style.left/top`) and `will-change: transform` is set on every handle — promotes each to its own compositor layer so position updates skip layout + paint and stay GPU-side.

**Drag geometry never depends on the painting scale (1.16.4).** Layout, handles and pointer maths always use `COMPOSE_SCALE_REST`; only the painted canvas drops to 0.2. `stageScale` is frozen during a drag (refitting mid-drag moves the picture under the finger), and a crop drag keeps the view still, showing the new rect in `#compose-crop-live` until release. Pad bars follow the photo edge they touch: pulling the top bar down widens the top margin. The dialog commits to the photo it was opened for (`COMPOSE.entry`), not to whichever is active at Apply.

**`frame.minPadding` soft warnings**: each frame def can declare `{ top?, right?, bottom?, left? }` in base-1440 px (e.g. film-35: `{ top: 70, bottom: 90 }` for sprocket rows; slide-mount: `{ top: 100, right: 80, bottom: 120, left: 80 }` for the leather bevel). When the user's padding on an edge dips below the recommended minimum:
- a soft red dashed band appears on that edge of the canvas (in the warning region)
- the corresponding bench number turns red
- the measurement HUD's aux row says "below min"

The Edit tab says the same in words under the margin sliders (`tightSides()` in ui/knobs.js). It warns below the smaller of `minPadding` and the frame's own default, because slide-mount asks for 80 at the sides but gives itself 70, and a frame must not warn about itself.

The warning **doesn't clamp** — the user can dial through anyway (the product direction is "more user-controllable knobs", not "guard rails everywhere"). Frames without `minPadding` declared (frosted-noir / gallery-white / torn) never warn — they have no decorations dependent on specific padding zones.

**Layout integration**: per-edge padding overrides flow through `R.computeLayout` via `opts.paddingTop / Right / Bottom / Left`. When any edge is non-null, the override WINS — frame.topPaddingBoost / aspect.bottomPaddingBias are bypassed on that edge (the user explicitly said `paddingTop: 0`, so no frame boost adds film-35 sprocket space anymore). Null edges fall through to legacy behavior (`padding` scalar + frame boost + aspect bias), which is also what a change of frame resets all four to so a fresh frame gets its natural decoration space back.

**Room for the picture.** The controls share the stage with it: stacked under the picture in portrait, a 288px right column in landscape. `stageRoom(stage)` in app.js is the one place that works out what is left (Seal uses it too); anything new pinned to that stage must be subtracted there or it will cover the photo.

**Mobile parity (1.1.2+ → 1.2.0)**: the mobile Compose dialog is a **parallel UI**, not a CSS-reflow of the desktop bench. Same `<dialog id="compose-modal">` but new markup elements appear only on `max-width: 700px`, while the desktop `<footer class="compose-bench">` hides via `display: none` in the same media query. Both surfaces share the same JS state (`COMPOSE.cfg` / `setFocus` / `setRotationDeg`).

**1.2.0 — crop interaction rewrite ("Through the Aperture")**: the v1.1.x mobile crop kept the corner-bracket handle UX from desktop and the result was completely unusable on touch — `28×32px` handles smaller than a fingertip, finger occlusion of the very thing being grabbed, and "drag handle = resize / drag inside = pan" mode judging that requires mouse-style hover-test that touch cannot do. v1.2.0 throws all that out and adopts the iOS-native crop grammar (Apple Photos / Instagram / Lightroom Mobile):

- **Aperture is fixed; photo moves behind it.** A semi-opaque dark mask covers everything except a centered aperture rectangle. The user pans the photo with one finger and pinches with two — what's inside the aperture IS the crop. No handles to grab, no mode confusion.
- **Markup**: `<div id="compose-aperture-shell">` (mobile-only, gated by media query + `data-focus="crop"`). Inside it: `<canvas id="compose-aperture-photo">` (the rotated source pre-rendered once; CSS transform handles pan/pinch) + `<div id="compose-aperture-frame">` (the aperture border; its `box-shadow: 0 0 0 9999px rgba(8,6,4,0.78)` paints the dark mask, no extra DOM) + 4 corner brackets + rule-of-thirds grid + scale HUD.
- **Mask via box-shadow.** The "dark area outside the aperture" is one declaration — `box-shadow: 0 0 0 9999px rgba(8,6,4,0.78)` on the aperture frame. The frame itself is transparent; the huge spread paints everywhere except where the frame sits. Cheap and zero extra DOM.
- **Pre-rendered rotated bitmap.** On every entry to crop mode, `renderApertureBitmap()` draws the source bitmap with `cfg.rotation` baked in onto the aperture-photo canvas. From then on pan + pinch only update CSS custom props (`--ap-tx --ap-ty --ap-scale`) on that canvas — no per-frame canvas re-draw. GPU compositor handles the transform at 60fps.
- **Transform ↔ cfg.crop math** (in `app.js`'s `APERTURE` module). `applyApertureFromCfg()` reads cfg.crop and computes (`tx`, `ty`, `scale`) so the crop sub-rect of the photo lands exactly on the aperture rect. On `pointerup`, `writeCropFromTransform()` reverses it: cx = (ax-tx)/(s·bmW), cy = (ay-ty)/(s·bmH), cw = aw/(s·bmW), ch = ah/(s·bmH). Photo must always cover the aperture; `clampApertureTransform()` enforces this and auto-bumps `scale` if the user tries to drag past the edge.
- **Pinch math.** Standard "anchor under midpoint": at pinchstart record the photo-local point under the gesture midpoint; on every move, scale = scale0 · (dist/dist0), then tx/ty re-derived so the anchor stays under the current midpoint. Hard caps: down to `minScale` (photo just covers aperture), up to `minScale × 8`. Scale HUD on the right edge shows current zoom as a multiple of minScale.
- **`setPointerCapture` wrapped in try/catch.** Required for multi-pointer reliability — synthetic / non-trusted PointerEvents in some browsers throw on capture and would silently kill the pinch path. Lesson from MCP verification — the second `pointerdown` was silently failing because of an uncaught throw on `setPointerCapture`. Always wrap `setPointerCapture` calls when you have multi-touch handlers.
- **Aspect chips refactored as brass-style mini-plates** with shape glyphs encoding the aspect ratio (a small filled rectangle inside each chip with the actual pixel ratio of the aspect). On click → `applyAspectChipMobile(token)` re-fits cfg.crop to a max-area, centered rect of the new aspect, then re-calls `applyApertureFromCfg({ pulse: true })` which pulses the amber border for 600ms as a snap-acknowledgment.
- **Mobile chip handlers bind in capture phase** with `stopImmediatePropagation()` so the legacy desktop `bindAspectChips` doesn't also fire. Same pattern would apply for any future mobile-specific override on a button the desktop also binds.
- **Stage layering on mobile crop mode**: `compose-stage.aperture-active` class is set when aperture is on; it `visibility: hidden`s the regular canvas + handles + ghost. They stay in the DOM so a mode switch back can re-show them instantly — no remount.
- **Other modes unchanged**: pad still uses the 1.1.2 four-slider strip with L/R sync, rot still uses the slider bar. The aperture overlay is crop-mode-only.

Common mobile UX choices (apply across all three modes):

- **Mode switching** = floating right-side pill column on the photo, NOT a bottom tab bar (saves 60px vertical). 4 pills (crop / pad / rot / numeric ≡), 48×56 px each. Active pill is amber-filled.
- **Numeric editing** is collapsed by default. The ≡ pill opens a bottom-sliding sheet (`.compose-numeric-sheet`, `max-height: 45vh`) with the relevant inputs for the current mode. 95% of mobile users don't need it; for them the sheet stays hidden.
- **Padding mode uses 4 horizontal sliders + L/R sync toggle**. On-photo `.compose-pad-handle` is `opacity: 0 + pointer-events: none` under mobile. The sync toggle (default ON) mirrors L↔R drags so symmetric horizontal margins (the common case) are one slider gesture.
- **HUD bubble offsets away from finger** on mobile (touchX+30, touchY-60), with auto-flip when too close to viewport edges.

Touch-coarse rules (`@media (pointer: coarse)`) further enlarge crop corner / edge / pad / rot handles for any pointer:coarse device regardless of width — that block is independent of the mobile media query and applies to touch-capable laptops too.

**Arbitrary rotation**: the engine accepts any rotation degree (`R.inscribedSafeArea(bm, rot)` returns the rotation-aware safe area + `srcRectFromCropRotation` handles arbitrary angles in `compose()`). Compose exposes it as a -180..180 slider in 0.5° steps plus ±90° buttons. Crop is normalized in the rotation-dependent inscribed safe area, so at non-90° angles the ghost (full rotated source bbox) is larger than the croppable region; the engine clamps at render time.

### Rotation (`cfg.rotation`)

`cfg.rotation` is degrees clockwise. Up through 1.0 the UI was constrained to 0 / 90 / 180 / 270 via two ↶↷ buttons in the old crop dialog, but the engine accepts arbitrary angles. 1.1's Compose mode exposes this fully — default 90° snap with `Shift` for free rotation.

The rotation is **not** baked into the source pixels — it lives on cfg and is applied at compose time:

1. `buildLayoutAndCaption` swaps `bitmap.width` / `bitmap.height` when feeding `R.computeLayout` so the foreground rect ends up the right shape for the rotated photo (90°/270°).
2. `compose()` rotates the frosted bg around the canvas center so the blurred backdrop tracks the rotated fg. The `bgCacheKey` mixes in rotation, so changing rotation invalidates only the rotated bg variant.
3. `drawCellPhoto(ctx, cell, bm, rot, radius)` clips to the cell, translates to the cell center, rotates, and cover-fits the bitmap using post-rotation effective dims. Used by both single-photo and every collage cell.

Rotation is **not** carried by presets or by "Apply frame to all" — it's intentionally per-photo (a "this specific shot was framed wrong" fix, not a stylistic choice). Collage applies the same rotation to every cell uniformly; for v1 we don't expose per-cell rotation.

### Collage (2–4 photos in one frame)

A photo entry can pair with up to three additional photos to render as a multi-cell collage inside a single frame. Two pieces:

- `cfg.collage = null | { layout: 'h2' | 'v2' | 'h3' | 'v3' | '2x2' }` — serializable, lives on cfg.
- `entry.partnerFiles = File[]` — the actual partner photos (length depends on layout, 1–3), kept on the rail entry because `File` doesn't survive `JSON.stringify`.

| layout | shape | partners needed |
|---|---|---|
| `h2` | 1×2 horizontal | 1 |
| `v2` | 2×1 vertical | 1 |
| `h3` | 1×3 row | 2 |
| `v3` | 3×1 column | 2 |
| `2x2` | 2×2 grid | 3 |

When `cfg.collage.layout` is set AND the active entry has the right number of partner files, `compose()` swaps the single-bitmap fg pass for a cell loop using `R.collageCellRects(collage, layout)`. Each cell uses the same rounded radius as the full fg, so the visual reads as one rounded panel split by 12-px gutters (scaled). Caption + frame + seal still treat the collage as one unit — caption uses the primary photo's EXIF, the seal is canvas-normalized (cx/cy over the whole canvas) so it just works regardless of cell layout, shadow renders under the full envelope.

HEIC partner files are transcoded via `HeicTools.transcode` at upload time (in the per-slot file input handler in `app.js`), same as primaries, so `entry.partnerFiles[i]` is always JPEG/PNG by the time it reaches the worker.

Layout switch resets `partnerFiles.length` to the new requirement: shrinking drops trailing entries, growing leaves new slots empty for the user to fill.

Limitations:
- Caption is keyed off the primary's EXIF — partners' metadata is ignored.
- Collage layout is in cfg (so it survives photo switch + preset apply via "Apply frame to all"), but `partnerFiles` is per-entry and not propagated by either path. Re-binding partners is a per-entry action.

### Layout and panel (2.0)

One grid on `body`: top bar, roll, stage, panel. **Nothing lies over the photo**: the canvas gets the cell that is left, so whatever is added must take its room from a grid track and never from `position: fixed` above the stage.

| screen | media query | roll | panel |
|---|---|---|---|
| laptop, tablet or phone on its side | `(orientation: landscape) and (min-width: 560px)` | left column | right column, `--dock` wide |
| tablet upright | `(orientation: portrait) and (min-width: 701px)` | left column | below, two columns, the three compare buttons in the tab row |
| phone upright | `(max-width: 700px) and (orientation: portrait), (max-width: 559px)` | strip under the top bar | below, `--panel-h`, two heights |

`PHONE_QUERY` and `SIDE_DOCK` in app.js are the same queries as in styles.css; change them together. `env()` stands only in the four `--safe-*` variables. Every touch size is in the one `(pointer: coarse)` block at the end of styles.css.

`public/ui/panel.js` (`createPanel`) knows nothing about photos. It owns:

- **Pages.** Four tabs (`edit`, `caption`, `stickers`, `collage`) and two pages without a tab (`looks`, `export`), which remember where to go back to. `body[data-page]` and `body[data-panel="low|high"]` drive the CSS. Use `panel.show(name)` / `panel.close()`, never `hidden` directly.
- **Heights.** Only upright phones have two; `FIXED_HEIGHT` pins a page to one. Tapping the open tab, dragging the tab row, or pulling the content down at its top changes it.
- **Menus.** `openMenu(el, at)` for `.menu` elements: placed inside the window, first entry focused, focus given back. They close before an entry acts, so a dialog opened from one returns the focus to the button.
- **Keys.** After a click the arrows still switch photos. Only once Tab was pressed (`body[data-nav="keys"]`) do they move inside a group, and each `radiogroup` / `tablist` is a single Tab stop.
- **Rows that scroll sideways** (frames, templates, looks on phones). `showChosen()` brings the chosen item into view after a page, height, photo or look change. A new row of that kind belongs in its selector.
- **An open menu belongs to one photo.** While `panel.menuOpen()`, the main key handler takes only Esc (and undo), and a press on the photo closes it.
- **On-screen keyboard.** Measured with `visualViewport`; `body[data-typing]` leaves only the photo and the page, inside `--vvh`. Its value says where the panel was before (`beside` / `below`): some browsers shrink the page for the keyboard, and an upright tablet then matches `orientation: landscape`. It ends when the height comes back, not on blur, or the panel would jump away under the finger.
- **Back.** One extra history entry as soon as there are photos. Back closes the dialog, menu or page, then lowers the panel, then warns once before leaving. A new thing that Back should close goes into `back()`.

What is needed rarely sits in two menus: `#roll-menu` for one photo or all of them (also by right click or long press on a photo), and `#more-menu` in the top bar for language, changelog and shortcuts.

The `layout` suite presses every control with real taps. One that is hidden until something else is set must be named in `HIDDEN` in `tests/lib/adapter.mjs`, one that only some screens have in `NOT_EVERYWHERE`; everything else has to be reachable everywhere.

### Panel design language — 「暗房纪律 darkroom discipline」 (1.12.1)

One sentence: **amber = the user's hand** — machine defaults are neutral graphite; what the user chose or dialed (the chosen button, handwritten EXIF overrides, values) lights up the safelight amber (`#d4a574`, same lamp as Compose). Red (`--accent`) is for export, errors and what destroys something, never for a chosen control.

- **Tokens** live on `:root` with the `--wk-` prefix (`--wk-g0..g3` graphite steps, `--wk-line(-strong)`, `--wk-text/mute/dim`, `--wk-amber(-hi/-dim/-faint)`) — declared in `:root` at the top of styles.css. Panel rules should consume these, not hardcoded colors.
- **The 7 per-frame material card themes are retired** (mixing console / kraft / riso proof-press / archive paper / museum placard / brushed steel / wine leather — and the halftone riso card from 1.12.0). All frame cards share one graphite recipe and are generated from `frame.cfg`: the title is the frame's name, identity is a 2px left accent bar (`--fa`, set by `.knob-card[data-frame="…"]`). Don't reintroduce a material theme (the photo is the only thing that should stand out).
- **Typography**: Hanken (titles 600 / labels 400) + JetBrains Mono (eyebrows, readouts, tags — `tabular-nums`). Fraunces italic is banned inside the panel. Sole material-font exception: the handwriting column of the photo info keeps Special Elite, colored amber — typewriter face + safelight both mean "a human wrote this".
- **Untouched readouts show `—`** (`frame.defaultReadout` in i18n.js is the em-dash in both locales). **P2 (pending)**: touched-state semantics — toggle an `.is-set` class in `paintKnob` (ui/knobs.js), which writes every knob readout (amber readout + amber fill track, dim `—` otherwise). Until then all readouts render amber uniformly.
- **A value label is a button** that puts this one knob back to the frame's default; **Reset** in a group's head does it for that group's knobs only.
- What does nothing without a frame is hidden in the Edit tab (`data-with-margin`, `paintSwitches()`) and replaced by one line, `#frameless-note`. The caption zone still dims via the `.is-frameless` body class.

### Live feedback while adjusting —「灯下看样 lights-down proofing」(1.13.0+)

Principle: **the photo is the first feedback surface.** Since 2.0 it is never covered, but on a phone the panel still takes a third of the screen and the eye is drawn to it, so everything but the row in hand goes dark while a slider is held.

- **S0 · bench drag low-res rendering** (`app.js` — `benchDrag` module right after `requestRender`). `benchBeginDrag` runs on `pointerdown` (delegated on `#panel-body`) for mouse and pen, and when the touch guard accepts the drag for a finger (see "Touch guard" below); `doRender` passes `customScale: 0.2` while `benchDrag.live`, settle timer fires one full-res render 120ms after `pointerup`/`pointercancel` (both bound on `window` — implicit pointer capture retargets events to the input but they still bubble). **Size on the stage**: `#preview-canvas` is as large as the stage allows, by its `--ratio` (set by `renderPreview`) and container units, never by its number of pixels, so low-res frames do not change its box; `object-fit: contain` absorbs a ratio that changes mid-drag. At rest `doRender` passes `room`, and the picture gets at least one pixel per CSS pixel, up to a short edge of 1440. The rendering dot (`#preview-loading`) is suppressed during drags — 60fps flicker is noise. **Pause-to-crisp** (1.16.1): 200ms of stillness while still holding (`BENCH_PAUSE_CRISP_MS`) renders one full-res frame mid-drag (`benchDrag.crisp` flag) — the moment you hold still is exactly when you're judging the result; the next movement drops back to low-res.
- **B ·「关灯看样」drag choreography** (`benchLive` IIFE in `app.js`, 1.14.0). 60ms after pointerdown (`ENGAGE_MS` — a bare track-click doesn't flash the room) the panel enters live state: `#panel[data-live]` + `body[data-bench-live]`, the active row gets `.bench-live-row`, everything else disappears entirely (1.16.2 user ruling: `.bench-dim` opacity 0, no residual ghost; the panel's surface clears on every screen, and the active row itself floats SEMI-transparent at 0.55 with a translucent box-shadow-spread backdrop so the photo shows through even beneath it). The row's ancestor chain stays at opacity 1 but sheds its own surfaces via `.bench-live-path` (instrument-card graphite, frame accent bars, panel chrome would otherwise be the one thing still veiling the photo — background/border/box-shadow transparent, ::before/::after opacity 0). **The dim is structural**: opacity does NOT punch through a faded ancestor (a child at opacity:1 inside an opacity:.05 parent stays dark — trap hit live while building the design-doc mock), so `applyDim` walks the active row's ancestor chain up to `#panel` and dims only the *siblings* at each level via `.bench-dim` + `.bench-dim-t` (the `-t` class carries the transition and outlives the state class so the fade-back animates). The lit row is the slider's parent element, so future knobs need no registration. Release → settle render → 240ms beat → restore. Keyboard arrows enter the same state (600ms exit window). The toast hides while the label or a menu is shown. The slider must never move under the finger — all choreography is opacity/background only, never transform/size.
- **Touch guard** (`guardSliders` in `ui/knobs.js`). A finger that scrolls the panel often starts on a slider, and the browser moves the slider before it decides to scroll and sends `pointercancel`. For touch the guard therefore holds every value back (nothing in cfg, no undo step, no lights-down) until the finger has gone more than 6px and mostly sideways, or is lifted as a tap. Going up or down puts the slider back. It needs `touch-action: pan-y` on the sliders.
- **C · Label** (`stageLabel` in `app.js`). `#stage-label` lies inside `#canvas-stage`, so it cannot leave the stage: at its top, or at its bottom for the test strip, which has its values at the top of the picture. It mirrors the row's label and `<id>-val` text; the strip's hint and「修改前」use it too. The 1.14.0 amber region hairline (`#bench-region`, SLIDER_REGION/REGION_RESOLVERS maps, discrete-control flash, `CR.getLastPreviewLayout`) was **removed in 1.16.3 by user ruling**: a dashed box drawn on the very picture being judged is noise, not signal — for whole-canvas knobs (bg/margin) it outlined everything, and for localized knobs it overlaid exactly the area being watched. If a future feature needs on-canvas rect annotation, re-expose the last preview layout from `renderPreview` and map layout rects → CSS px against the canvas's bounding box (the removed implementation is in git history at 1.16.2).

- **D ·「试印对比 ◐」** (`benchProof` in `app.js`). Keeps the first full-size render after a photo was shown (`createImageBitmap(els.canvas)`, taken in `pictureReady()`). Holding `#bench-proof-btn` below the panel paints it onto the canvas with a label; letting go renders again. Double-click takes a new one: its second press has painted the old picture, so it asks for a render and `pictureReady()` keeps that one, unless another render is already on its way. Semantics vs peek (`#peek-btn`, space, long press): **peek = the raw photo, proof = the framed picture before the changes made since the photo was opened.** Space also peeks while a slider has the focus, which it keeps after a drag. Both go through `showHeld()`/`endHeld()`: while a picture is held, `doRender()` paints the held one over whatever it has just finished, because a render that was already running would otherwise cover it.
- **E ·「◫ 试印条 test strip」** (`TESTSTRIP` IIFE in `app.js`, 1.16.0). Sweeps the last-touched knob (`benchDrag.lastInput`) across its full range in 4 evenly-spaced stops and composites them as vertical bands of ONE composition on the preview canvas — band labels at the TOP (on phones the lit row covers the canvas's lower half), the walked-in band outlined solid amber. **Ladder trick**: values are built by driving the real slider (`el.value = v` + dispatch `input`) with `benchStrip.busy` raised — the knob's own handler writes cfg and formats the readout, so there's no per-knob field map and band labels always match the row's formatting; `snapshotCfgForRender` is captured per stop, then 4 sequential `CR.renderPreview` calls at `customScale 0.25` into detached canvases. **Race guard** (bug hit during build): the ladder's dispatches call `requestRender()`, and a late full-res frame would overwrite the composited bands, whose self-heal guard in `doRender` would then kill the strip — so `requestRender` early-returns while `benchStrip.busy`, the pending drag-settle timer is cleared on entry, and `busy` stays raised until the composite lands. Adoption: canvas click → band index from clientX → `input.value = values[i]` + dispatch (cfg write + render + a brief lights-down beat as the receipt). Exits: ◫ toggle, Esc (capture-phase listener, before the panel closes a page), grabbing any knob, photo switch, or any external render (self-heal in `doRender`). Strip mode reuses the live choreography via `benchLive.stripEnter`; `.panel-foot` stays lit, because its button ends the strip.

## Per-photo cfg model

Each `state.files[i]` carries its own complete `cfg` (frame / aspect / template / padding / captionHeight / bg* / shadow* / radiusOverride / captionForceOverlay / captionOverlayTextLift / topTemplate / torn* / showFields / customLogo / customBg / collage / rotation / crop / exifOverride). Only `format` and `quality` stay global because they apply to a batch uniformly. The collage `partnerFiles` array lives on the rail entry itself (not in cfg) because `File` is not JSON-serializable.

**`radiusOverride` / `captionForceOverlay`** were added 2026-05-09 (0.19.0) as the first cfg-level unlocks of frame-internal knobs. `radiusOverride: null` means "fall through to frame.layout.radiusOverride or aspect base"; any number 0–72 wins. `captionForceOverlay: true` short-circuits `computeCaptionZone` straight to overlay regardless of `prefer` / available padding. Both are reset to default on frame switch (consistent with bg* / shadow*) and propagated by "Apply frame to all" + presets.

**`tornJitter` / `tornStep` / `tornEdgeOpacity`** (0.21+) — torn-paper frame's procedural-tear knobs, shown in the Edit tab with the `torn` frame. `null` = use frame default (jitter 6 / step 7 / edgeOpacity 0.22). Plumbed via `R.resolveRenderParams` into `params.torn`, which `tornClip` + `decorate` consume from `args.params.torn`. Same reset / preset / share-code semantics as the radius/overlay pair.

**`filmMfAge`** (0.22+) — film-mf vintage-aging strength (0..1). Single composite scalar that scales all of the frame's `decorate`-baked aging effects (sepia tint, partial-fade gradient, corner vignette, foxing speck alphas) uniformly. `null` = use frame default `filmMf: { age: 1.0 }` (full vintage); 0 = clean print (paper bg + deckle hairline + library notation persist; sepia / fade / vignette / foxing all suppressed). A single 0–100% slider in the Edit tab with that frame. Plumbed via `R.resolveRenderParams` into `params.filmMf`, which film-mf's `decorate` reads from `args.params.filmMf.age`. Same reset / preset / share-code semantics as the torn triplet.

**`topTemplate`** (0.22+) — `'none' | 'brand-model' | 'brand-only' | 'wordmark'`. Top-of-frame badge picker. Set in the Caption tab. Independent of bottom caption template. Renders via `R.buildTopBadgeSvg` before frame `decorate`. Resets to `'none'` on frame switch. See "Top-of-frame badge" section above for the full design.

**`captionOverlayTextLift`** (0.22+) — 0–120 base-1440 px. Only meaningful when `captionForceOverlay === true`. Lifts overlay caption text up within the gradient. Slider sits in the Caption tab, right under the overlay toggle (hidden while the overlay is off: `shown` in its `SHARED_KNOBS` entry). `captionHeight` + `captionForceOverlay` are beside it: the three knobs say where the caption sits. Resets to 0 on frame switch.

**`frameless`** (1.12.0+) — global "the canvas IS the photo" switch. When true: canvas aspect = the photo's effective (post-rotation-safe-area × crop) aspect, all four padding edges hard-overridden to 0, radius 0, and compose skips shadow / `clipPath` / `decorate` / caption / topTemplate badge — while `frame.fx` and the seal still run (they're the point of the mode; the halftone use-case is "export just the screened image"). Engine implementation is one shared helper, `R.applyFramelessLayoutOpts(layoutOpts, metaW, metaH)` (called from `buildLayoutAndCaption` in clientRender.js + the worker.js mirror): it synthesizes a `"W:H"` token for the existing `resolveAspectPreset` dynamic path (short-edge-1440 × quality semantics unchanged; ratio clamped to the parser's [0.1, 10] so extreme panos letterbox instead of throwing) and zeroes every asymmetric-layout opt. UI: the first tile of `#frame-strip` sets it, every other tile clears it. Halftone is a picture of its own also without paper around it (`fx`), so its tile stays the active one and its card has a switch "Paper margin" (`#paper-margin`, the same key inverted); from Halftone, "no frame" also goes to `DEFAULT_FRAME`, or the dots would stay. In LOOK_KEYS (additive v:1; export projection ships it truthy-only like `captionForceOverlay`); Compose mode's projection deliberately forces `frameless: false` because Compose is the instrument for editing the very margins frameless hides. The `riso-halftone` factory seed sets `frameless: true`; every other seed explicitly sets `false` so applying one exits the mode (design ruling: only the halftone look is frameless-by-default).

**`htInk` / `htPaper` / `htCell` / `htPx` / `htAngle` / `htShape` / `htTone`** (1.12.0+) — halftone frame's seven screen knobs, declared via the `frame.cfg` harness (see the frames table + "Frame `fx` hook"). `htInk`/`htPaper` introduced the harness's `color` kind: schema carries a `swatches: [...]` array, UI renders a preset-swatch row + free `<input type="color">`, cfg stores a `'#rrggbb'` string (`null` = frame default; malformed values fall back at `resolveRenderParams`). `htPaper` also takes over `bg.color` (instax tintColors pattern) so photo highlights that drop out to bare paper merge seamlessly into the margin.

**`paddingTop` / `paddingRight` / `paddingBottom` / `paddingLeft`** (1.1+) — per-edge padding overrides in base-1440 px. `null` = follow `padding` scalar + frame's `topPaddingBoost` / `bottomPaddingBoost` + aspect's `bottomPaddingBias` (legacy behavior preserved). A concrete number on any edge WINS outright — frame boost + aspect bias are bypassed on that edge alone. Source of input: the Compose mode dialog (drag the edge push-bar OR type into the bench's T/R/B/L inputs). All four reset to null on frame switch (consistent with bg* / shadow*) so a freshly-selected frame gets its natural decoration space back. Frames declare optional `minPadding: { top, right, bottom, left }` on their def — Compose's warning band surfaces violations but doesn't clamp. In the Edit tab each side has a slider under "All sides"; the switch "left and right together" is not stored, only worked out from the two values (`#sides-together`).

**Adding a new cfg field — full checklist (DO NOT SKIP).** A cfg field that's read in render code (clientRender / worker / shared/render.js) is *not* automatically reachable from the UI just because it exists on the cfg object. Multiple touchpoints have to know about it. For **per-frame knobs declared via `frame.cfg` schema** (the harness pattern — see [public/frames/film-35.js](public/frames/film-35.js) or any frame file), #1 to #4 and #7 to #9 are handled automatically: the row is built from the declaration, ids follow the key (`bgBlur` → `#bg-blur`, `#bg-blur-val`), and `main: true` keeps it in view instead of under More. The spec's fields are described at the top of `public/ui/knobs.js`. Declaring `frame.cfg.X = { kind, default, frameDefault, format, main }` flows into `defaultCfg()` via `R.collectFrameCfgDefaults()`, `LOOK_KEYS` via `R.collectFrameCfgKeys()`, and both `doRender` + `buildConfigForFile` projections via the LOOK_KEYS iteration (1.10.5+). For non-frame cfg keys (cross-frame knobs like `captionHeight` / `topTemplate` / `paddingTop`), the touchpoints are done by hand, except that a knob listed in `SHARED_KNOBS` and `SHARED_GROUPS` (ui/knobs.js) gets its row, listener, sync and readout from the same code.

1. **`defaultCfg()`** in `public/app.js` — the field's initial value + presence on every fresh cfg.
2. **`LOOK_KEYS`** array — what gets snapshotted into presets / share-codes / "Apply frame to all".
3. **`doRender()` cfg projection** via `snapshotCfgForRender()` — the preview path. As of 1.10.5 iterates `LOOK_KEYS` automatically, so any field in LOOK_KEYS lands here for free. Non-LOOK_KEYS fields (showFields / customLogo / customBg / collage / rotation / crop) need explicit handling.
4. **`buildConfigForFile()`** — the export path. As of 1.10.5 iterates `LOOK_KEYS` automatically with conditional inclusion (null = "follow frame default", omitted from output). Same caveat for non-LOOK_KEYS fields.
5. **`R.buildLayout`** in `shared/render.js`, if the field affects the layout: passes it on to `computeLayout`. Preview, both exports and Compose follow from that.
6. **`R.computeLayout`** / **`computeCaptionZone`** in `shared/render.js` — actually consume the field.
7. **UI control**: an entry in `SHARED_KNOBS` and `SHARED_GROUPS` (no markup), or for anything that is not a knob, markup in `public/index.html` and a listener that calls `setKnob(key, value)`. Knobs write to cfg only through `setKnob`: it writes, repaints the control and requests a render.
8. **`paintKnobs()`** (called by `syncControlsFromCfg()`, `chooseFrame()` and a language switch) — shows the field's value in the UI control. `SHARED_KNOBS` entries are covered; anything else goes into `paintSwitches()` in app.js. Painting never writes to cfg: `null` means "follow the frame".
9. **`cfgForFrame()`** — a change of frame resets every `LOOK_KEYS` field to `lookDefaults(frame)` except those in `KEPT_ON_FRAME_CHANGE`; add the field there if it should survive a frame switch. The values a photo had with a frame are kept in `frameMemory` (memory only) and come back with that frame, until the photo is reset. The tile is drawn from the same function, so it never promises something else.
10. **i18n keys** for any user-visible label / hint.

When debugging "the new cfg field doesn't seem to do anything," historically #3 / #4 were the easiest footguns (the 0.19 round shipped with both projections missing radiusOverride / captionForceOverlay; 1.10.4 caught applyFrameToAll missing 7 fields between 0.22 and 1.1). The 1.10.5 LOOK_KEYS-driven refactor of `doRender` / `buildConfigForFile` / `applyFrameToAll` retires that whole class of bug for any field that lives on LOOK_KEYS — drift surfaces remaining are #5 to #7 and #10, plus #8 for controls outside the knob tables. (1.12.0 caught the LAST hand-maintained projection: Compose mode's `composeProjection` claimed to mirror doRender but had silently dropped every harness knob added after 1.1 — gal\* / f35\* / instax\* / slide\* were invisible in Compose previews. It now iterates LOOK_KEYS too, with one deliberate override: `frameless: false`, because Compose edits the very margins frameless hides.)

**Undo (`public/history.js`, 1.18.0).** Controls don't register their changes. `requestRender()` and `renderRail()` call `HISTORY.noteSoon()`, which compares all photos with the last known state once the handler has finished, and stores what differs as one step. So:
- A new control needs nothing for undo, as long as it calls `requestRender()` after writing (`setKnob` does). Add its field to `HISTORY_NAMES` in app.js for a readable label, and an edit to `edits` in `tests/lib/adapter.mjs`.
- One pointer press, click or stay in a text field is one step; later events join it while they touch only photos and fields the step already has. Work that writes cfg after an `await` must write everything in one go.
- Covered: every cfg field, the look, collage partners, the roll itself, and seal / custom background in localStorage. Not covered: saved looks, format, quality, photo info setting, which photo is selected.
- Input without a pointer press (the wheel) calls `HISTORY.begin()` first, or it joins the step before it.
- A new name for the same picture (saving or deleting a look) is not an edit: call `HISTORY.adopt()` right after writing it, or the next edit gets split.
- Undo changes the roll at any moment. Code that waits (import, render, conversion) or stays open (menus) keeps the photo entry, never its index, and checks after the wait that it is still there.
- Values that are only tried out (test strip) must keep `paused()` true until cfg is restored.
- Removed photos stay in the history with their File; `forget` releases the blob URL when no step can bring them back. Never revoke `entry.url` on removal.
- Because everything can be undone, reset and remove don't ask first.

- Switching the active photo via the rail or arrow keys re-syncs **all** controls to that photo's cfg via `syncControlsFromCfg(cfg)`.
- Changing any control writes through to `activeCfg()` only — other photos are unaffected.
- Newly imported photos inherit a deep-cloned cfg from the active photo (or `state.draftCfg` when no photo is loaded), but `exifOverride` is reset to `{}` so each photo gets its own auto-parsed metadata.

Two batch-apply buttons let users propagate the active photo's settings:

| Button | Location | Copies | Excludes |
|---|---|---|---|
| **Apply to all photos** | the roll's ⋯ menu (`#look-to-others`) | every `LOOK_KEYS` field (canonical look whitelist, frame.cfg keys auto-harnessed) + `showFields` / `customLogo` / `customBg` | `exifOverride`, `rotation`, `crop`, `collage` (per-photo) |
| **Apply EXIF to all** | below the photo info in the Caption tab (`#exif-to-others`) | `exifOverride` (raw form strings) | everything else |

**Drift-proofing**: `applyFrameToAll` was previously a hand-maintained `FRAME_KEYS` list that silently drifted from `LOOK_KEYS` — 1.10.4 caught it missing 7 fields (topTemplate / captionOverlayTextLift / paddingTop/R/B/L / filmMfAge) added between 0.22 and 1.1. The function now iterates `LOOK_KEYS` directly, so any new field declared in `LOOK_KEYS` (whether hardcoded or harnessed via `frame.cfg`) propagates automatically without touching this code path again.

The split is deliberate: photos in a batch usually share one *look* (frame/aspect/etc.) but differ in *metadata* (each has its own auto-parsed Make/Model/focal). One button propagates the look without overwriting per-photo EXIF; the other propagates EXIF without resetting per-photo frame tweaks.

## Export pipeline (`public/exporter.js` + `public/worker.js`)

| Action | Path |
|--------|------|
| Single export | `Exporter.exportSingle(entry, cfg, assets)` → `renderFinal()` (main thread) → JPEG/PNG Blob → `ExifIO.reattachExif()` (JPEG only) → `<a download>` |
| Batch export  | `Exporter.exportBatch(entries, assets)` → **worker pool** (2–3 workers) → `JSZip` (main thread) → blob download. Progress streams into the `<dialog id="export-modal">` modal via `window.ProgressModal`. |

**Worker pool.** Each worker imports `piexif.js`, `shared/render.js`, the frames, `clientRender.js` and `exifio.js`, so a batch is drawn by the same `compose()` as the preview. On init the main thread sends the `logos`+`fontFaceCss` bundle (one-shot per session). For each job the worker receives `{ file, cfg, normExif, partnerFiles }`, decodes, draws, encodes via `OffscreenCanvas.convertToBlob` and puts the EXIF back. Images reach `compose()` through `io` = `{ svg, seal, bg, done }`: the page version caches and leaves broken images out, the worker version closes each image after drawing and lets a broken caption fail the job, which is then redone on the main thread. Files loaded here must not touch `window` or `document` at load time; `npm run test:parity` fails if a photo did not come from a worker.

Pool size = `min(3, hardwareConcurrency - 1)`. If `new Worker()` throws (file:// protocol, restrictive CSP, very old browser) `exportBatch` silently falls back to the main-thread path.

**Main-thread fallback** mirrors `exportSingle` looped over `entries`. It still reports progress to the modal but blocks UI during render.

Errors don't abort either path — they collect into `_errors.txt` inside the ZIP and surface in the modal's error list.

**Workers cannot decode SVG (1.16.4).** Chrome has no SVG image decoder in workers, so `createImageBitmap(svgBlob)` always rejects there: from the day the pool really started (1.12.0) batch exports lost their captions, badges and SVG seals. Workers now ask the main thread: `rasterize()` posts `{type:'raster'}`, exporter.js draws the SVG and transfers an ImageBitmap back. Any job that fails, or whose worker dies, is redone on the main thread. Same-named photos get `_2`, `_3` in the ZIP instead of overwriting each other, and each photo's EXIF parse (`entry.exifReady`) is awaited before it is rendered.

**Phone share sheet (`public/shareSheet.js`, 1.17.0).** On touch devices whose `navigator.canShare({files})` accepts the result, both exports end in `<dialog id="share-modal">` instead of a download. iOS opens its share menu only straight from a tap, and a render outlives the tap, so sharing always needs its own button. Batch shares the files themselves; the ZIP is built only if the user asks for a download. `exportSingle` / `exportBatch` resolve to `{ errors, sheet }`. Chromium rejects more than 10 files or 50 MB per share and `canShare` doesn't say so, hence the parts in shareSheet.js.

**Photo info in the file (`state.metadata`, 1.17.0).** `'keep' | 'noGps' | 'none'`, remembered in `localStorage['phototools.metadata']`, passed to `reattachExif` as `cfg.metadata`. Global like format / quality, not part of a look. The default stays `keep`, so the app must say so when a location goes out: `exportsLocation(f)` drives the desktop status and the share-sheet line. HEIC sources lose their location at import; if that is ever changed, update `exportsLocation` too, or locations would go out unannounced.

### Progress modal (`public/progressModal.js` + `<dialog id="export-modal">`)

A native `<dialog>` is the host. The controller exposes a stage-based API consumed only by `exporter.js`:

| API | Stage | UI effect |
|---|---|---|
| `open(total)` | render | shows dialog, resets counter to `0/total` |
| `render(done, name)` | render | bumps counter, fills bar, displays current filename |
| `pack()` | pack | bar to 100%, message switches to "build archive" |
| `done(errors)` | done | reveals close button, lists errors if any |

Stage labels come from `window.I18N` and follow the active locale. The controller tracks the current stage internally so a locale flip mid-export repaints the visible label without losing progress state.

The exporter resolves the modal lazily (`PM = () => window.ProgressModal`) because script ordering loads `exporter.js` before `progressModal.js`.

### Internationalization (`public/i18n.js`)

Two locales are bundled — `zh-CN` (the original UI) and `en`. There is no `t-r-anslation server`; the dictionary is a static object, addressed by dotted keys. Three bits are wired together:

1. **Static markup** uses `data-i18n="key"` on an element to translate its text content (or `data-i18n-html` for the EXIF warning's `<strong>` markup). Placeholders, `aria-label`, and `title` use `data-i18n-placeholder` / `data-i18n-aria-label` / `data-i18n-title`. `I18N.applyDom()` walks these on boot and after every locale switch.
2. **Dynamic strings** in `app.js` and `progressModal.js` call `T(key, vars)` (= `window.I18N.t`) instead of inlining literals. The toast keeps the key + vars of its message, so a locale flip repaints it.
3. **Switcher UI** is the two-segment `<div id="lang-seg">` in the ⋯ menu of the top bar (`中文` / `English`). Clicking calls `I18N.setLocale(loc)`, which writes through to `localStorage['phototools.locale']`, re-walks the DOM, and fires every `onChange` subscriber. `app.js` subscribes via `refreshLocaleSensitive()` to repaint readouts that hold a literal (`默认` / preset, `自动` / auto, etc.). `progressModal.js` subscribes to repaint the active stage label.

First-visit detection: if no localStorage key, look at `navigator.language` — `zh*` → `zh-CN`, anything else → `en`.

**Adding a new translatable string:** add the key to *both* locales in `DICT` inside `public/i18n.js`. Static UI gets `data-i18n="..."` in `index.html`; dynamic code paths call `T('key.path', { var })`. Don't add literal Chinese or English copy anywhere outside `i18n.js` — that's the convention. Keep keys grouped by section (`status.*`, `frame.*`, `caption.fields.*`).

**Messages (`public/ui/toast.js`, 2.0).** `setStatus(key, mode, vars)` shows one short text on the photo. Pass an i18n key, so that a locale flip can repaint it; a literal stays as it is and is only for `err.message` and the like.
- `mode`: `'busy'` stays until the next message or `setStatus('status.ready')` and is only shown when the work takes longer than 300 ms; `'err'` and `'long'` stay 6 s; none is 3 s. The toast owns its time: never clear a message with a timer of your own, it would close a newer one.
- `'status.ready'` takes away a busy message and nothing else. Every busy message needs an end on every path.
- An edit whose message should offer Undo goes into `UNDOABLE`. The button is tied to the step the edit made (`HISTORY.top()`), so it is missing when nothing changed and goes away when another step is newer.
- It is a `popover`, shown again for each message, so it lies above open dialogs. Outside a modal dialog everything is inert: the text can be read there, but a button could not be pressed.

### Big-photo path

`createImageBitmap(file, { resizeWidth, resizeHeight, resizeQuality })` is used by `loadBitmap(file, maxEdge)` to deliver a **downsampled** ImageBitmap for preview (long edge ≤ 1440px). This keeps `ctx.filter='blur(...)'` and `drawImage` cheap even when the source JPEG is 6000+ px on long edge. The export path calls `loadBitmap(file)` without `maxEdge` to get the native bitmap. Both slots are cached per-File on the same WeakMap entry, so importing a 50-photo batch decodes 50 small bitmaps in the background (eager prefetch in `mergeFiles`) without blocking on full-resolution decodes.

### HEIC import (`public/heic.js`)

HEIC arrives only via the import path. `mergeFiles()` calls `HeicTools.isHeic(file)` and, on a hit, `await HeicTools.transcode(file)` before probing the bitmap.

`HeicTools.transcode()`:
1. Lazy-loads `public/vendor/libheif-bundle.js` (~1.2 MB) by injecting a `<script>` tag on first call. Its global `libheif` is a factory: `libheif()` returns the module
2. `decoder.decode(arrayBuffer)` returns an array of HeifImage; the first is the primary. One decoder serves all photos, because `decode()` frees the previous one's memory
3. `image.display({ data, width, height }, cb)` fills an RGBA `Uint8ClampedArray`, already upright. iPhones store Display P3, so the `ImageData` gets the colour space named in the ICC profile
4. Paint into a Canvas2D / OffscreenCanvas, encode as JPEG at 0.95 quality.
5. Wrap the Blob in a fresh `File({ type: 'image/jpeg', lastModified })` with `.heic` swapped to `.jpg` in the filename.

Photos are converted one at a time: each takes ~100 MB meanwhile.

The original HEIC `File` is kept on `entry.heicSource` so `uploadForExif` can feed it to exifr (exifr handles HEIC natively). Everything downstream — `loadBitmap`, worker render jobs, `Exporter.exportSingle`, `ExifIO.reattachExif` — sees only the transcoded JPEG, so no other module needs HEIC awareness.

**EXIF round-trip**: right after transcode, `mergeFiles` calls `ExifIO.injectExifFromHeic(originalHeic, transcodedJpeg)`, which uses exifr to parse the HEIC's metadata and `buildExifObjFromParsed` to translate the curated field set into a piexif IFD object, then `piexif.insert` splices it as an APP1 segment into the JPEG. From that point on the JPEG file's EXIF is identical to a native JPEG source's, so `reattachExif` on export carries it through normally.

The lazy load means non-HEIC users never download the wasm bundle.

### S3 cloud gallery (`public/cloudS3.js` + `<dialog id="s3-modal">`, 0.24+)

Optional cloud branch: upload the current rail to a user-owned S3-compatible bucket, share the bucket via a credential-bearing URL hash, and let recipients pull thumbnails + originals back into their rail. Pure-frontend — every PUT / GET / LIST is browser-signed via SigV4 (vendored `aws4fetch`). Three providers: **AWS S3**, **Cloudflare R2**, **Aliyun OSS** (S3-compat mode).

**Module surface** (`window.CloudS3`):
- `ensureLoaded()` — lazy-injects `vendor/aws4fetch.js` (~12KB UMD) on first use. Never enters service-worker precache; users who skip the cloud feature pay zero bytes.
- `buildClient(cfg)` → `AwsClient` — wraps aws4fetch with `service:'s3'` and a provider-resolved signing region.
- `putObject / getObject / deleteObject / listObjects` — minimal CRUD. List parses `ListObjectsV2` XML via native `DOMParser` and handles `NextContinuationToken` pagination.
- `resolveEndpoint(provider, region, bucket, accountId)` — generates default bucket-scope URL per provider; users can override the endpoint field directly.
- `makeThumb(file)` — 480px long-edge JPEG q=0.7 thumbnail blob (same recipe as `compressBgImage`).
- `encodeShareCode / decodeShareCode` — base64url(JSON) for the `#s3=` URL hash. Same pattern as preset `#p=`.

**Data model** (`state.s3Config`, NOT in `LOOK_KEYS` and NOT in preset/share-code):
```js
{ v: 1, provider: 'aws'|'r2'|'aliyun', endpoint, region, bucket, prefix,
  accountId, accessKeyId, secretAccessKey }
```

localStorage key: `phototools.s3Config`. Persisted on Save / Test-success / Share / Upload (any action that confirms the user intends to keep using this bucket).

**Storage layout on the bucket**:
```
<prefix>/<filename>                  ← original, what mergeFiles() will receive
<prefix>/_thumbs/<filename>.jpg      ← 480px JPEG q=0.7 thumbnail
```

Gallery refresh lists `<prefix>/_thumbs/`, derives each original key by stripping the `_thumbs/` segment + `.jpg` suffix, and renders cells lazily — thumbnail blob URLs populate as GETs resolve. Clicking "Load selected" GETs each original, wraps in `new File([blob], name, { type, lastModified: Date.now() })`, and feeds the array to `mergeFiles()`. mergeFiles' dedup key uses `name + size + lastModified`; from-cloud loads stamp `lastModified` with `Date.now()` so a re-load of the same name doesn't silently dedup.

**Share URL semantics** (`#s3=<base64url(JSON)>`):
- Bundles the full config object including read/write credentials. The UI surfaces a hard warning on copy ("此链接含读写凭证") so the user isn't surprised.
- Recipients: `applyHashS3IfPresent()` at boot decodes → writes to localStorage → strips the hash from the URL via `history.replaceState` → opens the gallery pane (it replaces the canvas; the modal is configuration only) → triggers `refreshGallery()`.
- Coexists with `#p=` preset-share independently — they're separate boot calls. Cannot combine both in one URL.

**Provider quirks (handled in `resolveEndpoint` + `signingRegion`)**:
- **AWS S3**: virtual-hosted host (`<bucket>.s3.<region>.amazonaws.com`). Region passed as-is.
- **Cloudflare R2**: path-style (`<account>.r2.cloudflarestorage.com/<bucket>/`). Signing region forced to `auto`. Form shows an "Account ID" field instead of region.
- **Aliyun OSS (S3 mode)**: virtual-hosted (`<bucket>.oss-<region>.aliyuncs.com`). Signing region auto-strips the `oss-` prefix users sometimes paste from the console (so `oss-cn-hangzhou` signs as `cn-hangzhou`).
- Users can hand-override the endpoint field for non-listed providers (MinIO etc.) — the form's endpoint is the canonical bucket-scope URL.

**CORS** is the most common failure mode (browser can't sign across `Failed to fetch`). The modal's collapsible "CORS help" panel renders a provider-specific config template inline that the user can copy into their bucket console. `CloudS3.describeError()` adds a "likely CORS misconfig" hint when fetch fails with TypeError.

**Upload-related caveats** (single-file PUT, no multipart):
- For files >50MB AWS S3 recommends multipart; we don't implement it. Single-file PUT works up to several hundred MB on modern browsers but stalls if the connection drops mid-stream.
- Thumbnail is generated client-side via `createImageBitmap` → OffscreenCanvas.convertToBlob; if the source can't be decoded (corrupt JPEG, unsupported format) the upload aborts before the original PUT so the bucket never ends up with an original-without-thumbnail.

**Original download** exists only in the cloud gallery. There is no "RAW" button in the export group.

### PWA / offline (`public/service-worker.js` + `public/manifest.json`)

The app is a PWA — it can be installed to the home screen and runs offline after the first visit. Two pieces:

- `manifest.json` declares the app metadata (name, icons, theme color, standalone display) so install prompts work in Chrome/Edge/Safari (iOS 16.4+). The file uses the `.json` extension (not `.webmanifest`) deliberately: Aliyun OSS's default MIME map doesn't include `.webmanifest` and falls back to `application/octet-stream`, which browsers reject. `.json` resolves to `application/json` everywhere, which the manifest spec accepts.
- `service-worker.js` keeps the app available offline: every script and stylesheet the page loads, `fonts.css`, `logos.json`, `logo.svg`, the manifest and the changelog. `vendor/libheif-bundle.js` (~1.2MB), Leaflet and aws4fetch are cached on first use instead.

### Releases and caches (1.18.0)

**One number everywhere: `npm run set-version 1.18.1`.** It writes package.json, the lock file, `VERSION` in service-worker.js and the `?v=` of every script and stylesheet in index.html. `clientRender.js` reads the `?v=` it was loaded with (`CR.VERSION_QUERY`) and uses it for the worker, `logos.json` and `fonts.css`; the worker passes it on to its imports.

**Why**: pages are network-first, so before 1.18 a new index.html met the old scripts from the cache, and an old `worker.js` could silently ignore a new option. Now a new page asks for URLs no older cache can answer, so it never mixes files of two releases. Files with a `?v=` are therefore never refreshed: **a shipped change without a new version does not reach returning users.** e2e checks that index.html, the service worker and the top CHANGELOG heading carry the same number and that nothing the page loads is missing from `VERSIONED`.

- **Fetch rules**: pages network-first; `?v=` files cache-first; both are stored by the install step only, so the cache always holds one whole release. The rest comes from the cache, refreshed in the background; on localhost everything network-first, so edits show up on reload. To test the real behaviour use `http://app.localhost:3000`.
- **Every fetch in the SW uses `{cache: 'reload'}`**, and the page registers it with `{updateViaCache: 'none'}`: OSS sends `max-age=86400` for everything but HTML, and the browser's HTTP cache must not feed the SW stale files.
- **Half-finished uploads (`npm run hash-release`, deploy only).** OSS receives files in no order and ignores `?v=`, so for a moment `app.js?v=<new>` returns the old file; kept, it would stay until the next release. The deploy writes every file's SHA-256 into `HASHES` in service-worker.js, and an install with a wrong file fails and is retried on the next visit. In the repository `HASHES` stays `null`; it must be the last step that touches `public/`.
- **Update**: a page loaded after the deploy already runs the new files, so the waiting SW takes over at once, without a reload, if no other tab is open (`SKIP_WAITING_IF_ALONE`): pages before 1.16.4 reload on any takeover, which lost the photos in the other tab. A page that was open before gets the `#update-banner`; Refresh → `SKIP_WAITING` → `controllerchange` → reload. `onUpdateReady` in app.js tells the two apart by the newest cache name.
- **Reload only on request (1.16.4).** `controllerchange` also fires when the very first SW claims the page. Reloading there threw away photos imported in the first seconds of a first visit, so the page reloads only after the user pressed Refresh (`updateRequested`).

### EXIF round-trip (`public/exifio.js`)

`canvas.toBlob('image/jpeg')` strips all metadata. To preserve the source photo's Make/Model/focal/aperture/shutter/ISO/lens/date in the export, `ExifIO.reattachExif(sourceFile, outputBlob)`:

1. `FileReader.readAsBinaryString(sourceFile)` → Latin-1 string of original JPEG.
2. `piexif.load(srcBin)` → EXIF object (drops `1st`/`thumbnail` since the original thumb refers to the un-framed image).
3. `piexif.dump(exifObj)` → EXIF segment binary string.
4. `piexif.insert(exifBin, outputBin)` → JPEG with EXIF segment spliced in front of the SOI.
5. Wrap in a fresh `Blob({ type: 'image/jpeg' })`.

PNG output skips this — browsers don't write EXIF chunks for PNG. piexifjs is JPEG-only.

If the source has no EXIF (social-platform-stripped images), the function silently returns the output unchanged.

## Project conventions

- **Pure frontend.** No Node process at runtime. No fetch to `/api/*`. No FormData uploads.
- **Vendored over CDN.** `exifr`, `piexifjs`, `JSZip` sit under `public/vendor/` so the app works offline (file:// caveats aside — see Quick start).
- **No build step (runtime).** Plain HTML/JS served from `public/`. Authoring-time scripts in `scripts/` are run manually when adding logos or fonts.
- **No framework.** No Vite/webpack/React.
- **EXIF merge rule:** `buildExifForFile()` in `app.js` reads `f.normalized` (auto-parsed by exifr) and overlays `f.cfg.exifOverride` (raw form strings) via the same shared formatters used by the caption renderer (`formatBrand`, `formatFocalLength`, `formatShutter`, etc.).
- **EXIF passthrough:** preserved on JPEG export via piexifjs (see above). PNG export does **not** carry EXIF.
- **JPEG encoder caveat:** `canvas.toBlob('image/jpeg', q)` is the browser's native encoder — not mozjpeg. Output JPEGs are ~5–15% larger than the previous sharp+mozjpeg path at equivalent visual quality. `q` is `0.92` / `0.95` / `0.98` for standard / high / original.
- **Image input formats: JPEG, PNG, HEIC/HEIF.** HEIC arrives via `public/heic.js`, which lazy-loads the vendored libheif-js wasm bundle and transcodes the source to a JPEG `File` at import time. Once transcoded the rest of the pipeline (preview, worker batch, EXIF reattach) only ever sees standard formats. Other formats throw at `createImageBitmap` and surface to the user via the dropzone filter.

## Boot flow (`public/app.js`)

1. Load vendored libs + shared modules (script tags in `index.html`).
2. `loadBundle()` → `CR.loadAssets()` → fetches `logos.json` + `fonts.css` in parallel. Stored on `state.logos` / `state.fontFaceCss`.
3. UI is interactive immediately. No file loaded yet → `state.draftCfg` accepts slider tweaks; first imported photo inherits.
4. On file import: `mergeFiles()` clones `activeCfg()` per new file (with empty `exifOverride`) and assigns. `selectFile(idx)` runs `ExifIO.parseExif(file)` once per photo, caches `f.normalized`, syncs controls.
5. Slider/seg/EXIF input → write to `activeCfg()` → `requestRender()` (one render per animation frame) → `renderPreview()` to the on-screen `<canvas>`.

## Extending

**Add a new EXIF template:** see "Templates" section above.

**Add a new frame style:**
1. Create `public/frames/<slug>.js` — an IIFE that calls `PhotoRender.registerFrame('<slug>', { bg, textStyle, layout, shadowDefault, cfg })`. Copy any existing file under that directory as a starting point. The panel builds the frame's card from `cfg` (fields: top of `public/ui/knobs.js`); mark the two or three most used knobs `main: true`.
2. Add a `<script src="frames/<slug>.js">` tag to `public/index.html`, immediately after the existing frame scripts and before `exifio.js`.
3. Add the same path to the list in `worker.js` and to `VERSIONED` in `service-worker.js`, then run `npm run set-version <next version>`, which also puts the `?v=` on the new script tag.
4. Add `<script src="public/frames/<slug>.js">` to `smoke.html` so the regression page can render fixtures using the new frame.
5. Add a `frame.styles.<slug>` entry to both locales in `public/i18n.js` (the tile and the card are built from the registry), the knobs' `frame.<key>` labels, and a `--fa` accent for `.knob-card[data-frame="<slug>"]` in `styles.css`.
6. Add a row to the frames table in this file.

**Add a new aspect ratio:**

For a one-off / experimental ratio, end users can press **Custom** in `#aspect-seg`: it opens `#ratio-custom` (more ratios and two number fields) in the row below, which writes the literal `"W:H"` token into `cfg.aspect` while typing. `R.resolveAspectPreset(token)` synthesizes the layout on the fly (short edge fixed at 1440, midpoint defaults for padding / radius / caption). No code change needed.

To promote a ratio into the seg as a first-class preset (gets its own button + tuned layout constants):
1. Extend `BASE_PRESETS` in `public/shared/render.js` with hand-tuned `bottomCaptionH` / `fgYOffset` / `bottomPaddingBias` for that ratio.
2. Add a `<button data-val="W:H">` to `#aspect-seg` in `public/index.html`, before the Custom button.

**Add a new brand logo:**
1. Drop a well-formed SVG into `public/logos/<brand-slug>.svg`. Multi-color Wikimedia-style is preferred; single-color simple-icons-style works.
2. `npm run build-logos` to rebuild `public/logos.json`.
3. Refresh browser.
4. If EXIF `Make` doesn't match the slug directly, add an entry to `ALIASES` in `public/shared/render.js`.

**Add a new toggleable field:**
1. Seed the default in `defaultCfg().showFields` in `public/app.js` — this object is the source of truth for the field set (the old top-level `FIELD_KEYS` const was unused and removed in 1.10.x). Add `<key>: true|false`.
2. Respect it in any template that references it (use `on(show, key)` helper in `public/shared/render.js`).
3. Add a `<label class="chip">` checkbox to `#show-fields` in `public/index.html` with `data-i18n="caption.fields.<key>"` on the label span.
4. The chip-checked attribute in HTML drives the initial UI, but `state.draftCfg.showFields[key]` (from `defaultCfg`) overrides it on render — so step 1 is the authoritative default.
5. Add `caption.fields.<key>` to the dictionary in `public/i18n.js` for both locales.

**Add a translatable string:** put the key in *both* `zh-CN` and `en` blocks of `DICT` in `public/i18n.js`. Static markup uses `data-i18n="..."`; runtime code uses `T('key', vars)`. See "Internationalization" above.

## Pitfalls discovered during build

- **Fallbacks and per-job failures must be visible, and batch output must be compared with single output.** The batch pool once never started (1.12.0 note below), and once it did, its captions silently went missing for months because the SVG failure was swallowed by a try/catch. When touching export, render the same photos through both paths and diff the pixels; "the ZIP downloaded" proves nothing.
- **A feature nobody ran is not a feature.** HEIC import failed for every file from the commit that added it until 1.18.1: `window.libheif` is a factory (`libheif()`), the shim used it as the module. It was only ever read, and every later doc repeated that it works. A new format or vendored library needs one real file in `tests/files/` that goes through e2e (`iphone.heic` does now).
- **Two copies of "is this a phone?" drift.** Compose had a private `isMobileViewport` narrower than the CSS query, so landscape phones got the phone CSS with the desktop crop logic. JS uses `PHONE_QUERY` (app.js), identical to the media query in styles.css.
- **Content-anchored CSS-block removal can silently take a SHARED rule that physically sits inside the range.** When deleting a feature's CSS by splicing from one comment-anchor to another (e.g. the 1.10.7 crop-modal removal spliced "Crop modal — darkroom enlarger" → "EXIF GPS row"), a base/shared rule authored inside that block disappears as collateral. The crop-modal section happened to contain the shared `.modal-x` base rule (the circular ✕ used by *every* modal head), so removing the crop CSS unstyled all 6 modal close buttons across the app — only surfaced weeks later when a user opened the changelog modal and saw a default browser box. The splice's region-safety check confirmed the range *contained* crop selectors but didn't check it *also* contained selectors used elsewhere. **Before splicing out a feature's CSS block, grep the to-be-removed range for any selector referenced outside that feature** (shared primitives like `.modal-x`, `.btn`, `.chip`, base form rules). If found, move it to the SHARED CONTROLS section near the top of styles.css first; that is where rules used by more than one feature live. Contextual overrides that assume a base (`.share-head .modal-x { margin-right: 0; }`) are a tell that a base rule exists somewhere and must survive.
- **WeChat / social-platform images have zero EXIF** — those platforms strip all metadata on upload/download. The frontend detects all-empty normalized EXIF and shows a `#exif-warn` banner. If a user reports "EXIF lost," this is the top suspect.
- **`LensModel` may be absent while `LensInfo` is present.** Many cameras (notably some Sony/Fujifilm bodies + third-party lenses, and any social-platform-stripped image that retained the LensInfo array) write `LensInfo: [minFocal, maxFocal, minMaxAp, maxMaxAp]` but no `LensModel` string. `normalizeExif` falls back to `lensInfoToModel(LensInfo)` and synthesizes `"18-50mm F2.8"` / `"50mm F1.4"` / `"24-70mm F2.8-4"` so the lens chip still surfaces something. Lens **brand** can't be derived from numbers alone, so `lensMake` stays empty and no lens-brand logo is rendered in this fallback case.
- **`exif.flashFired` is the canonical flag**, not `exif.flash`. exifr emits `Flash` as a string (`"Flash fired"`), an object (`{ Fired: true, ... }`), or a numeric byte depending on source — `flashWasFired()` in `public/shared/render.js` collapses all three into the boolean `flashFired`. The string `flash` field is kept for display compatibility but templates should gate on `flashFired`.
- **`createImageBitmap` with `imageOrientation: 'from-image'`** — Safari supported this since 17. On older Safari users would see un-rotated photos.
- **Canvas `ctx.filter = 'blur(Npx)'`** only affects subsequent `drawImage` calls and must be reset to `'none'` (or `restore()` from a `save()`) before drawing non-blurred content.
- **`OffscreenCanvas` size limits**: Chrome/Firefox cap at ~16384 px per side, Safari at ~4096 px per side as of 2025. `quality: original` on a very large source can exceed Safari's cap. Default to `standard` or `high` for cross-browser exports.
- **`canvas.toBlob` on iOS Safari** silently downsizes images > ~5MP for memory. Test on actual device if iOS Safari is a target.
- **`createImageBitmap(svgBlob)` rejects SVGs without explicit `width` / `height` attrs** in Chrome — even when `viewBox` is present. Many hand-authored SVGs (Inkscape exports, simple-icons) ship with viewBox-only. The signature upload path patches this at upload time via `ensureSvgDimensions` in `public/app.js`, injecting width/height from the viewBox before persisting. Workers have no `HTMLImageElement` fallback, so this preprocessing is the only thing keeping batch export reliable for SVG signatures.
- **EXIF Orientation must be reset to 1 on every export.** `createImageBitmap(file, { imageOrientation: 'from-image' })` bakes the source's rotation into the rendered pixels, so the output canvas already shows the photo upright. If `reattachExif` then re-injects the source's original Orientation tag (e.g. 6 = "rotate 90° CW for display"), any viewer that honors EXIF will rotate the already-rotated pixels a second time — landscape photos come out sideways. `reattachExif` must set `exifObj['0th'][274] = 1` (Orientation = Top-left) before `piexif.dump`.
- **`overflow-x: hidden` + `overflow-y: visible` (or any "clipped + visible" mismatch) is silently normalized** by browsers. Per CSS spec, when one axis is `visible` and the other is anything else (`hidden`, `auto`, `scroll`), the `visible` axis is forced to `auto`. This trips you up when a desktop rule sets `overflow-x: hidden` (e.g. so a grid cell can shrink to 0 during a collapse animation) and a mobile media query tries to restore natural page scroll with only `overflow-y: visible` — the browser sees `hidden + visible`, normalizes the visible axis to `auto`, and you get an unexpected inner scrollbar instead of page-flow scroll. Fix: in the mobile rule, reset BOTH axes (`overflow: visible`) so neither side mismatches.
- **`element.offsetTop` is wrong while a CSS-grid track is mid-transition.** Reading `offsetTop` inside a parent whose `grid-template-columns` is animating from 0 → N returns the pre-transition layout (children wrap at zero width and pile up taller). Setting `scrollTo(target.offsetTop)` lands somewhere wrong. Fix: trigger the layout change first, then `setTimeout(measureAndScroll, transitionMs + 20)` to outlast the animation. Two `requestAnimationFrame`s aren't enough. (Encountered with the original collapsible sidebar before the v0.15 lookbar redesign; lesson generalizes to any animated grid track.)
- **CSS `background:` shorthand in a state rule (`:focus`/`:hover`/`:active`) resets ALL `background-*` longhands to initial.** If a base rule sets `background-image`, `background-position`, `background-size`, `background-repeat` as longhands (e.g., for a custom select chevron), and a state rule uses the shorthand for what it thinks is "just a color change" (`select:focus { background: var(--bg-base) }`), the shorthand expands to wipe `background-repeat: no-repeat` back to `repeat`, `background-position` to `0% 0%`, `background-size` to `auto`. Even if a *later* state rule re-sets `background-image`, the chevron now tiles across the whole element from the top-left corner — visible as a wave of repeated icons. **Fix**: use `background-color:` longhand in state rules when you only mean to change the color. The shorthand is only safe in rules that own the entire bg-* setup.
- **The HTML `hidden` attribute applies `display: none` only via UA stylesheet (specificity 0,0,0,1 — element selector). ANY author rule with a class selector (specificity ≥ 0,0,1,0) that sets `display:` will silently win the cascade and re-show the "hidden" element.** Surface symptom: an empty overlay div paints invisibly on top of everything else, blocking interaction with whatever is below — and you can't see *what* is blocking because the overlay has no visible content. Diagnostic: `document.elementFromPoint(centerX, centerY)` returns the overlay element instead of the expected content underneath. Bit us when a `<div id="geo-error" class="geo-error" hidden>` overlay (`position: absolute; inset: 0; z-index: 500`) was rendered as `display: flex` because `.geo-error { display: flex }` beat the UA's `[hidden]` rule — the entire Leaflet map appeared blank for 30 minutes of debugging while tiles were happily loading underneath. **Fix**: every author rule that sets `display:` on an element that can be hidden via the `hidden` attribute must add a sibling `[hidden]` rule, e.g. `.geo-error[hidden] { display: none; }`. Or use a class toggle (`.is-visible`) instead of the `hidden` attribute. The rule applies broadly: `.modal { display: flex }` + `<div class="modal" hidden>` has the same trap.
- **`<dialog>` UA stylesheet clamps `max-width: calc((100% - 6px) - 2em)` and a similar `max-height`.** Setting `width: 100vw` on a `<dialog>` to make it full-screen on mobile is **not** enough — the UA max-width still keeps the box ~32–50px shy of the viewport edge, leaving black gutters that read as "the modal didn't actually go fullscreen." Same trap on max-height. **Fix**: override BOTH dimensions explicitly in your full-screen rule (`max-width: 100vw; max-height: 100vh; inset: 0; margin: 0;`). Diagnostic: `getComputedStyle(dlg).maxWidth` returns `calc(100% - 32px)` instead of your declared value. Caught while wiring the GPS picker — no amount of "but my CSS says width 100vw" will get you to edge-to-edge unless you knock down the max-* clamps too.
- **A flex container with fixed height + children that sum past it does NOT clip — it silently shrinks every child via `flex-shrink: 1` (default), making one child collapse to ~0 instead of overflowing visibly.** Diagnostic signature: a child element with `min-height: 44px` declared but `getBoundingClientRect().height` returns 2; `document.elementFromPoint()` at the child's expected center returns a *sibling* element instead of the child (the sibling shifted up to fill the space the shrunken child vacated). Bit us in v0.17 when the mobile lookbar (fixed 116px height) gained a 4th control row in v0.16.1 (workshop entry, ~50px) without lookbar-h being bumped — the flex shrinkage ratio became extreme and chip-group collapsed to 2px, making all 4 lookchips unclickable while LOOKING normal because workshop-trigger had drifted up to overlay the chip area visually. The bug shipped because it was tested at desktop breakpoints where `flex-direction: column` was overridden to `row` with sufficient horizontal space. **Fix**: when adding any new child to a fixed-height flex container, sum the children's natural heights and adjust the container OR add `flex-shrink: 0` to the children that must keep their declared size. Verify on every breakpoint, not just the development viewport. The lesson generalizes: **fixed-dimension flex containers are silently destructive of size constraints under overflow**, and bottom-sheet UIs are the most common flavor of fixed-dimension flex on this project.
- **iOS Safari keeps `:hover` sticky for ~300ms after a tap, making "lifted" buttons read as stuck mid-press.** Any rule that does `transform: translateY(-1px)` / border-style flip / dramatic background shift on `:hover` will leave that visual state on screen well after the user's finger has lifted, giving a "broken/unresponsive" feel. Diagnostic: tap a button on iOS, observe the lift state freezes for ~half a second; tap an unrelated area to clear. **Fix**: gate hover styling behind `@media (hover: hover) and (pointer: fine)` for desktop-only behavior, OR add a counter-rule under `@media (hover: none)` that resets transforms / border-style / dramatic bg shifts on touch. The latter is less invasive when you have ~50 hover selectors and don't want to refactor each one — it's purely additive. Keep `:active` styles untouched: those fire during the actual press and disappear cleanly on release. Caught during the v0.17 mobile pass; the workshop entry's dashed→solid hover and the Import button's `translateY(-1px)` were the most jarring offenders.
- **`@media (max-width: 768px)` is the wrong cutoff for "is mobile" because iPad portrait is 744–820px wide.** Anything that triggers bottom-sheet / single-column layout at ≤768px will incorrectly catch every iPad in portrait, giving them a tablet-sized phone UI. **Fix**: the project uses a two-axis breakpoint stack instead — `@media (max-width: 700px), (max-height: 500px) and (orientation: landscape)` for "phone mode" (portrait phones up to 700px wide OR any landscape device <500px tall, which catches landscape phones regardless of width while iPad-landscape's 768px height cleanly excludes), and touch sizes (44px, 16px fields) depend on `@media (pointer: coarse)` alone, in ONE block that is the last of styles.css, so it wins over base rules at equal specificity. When adding new responsive rules, follow the same convention.
- **Browser `fetch()` does not distinguish CORS failures from network failures.** Both surface as a generic `TypeError: Failed to fetch` (`NetworkError` on Firefox, `Load failed` on Safari) — same exception type, no usable detail. When wiring a feature that hits a third-party origin (S3 buckets, OSS endpoints, R2 hostnames), it's easy to chase the wrong cause for half an hour: looks like the URL is wrong, but actually CORS isn't configured. **Fix**: in any user-facing error path that wraps a cross-origin fetch, annotate the error with a "likely CORS misconfiguration" hint AND surface a sample CORS config the user can copy into their bucket console. `CloudS3.describeError()` in `public/cloudS3.js` is the example; the S3 modal's collapsible CORS-help panel shows per-provider templates inline. Without this UX, the user gets "Failed to fetch" and concludes the app is broken — when actually their bucket just needs an `AllowedOrigins` entry. The lesson generalizes: any browser cross-origin call needs UX that pre-empts the CORS confusion, not just code that handles the exception.
- **AWS SigV4 signing region for S3-compatible providers isn't always the obvious string.** Aliyun OSS users paste `oss-cn-hangzhou` into the region field (matching their console URL); SigV4 expects `cn-hangzhou` (no `oss-` prefix) because the service token is already `s3`. Cloudflare R2 ignores region entirely but the SDK requires *something* — they conventionally use the literal string `auto`. AWS S3 uses the bare region like `us-east-1`. `CloudS3.signingRegion(provider, region)` normalizes these so the user can paste whatever their console shows and signing still succeeds. **Lesson when adding a new S3-compat provider**: don't pass the user's input region string straight to AwsClient; map it first. Wrong region produces a signature mismatch (HTTP 403 `SignatureDoesNotMatch`), which from the browser side is indistinguishable from "credentials wrong" — debugging is slow without this normalization layer.
- **`<dialog>` UA stylesheet has `overflow: auto` by default.** Combined with global `* { box-sizing: border-box }`, a dialog with `max-height: 86vh` + 1px top/bottom border has a *content area* of `86vh - 2px` — but if `.dialog-inner` also sets `max-height: 86vh`, the inner overflows the dialog's content box by exactly the border width (2px). The UA's auto-scrollbar then triggers, showing as an OS-native scrollbar on the dialog itself (separate from any custom-scrollbar work on inner scroll containers). Diagnostic: `dialog.scrollHeight - dialog.clientHeight === border-width-sum`. **Fix**: explicitly set `overflow: hidden` on the `<dialog>`. The inner content's own scroll container handles the actual scrolling; the dialog never needs to.
- **`R.computeLayout` returns FLAT fg keys (`fgLeft`/`fgTop`/`fgW`/`fgH`), NOT a nested `fg: { x, y, w, h }` object.** I assumed the latter when writing the Compose mode and accessed `layout.fg.w` everywhere — every access returned `undefined`, `.w` on undefined threw `TypeError: Cannot read properties of undefined (reading 'w')`, the outer try/catch swallowed it, and the user saw "everything is broken" with no visible error. **Diagnostic signature**: dialog opens, leader shows correct source dims (so the bitmap loaded), but bench inputs are empty, canvas appears mis-sized, and the only console log is `[compose render] TypeError: Cannot read properties of undefined (reading 'w')`. **Fix**: when calling `R.computeLayout`, destructure with `const { canvas, fgLeft, fgTop, fgW, fgH } = layout`. **Lesson**: before destructuring a returned object, grep for the actual `return {...}` statement in the implementation — assumptions about API shape are silent footguns, especially when wrapped in try/catch.
- **Project's global `input[type="number"]` rule will beat your `.my-class` rules on specificity (0,1,1 vs 0,1,0).** The global rule in `public/styles.css` sets `font: 400 13px/1 var(--f-ui)` (Hanken Grotesk) and `padding: 8px 10px` — both win over a plain class selector. Surface symptom: input that should be JetBrains Mono renders Hanken Grotesk; that you set `padding: 0` on but `getComputedStyle` reports `12px`; visible content area is half what you expected and 4-digit numbers like `"4160"` clip to `"416("`. **Fix**: use `input.my-class` (matches the global's 0,1,1 specificity; later cascade order wins) or `.parent .my-class` (0,2,0). **Diagnostic**: open DevTools or run `getComputedStyle(el).fontFamily` — if it returns the project's UI font instead of your scoped one, you have a specificity miss. **The range-slider variant of the same trap shipped blind for multiple versions**: `input[type="range"]::-webkit-slider-thumb` (0,1,2 with the attribute + pseudo counted) beats `.torn-slider::-webkit-slider-thumb` (0,1,1), so several instrument cards' custom thumb styles never rendered — every card showed the global red thumb and nobody noticed because red-on-dark still looked "designed". Caught during the 1.12.1 reskin; the unified slider rules start with the class of the row (`.knob input[type="range"]`) to out-rank the global. When styling a form control inside a scoped component, start the selector with the component root.
- **CSS `ch` unit is calibrated to the '0' glyph, NOT the widest digit.** `width: 4ch` in JetBrains Mono gives ~28px even though `"4160"` rendered with tabular-nums actually needs ~38px. For monospace inputs that show variable-width digit strings, use explicit pixel widths matched to the widest expected value (e.g. `width: 56px` for 4 digits) instead of `Nch`. Otherwise the last char gets clipped.

- **Procedural frame effects must sample and seed in SCALE-FREE space, or different render scales show different pictures.** Found via user acceptance of 1.13-1.16 ("拖拽时的预览效果和最终有出入"): torn's tear silhouette, film-mf's foxing spots and slide-mount's unevenness patches all derived their rng from CANVAS-PX geometry (`hashGeom(fgLeft, fgTop, fgW, fgH)`) and/or sampled at canvas-px spacing — so the 0.2× lights-down drag frames rendered a *different* tear/spot pattern than the 0.5× rest frame, visibly jumping on release (and Compose's 0.2× drag had the same latent bug since 1.1). Two rules for any future procedural `decorate`/`clipPath`/`fx` work: (a) **seed from scale-free identity** — position as a canvas fraction (×32 buckets), cfg knob values, EXIF — never from pixel dims; (b) **hash per candidate/vertex INDEX (`h01(seed, channel, i)`), never consume a sequential rng stream through rejection sampling or variable-count loops** — one borderline rejection flipping between scales (rounded layout px make ratios differ by ~1e-3) shifts every subsequent draw and re-rolls the whole field. Reference implementations: `torn.js` (indexed edge vertices, base-1440 sampling), `film-mf.js` (indexed foxing candidates), `slide-mount.js` (indexed patches). Also scale-sensitive: `createPattern` tiles drawn at canvas resolution — compensate with `pattern.setTransform` (slide-mount pebble does; drawGrain compensates below PREVIEW_SCALE since 1.16.1). Two more sub-traps from the same hunt (halftone, worst offender at ~40% pixel flips): (c) **never clamp/floor base-unit-derived math per-scale** — halftone's `chunk = Math.max(1, px·scale)` silently switched the screen to a different working resolution whenever `px·scale < 1`; (d) **binary/base-res output needs smooth downscaling when the canvas can't resolve it** — nearest-neighbor below Nyquist shreds a lattice into aliasing debris; smoothing shows the honest local average so the settle frame only sharpens.
- **Vendored UMD tails can assume `window` and silently kill the whole worker pool.** piexif.js ended with `window.piexif = that` — in a worker there is no `window`, so `importScripts('vendor/piexif.js')` threw `ReferenceError` on line 1 of pool startup, the `ready` message never arrived, and exporter.js's fallback quietly ran EVERY batch export on the main thread — from the project's first commit until 1.12.0. Nothing user-visible failed (the fallback works, just serially + jankily), which is exactly why it survived so long. Fixed by patching the vendored tail to `(typeof window !== 'undefined' ? window : self).piexif = that`. **Lessons**: (a) when vendoring a UMD lib that workers will `importScripts`, check its global-attach tail for bare `window`; (b) a silent fallback path needs at least one loud probe — verify a worker actually reaches `ready` before trusting "batch export works" as evidence that workers work.
- **smoke.html can be broken-silent for months if nobody re-runs it after the change class it exists to catch.** The 0.22 frame cull renamed frames but smoke's fixtures kept the old names AND indexed `FRAMES[name]` directly (aliases only resolve via `resolveFrame`) — so the page threw before rendering fixture 1 and sat at "running…" forever. Every session between 0.22 and 1.12.0 that skipped smoke (per rule 3's "only for pipeline changes") never noticed. **Lessons**: (a) fixture/test code must resolve frames through `resolveFrame`, never direct `FRAMES[...]` indexing; (b) renaming/retiring a frame IS a pipeline change — run smoke as part of it; (c) a stuck "running…" with a console `TypeError` means the harness itself is broken, not the pipeline — check the console before reading the diff numbers. Related trap discovered while debugging: `frosted-dark` / `white` are NOT `FRAME_ALIASES` entries — they're live DOUBLE-REGISTRATIONS (frosted-noir.js / gallery-white.js call `registerFrame` twice with the same def), so don't delete the second registration (old share-codes use those names), and compare defs or schemas rather than frame names when a rule should cover both. A `[frame-cfg] duplicate key` console warning is a real clash between two frames.

- **A visually hidden checkbox can make the whole page scroll.** `position: absolute` without a positioned ancestor hangs on the document, at the place where it would stand in the unclipped content, so a long scrolling panel stretched the page and phones could push the app off the screen. A scroll container whose content holds hidden inputs needs `position: relative`.
- **Headless Chrome takes a second to encode one test photo.** `canvas.toBlob` made the layout suite five times slower than what it tested. Encode a picture once per page and reuse the bytes under other names.

## Known limitations / future work

- HEIC inputs round-trip the curated EXIF tag set (Make / Model / focal / aperture / shutter / ISO / lens / date / artist / location) — see `ExifIO.injectExifFromHeic`. Tags outside that table (manufacturer-specific MakerNote subfields, color profile, etc.) are dropped by the transcode.
- RAW inputs are not supported.
- `brand-logo` template renders the brand as text when no SVG slug matches — bundle more SVGs to expand coverage.
- Job batching is in-memory only; for very large batches (50+ photos at original quality) the browser may run out of memory.
- `npm test` covers Chrome only: no Safari, Firefox or real phones, no pinch, cloud, Compose or Seal dialogs.
