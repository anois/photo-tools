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
   - **`npm test`** (six to seven minutes, needs Google Chrome, no dependencies) is the check for any change to rendering, export, looks or layout. Seven suites in `tests/`: `golden` (every case pixel by pixel, working tree against `main`; then the frosted and slide-mount cases drawn without `ctx.filter`, as Safari has to, against the picture with it), `parity` (batch export in workers against the main thread; standard, high and standard again give the same first and third file; the background of a 48 MP export; `paper`: on paper that follows the photo the margins are what the panel says, every caption style stays in its margin, and a margin moves nothing else), `webkit` (all frames and caption styles, single, batch and very large export in the engine of Safari against Chrome, with noise, stripes and memory; see "Safari" below), `compat` (every historical preset / share-code shape), `undo` (one edit of every kind, each exactly one step, back and forth; then single gestures, and what later visits remember), `e2e` (import → ratio for one and all → look → frame → undo → export at 1440×900, 768×1024, 390×844 and 844×390; before that `texts`: both languages have the same keys, every key in use exists, none is left over), `layout` (nine screens in both languages: the photo is never covered or blurred, every control can be reached and hit; then typing, keys, gestures, presses on the picture, pulling the margins, Back and drop). Run one with `npm run test:golden` etc. An intended picture change goes into `tests/allow.json` with its reason, in the same commit; `tests/compat.json` is frozen on purpose, because a mismatch there means someone's old look changes. Only `tests/lib/adapter.mjs` knows the app's globals and ids.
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
   - cfg → layout: `R.buildLayout(bitmap, cfg, opts)` in `public/shared/render.js`, for preview and exports. How wide the four margins are: `R.margins(cfg, normExif)`, also for the sliders.
   - Pixel composition: `public/clientRender.js` (`compose()`; entry points `renderPreview()` and `renderFinal()`). `public/worker.js` imports the same file for batch export and only brings its own image loading (`io`).
   - Export orchestration: `public/exporter.js` (single = main thread; batch = worker pool + JSZip).
   - Phone share sheet: `public/shareSheet.js` (`<dialog id="share-modal">` controller).
   - Undo / redo: `public/history.js` (what a step is, storage-free); labels, buttons and keys in the "Undo / redo" block of `public/app.js`.
   - Progress modal: `public/progressModal.js` (`<dialog id="export-modal">` controller).
   - EXIF I/O: `public/exifio.js` (read via exifr UMD, write via piexifjs).
   - HEIC import shim: `public/heic.js` (lazy-loads libheif-js, transcodes HEIC → JPEG `File` at import).
   - Panel sliders, swatches and steppers: `public/ui/knobs.js` (`SHARED_KNOBS`, rows built from the schemas, `paintKnobs`, the touch guard). A frame's own knobs are declared in its `cfg`.
   - Crop and rotation: `public/ui/stage-crop.js`, the sticker on the stage: `public/ui/stage-seal.js`. Reached through `crop` and `seal` in the block "Tools on the stage" of `public/app.js`.
   - What a press on the picture has hit: `public/ui/stage-parts.js` (`partAt()`, numbers only). What it then opens: `pressPart()` in `public/app.js`.
   - Pulling a margin on the picture: `public/ui/stage-margins.js`, reached through `margins` in the same block.
   - Messages: `public/ui/toast.js`, reached through `setStatus(key, mode, vars, action)` in `public/app.js`.
   - Per-photo cfg model + UI wiring: `public/app.js`.
   - UI strings + locale switching: `public/i18n.js` (zh-CN + en dictionaries; nothing else owns user-visible copy).
   - Presets (save / load / share): a self-contained block in `public/app.js`, keyed off `LOOK_KEYS` and `localStorage['phototools.presets']`. Factory ("seed") presets live in `FACTORY_PRESETS` const in the same file — same v:1 schema as user presets so `applyPresetToCfg` / `applyPresetByName` is the single apply path.

   **cfg vs frame as the line of authority.** Per-render parameters can live in two places:
   - **`frame.layout` / `frame.shadowDefault` / `frame.bg`** — defaults + identity. Applied unless cfg explicitly overrides.
   - **`cfg.<field>`** (and listed in `LOOK_KEYS`) — what the user has dialed for *this photo*. Wins over frame defaults; gets snapshotted into presets / share-codes.

   When introducing a new render parameter ask: *can a user reach it via UI and capture it in a preset?* If yes → cfg + LOOK_KEYS + UI control + plumb through `R.buildLayout` / `computeLayout` (frame default still readable as fallback). If no (it's pure frame identity, e.g. `decorate` hook or fixed brand color) → keep on the frame. The product direction is "more knobs become user-controllable over time" (see Project declaration), so default to cfg unless there's a real reason to lock something to a frame.

8. **Delete aggressively.** Don't leave commented-out alternatives or "in case we need it" stubs. Prefer lean code over optionality.

9. **Good-enough over precise.** The small table of letter widths in render.js (`interWidth()`) is enough for placing text; no font-metrics library.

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
    - **iOS Safari pitfalls already in "Pitfalls discovered during build"** (no `ctx.filter`, no shadow under SVG images, 67 MP canvas limit, EXIF Orientation reset) need re-testing on every render-pipeline change (`npm run test:webkit`) — an iOS regression here means broken exports for the primary-use surface.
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
│             → <script> clientRender.js    (Canvas pipeline; preview + final)│
│             → <script> exporter.js        (single + batch + ZIP + download) │
│             → <script> progressModal.js   (progress of a batch export)      │
│             → <script> history.js         (undo / redo)                     │
│             → <script> shareSheet.js      (phone: share / save to Photos)    │
│             → <script> cloudS3.js          (lazy aws4fetch shim — S3 gallery)│
│             → <script> ui/knobs.js        (panel rows built from schemas)  │
│             → <script> ui/toast.js        (messages on the photo)          │
│             → <script> ui/panel.js        (pages, menus, keys, Back)       │
│             → <script> ui/stage-crop.js   (crop and rotation on the stage)  │
│             → <script> ui/stage-seal.js   (the sticker on the stage)        │
│             → <script> ui/stage-margins.js (margins pulled on the stage)    │
│             → <script> ui/stage-parts.js  (what a press on it has hit)      │
│             → <script> app.js             (UI wiring + per-photo cfg state) │
│                                                                              │
│  Static fetched at boot: logos.json (~57KB), fonts.css (~150KB base64)      │
│                                                                              │
└──────────────────────────────────────────────────────────────────────────────┘
```

**There is no backend at runtime.** `npx serve public/` only serves static files.

### Render pipeline (`public/clientRender.js`)

`compose(canvas, args)` is the single core. In order: background → shadow → photo or collage cells → frame `fx` → caption → top badge → frame `decorate` → sticker. Two thin entry points share it:

| Entry | Canvas | Use |
|-------|--------|-----|
| `renderPreview(canvas, args)` | `backCanvas` in app.js, out of sight (`customScale=0.5`, more on a large stage); tiles and the test strip bring their own | live UI preview while user adjusts sliders |
| `renderFinal(args)` | a new canvas at `quality` scale; decodes the photos in full size and closes them afterwards | full-res export, on the page and in workers, returns a Blob |

Browser GPU does the heavy lifting:
- `createImageBitmap(file, { imageOrientation: 'from-image' })` decodes + applies EXIF Orientation on the GPU.
- `ctx.filter = 'blur(Npx) saturate(...) brightness(...)'` is GPU-composited. Where it does not exist (Safari) or draws nothing (paper too large for the graphics chip, see "Canvas size limits" under the pitfalls), `drawWithoutFilter()` makes the background, see "Safari".
- `ctx.drawImage` with scaling is GPU.
- `ctx.shadowBlur` for the floating-card shadow under the rounded foreground is GPU.
- `canvas.toBlob('image/jpeg', q)` / `OffscreenCanvas.convertToBlob` for encoding.

**Onto the stage in one go (2.2).** `compose()` waits for images between its steps. While it drew on the stage itself, the paper was seen without its caption in 28 of 122 frames of a margin drag. So `doRender()` lets it draw on `backCanvas`, and `putOnStage(picture)` sets width, height and `--ratio` of `#preview-canvas` and copies, in one task. It is the only function that puts a picture there, also the raw photo, the one from before and the test strip. `layoutShown` belongs to what is on the stage and is set together with it; what lies on the picture (the sticker's box, the empty places of a collage) is painted right after.

The caption is an SVG (`R.buildCaptionSvg`), rasterized through an `<img>` and drawn with `drawImage`.

### Safari (2.0.0)

Every browser on an iPhone is WebKit, and that is where the owner uses the app. Checked with WebKit 27, in a WKWebView and in Mobile Safari of the simulator:

- **`ctx.filter` does not exist**, neither on a page canvas nor on an `OffscreenCanvas`. Setting it does nothing and throws nothing, so until 2.0.0 the frosted background of the default frame was sharp, bright and unsaturated on every iPhone. `drawWithoutFilter()` draws the picture small (the blur is 2.5 to 5 small pixels wide), in strips of 1024 small rows, blurs it in JS, applies saturation and brightness as CSS defines them and enlarges it. One small pixel is always 1, 2, 4 … photo pixels (or 1/2, 1/4 …): at any other ratio a fine pattern in the photo, such as cloth or a fence, leaves faint stripes that no blur removes. Chrome uses this path only where its filter draws nothing; nothing else it draws may change because of Safari.
- **It makes pictures smaller by leaving pixels out**, also with `imageSmoothingQuality = 'high'`: a photo drawn at less than half its size gets noisy (standard export of a 26 MP photo: a third rougher than in Chrome). Draw photos and other large pictures with **`R.drawSmall()`** instead of `drawImage`; in Safari it halves them first, in Chrome it is `drawImage`. An `<img>` that CSS makes smaller is fine, a canvas is not, so give a canvas about the pixels it is shown with.
- **The filter also fades the paper's edge.** On the axis where the photo just covers the paper, the blur takes in the emptiness beyond it: a slight vignette in a JPEG, see-through in a PNG. That is how frosted-noir has always looked in Chrome, so the other path does the same.
- **An SVG `<img>` casts no shadow** (a bitmap or canvas does). slide-mount's pressed-in text therefore draws a white copy of the caption, strip by strip on one canvas of 1024 rows: a copy of the whole paper is 250 MB in a large export.
- **A canvas may hold 8192 × 8192 pixels, as an area.** One side can be longer. Above that nothing is drawn and encoding fails with `EncodingError`, so `renderFinal()` passes `maxPixels` to `R.buildLayout()` where there is no filter, and "original" ends at 66 MP. `toBlob` does not make pictures smaller.
- **Use `R.newCanvas(w, h)`** for a working canvas, and set `width = 0` when a large one is done: WebKit frees the memory late.

`npm run test:webkit` compiles `tests/lib/webkit.swift` (a WKWebView in a window nobody sees) into a temp folder and compares with Chrome. It says SKIPPED where there is no macOS or no `swiftc`. Text and thin lines are drawn differently by the two, so it compares averages of 16 × 16 pixels. That hides noise and stripes, which have checks of their own on made-up photos (`T.fineDetail()` in `tests/lib/page.mjs`). To look at a page in WebKit, use `launchWebKit()` from `tests/lib/webkit.mjs` in a script: it has `goto`, `eval`, `size` and `screenshot`. For Mobile Safari itself, `xcrun simctl` with a device set of its own (`--set <folder>`) leaves other simulators alone.

### Render caches (preview hot path)

Three caches keep the preview render cheap when switching photos / dragging sliders. All live in `public/clientRender.js`. Exports (`renderFinal`) use none of them: a phone has no room for full-size bitmaps that stay around.

| cache | key | stores | when it hits |
|---|---|---|---|
| `bitmapCache` (WeakMap) | source `File` | `ImageBitmap` in preview size | repeat select of same photo |
| `bgCache` (LRU, max 6) | `File + canvas dim + bg params` | bg-only `ImageBitmap` (post-blur, pre-fg) | switching back to a photo with same frame/aspect/padding |
| `captionCache` (LRU, max 20) | `normExif + layout zone + template + textStyle + showFields` | rasterized caption `<img>` (with blob URL kept alive) | tweaking non-caption params on the same photo, or revisiting a photo |

**Eager prefetch.** `mergeFiles()` in `public/app.js` fires `CR.loadBitmap()` + `uploadForExif()` immediately for newly added files (no await). By the time the user clicks/keys to that photo, decode + EXIF parse are usually done.

**With something in hand** (`inHand`, from `benchDrag.live`) every frame of a margin drag can have a background of another size (`fit`) and would push all six out of `bgCache`. Such a frame's background is kept only when the same one is needed twice in a row, and all of them share one place.

**One render per frame.** `requestRender()` schedules `doRender()` with `requestAnimationFrame`, so a burst of slider input becomes one render.

**Grain tile.** `drawGrain()` draws a 256×256 noise tile once and repeats it with `ctx.createPattern`.

### GPS coordinates (caption field)

EXIF GPS is parsed automatically (the exifr options flip `gps: true`) and surfaced in `normalizeExif` as `latitude` / `longitude` decimal numbers + a pre-formatted `gps` string (e.g. `39.9042°N · 116.4074°E`, four-decimal precision ≈ 11 m).

The GPS line is opt-in via the switch of the `gps` field — defaults to off so users don't accidentally publish coordinates. When enabled it's appended to each template's existing extras row alongside lens / date, with the `brand-logo` template emitting it on its own line below the author so the layout doesn't get cramped.

**One field for the place (2.0).** Photos that lost their GPS on a social platform can get it back: `#exif-gps` takes both numbers in one go, as a map app copies them. As in every info field, the first value typed also turns the field's switch on, in the same undo step. `R.parseGps(text)` reads `39.9042, 116.4074`, a space or `，` between them, `°` and N/S/E/W, and returns null outside ±90 / ±180. A valid pair is written to `cfg.exifOverride` as the two strings `latitude` and `longitude`; other text writes nothing and gets a line below the field when it is left. `buildExifForFile` turns the pair into numbers and recomputes `base.gps`.

**Export round-trip** (`public/exifio.js → reattachExif(file, blob, cfg)`, on the page and in the workers). When `cfg.exif.latitude` and `cfg.exif.longitude` are both present, the export path replaces the GPS IFD via `piexif.GPSHelper.degToDmsRational` + N/S / E/W refs. Sources that originally had no EXIF at all get a synthesized empty shell (`{ '0th': {Orientation:1}, 'Exif': {}, 'GPS': {…} }`) — so manually-typed coordinates make it into the output JPEG even from a stripped source. An empty field means "as detected"; to leave the place out of the exported file, use the photo info setting on the export page.

### Caption auto-placement (`public/shared/render.js → computeCaptionZone`)

`computeCaptionZone` picks the caption location based on available space around the foreground. Placements in priority order:

| placement | when | rotation | visual |
|-----------|------|----------|--------|
| `top`     | only when chosen (`captionSide: 'top'`) AND `topGap ≥ ~70·scale` | 0°   | caption sits in the top padding above the photo |
| `bottom`  | `bottomGap ≥ ~70·scale`        | 0°   | traditional below-photo caption |
| `right`   | `rightGap  ≥ ~40·scale`        | −90° | vertical caption reading bottom→top on the right edge |
| `left`    | `leftGap   ≥ ~40·scale`        | +90° | vertical caption on the left edge |
| `overlay` | otherwise (tight padding)      | 0°   | semi-transparent gradient strip overlaid on bottom of photo; text forced to white |

`top` is **opt-in only** — it never auto-routes. Frames like `film-35` / `slide-mount` reserve their top padding for sprockets / edge prints / brand stamps via the `decorate` hook, and the auto-router would happily squat captions on top of those decorations.

**The user's choice (`cfg.captionSide`, 2.0)**: `null | 'top' | 'left' | 'right'`. `buildLayout` passes it on as `captionPrefer`, so the order above is tried after the chosen side, and a side without room falls back as before. `captionForceOverlay` ("on the photo") wins over it. The buttons (`#caption-side`) write both keys together. Rules around it, all in app.js next to those buttons:
- The top badge and a caption above the photo share one place: choosing one turns the other off in the same undo step, and a line under the control that was pressed says so (`gaveWay`). Not a toast: on a phone that would lie over the place it is about.
- A frame with `patternOnTop: true` (film-35: holes and edge print) has no "above".
- `paintSideNote()` compares the choice with the layout that was really drawn (`layoutShown`, what `renderPreview` returns) and says where the caption went instead, or that it only just fits.

With `aspect: 'fit'` none of this runs: see "Paper that follows the photo".

Templates draw into a local coordinate system where `layout.W × layout.H` is the zone; the outer wrapper handles translate/rotate. When adding a new template, don't hardcode canvas dimensions; use `layout.W` for centering and `layout.textBaselineY` for vertical position.

### Inter font (`public/fonts/` + `public/fonts.css`)

`scripts/build-fonts.js` subsets the source TTFs (`Inter-Regular.ttf`, `Inter-SemiBold.ttf`, ~317KB each) before base64-inlining them into `public/fonts.css`. The subset covers:

- ASCII printable (U+0020–007E)
- Latin-1 supplement (U+00A0–00FF) — gives us `©`, `·`, `°`, all Western European accents
- Latin Extended-A (U+0100–017F) — gives us Polish/Czech/Hungarian/Turkish accents
- A handful of typographic punctuation: en/em dashes, curly quotes, bullet, ellipsis, prime marks, ™

Result: ~150KB that cover every European name. CJK author names fall back to the system font on purpose: covering them would take several MB.

The subsetter is the npm package `subset-font` (devDependency).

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

**Tight viewBoxes**: a logo that looks too small beside the caption has empty space in its viewBox. Tighten it by hand (Inkscape → Document Properties → Resize to content).

**Add a brand:** drop a well-formed SVG into `public/logos/<key>.svg`, run `npm run build-logos`, refresh browser. If EXIF `Make` / `LensMake` doesn't directly match the filename, extend `ALIASES` in `public/shared/render.js`.

### Frames (`public/frames/<name>.js`)

Each frame style is a single self-contained file under `public/frames/`. It runs an IIFE on load and calls `R.registerFrame(name, definition)` to slot itself into the shared `FRAMES` registry. `shared/render.js` only holds the empty registry + `resolveFrame(name)` lookup — no frame data.

The shell loads every frame script after `shared/render.js`: index.html via `<script>` tags, the list in worker.js, smoke.html with the `public/` prefix, `VERSIONED` in service-worker.js. Adding a frame means creating one new file and adding it to those four lists (see "Extending" for the rest).

Frames belong to 5 visual families. In the Edit tab each has a tile in `#frame-strip`, built by app.js from the registry in the order of the script tags, after a first tile "no frame". The knobs of a frame are declared in its `cfg`; read them there.

| family | name | bg | textStyle | layout mods | shadowDefault (blur/offsetY/opacity) | decorate |
|---|---|---|---|---|---|---|
| **Editorial** | `frosted-noir` (alias `frosted-dark`) | blurred self-image, strong dim | light | — | 90 / 28 / 0.45 | — |
| **Gallery** | `gallery-white` (alias `white`) | solid `#f4f3ee` | dark | — | 60 / 18 / 0.18 | passe-partout double thin lines (1.5px outer, 0.9px inner) |
| **Instant** | `instax`   | solid `#fffdf6` | dark  | `extraBottom: 240, fgYBoost: -120, radiusOverride: 4` | 30 / 12 / 0.18 | — |
| | `torn`     | solid `#f4ecd6` | dark  | — | 50 / 16 / 0.20 | jagged outline via `clipPath: tornClip`, dark hairline along the tear via `decorate` |
| **Film** | `film-35`   | solid `#100c08` | light | `topPaddingBoost: 70, bottomPaddingBoost: 90` | 0 / 0 / 0 | sprocket-hole rows top+bottom (density adapts to fg width) + cream "BRAND · ISOT · DX" edge print + EXIF-day frame number on the bottom gutter |
| | `film-mf`   | solid `#e8d7ab` (aged fibre paper) | dark | `topPaddingBoost: 100, bottomPaddingBoost: 120` | 40 / 12 / 0.16 | a silver print after 50 years: deckle hairline, italic library notation, and aging: sepia tint, diagonal fade, corner vignette, 18 foxing spots that keep clear of photo and caption. `filmMfAge` scales the aging as a whole; at 0 the paper, hairline and notation stay |
| | `slide-mount` | solid `#e6dac0` (cream cardstock) | dark | `topPaddingBoost: 100, bottomPaddingBoost: 120` | 0 / 0 / 0 (photo is **inset**, not raised) | mounted transparency: pebbled leather (128×128 tile, `pattern.setTransform(scale)` keeps its density constant), soft uneven patches, bevel and inset shadow around the photo, outer ring. It paints the leather **over** caption and badge and stamps them again, embossed, from `args.captionImg` / `args.topBadgeImg`, which `compose()` keeps for frames that do this |
| **Print** | `halftone` | solid, colour from `htPaper` | dark | `radiusOverride: 0` | 0 / 0 / 0 (print is flat) | none; what makes it is its `fx` hook (below). `noCaption: true`: the screened picture is the whole print, so the Caption tab shows a line instead of its controls |

**Retired frames** (0.22.0, `FRAME_ALIASES` in `shared/render.js`): `frosted` → `frosted-noir`, `polaroid` → `instax`, `gallery-noir` / `editorial` / `editorial-mirror` / `kodak-pro` → `gallery-white`. Old share codes and saved looks that name them resolve through this table; `applyPresetToCfg` writes the surviving name into `cfg.frame`.

Each frame carries a `shadowDefault` for the shadow under the photo; three sliders in the Edit tab override it. `opacity = 0` skips the shadow entirely.

**Frame `fx` hook (1.12.0+)** — `frame.fx(ctx, layout, args)` rewrites the pixels of the photo itself (`decorate` paints around it, `clipPath` reshapes its outline). It runs after the photo or the collage cells and before caption, badge, `decorate` and sticker, so those stay crisp. It also runs in the workers and must not use the DOM. `halftone` is the only one:
- It reads the photo area back at a working resolution in base-1440 units (`workW = fgW_base / htPx`), **independent of the render scale**. `chunk = px·scale` must not be floored at 1: that floor once made the low-res drag frames, and even preview and export, show different screens.
- It draws the result back with smoothing off when `chunk ≥ 1` (the dots stay hard) and on below that, because nearest-neighbour downscaling shreds a two-colour lattice.
- Only the photo area is screened, never the margin, where every cell would get a speck of ink.
- Rotating the photo does not rotate the screen; that is intended.
- No result cache: the buffer is small. If drags ever feel heavy, double `htPx` while dragging.

**Frame `decorate` hook** — `decorate(ctx, layout, args)` runs after the caption and before the sticker, also in the workers: no DOM, only `ctx` primitives and `R.pathRoundRect`.

**`layout.outputPx`** = `Math.max(0.5, scale * 0.6)`. Use `Math.max(1, N * outputPx)` for hairlines and fine print in `decorate`: with `N * scale` they get fat at high quality.

**Asymmetric layout options** (frame `layout` field):
- `topPaddingBoost` / `bottomPaddingBoost` (base-1440 units): room for a pattern above and below. `extraBottom` (instax) makes the *caption zone* taller, not the padding.
- `extraRightInset`: a strip on the right; the photo then sits at the left padding instead of the middle. `fgXOffset` shifts the centred photo and is ignored beside it.
- `captionPrefer`: `'right' | 'left' | 'top'` — tried before the default bottom-first order; `cfg.captionSide` sets it. **No shipped frame sets it, nor `extraRightInset` / `extraLeftInset` / `fgXOffset`** (their only users, the editorial frames, were retired in 0.22).

### Render parameter resolution (`resolveRenderParams`)

`R.resolveRenderParams(frame, cfg)` is the only place where a cfg value meets the frame's default. It returns `{ bg, shadow, torn, filmMf, instax, slideMount, film35, galleryWhite, halftone }` with concrete numbers; renderers and hooks (`args.params`) never write `cfg.X ?? frame.X` themselves. Paper colours (`instaxTint`, `slideMountColor`, `htPaper`) also replace `bg.color`. `null` in cfg means "as the frame has it". The `bg*` knobs count only for `frame.bg.type === 'frosted'`, `shadowBlur` / `shadowOffsetY` / `shadowOpacity` for every frame.

### Top-of-frame badge (`cfg.topTemplate`, 0.22+)

A line with the brand in the margin above the photo, independent of the caption style.

| value | shape |
|---|---|
| `'none'` | no badge (default) |
| `'brand-model'` | logo SVG + " · " + model text, centered over fg |
| `'brand-only'` | logo SVG alone |
| `'wordmark'` | oversized uppercase brand name, no logo (channels the retired `kodak-pro` aesthetic onto any frame) |

`R.buildTopBadgeSvg(exif, layout, opts)` returns an SVG as large as the canvas, drawn **before** `decorate`, so a frame with a pattern at the top (film-35) paints over it. It hides itself when the top margin is below ~30 base-px. Its height has no lower limit in canvas px: one of 14 px made it too large in the preview and larger still while dragging (`main` before 2.2 has it, so golden draws the badge cases at 0.5). `R.badgeShows(topTemplate, exif)` is the one rule for whether there is anything to write.

Its buttons are in the Caption tab. In LOOK_KEYS; a change of frame sets `'none'`.

### Caption overlay text lift (`cfg.captionOverlayTextLift`, 0.22+)

Only while the caption is on the photo (`captionForceOverlay`). 0–120 base-1440 px: moves the **text** up while the dark gradient behind it stays at the lower edge of the photo.

`computeLayout` attaches `caption.textLift`, `wrapCaption` moves the text in an inner `<g>`. Its slider is in the position card of the Caption tab. In LOOK_KEYS; a change of frame sets 0.

### Templates (in `public/shared/render.js`)

Templates (in the interface: caption styles) come in 4 families, by the role the info plays in the picture.

| family | key | Layout |
|---|---|---|
| **Spec** | `minimal-text` | Centered single line: brand [· model]  focal aperture shutter ISO  (extras on second line) |
| | `tech-stack`   | Vertical stack: brand / model / params / lens·date — camera-OSD style |
| | `spec-grid`    | Horizontal magazine-grid (Hasselblad X2D reference): brand wordmark/logo + divider + model on top row, 4 outlined `boxedSpec` capsules (S / ISO / mm / F) below — for `bottom` placement |
| | `spec-rail`    | Vertical magazine-rail (Leica M10 reference): 4 `boxedSpec` capsules stacked along the long axis + brand cluster at the end — designed for `right`/`left` rotated zones |
| **Brand** | `brand-logo`   | Two-column with divider: brand-logo + model on left, params on right |
| | `brand-right`  | Mirror of brand-logo: params on left, brand-logo on right |
| **Editorial** | `wordmark`   | Oversized brand mark / text + tiny date subline — luxury-minimalist |
| | `headline`   | Big "GPS · YYYY.MM" hero line + small spec subline; degrades to date-only when GPS missing |
| **Stamp** | `date-lens`  | Single line: date · lens (with lens brand logo inline when matched) |
| | `slate`      | Monospace OSD field grid (DATE / CAM / LENS / EXP) with hairline rules between rows |
| | `passport`   | Tiny bordered postmark stamp with date + GPS. No longer offered (2.0): it has a tile only while the shown photo uses it, so old looks keep it |

**Flash**: `minimal-text`, `tech-stack`, `brand-logo`, `brand-right` and `date-lens` show a small ⚡ (`flashGlyphSvg`, `flashGlyphWidth`) when `showFields.flash` is on and `exif.flashFired` is true. The others stay without it on purpose.

**`R.boxedSpec(x, cy, value, label, opts)`** draws the outlined capsules of `spec-grid` / `spec-rail` and returns `{ svg, width, height, boxH }`. Use it for any other style of that kind.

**Add a template**:
1. Write a function inside `public/shared/render.js` and register it in the `TEMPLATES` map.
2. Add its name to `TEMPLATES` in `public/app.js`, which builds the tiles, and `caption.templates.<name>` to both locales in `public/i18n.js`. If its lines don't fit below the photo in a frame, add it to `TIGHT_TEMPLATES`.
3. Measure it and add it to `CAPTION_SIZE` in `public/shared/render.js`: height, middle and the fields it writes. `npm run test:parity -- --only paper` tells whether it stays in its margin and whether two parts of it are drawn into each other.
4. Work out widths with `textWidthFor(layout)`, never with `estimateTextWidth()` directly: with `fit` that is the true width in Inter, with a fixed ratio the old estimate, which is up to a quarter too small but has to stay, because older pictures must not change.

### Sticker (`cfg.customLogo`, `public/shared/render.js → customLogoRect`, v2 since 1.11.0)

The user interface says 贴纸 / sticker; code and stored data keep the older names (`customLogo`, `signature-*`, `seal-*`). Users upload one image (SVG or PNG) drawn as the very last layer of `compose()`. **It is NOT clipped to the photo** — it floats freely over the whole paper, so it can sit on the photo OR in the frame margin / border / caption band. It is placed by hand on the stage.

**v2 schema** (`cfg.customLogo`):

| field | type | meaning |
|---|---|---|
| `data` | dataURL | the uploaded SVG/PNG, base64-inlined |
| `type` | `'svg'` / `'png'` | source format (MIME prefix at upload) |
| `cx` / `cy` | 0–1 | normalized **center** position in `R.sealArea(layout)`; its middle never leaves the paper |
| `scale` | 0.02–0.60 | width as a fraction of `unit` of the same area (was fg width in v1) |
| `rotation` | deg | clockwise; applied around the seal center |
| `flipH` | bool | horizontal mirror (applied after rotation in the seal's local x-axis) |
| `blend` | enum | `'normal'\|'multiply'\|'screen'\|'overlay'\|'darken'\|'lighten'` → `customLogoRect` returns it pre-translated to a `globalCompositeOperation` string |
| `opacity` | 0.2–1.0 | global alpha multiplier |

**Render**: `customLogoRect(layout, customLogo, imgAspect)` returns `{x,y,w,h,rotation,flipH,blend,opacity}` (x/y = top-left of the UNROTATED box; longer edge capped at `0.8·max(unit, unitH)`). `compose()` uses it as: `save → globalAlpha → globalCompositeOperation=blend → translate(center) → rotate → flipH ? scale(-1,1) → drawImage(-w/2,-h/2) → restore`. `restore()` resets the blend so it can't leak into later draws. No clip.

**The area** (`R.sealArea(layout)`). With a fixed ratio it is the whole canvas, frame included. On paper that follows the photo it is the photo with 70 base px around it, and `scale` counts from 1440: a margin that is pulled leaves the sticker where it is on the photo, and the sticker has the same size on every shape.

**One sticker for all photos.** `applyCustomLogoEverywhere(payload)` is the only way it is written: to `draftCfg`, every loaded photo and `localStorage['phototools.customLogo']`. Everything on the Stickers page, the gestures on the stage and a saved look with a sticker go through it. `setSeal(sticker)` also repaints the page and the picture, `patchSeal(partial)` changes single fields.

**The Stickers page** has everything as a control, also size and angle (`SEAL_KNOBS` in app.js); without a sticker only the upload field (`data-with-sticker`, `data-without-sticker`). The field stays a `<label>` with the thumbnail in it, so that a file can be dropped there both times. On upright screens replace, opacity and remove share one row, which is what the low panel shows.

**On the stage** (`ui/stage-seal.js`, 2.0). `refreshTool()` in app.js gives the stage to the crop page or, while the Stickers page is open and there is a sticker, to `#stage-seal`; it runs with every `requestRender()`. The layer lies over the picture, which goes on rendering below it. It works out where the sticker is from the layout of the picture that is shown (`layoutShown`) and the box of `#preview-canvas`. The photo can move while the picture keeps its size (margins 20/200 to 200/20 and undo), which no `ResizeObserver` reports, so `doRender()` calls `seal.paint()` once `layoutShown` is new.

- **A drag anywhere on the stage moves it**, after 4px: the default sticker is 14 to 40px wide on a phone. So there is no photo swipe on this page while there is a sticker, two fingers, two taps and the wheel do not zoom, and one finger held still shows the original as elsewhere. Less than 4px is a press like on the other pages (see "Pressing the picture"); a handle counts as the sticker.
- **Handles never overlap.** They stay at least `REACH` from the middle of the sticker, which is what can be hit (`--grip`) and a pixel. Below twice that size there is one size handle only, on the side towards the middle of the stage, with a line back to the sticker. The side is chosen at rest and kept during a gesture.
- **Values are tried out on the photo that is shown** (`tryOut`) and go everywhere once at the end (`keep`): one step of undo, one write to localStorage. Every gesture starts from the fingers that are down (`take()`), also when one of two is lifted; otherwise the sticker jumps.
- Snaps: 1.5% to the middle of the picture, with a guide line, and 3° to quarter turns. Shift switches them off.
- With the focus on `#seal-box` and `data-nav="keys"` the arrows move it by 1%, with Shift by 5%, a new step after a pause of 1 s. Delete removes it.
- `stickerOff()` in `tests/lib/adapter.mjs` measures how far the box is from the drawn sticker. Use it for any change of the maths here.

**Migration** (`migrateCustomLogo` in app.js) turns the v0 / v1 shapes (one of 9 anchors, scale relative to the photo) into v2, wherever stored data comes in: localStorage and looks. `legacyAnchorCenter` in render.js has the same table as a safety net.

The page keeps the last 3 decoded stickers (`customLogoCache`); workers decode for every job.

`ensureSvgDimensions` (app.js) must run at upload: `createImageBitmap` rejects an SVG without width and height.

Uploads are limited to 2 MB. Remove (`#signature-clear-btn`) takes the sticker from every photo, the draft and localStorage.

### Looks (0.20+, a page of the panel since 2.0)

A look is the whole appearance in one tap. `#look-btn` in the top bar opens the **looks page** (`#page-looks`): the factory looks, the saved ones, and save / share / paste. It opens by itself after importing into an empty roll. Tabs are for changing one thing, looks for changing everything, which is why the button stands apart from them.

**Changed since the look was applied.** `applyPresetByName(preset, look)` stores the cfg of that moment in the photo's own `entry.look` (`{ baseline, label or nameKey, given, … }`, painted through `lookName()` so that names the app gave follow the language; `state.draftLook` when nothing is loaded; read through `activeLook()`, which is null for a look without a name). It covers LOOK_KEYS + showFields only: the seal, custom background and collage are choices of their own, and swapping a seal must not say that the look has changed. `syncLookValueDisplay()` runs with every render request and shows a dot on the button when `cfgDivergesFromBaseline(cfg, look.baseline)`; the comparison is a loose `==`, so that fields missing from old share codes don't count as changes.

**Tiles (looks 1.17.0, frames and captions 2.0).** Every frame tile, look tile, caption tile and saved-look row holds a `.tile-shot` canvas, registered with `tilePicture(draw)`; `draw(canvas, photo)` resolves to false if there is nothing to show. Frames and looks use `photoWearing(dress, scale)`, where `dress(cfg)` changes a copy of the photo's cfg to what choosing the tile gives. Captions use `captionIn(template)`: `CR.renderCaption` draws the caption alone, cut to its inked part, with the photo's own info; gaps are filled from `SAMPLE_INFO` where the tile would be empty. A tile must not promise what choosing it does not give: tile and click both take the switches from `fieldsFor(template)`, which turns on the date and lens for the styles that are about them (`STYLE_FIELDS`), but never the location. If the chosen style still draws nothing, `isEmpty` puts a line below the tiles. A line longer than `CAPTION_MAX_RATIO` is cut on the tile, or it would be too small to read. It draws the SVG as an image and not inline in the page, because the `<style>` in the caption SVG would apply to the whole app. `paintTiles()` draws those of the open page one after another. Call it after anything that changes what the tiles show; it is not called for every edit. **It must never delay the photo on the stage**: a tile starts only when the photo's own picture is finished (`pictureOf`), nothing was touched for 300 ms and no finger or button is down; visible tiles go first and a new call ends the old run. The layout suite checks this (`tiles`). It uses `CR.renderPreview` with `transient: true`, which bypasses the bg / caption caches: they are small (6 / 20 entries), and six side renders would evict the main preview's entries. The sign (emoji, or a small frame) shows until there is a picture.

**Save / share / paste**, all on the page:
- Save asks for a name (default `look.defaultName`, at most 60 characters; the same name overwrites), stores `presetFromCfg(activeCfg(), { includeCustomLogo: true })` in `localStorage['phototools.presets']` and makes it the applied look. Deleting one offers an undo in its message: it writes the look back to its place and gives the photos its name again. That is an action of the toast, not a step of the photo history.
- Share copies a `#p=<code>` link, without the sticker. Saved looks have the same command in their row.
- Paste reads the clipboard (`prompt()` where the browser does not allow that) and takes a whole link or only its code.

### Presets (data model — schema + storage)

What is stored of a look: LOOK_KEYS and the switches of the photo info, without typed photo info, crop, rotation, format and quality. It lives in `public/app.js`:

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
  captionSide,           // 'top' | 'left' | 'right'; null = below, or where there is room
  captionForceOverlay,   // true = bypass auto-routing, stamp caption on photo bottom
  showFields,
  customLogo?  // local presets only; share codes strip this
}
```

**In a link**: JSON → UTF-8 → base64url, about 700 characters.

**Schema v:1 stays additive.** A new field comes without a new `v`; looks and links without it get the frame's default. `v: 2` is only for changing what an existing field *means*, or for removing one whose absence said something. Unknown versions are refused (`status.presetHashBad`).

**Applying a look starts from defaults (1.16.4).** `applyPresetToCfg` writes every LOOK_KEYS field: fields the preset lacks get the frame's default (`lookDefaults(frame)`), never the photo's previous value. Otherwise the same look would depend on what the photo has been through. So `defaultCfg()` and `lookDefaults()` say `aspect: '9:16'` for ever, although new photos start with `fit`: a look or link without a ratio was made for 9:16. What a new photo gets is `startCfg()`, see *Per-photo cfg model*. Sticker, custom background, crop, rotation, collage and typed EXIF are left alone.

**Apply scope (2.0)**: a look goes to the shown photo and to every photo that was not edited on its own (see "The roll" under *Per-photo cfg model*), in one undo step, and to `state.draftCfg` so that later imports inherit it. `#look-only`, 只改这张, limits it to the shown photo; the switch is off at every start and not stored.

**Opening a link**: `applyHashPresetIfPresent()` runs once after `loadBundle()`, applies `#p=…` to the draft and takes the hash out of the address, so that a reload does not apply it again.

**Factory looks** (`FACTORY_PRESETS` in `public/app.js`): `{ id, nameKey, preset }`, read-only, the tiles in `#look-factory-grid`. They and the saved ones go through the same `applyPresetByName(preset, look)`.

To add or change one:
1. Edit `FACTORY_PRESETS`. Pick a frame and caption style that work together (look at it in the app) and set every LOOK_KEYS field.
2. Add a `preset.factory.<id>` key to **both** locales in `public/i18n.js`.
3. (Optional) Update the README feature list if the new seed showcases an architectural unlock.

**Design rule**: every parameter a factory look sets must be **reachable from the interface**. If it needs a knob that does not exist, add the knob first; otherwise users cannot start from it and change it, and it is a skin instead of a seed. `radiusOverride`, `captionForceOverlay`, `topTemplate` and `captionOverlayTextLift` came about that way.

### Custom background image (`cfg.customBg`)

`cfg.customBg = null | { data: dataURL, type: 'jpeg'|'png', name }`: an image that a frosted frame blurs instead of the photo. All other frosted knobs still apply; other frames ignore it.

`compose()` decodes it with `decodeCustomBg` and then skips `bgCache` (a key with a whole data URL would be huge). It is neither rotated nor cropped with the photo.

`#custom-bg-block` in the Edit tab, below the frame's knobs. An upload goes to `draftCfg`, every loaded photo and `localStorage['phototools.customBg']`. JPEG, PNG and HEIC.

`compressBgImage()` scales it to `CUSTOMBG_MAX_EDGE` (1024px) and JPEG 0.72: behind that much blur finer detail is invisible, but anything much smaller lets JPEG blocks show. Files above `CUSTOMBG_HARD_CAP` (32MB) are refused.

### Crop (`cfg.crop`)

`cfg.crop = null | { x, y, w, h }` is a rect in [0..1] coordinates **of `R.inscribedSafeArea(bm, rot)`**: the largest upright rectangle inside the rotated photo. At multiples of 90° that is the whole photo, at any other angle it is smaller, so a crop must never be computed from the bounding box of the rotated picture.

`drawRotatedCroppedSrc(ctx, bm, dst, rot, crop)` in clientRender.js draws both the photo and the frosted background, so a cropped photo also crops its own blurred backdrop.

Layout: `R.buildLayout` feeds `computeLayout` the cropped+rotated effective dims (`postW * crop.w`, `postH * crop.h`), so the foreground rect's aspect tracks the cropped silhouette rather than the source bitmap.

Cache invalidation: `bgCacheKey` mixes in a 3-decimal-rounded crop tag so each crop variant lives in its own cache slot.

In a collage the crop applies to the first photo only.

### The crop page (`public/ui/stage-crop.js`, 2.0)

The only place to crop and rotate. `#crop-btn`, `C` and a double click on the photo open the page `crop`, "Done" and Enter close it, back to the page it was opened from, also when that is no tab (`croppedFrom` in panel.js: every import ends on the looks). Enter belongs to a focused button only once Tab was pressed (`keysOnControl()`, the same for Space), or it would press the button that was clicked last once more. `refreshTool()` in app.js puts `#stage-crop` on the stage instead of `#preview-canvas`: the photo without its frame, a crop frame in the middle, the outside dimmed by the frame's `box-shadow`. The photo is drawn once (the 1440px bitmap); after that only transforms change.

- **The frame stands still, the photo moves behind it.** One finger or the mouse moves it, two fingers or the wheel zoom. Corners change the shape, for a mouse also the edges; while one is pulled the view stands still, afterwards the crop is fitted to the stage again. A finger that lands on an edge moves the photo, so touch screens do not show the edges.
- **Ratio.** A chip sets the largest centred crop of that shape and locks it until "Free". The lock belongs to the visit and is not stored; `read()` drops it when an undo brings another shape. A 90° turn turns the lock too, except "Frame". That chip is hidden, and its lock becomes "Free", while the paper follows the photo or there is no frame: they have no ratio of their own. The fields for a ratio of one's own take the place of the chips without moving "Done"; Back, Esc and OK return the focus to the chip, and a bad ratio is answered in `#crop-bad` beside them.
- **Straightening keeps the shape.** The area changes its proportions with the angle, so `straighten()` computes the crop from the one before the slider was touched (`base`), never from the last value. Back at that angle the crop is exactly the old one. `bases` keeps it per photo and per value written, so 0° still brings back the whole photo after a visit to another photo, after leaving the page and after an undo.
- **`cfg.rotation` = quarter turns + the slider** (−44.5 to 44.5), kept between −180 and 180. Below 0.4° is 0.
- **Gestures try out in `live` and write once at the end**, so each is one step of undo; there is no Cancel. `drag(true)` pauses the history meanwhile. The wheel has no end: it is written 250 ms after the last turn, between two `HISTORY.begin()`.
- **It writes to the photo it was opened for** (`entry`), never through `activeCfg()`. `crop.flush()` writes what is still being tried out. `endGestures()` in app.js calls it, and the same of the sticker and the margins. It is the first line of everything that changes the roll, travels in the history, exports or leaves the page; new code of that kind must call it too.
- While cropping, `requestRender()` calls `crop.paint()` and `doRender()` does nothing. The crop layer stays until the first new picture is drawn, so the old one never flashes up.
- `cropAgainstExport()` in `tests/lib/adapter.mjs` compares the inside of the crop frame with the exported photo. Use it for any change of the maths here.

### Margins

`R.margins(cfg, normExif)` says how wide the four margins are in base px: the values of the sliders, the note about a frame's pattern, and with `fit` exactly what is drawn. Nothing else may work them out again. (`computeLayout()` still does for a fixed ratio, where they are the least there is and the photo sits in what is left.)

`normExif` has three states: the photo's info, `{}` when there is none, `null` while it is not read yet (every field then counts as known). The app passes `currentInfo()`. The info comes late, so `doRender()` waits for it before a photo's first picture, or the paper would jump.

**Sliders** (ui/knobs.js). `refreshKnobs()` runs with every `requestRender()` and repaints the margins when something else has changed them: the caption, its fields, the badge, the info. They end at 300, or at a margin that is wider by itself (`marginRange()`, for pulling on the stage too); never move that end from `write()`, the handle would slip from under the finger. "Left and right together" is on when both are equal and nobody took them apart (`sidesTogether()`).

A side set by hand (`paddingTop` and so on, not `null`) wins outright: `frame.topPaddingBoost` and `aspect.bottomPaddingBias` do not count on that side. `null` follows `padding` + frame + aspect. A change of frame sets all four to `null`.

A frame may declare `minPadding: { top?, right?, bottom?, left? }` in base-1440 px, the room its decoration needs (film-35: 70 at the top for the sprocket holes). The Edit tab says it in words under the sliders (`tightSides()` in ui/knobs.js, `frame.marginTight`) and does not clamp. It warns below the smaller of `minPadding` and the frame's own default, because slide-mount asks for 80 at the sides but gives itself 70, and a frame must not warn about itself.

That line says the first thing that is true: a pattern lacks room; with a fixed ratio, that margins are the least there is; with `fit` and a small `padding`, that the side of the caption keeps its room; else that the margins can be pulled on the photo, in words for fingers or for the mouse. Only the first one is amber, the others describe (`.is-calm`). While a side is set by hand the value beside "All sides" reads `frame.marginMixed` (`reads` in the knob's spec); a press on it is the reset every value has, and clears the four sides with it. `captionHeight` does nothing with `fit`, so its row is hidden there (`shown`), and hidden rows are not painted: they may have no value.

**Pulling them on the stage** (`ui/stage-margins.js`, 2.2). A bar on each edge of the photo; into the photo is more margin.

- **The value is searched for, not calculated**: `solve()` halves the range over `R.buildLayout()` until the photo's edge is under the finger. A margin moves the edge differently with every ratio, frame and caption, so any formula would be wrong for one of them. It needs an edge that never runs back while its margin grows.
- **The paper's edge on that side stands still** (`standing()`), the paper grows on the other side, and the picture gets smaller only when the stage has no more room. `paint()` sets the box of the canvas together with the new pixels, after every picture: earlier, and the old picture would stretch. After release it glides to the middle.
- Nothing during a pull may wait for a photo to be decoded, so `doRender()` stores the size of the photo with the picture that is shown (`photoShown`).
- **It stops on the default and on 0, by px on the screen** (1.5 for fingers, 2 for the mouse), and the bar turns amber. The default is written as `null`. No more stops and no wider reach: on a phone one px of finger is 4 to 7 units, and with 3 px nothing between 45 and 70 could be set.
- **Fingers have to ask for the bars**, by a tap on the photo or the paper, and they go after 3 s. While they were always there, every swipe that began near the edge of the photo set a margin instead of showing the next photo. A pull sideways that is over within 250 ms still is a swipe: the values from before are written back. With the mouse a bar shows on hover, only that one.
- For fingers the areas are 44 px and stay 24 px away from the edge of the screen, the bar 34 px, because Safari takes a finger there for Back. A bar always lies inside its own area. A side that moves nothing has none (`moves()`), such as the left one of an upright photo on 1:1.
- A pull writes through `writeKnobs()`, is one undo step, and then unfolds the row of that side (`showSide()`), without opening another page.
- `margins.flush()` ends a pull with the value it has reached and hides the bars. It is called by `endGestures()`, a held original, a slider in hand, the strip and a change of tool; whatever else takes the picture away must call it too.

### Paper that follows the photo (`cfg.aspect: 'fit'`, `fitLayout()`)

New photos start with it (2.1), and "Match photo" in `#aspect-seg` sets it. The photo has the area of a 1440 px square in its own shape, the four margins are added around it, and that is the paper. Text, margins, corners and shadow so weigh the same on a panorama and on an upright photo, and nothing is ever cut off.

- `buildLayout()` returns `fitLayout()` before `computeLayout()` is reached. It returns the same keys and also `fit: true`, `margins`, `badgeBand`, and on `caption` `zoom`, `shade` and the placement `'none'` (nothing to write, so no strip for it). `frameless` wins over it.
- **`opts.normExif` must be passed to every `buildLayout()`**: without a caption the bottom margin is narrower, so the size of the paper depends on it. Left out, the export would differ from the preview.
- **Every part is rounded by itself and the canvas is their sum**, or the photo would move by a pixel while a margin is pulled. For the same reason a frame's pattern hangs on the photo with `layout.fit` (torn edge, foxing spots, leather patches and grain), not on the canvas; `parity --only paper` compares the picture before and after a margin has changed.
- A margin is `padding` + the frame's `fit.add`, or the room its caption or badge needs if that is more. By itself or by hand it goes up to 600.
- `frame.fit = { add: { top, … }, band: (side, cfg) => [next to the photo, at the edge of the paper] }` says what a pattern takes of a margin. Captions and badge stand between the two.
- `CAPTION_SIZE` holds what each caption style measures. A style that is not in it, or whose drawing changes, stands off centre or gets too little room.
- The caption keeps its size on wide margins, shrinks on narrow ones down to 0.6 and then goes onto the photo.

### Rotation (`cfg.rotation`)

`cfg.rotation` is degrees clockwise, any angle. It is set on the crop page, together with the crop.

The rotation is **not** baked into the source pixels — it lives on cfg and is applied at compose time:

1. `R.buildLayout` swaps `bitmap.width` / `bitmap.height` when feeding `R.computeLayout` so the foreground rect ends up the right shape for the rotated photo (90°/270°).
2. `compose()` rotates the frosted bg around the canvas center so the blurred backdrop tracks the rotated fg. The `bgCacheKey` mixes in rotation, so changing rotation invalidates only the rotated bg variant.
3. `drawCellPhoto(ctx, cell, bm, rot, radius)` clips to the cell, translates to the cell center, rotates, and cover-fits the bitmap using post-rotation effective dims. Used by both single-photo and every collage cell.

Neither looks nor copying a look carry the rotation: it corrects one photo. A collage turns all its cells alike.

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

When `cfg.collage.layout` is set AND the active entry has the right number of partner files, `compose()` swaps the single-bitmap fg pass for a cell loop using `R.collageCellRects(collage, layout)`. Each cell uses the same rounded radius as the full fg, so the visual reads as one rounded panel split by 12-px gutters (scaled). Caption, frame, shadow and sticker treat the collage as one picture; the caption uses the info of the first photo.

UI: the Collage tab. `#collage-layout` holds six tiles, all visible at the low height too, and `renderCollageSlots` one `.file-slot` per further photo (the class is shared with the background image), disabled while there is no photo 1. Choosing a layout raises the low panel, because the fields lie below the fold and nothing else would say that photos are missing. `fillCollageSlot` decodes the file before it takes it, and checks afterwards that photo and slot still exist.

HEIC partner files are transcoded via `HeicTools.transcode` at upload time (in `fillCollageSlot`), same as primaries, so `entry.partnerFiles[i]` is always JPEG/PNG by the time it reaches the worker.

Layout switch resets `partnerFiles.length` to the new requirement: shrinking drops trailing entries, growing leaves new slots empty for the user to fill. An empty place leaves a gap in the picture; `markEmptyPlaces()` draws a dashed frame into it, on the stage only, and exporting asks first (`status.collageMissing`, "Export anyway").

Layout and partners belong to one photo: neither a look, nor copying one, nor an import takes them along. A layout chosen without a photo waits for the first one.

### Layout and panel (2.0)

One grid on `body`: top bar, roll, stage, panel. **Nothing lies over the photo**: the canvas gets the cell that is left, so whatever is added must take its room from a grid track and never from `position: fixed` above the stage.

| screen | media query | roll | panel |
|---|---|---|---|
| laptop, tablet or phone on its side | `(orientation: landscape) and (min-width: 560px)` | left column | right column, `--dock` wide |
| tablet upright | `(orientation: portrait) and (min-width: 701px)` | left column | below, two columns, the three compare buttons in the tab row |
| phone upright | `(max-width: 700px) and (orientation: portrait), (max-width: 559px)` | strip under the top bar | below, `--panel-h`, two heights |

`PHONE_QUERY` and `SIDE_DOCK` in app.js are the same queries as in styles.css; change them together. `env()` stands only in the four `--safe-*` variables. Every touch size is in the one `(pointer: coarse)` block at the end of styles.css.

`public/ui/panel.js` (`createPanel`) knows nothing about photos. It owns:

- **Pages.** Four tabs (`edit`, `caption`, `stickers`, `collage`) and three pages without a tab (`looks`, `export`, `crop`), which remember where to go back to. `body[data-page]` and `body[data-panel="low|high"]` drive the CSS. Use `panel.show(name)` / `panel.close()`, never `hidden` directly.
- **Going to one control.** `panel.showControl(control, title)` opens its page without changing the height, scrolls it to 6px below the top, together with its title where both fit (on a low phone panel they may not), and makes the title amber for 1.2 s.
- **Tools on the stage.** `refreshTool()` in app.js works out which tool has the stage (`crop`, `seal` or none); `stage.busy` is true during its gesture. A tool lies inside `#canvas-stage`, so it needs no room of its own.
- **Heights.** Only upright phones have two; `FIXED_HEIGHT` pins a page to one. Tapping the open tab, dragging the tab row, or pulling the content down at its top changes it.
- **Menus.** `openMenu(el, at)` for `.menu` elements: placed inside the window, first entry focused, focus given back. They close before an entry acts, so a dialog opened from one returns the focus to the button.
- **Keys.** After a click the arrows still switch photos. Only once Tab was pressed (`body[data-nav="keys"]`) do they move inside a group, and each `radiogroup` / `tablist` is a single Tab stop.
- **Rows that scroll sideways** (frames, templates, looks on phones). `showChosen()` brings the chosen item into view after a page, height, photo or look change. A new row of that kind belongs in its selector.
- **An open menu belongs to one photo.** While `panel.menuOpen()`, the main key handler takes only Esc (and undo), and a press on the photo closes it.
- **On-screen keyboard.** Measured with `visualViewport`; `body[data-typing]` leaves only the photo and the page, inside `--vvh`. Its value says where the panel was before (`beside` / `below`): some browsers shrink the page for the keyboard, and an upright tablet then matches `orientation: landscape`. It ends when the height comes back, not on blur, or the panel would jump away under the finger.
- **Back.** One extra history entry as soon as there are photos. Back closes the dialog, menu or page, then ends a selection in the roll (the `back` callback), then lowers the panel, then warns once before leaving. A new thing that Back should close goes into `goBack()`.

What is needed rarely sits in two menus: `#roll-menu` for one photo, the selected ones or all of them (also by right click or long press on a photo), and `#more-menu` in the top bar for language, changelog and shortcuts.

The `layout` suite presses every control with real taps. One that is hidden until something else is set must be named in `HIDDEN` in `tests/lib/adapter.mjs`, one that only some screens have in `NOT_EVERYWHERE`; everything else has to be reachable everywhere.

### Pressing the picture (2.2)

A press on the caption, the badge, the sticker or a collage photo opens its settings; one on an empty place of a collage also opens the file chooser. On the photo and the paper a tap shows the bars for pulling the margins (see "Margins"), and hides them again; a click does nothing there.

- `partAt(layout, box, cfg, x, y, { exif, stickerRatio })` in `ui/stage-parts.js` says what is there, without looking at the page. It is right while zoomed, because `box` is the one of `#preview-canvas` on the screen. The order counts: sticker, caption, badge, collage, photo, paper. Everything is at least 44 px large; the caption grows towards the edge of the paper first and takes at most 8 px of the photo when it is large enough, or a tap low in the photo would open it. What is not drawn has no area (`R.captionShows()`, `R.badgeShows()`).
- A bar lies above the parts, but a press that does not move goes to what is below it: the caption and the lower bar overlap.
- `partBelow()` in app.js is null on the export and crop pages, with the strip open and while something is held. A press that closes a menu does only that.
- **Only the panel shows what was pressed.** No frame and no dimming on the picture. The panel keeps its height, and no press makes an undo step.
- **Fingers and the mouse have separate paths** in `wireCanvasGestures`. A click also comes after a tap, so it counts only when the last `pointerdown` was a mouse. The mouse acts at once. A tap waits `TAP_MS` (300) for a second one, which zooms to 2× there or back; the same number ends both, so there is no tap that does both. An empty place does not wait: browsers open a file chooser only inside the event. The times are those of the events (`timeStamp`), because a picture that is being drawn delays them.

### Panel design language (1.12.1)

One sentence: **amber = the user's hand** — machine defaults are neutral graphite; what the user chose or dialed (the chosen button, handwritten EXIF overrides, values) lights up the safelight amber (`#d4a574`). Red (`--accent`) is for export, errors and what destroys something, never for a chosen control or another main button: "Done" on the crop page stands beside Export and is amber.

- **Tokens** live on `:root` with the `--wk-` prefix (`--wk-g0..g2` graphite steps, `--wk-line(-strong)`, `--wk-text/mute`, `--wk-amber(-hi/-dim/-faint)`) — declared in `:root` at the top of styles.css. Panel rules should consume these, not hardcoded colors.
- **All frame cards look alike** and are generated from `frame.cfg`: the title is the frame's name, its mark a 2px accent bar (`--fa`, set by `.knob-card[data-frame="…"]`). No themes per frame: the photo is the only thing that should stand out.
- **Typography**: Hanken (titles 600 / labels 400) + JetBrains Mono (eyebrows, readouts, tags — `tabular-nums`). Fraunces italic is banned inside the panel. In the photo info fields, detected values are grey placeholders and typed ones amber.
- **Readouts** show `—` (`frame.defaultReadout`) while a knob follows the frame. Not done yet: showing them dim until they are touched (a class set in `paintKnob`, ui/knobs.js).
- **A value label is a button** that puts this one knob back to the frame's default (sliders and colors; a switch or a stepper shows its value itself); **Reset** in a group's head does it for that group's knobs only.
- What does nothing without a frame, or with a frame that has no caption, is hidden and replaced by one line (`paintSwitches()`; `data-with-margin` / `#frameless-note`, `data-with-caption` / `#caption-none-note`).

### Live feedback while adjusting (1.13.0+)

Principle: **the photo is the first feedback surface.** Since 2.0 it is never covered, but on a phone the panel still takes a third of the screen and the eye is drawn to it, so everything but the row in hand goes dark while a slider is held.

- **Low-res drags** (`benchDrag` in app.js). While a slider is held `doRender` passes `customScale: 0.2`; 120 ms after letting go comes one full render, and after 200 ms of holding still (`pauseToCrisp()`, to be called after every movement) one in between, because that is when the result is judged. `pointerup` / `pointercancel` are bound on `window`. The rendering dot (`#preview-loading`) stays off meanwhile.
- **Size on the stage.** `#preview-canvas` is as large as the stage allows, by its `--ratio` (set by `putOnStage`) and container units, never by its number of pixels, so low-res frames do not change its box. At rest `doRender` passes `room`, and the picture gets at least one pixel per CSS pixel, up to a short edge of 1440. `--ratio` is set for every picture, low-res ones too: with `fit` a margin changes the shape of the paper while it is dragged.
- **Lights down** (`benchLive`). 60 ms after the press (`ENGAGE_MS`, so that a click on the track does not flash) everything in the panel but the row in hand disappears: `#panel[data-live]`, `body[data-bench-live]`, `.bench-live-row`. The row itself is half transparent. Only opacity and backgrounds change, never size or position, or the slider would move under the finger. Arrow keys do the same. The toast hides meanwhile.
  - A child cannot be brighter than a faded parent, so `applyDim` fades only the *siblings* along the way from the row up to `#panel` (`.bench-dim`, with `.bench-dim-t` for the way back), and the ancestors lose their own background (`.bench-live-path`).
  - The lit row is the slider's parent element, so new knobs need nothing.
- **Touch guard** (`guardSliders` in `ui/knobs.js`). A finger that scrolls the panel often starts on a slider, and the browser moves the slider at once. So for fingers the app moves every slider in `#panel` itself; mouse, pen and keys stay with the browser.
  - The first 8 px decide, for as long as the finger is down: more sideways than up or down sets, anything else scrolls. Never both: the `touchmove` that decides for setting is cancelled, and one that can no longer be cancelled counts as scrolling. Before that nothing is written (no cfg, no undo step, no lights-down).
  - A drag moves the value along from where it is. A tap sets it to the place of the finger, unless the panel has scrolled in the last 150 ms: then it was meant to stop that. Every scroll counts, also one by the program, so a test that scrolls a slider into view waits 200 ms before it taps.
  - `input` events of the browser (`isTrusted`) are swallowed while a finger is on the slider; the app sends its own. `touchend` is cancelled, or the click after it would set the slider again.
  - `hold(slider)` and `release(slider)` frame it. They are needed because the `pointerup` of a tap comes before the value is set. The listeners are on each slider, not on the panel: one that can cancel makes the browser wait before it scrolls. It needs `touch-action: pan-y` on the sliders.
- **Zoom.** The view can be enlarged up to 4× with two fingers or the wheel (`__zoom` in app.js); nothing of it is stored. A trackpad pinch arrives as a wheel event with `ctrlKey`, in Safari as `gesturechange`, which iPhones send too, beside the touch events: ignored while a finger is on the glass. The listeners are not passive, or the browser would zoom the whole page. Both end in `zoomBy()` and `zoomAt()`. On the crop page they change the crop instead, and with a sticker on the Stickers page they do not zoom. Below 1.05 it goes back to 1× after 150 ms of rest: nobody sees that it is enlarged, but it would count as such.
- **Label** (`stageLabel` in `app.js`). `#stage-label` lies inside `#canvas-stage`, so it cannot leave the stage: at its top, or at its bottom for the test strip, which has its values at the top of the picture. It mirrors the row's label and `<id>-val` text; the strip's hint and「修改前」use it too. Don't draw boxes or lines on the picture that is being judged: one that showed what a knob affects was removed in 1.16.3 at the user's request.
- **Before / after, ◐** (`benchProof` in `app.js`). Keeps the first full-size render after a photo was shown (`createImageBitmap(els.canvas)`, taken in `pictureReady()`). Holding `#bench-proof-btn` below the panel paints it onto the canvas with a label; letting go renders again. Double-click takes a new one: its second press has painted the old picture, so it asks for a render and `pictureReady()` keeps that one, unless another render is already on its way. Semantics vs peek (`#peek-btn`, space, long press): **peek = the raw photo, proof = the framed picture before the changes made since the photo was opened.** Space also peeks while a slider has the focus, which it keeps after a drag. Both go through `showHeld()`/`endHeld()`: while a picture is held, `doRender()` does not put what it has just finished on the stage. A held picture is shown in its own shape.
- **Four values side by side, ◫** (`TESTSTRIP`). Takes the slider touched last (`benchDrag.lastInput`), renders the picture at four values of its range and shows them as bands of one picture; pressing a band takes its value. With `fit` every value can give paper of another size, so the four pictures lie on top of each other by the place of the photo, not of the paper.
  - The values are set through the real slider (`input` events) while `benchStrip.busy` is up, so every knob works and its readout is right. Afterwards the whole cfg of the photo is put back, and the sticker of every photo and of the draft.
  - `requestRender` does nothing while `busy` is up, and a pending settle render is cancelled: a late frame would paint over the bands.
  - It ends with ◫, Esc, any other slider, another photo or any other render. `.panel-foot` stays lit, because its button ends it.

## Per-photo cfg model

Each `state.files[i]` carries its own complete `cfg`: LOOK_KEYS (frame, aspect, caption style, margins, background, shadow, the knobs of all frames …) plus `showFields`, `customLogo`, `customBg`, `collage`, `rotation`, `crop` and `exifOverride`. Only format, quality and what happens to the photo info are the same for all photos. `partnerFiles` of a collage is on the entry itself, because a `File` cannot be serialized.

`null` means "as the frame has it" (the switches `frameless` and `captionForceOverlay` are plain booleans). What a change of frame does to a field is step 9 of the checklist.

- **`radiusOverride`** — 0–72, corner radius.
- **`captionForceOverlay`** — `true` puts the caption on the photo, whatever room there is. **`captionSide`** — `'top' | 'left' | 'right'`, tried first; see "Caption auto-placement". **`captionOverlayTextLift`**, **`topTemplate`** — sections of their own above.
- **`paddingTop` / `paddingRight` / `paddingBottom` / `paddingLeft`** — base-1440 px, see "Margins". Each side has a slider under "All sides"; "left and right together" is not stored but worked out from the two values (`#sides-together`).
- **`frameless`** — the canvas *is* the photo. `R.applyFramelessLayoutOpts(layoutOpts, metaW, metaH)` gives the canvas the ratio of the cropped photo and takes away margins and corners; `compose()` skips shadow, `clipPath`, `decorate`, caption and badge, while `frame.fx` and the sticker still run. The first tile of `#frame-strip` sets it, every other tile clears it. Halftone is a picture of its own also without paper around it, so its tile stays the active one and its card has a switch "Paper margin" (`#paper-margin`, the same key inverted); from Halftone, "no frame" also goes to `DEFAULT_FRAME`, or the dots would stay. Of the factory looks only `riso-halftone` sets it; the others say `false`, so that choosing them ends it.
- **Knobs of one frame** (`bg*`, `gal*`, `instax*`, `torn*`, `f35*`, `filmMfAge`, `slide*`, `ht*`) — declared in the frame's `cfg` with range, default and format. The kind `color` stores `'#rrggbb'` and has `swatches`; a malformed value falls back in `resolveRenderParams`.

**Adding a new cfg field — full checklist (DO NOT SKIP).** A cfg field that's read in render code (clientRender / shared/render.js) is *not* automatically reachable from the UI just because it exists on the cfg object. Multiple touchpoints have to know about it. For **per-frame knobs declared via `frame.cfg` schema** (see any file in `public/frames/`), #1 to #4 and #7 to #9 are handled automatically: the row is built from the declaration, ids follow the key (`bgBlur` → `#bg-blur`, `#bg-blur-val`), and `main: true` keeps it in view instead of under More. The spec's fields are described at the top of `public/ui/knobs.js`. Declaring `frame.cfg.X = { kind, default, frameDefault, format, main }` flows into `defaultCfg()` via `R.collectFrameCfgDefaults()`, `LOOK_KEYS` via `R.collectFrameCfgKeys()`, and both `doRender` + `buildConfigForFile` projections via the LOOK_KEYS iteration. For non-frame cfg keys (cross-frame knobs like `captionHeight` / `topTemplate` / `paddingTop`), the touchpoints are done by hand, except that a knob listed in `SHARED_KNOBS` and `SHARED_GROUPS` (ui/knobs.js) gets its row, listener, sync and readout from the same code.

1. **`defaultCfg()`** in `public/app.js` — the field's initial value + presence on every fresh cfg.
2. **`LOOK_KEYS`** array — what gets snapshotted into presets / share-codes / copying a look to other photos.
3. **`doRender()` cfg projection** via `snapshotCfgForRender()` — the preview path. Iterates `LOOK_KEYS` automatically, so any field in LOOK_KEYS lands here for free. Non-LOOK_KEYS fields (showFields / customLogo / customBg / collage / rotation / crop) need explicit handling.
4. **`buildConfigForFile()`** — the export path. Iterates `LOOK_KEYS` automatically with conditional inclusion (null = "follow frame default", omitted from output). Same caveat for non-LOOK_KEYS fields.
5. **`R.buildLayout`** in `shared/render.js`, if the field affects the layout: passes it on to `computeLayout`. Preview and both exports follow from that.
6. **`R.computeLayout`** / **`computeCaptionZone`** in `shared/render.js` — actually consume the field.
7. **UI control**: an entry in `SHARED_KNOBS` and `SHARED_GROUPS` (no markup), or for anything that is not a knob, markup in `public/index.html` and a listener that calls `setKnob(key, value)`. Knobs write to cfg only through `setKnob`: it writes, repaints the control and requests a render.
8. **`paintKnobs()`** (called by `syncControlsFromCfg()`, `chooseFrame()` and a language switch) — shows the field's value in the UI control. `SHARED_KNOBS` entries are covered; anything else goes into `paintSwitches()` in app.js. Painting never writes to cfg: `null` means "follow the frame".
9. **`cfgForFrame()`** — a change of frame resets every `LOOK_KEYS` field to `lookDefaults(frame)` except those in `KEPT_ON_FRAME_CHANGE`; add the field there if it should survive a frame switch. The values a photo had with a frame are kept in `frameMemory` (memory only) and come back with that frame, until the photo is reset; for a frame with `fx` that includes `frameless`, its "Paper margin". The tile is drawn from the same function, so it never promises something else.
10. **i18n keys** for any user-visible label / hint.

A field that does nothing usually misses one of #5 to #7, or #8 if its control is outside the knob tables. Never keep a second list of look fields by hand: two of them (export, copying a look) had silently lost fields until everything iterated LOOK_KEYS.

**Undo (`public/history.js`, 1.18.0).** Controls don't register their changes. `requestRender()` and `renderRail()` call `HISTORY.noteSoon()`, which compares all photos with the last known state once the handler has finished, and stores what differs as one step. So:
- A new control needs nothing for undo, as long as it calls `requestRender()` after writing (`setKnob` does). Add its field to `HISTORY_NAMES` in app.js for a readable label, and an edit to `edits` in `tests/lib/adapter.mjs`.
- One pointer press, click or stay in a text field is one step; later events join it while they touch only photos and fields the step already has. Work that writes cfg after an `await` must write everything in one go.
- Covered: every cfg field, the look, collage partners, the roll itself, and seal / custom background in localStorage. Not covered: saved looks, format, quality, photo info setting, which photo is selected.
- A step in which only `look.given` changed has the key `'given'`, not `'look'`, so that its name stays that of what was done ("Ratio, 4 photos").
- Input without a pointer press (the wheel on the crop page) calls `HISTORY.begin()` first, or it joins the step before it.
- A new name for the same picture (saving or deleting a look) is not an edit: call `HISTORY.adopt()` right after writing it, or the next edit gets split.
- Undo changes the roll at any moment. Code that waits (import, render, conversion) or stays open (menus) keeps the photo entry, never its index, and checks after the wait that it is still there.
- Values that are only tried out (test strip, a gesture on the stage) must keep `paused()` true until cfg is restored.
- Removed photos stay in the history with their File; `forget` releases the blob URL when no step can bring them back. Never revoke `entry.url` on removal.
- Because everything can be undone, reset and remove don't ask first.

- Switching the active photo re-syncs **all** controls to that photo's cfg via `syncControlsFromCfg(cfg)`.
- Changing a control writes to `activeCfg()` only. The sticker and the background image are the exceptions: they are the same everywhere.
- **New photos** (`cfgForNewPhoto()`) take the look of the shown photo, but nothing that was done to that photo alone: no crop, rotation, collage or typed photo info, and no margin of a single side that was set by hand. A side that came with a look stays, that is, one that equals `look.baseline` or `look.given`. The ratio is the one pressed last (`state.draftCfg.aspect`), not the shown photo's. If the draft has its ratio from a look, the shown photo's counts: a new photo named after one look must not have the ratio of another. A reset puts the draft back to the remembered ratio. `given` is taken from the new cfg, or the photo would count as edited from the start.
- **The ratio is remembered** (`state.ratio`, `localStorage['phototools.ratio']`; missing or no ratio at all means `fit`). Only `writeRatio()`, that is, a press on the row or a typed ratio, does that. Looks, links and copying don't. The history carries `state.ratio` along, so undo takes the memory back too. `startCfg()` = `lookDefaults()` + that ratio is what the first photo and a reset photo get.
- After a ratio was chosen while other photos have another one, the message offers `ratioToAll()`. It writes only `aspect`, to every photo, and also into each `look.given`: the photo then neither counts as edited nor as unedited because of it.

**The roll (2.0).** `state.selected` is a Set of entries (not in the history, pruned by `renderRail`), `state.selecting` makes every press select, for fingers. `aria-selected` means selected, `aria-current` (class `active`) shown. `paintSelection()` only changes classes and texts; `renderRail()` builds the items anew. The roll menu has a `source` ("this photo") and a `list` (what it acts on): with ⋯ the shown photo and the selection; on a pressed photo that photo, and the selection only if it belongs to it. Its head says which. `removeFiles(list)`, `applyFrameToAll(src, targets)` and `applyExifToAll(src, targets)` take lists of entries and write everything in one go, so each is one undo step.

**Edited on its own (2.0).** `entry.look.given` is the `captureLookBaseline` of what the photo last got *together with others*: import, a look for the roll, a copied look, a reset. `editedOnItsOwn(f)` compares its cfg with it. Looks and "to all others" skip such photos and say so; copying to a selection does not, since those were chosen by hand. A look for one photo only must leave `given` alone, or the photo would count as unedited. Whatever replaces `entry.look` has to carry `given` over; every entry has one from its import on.

Two commands copy the settings of one photo to all others, from the panel or the roll menu; the menu also offers the selection as the target:

| Command | Location | Copies | Excludes |
|---|---|---|---|
| **Look to all others** | the looks page (`#look-to-others`), the roll menu | every `LOOK_KEYS` field (canonical look whitelist, frame.cfg keys auto-harnessed) + `showFields` | `exifOverride`, `rotation`, `crop`, `collage` (per-photo); the sticker and the background image are the same everywhere already |
| **Photo info to all others** | below the photo info in the Caption tab (`#exif-to-others`), the roll menu | the typed fields of `exifOverride` (raw form strings); what the others typed elsewhere stays | everything else; not possible while nothing is typed |

Two commands and not one, because the photos of a batch usually share a look but not their info.

## Export pipeline (`public/exporter.js` + `public/worker.js`)

| Action | Path |
|--------|------|
| Single export | `Exporter.exportSingle(entry, cfg, assets)` → `renderFinal()` (main thread) → JPEG/PNG Blob → `ExifIO.reattachExif()` (JPEG only) → `<a download>` |
| Batch export  | `Exporter.exportBatch(entries, assets)` → **worker pool** (2–3 workers) → `JSZip` (main thread) → blob download. Progress streams into the `<dialog id="export-modal">` modal via `window.ProgressModal`. |

**Export page.** Quality, format and photo info are the three `.seg` groups of `#page-export`, wired with `onChoice()`; they write `state.*`, which every photo shares and undo leaves alone. The buttons are in `.panel-actions`, outside the part that scrolls. `runBatch(photos = state.files)` takes the entries to export. While photos are selected, `paintSelection()` adds `#export-selected` as the main button; a single selected photo goes through `runExport`, so nobody unpacks a ZIP for one file. Shift Ctrl/Cmd E always means all.

**Worker pool.** Each worker imports `piexif.js`, `shared/render.js`, the frames, `clientRender.js` and `exifio.js`, so a batch is drawn by the same `compose()` as the preview. On init the main thread sends the `logos`+`fontFaceCss` bundle (one-shot per session). For each job the worker receives `{ file, cfg, normExif, partnerFiles }`, decodes, draws, encodes via `OffscreenCanvas.convertToBlob` and puts the EXIF back. Images reach `compose()` through `io` = `{ svg, seal, bg, done }`: the page version caches and leaves broken images out, the worker version closes each image after drawing and lets a broken caption fail the job, which is then redone on the main thread. Files loaded here must not touch `window` or `document` at load time; `npm run test:parity` fails if a photo did not come from a worker.

Pool size = `max(2, min(3, hardwareConcurrency - 1))`, never more than there are photos. If `new Worker()` throws (file:// protocol, restrictive CSP, very old browser) `exportBatch` falls back to the main-thread path.

**Main-thread fallback** mirrors `exportSingle` looped over `entries`. It still reports progress to the modal but blocks UI during render.

Errors don't abort either path — they collect into `_errors.txt` inside the ZIP and surface in the modal's error list.

**Workers cannot decode SVG (1.16.4).** `createImageBitmap(svgBlob)` always rejects in Chrome's workers, so they ask the main thread: `rasterize()` posts `{type:'raster'}`, exporter.js draws the SVG and transfers an ImageBitmap back. Any job that fails, or whose worker dies, is redone on the main thread. Same-named photos get `_2`, `_3` in the ZIP instead of overwriting each other, and each photo's EXIF parse (`entry.exifReady`) is awaited before it is rendered.

**Phone share sheet (`public/shareSheet.js`, 1.17.0).** On touch devices whose `navigator.canShare({files})` accepts the result, both exports end in `<dialog id="share-modal">` instead of a download. iOS opens its share menu only straight from a tap, and a render outlives the tap, so sharing always needs its own button. Batch shares the files themselves; the ZIP is built only if the user asks for a download. `exportSingle` / `exportBatch` resolve to `{ errors, sheet }`. Chromium rejects more than 10 files or 50 MB per share and `canShare` doesn't say so, hence the parts in shareSheet.js.

**Photo info in the file (`state.metadata`, 1.17.0).** `'keep' | 'noGps' | 'none'`, remembered in `localStorage['phototools.metadata']`, passed to `reattachExif` as `cfg.metadata`. Global like format / quality, not part of a look. The default stays `keep`, so the app must say so when a location goes out: `exportsLocation(f)` drives the desktop status and the share-sheet line. HEIC files keep their location too (`injectExifFromHeic`). Whatever adds another way for a location to reach the file must be known to `exportsLocation`, or it goes out unannounced.

### Progress modal (`public/progressModal.js` + `<dialog id="export-modal">`)

`open(total)` → `render(done, name)` → `pack()` → `done(errors)`, called only by `exporter.js`, which looks `window.ProgressModal` up when it needs it, because it is loaded before it. The dialog remembers its stage, so a change of language repaints it. It cannot be closed before `done()`: Esc and Back would leave no sign of the work. So every path that opens it must end in `done()` or `close()`, errors included.

### Internationalization (`public/i18n.js`)

Two languages, `zh-CN` and `en`, in one object `DICT` with dotted keys. `en` is the default unless the browser's language is Chinese; the choice is in `localStorage['phototools.locale']`.

- **Markup**: `data-i18n="key"` for the text, `data-i18n-aria-label` and `data-i18n-title` for attributes; `I18N.applyDom()` fills them at start and after a change of language. The English text in index.html is what shows before that; keep it equal to the dictionary.
- **Code**: `T(key, vars)`. `refreshLocaleSensitive()` in app.js repaints what code has written.
- **Shortcuts** are written with ⌘ and ⇧ in the dictionary; `I18N` turns them into Ctrl and Shift where that is the key.
- **No text outside `i18n.js`**, in neither language. A new key goes into both.
- `npm run test:e2e` (`texts`) fails if a key is missing in one language, has other `{placeholders}`, is used but not defined, or defined but not used. It finds keys by reading quoted strings, so write them out; a key that is put together (`'frame.styles.' + name`) needs its prefix as one string.

**Words.** One name per thing, plain, in both languages: 风格 look, 相框 frame, 水印 caption, 样式 style, 顶部标记 top badge, 贴纸 sticker, 拼贴 collage, 拍摄信息 photo info, 地点 location, 背景图片 background image, 质量 quality, 云相册 cloud gallery. A message says what happened and, if something went wrong, what to do.

**Messages (`public/ui/toast.js`, 2.0).** `setStatus(key, mode, vars, action)` shows one short text on the photo. Pass an i18n key, so that a locale flip can repaint it; a literal stays as it is and is only for `err.message` and the like.
- `mode`: `'busy'` stays until the next message or `TOAST.settle()` and is only shown when the work takes longer than 300 ms; `'err'` and `'long'` stay 6 s; none is 3 s. The toast owns its time: never clear a message with a timer of your own, it would close a newer one.
- `TOAST.settle()` takes away a busy message and nothing else. Every busy message needs an end on every path.
- An edit whose message should offer Undo goes into `UNDOABLE`. The button is tied to the step the edit made (`HISTORY.top()`), so it is missing when nothing changed and goes away when another step is newer.
- `action: { key, run }` adds a button of the caller's own beside it, e.g. "Include them". It goes away with the next step too.
- It is a `popover`, shown again for each message, so it lies above open dialogs. Outside a modal dialog everything is inert: the text can be read there, but a button could not be pressed.

### Big-photo path

`createImageBitmap(file, { resizeWidth, resizeHeight, resizeQuality })` is used by `loadBitmap(file)` to deliver a **downsampled** ImageBitmap for preview (long edge ≤ 1440px). This keeps the blur and `drawImage` cheap even when the source JPEG is 6000+ px on long edge. `renderFinal()` decodes the full size itself and closes it when the picture is drawn. The small one is cached per File, so importing a 50-photo batch decodes 50 small bitmaps in the background (eager prefetch in `mergeFiles`) without blocking on full-resolution decodes.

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

### S3 cloud gallery (`public/cloudS3.js`, `<dialog id="cloud-dialog">`, `<dialog id="s3-modal">`)

Optional cloud branch: upload the current rail to a user-owned S3-compatible bucket, share the bucket via a credential-bearing URL hash, and let recipients pull thumbnails + originals back into their rail. Pure-frontend — every PUT / GET / LIST is browser-signed via SigV4 (vendored `aws4fetch`). Three providers: **AWS S3**, **Cloudflare R2**, **Aliyun OSS** (S3-compat mode).

**Two dialogs.** The cloud button opens `#cloud-dialog`, a file picker: a press on a photo selects it, "Import selected" closes the dialog, imports and shows the first of them. Without usable settings the button opens `#s3-modal` (settings) instead; the gear opens it above the gallery, which lists again when the settings changed. There is no large view and no ZIP. **Download original** gives back one file as it was uploaded, for exactly one selected photo; it is the only way to get an original back. One line (`tell()` / `paintFoot()`) says what happens: below the photos, or in their place while there are none. Closing the dialog cancels an import that is still fetching. In the markup it stands before the dialogs that open over it, because Back closes the last open one.

**Module surface** (`window.CloudS3`):
- `ensureLoaded()` — lazy-injects `vendor/aws4fetch.js` (~12KB UMD) on first use. Never enters service-worker precache; users who skip the cloud feature pay zero bytes.
- `buildClient(cfg)` → `AwsClient` — wraps aws4fetch with `service:'s3'` and a provider-resolved signing region.
- `putObject / getObject / listObjects`. List parses `ListObjectsV2` XML via native `DOMParser` and handles `NextContinuationToken` pagination.
- `resolveEndpoint(provider, region, bucket, accountId)` — generates default bucket-scope URL per provider; users can override the endpoint field directly.
- `makeThumb(file)` — 480px long-edge JPEG q=0.7 thumbnail blob (same recipe as `compressBgImage`).
- `encodeShareCode / decodeShareCode` — base64url(JSON) for the `#s3=` URL hash. Same pattern as preset `#p=`.

**Data model** (`liveCfg` in the `wireS3` block of app.js, NOT in `LOOK_KEYS` and NOT in preset/share-code):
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

The gallery lists `<prefix>/`, shows the originals that have a thumbnail — thumbnail blob URLs populate as GETs resolve. "Import selected" GETs each original, wraps in `new File([blob], name, { type, lastModified: Date.now() })`, and feeds the array to `importFiles()`. mergeFiles' dedup key uses `name + size + lastModified`; from-cloud loads stamp `lastModified` with `Date.now()` so a re-load of the same name doesn't silently dedup. An upload lists the bucket first and takes a free name (`Exporter.freeName`) if a file of another size has the name already; a bucket shared by two phones would lose photos otherwise.

**Share URL semantics** (`#s3=<base64url(JSON)>`):
- Bundles the full config object including read/write credentials. The app says so when the link is copied (`s3.shareWarning`).
- Recipients: `applyHashS3IfPresent()` at boot decodes → writes to localStorage → strips the hash from the URL via `history.replaceState` → opens the cloud gallery.
- Coexists with `#p=` preset-share independently — they're separate boot calls. Cannot combine both in one URL.

**Provider quirks (handled in `resolveEndpoint` + `signingRegion`)**:
- **AWS S3**: virtual-hosted host (`<bucket>.s3.<region>.amazonaws.com`). Region passed as-is.
- **Cloudflare R2**: path-style (`<account>.r2.cloudflarestorage.com/<bucket>/`). Signing region forced to `auto`. Form shows an "Account ID" field instead of region.
- **Aliyun OSS (S3 mode)**: virtual-hosted (`<bucket>.oss-<region>.aliyuncs.com`). People paste the region as the console shows it, `oss-cn-hangzhou`; both the address and the signing region work with and without `oss-`.
- Users can hand-override the endpoint field for non-listed providers (MinIO etc.) — the form's endpoint is the canonical bucket-scope URL.

**CORS** is the most common failure, and a browser reports it like a dead network. The guide in the settings ("How to set it up") has the CORS rules to copy for each provider. `CloudS3.describeError()` turns an error into one plain sentence: 401 / 403 the keys, 404 the bucket, no answer at all the address or CORS.

**Upload-related caveats** (single-file PUT, no multipart):
- For files >50MB AWS S3 recommends multipart; we don't implement it. Single-file PUT works up to several hundred MB on modern browsers but stalls if the connection drops mid-stream.
- Thumbnail is generated client-side via `createImageBitmap` → OffscreenCanvas.convertToBlob; if the source can't be decoded (corrupt JPEG, unsupported format) the upload aborts before the original PUT so the bucket never ends up with an original-without-thumbnail.

### PWA / offline (`public/service-worker.js` + `public/manifest.json`)

The app is a PWA — it can be installed to the home screen and runs offline after the first visit. Two pieces:

- `manifest.json` declares the app metadata (name, icons, theme color, standalone display) so install prompts work in Chrome/Edge/Safari (iOS 16.4+). The file uses the `.json` extension (not `.webmanifest`) deliberately: Aliyun OSS's default MIME map doesn't include `.webmanifest` and falls back to `application/octet-stream`, which browsers reject. `.json` resolves to `application/json` everywhere, which the manifest spec accepts.
- `service-worker.js` keeps the app available offline: every script and stylesheet the page loads, `fonts.css`, `logos.json`, `logo.svg`, the manifest and the changelog (with `?v=`, or the dialog would show the one before). `vendor/libheif-bundle.js` (~1.2MB) and aws4fetch are cached on first use instead.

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
- **JPEG encoder caveat:** `canvas.toBlob('image/jpeg', q)` is the browser's own encoder, so files are a little larger than with mozjpeg. `q` is `0.92` / `0.95` / `0.98` for standard / high / original.
- **Image input formats: JPEG, PNG, HEIC/HEIF.** HEIC becomes a JPEG `File` at import (`public/heic.js`), so nothing else ever sees it.

## Boot flow (`public/app.js`)

1. Load vendored libs + shared modules (script tags in `index.html`).
2. `loadBundle()` → `CR.loadAssets()` → fetches `logos.json` + `fonts.css` in parallel. Stored on `state.logos` / `state.fontFaceCss`.
3. UI is interactive immediately. No file loaded yet → `state.draftCfg` accepts slider tweaks; first imported photo inherits.
4. On file import: `mergeFiles()` gives every new file its cfg from `cfgForNewPhoto()` (see "Per-photo cfg model"). `selectFile(idx)` runs `ExifIO.parseExif(file)` once per photo, caches `f.normalized`, syncs controls.
5. Slider/seg/EXIF input → write to `activeCfg()` → `requestRender()` (one render per animation frame) → `renderPreview()` to the on-screen `<canvas>`.

## Extending

**Add a new EXIF template:** see "Templates" section above.

**Add a new frame style:**
1. Create `public/frames/<slug>.js` — an IIFE that calls `PhotoRender.registerFrame('<slug>', { bg, textStyle, layout, shadowDefault, cfg })`. Copy any existing file under that directory as a starting point. The panel builds the frame's card from `cfg` (fields: top of `public/ui/knobs.js`); mark the two or three most used knobs `main: true`. A pattern in the margins needs `fit: { add, band }` as well, and has to hang on the photo when `layout.fit` is set; see "Paper that follows the photo".
2. Add a `<script src="frames/<slug>.js">` tag to `public/index.html`, immediately after the existing frame scripts and before `exifio.js`.
3. Add the same path to the list in `worker.js` and to `VERSIONED` in `service-worker.js`, then run `npm run set-version <next version>`, which also puts the `?v=` on the new script tag.
4. Add `<script src="public/frames/<slug>.js">` to `smoke.html` so the regression page can render fixtures using the new frame.
5. Add a `frame.styles.<slug>` entry to both locales in `public/i18n.js` (the tile and the card are built from the registry), the knobs' `frame.<key>` labels, and a `--fa` accent for `.knob-card[data-frame="<slug>"]` in `styles.css`.
6. Add a row to the frames table in this file.

**Add a new aspect ratio:**

`#aspect-seg` is a grid of four columns in which "Match photo" (`fit`) takes two, so that eight chips make two full rows on every screen; `layout` checks it. `fit` is no `"W:H"`: whoever splits a token must ask for it first.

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
1. Seed the default in `defaultCfg().showFields` in `public/app.js` — this object is the source of truth for the field set. Add `<key>: true|false`.
2. Respect it in any template that references it (use `on(show, key)` helper in `public/shared/render.js`).
3. Add `[key in showFields, key in exifOverride]` to `INFO_FIELDS` in `public/app.js`, which builds the row with its switch, field and ↺. If the detected value is not under the same name in `normalized`, map it in `paintDetected()`.
4. Add `caption.fields.<key>` to the dictionary in `public/i18n.js` for both locales.

**Add a text:** see "Internationalization" above.

## Pitfalls discovered during build

- **Fallbacks and per-job failures must be visible, and batch output must be compared with single output.** The batch pool once never started (1.12.0 note below), and once it did, its captions silently went missing for months because the SVG failure was swallowed by a try/catch. When touching export, render the same photos through both paths and diff the pixels; "the ZIP downloaded" proves nothing.
- **A feature nobody ran is not a feature.** HEIC import failed for every file from the commit that added it until 1.18.1: `window.libheif` is a factory (`libheif()`), the shim used it as the module. It was only ever read, and every later doc repeated that it works. A new format or vendored library needs one real file in `tests/files/` that goes through e2e (`iphone.heic` does now).
- **`repeat()` is not allowed in the `grid-template` form with area names.** `grid-template: "a b" auto / repeat(2, 1fr)` is invalid, the browser drops the whole declaration without a word, and the rule for the other orientation stays in force. Write the columns out.
- **Two copies of "is this a phone?" drift.** The old crop dialog had a private `isMobileViewport` narrower than the CSS query, so landscape phones got the phone CSS with the desktop crop logic. JS uses `PHONE_QUERY` (app.js), identical to the media query in styles.css.
- **Cutting out a feature's CSS can take a shared rule with it.** Removing the old crop dialog's block in 1.10.7 also removed the base rule of `.modal-x`, the close button of every dialog, which happened to stand inside; it was noticed weeks later. Before deleting a block, grep it for selectors used elsewhere and move those to the SHARED CONTROLS section near the top of styles.css. A rule that only adjusts something (`.share-head .modal-x { margin-right: 0; }`) is a sign that a base rule exists.
- **WeChat / social-platform images have zero EXIF** — those platforms strip all metadata on upload/download. The frontend detects all-empty normalized EXIF and shows a `#exif-warn` banner. If a user reports "EXIF lost," this is the top suspect.
- **`LensModel` may be absent while `LensInfo` is present.** Many cameras (notably some Sony/Fujifilm bodies + third-party lenses, and any social-platform-stripped image that retained the LensInfo array) write `LensInfo: [minFocal, maxFocal, minMaxAp, maxMaxAp]` but no `LensModel` string. `normalizeExif` falls back to `lensInfoToModel(LensInfo)` and synthesizes `"18-50mm F2.8"` / `"50mm F1.4"` / `"24-70mm F2.8-4"` so the lens chip still surfaces something. Lens **brand** can't be derived from numbers alone, so `lensMake` stays empty and no lens-brand logo is rendered in this fallback case.
- **`exif.flashFired` is the canonical flag**, not `exif.flash`. exifr emits `Flash` as a string (`"Flash fired"`), an object (`{ Fired: true, ... }`), or a numeric byte depending on source — `flashWasFired()` in `public/shared/render.js` collapses all three into the boolean `flashFired`. The string `flash` field is kept for display compatibility but templates should gate on `flashFired`.
- **`createImageBitmap` with `imageOrientation: 'from-image'`** — Safari supported this since 17. On older Safari users would see un-rotated photos.
- **Canvas `ctx.filter = 'blur(Npx)'`** only affects subsequent `drawImage` calls and must be reset to `'none'` (or `restore()` from a `save()`) before drawing non-blurred content.
- **Canvas size limits**: Safari on an iPhone 8192 × 8192 px of area (see "Safari"). Chrome takes larger ones, but its filter draws **nothing at all**, without an error, when `max(W, H) + 2 * ceil(3 * sigma) + 2` is over 16384, the largest texture of the graphics chip (other chips may hold less). A 48 MP photo in "original" on 9:16 paper got a black background that way. With a side over 16384 Chrome draws without the chip and the filter works again. So `filterDrewNothing()` in clientRender.js looks at the result instead of doing the sum.
- **A property the browser does not have fails without a sound.** `ctx.filter = …` was ignored on every iPhone for as long as the app exists, while this file described it as working and listed two Safari limits nobody had measured (4096 px per side, `toBlob` shrinking pictures; both wrong). Before using a canvas feature, run `'name' in ctx` in WebKit, and write down only what was seen there.
- **`createImageBitmap(svgBlob)` rejects SVGs without explicit `width` / `height` attrs** in Chrome — even when `viewBox` is present. Many hand-authored SVGs (Inkscape exports, simple-icons) ship with viewBox-only. `ensureSvgDimensions` in `public/app.js` adds them from the viewBox when a sticker is uploaded.
- **EXIF Orientation must be reset to 1 on every export.** `createImageBitmap(file, { imageOrientation: 'from-image' })` bakes the source's rotation into the rendered pixels, so the output canvas already shows the photo upright. If `reattachExif` then re-injects the source's original Orientation tag (e.g. 6 = "rotate 90° CW for display"), any viewer that honors EXIF will rotate the already-rotated pixels a second time — landscape photos come out sideways. `reattachExif` must set `exifObj['0th'][274] = 1` (Orientation = Top-left) before `piexif.dump`.
- **`overflow-x: hidden` + `overflow-y: visible` does not exist.** If one axis is `visible` and the other is not, browsers turn the visible one into `auto`, and an inner scrollbar appears. To undo a clipped axis in a media query, reset both (`overflow: visible`).
- **`offsetTop` is wrong while a grid track is in transition**: it reads the layout from before. Change the layout, wait `transitionMs + 20`, then measure and scroll; two animation frames are not enough.
- **The `background:` shorthand in a state rule resets all `background-*` longhands.** `select:focus { background: … }` made the chevron of the base rule repeat across the whole field. Use `background-color:` when only the colour changes.
- **Any author rule that sets `display:` beats the `hidden` attribute.** An "invisible" overlay with `.x { display: flex }` stayed on top of everything and swallowed the clicks; `document.elementFromPoint()` finds such a thing. Every rule that sets `display:` on something that can be `hidden` needs `.x[hidden] { display: none; }` beside it.
- **A `<dialog>` has a `max-width` and `max-height` from the browser** (`calc(100% - 6px - 2em)`). `width: 100vw` alone does not make it full-screen: also set `max-width: 100vw; max-height: 100vh; inset: 0; margin: 0`.
- **A flex container with a fixed height does not clip, it shrinks its children** (`flex-shrink: 1`), down to 2px in one case, while a neighbour moves into their place and takes the clicks. When adding a child to one, add up the heights, or give `flex-shrink: 0` to what must keep its size, and look at every screen size.
- **iOS Safari keeps `:hover` for a moment after a tap**, so a lifted or recoloured button looks stuck. Put hover styles behind `@media (hover: hover) and (pointer: fine)`, or undo them under `@media (hover: none)`. `:active` is fine.
- **768px is the wrong limit for "phone"**: upright iPads are 744–820px wide. The project uses orientation and width together (table in "Layout and panel"). Touch sizes (44px, 16px fields) depend on `@media (pointer: coarse)` alone, in ONE block that is the last of styles.css, so it wins over base rules at equal specificity.
- **`fetch()` does not distinguish CORS failures from network failures.** Both are a `TypeError` with a text that differs per browser. Any request to another origin needs a message that names CORS as a possible reason and shows how to set it up, or people conclude that the app is broken (`CloudS3.describeError()` and the guide in the cloud settings).
- **The signing region is not always what the console shows.** `signingRegion(provider, region)` in cloudS3.js maps it: `cn-hangzhou` for Aliyun's `oss-cn-hangzhou`, the literal `auto` for R2, the plain region for AWS. A wrong one gives 403 `SignatureDoesNotMatch`, which looks like wrong keys. A new provider needs its own case there.
- **`<dialog>` has `overflow: auto` by default.** With a border and an inner element of the same `max-height`, it overflows by the width of the border and gets a second scrollbar. Set `overflow: hidden` on the dialog and let the inner container scroll.
- **`R.computeLayout` returns flat keys** (`fgLeft`, `fgTop`, `fgW`, `fgH`), not `fg: { x, y, w, h }`. A dialog once read `layout.fg.w` inside a try/catch, and nothing but an empty dialog told about it. Look at the `return` of a function before you use its result.
- **Global form rules beat a plain class.** `input[type="number"]` is 0,1,1 and wins over `.my-class` (0,1,0): font and padding silently come from the global rule. The same with `input[type="range"]::-webkit-slider-thumb`, which kept custom thumbs from showing for several versions. Start the selector with the component (`.knob input[type="range"]`), and check with `getComputedStyle`.
- **`ch` is the width of "0"**, not of the widest text: `4ch` cut off a four-digit number. For number fields use pixels that fit the widest value (56px for 4 digits).
- **Procedural effects must be computed in a space without scale**, or drag frame (0.2), preview (0.5) and export show different pictures. It happened to torn, film-mf, slide-mount and halftone, and people saw the pattern jump when they let go of a slider. Rules for `decorate`, `clipPath` and `fx`:
  - (a) Seed from things without pixels: position as a fraction of the canvas, knob values, EXIF.
  - (b) Hash per candidate or vertex **index** (`h01(seed, channel, i)`). Never draw from one random sequence while rejecting candidates or looping a variable number of times: one borderline case that flips between two scales changes everything after it.
  - (c) Never clamp a value derived from base units per scale (halftone's `chunk`, see "Frame `fx` hook").
  - (d) Two-colour output must be scaled down with smoothing.
  - (e) `createPattern` tiles need `pattern.setTransform` (slide-mount; `drawGrain` below PREVIEW_SCALE).
  - Examples: `torn.js`, `film-mf.js`, `slide-mount.js`.
- **Vendored libraries may assume `window`.** The last line of piexif.js was `window.piexif = that`, so `importScripts` threw, no worker ever got ready, and every batch quietly ran on the main thread until 1.12.0. The vendored copy is patched to `(typeof window !== 'undefined' ? window : self)`; keep that when updating it, and look at that line of any library a worker loads.
- **smoke.html can be broken without anybody noticing**: for many versions it named retired frames and stood at "running…". Test code must use `resolveFrame()`, never `FRAMES[name]`. Retiring or renaming a frame is a pipeline change, so run smoke with it. "running…" together with a `TypeError` in the console means that the page is broken, not the pipeline.
- **`frosted-dark` and `white` are second registrations, not aliases** (frosted-noir.js and gallery-white.js call `registerFrame` twice with the same definition). Don't delete them: old share codes use these names. Compare definitions rather than names when a rule should cover both. A `[frame-cfg] duplicate key` warning in the console is a real clash between two frames.
- **A visually hidden checkbox can make the whole page scroll.** `position: absolute` without a positioned ancestor hangs on the document, at the place where it would stand in the unclipped content, so a long scrolling panel stretched the page and phones could push the app off the screen. A scroll container whose content holds hidden inputs needs `position: relative`.
- **Headless Chrome takes a second to encode one test photo.** `canvas.toBlob` made the layout suite five times slower than what it tested. Encode a picture once per page and reuse the bytes under other names.

## Known limitations / future work

- HEIC inputs round-trip the curated EXIF tag set (Make / Model / focal / aperture / shutter / ISO / lens / date / artist / location) — see `ExifIO.injectExifFromHeic`. Tags outside that table (manufacturer-specific MakerNote subfields, color profile, etc.) are dropped by the transcode.
- RAW inputs are not supported.
- `brand-logo` template renders the brand as text when no SVG slug matches — bundle more SVGs to expand coverage.
- Job batching is in-memory only; for very large batches (50+ photos at original quality) the browser may run out of memory.
- `npm test` drives the interface in Chrome only; of Safari it tests drawing and export, on a Mac. Not covered: Firefox, real phones (memory with many large photos, speed, fingers, the share menu), and the cloud gallery only with a store in memory: signing, CORS and the real providers are not tested. Its two fingers are made by Chrome, not by a hand.
