<div align="center">

<img src="public/logo.svg" width="88" alt="photo-tools logo" />

# photo-tools

**给照片套上像真胶片相纸一样的成片美学。**

挑一种风格 · 在照片旁边随意改 · 用一条链接发出去。100% 在浏览器里跑。

<p>
<a href="https://anois.github.io/photo-tools/"><img src="https://img.shields.io/badge/打开应用-anois.github.io%2Fphoto--tools-e5493a?style=for-the-badge" alt="打开应用" /></a>
</p>

<sub>
<a href="https://photo-tools.oss-cn-hangzhou.aliyuncs.com/">国内镜像</a> ·
<a href="public/CHANGELOG.md">更新日志</a> ·
<a href="LICENSE">MIT</a> ·
<a href="README.md">English</a>
</sub>

</div>

---

photo-tools 是一台完全跑在浏览器里的照片成片引擎。拖入一张照片（JPEG / PNG / HEIC），从 8 套成片美学里挑一套 —— 银盐暗房印品、装裱柯达彩色幻灯片、带齿孔的 35mm 负片、撕纸边、毛玻璃卡纸、画廊衬纸、即拍即得、双色半调网屏 —— 然后要么直接出片，要么在照片旁边的面板里自己改每一个参数。一种风格就是一份 JSON 快照，可以保存，也可以用 `#p=...` 链接发出去。需要的话，照片还可以存进你自己的 S3 / R2 / OSS 存储桶，再从那里取回来。除非你主动选择上云，照片不会离开你的设备。

## 8 种成片美学 · 同一台引擎

下面 5 张不是"皮肤"。每一张都是调到位的起点 —— 引擎层面每一个渲染参数（相框 · 水印样式 · 边距 · 圆角 · 水印位置 · 顶部标记 · 颗粒 · 阴影 …）都能在面板里调，也能存进你自己的风格。

<table>
  <tr>
    <td width="20%" align="center"><img src="data/samples/01-film-mf_preview.jpg" alt="film-mf · slate 样式" /></td>
    <td width="20%" align="center"><img src="data/samples/02-slide-mount_preview.jpg" alt="slide-mount · date-lens 样式" /></td>
    <td width="20%" align="center"><img src="data/samples/03-film-35_preview.jpg" alt="film-35 · wordmark 样式" /></td>
    <td width="20%" align="center"><img src="data/samples/04-torn_preview.jpg" alt="torn · 顶部标记为品牌和型号" /></td>
    <td width="20%" align="center"><img src="data/samples/05-frosted-noir_preview.jpg" alt="frosted-noir · brand-logo 样式" /></td>
  </tr>
  <tr>
    <td align="center"><sub><b>📽 银盐印品</b><br/><code>film-mf</code> · slate</sub></td>
    <td align="center"><sub><b>🎞 幻灯片</b><br/><code>slide-mount</code> · date-lens</sub></td>
    <td align="center"><sub><b>🎞 35mm 胶片</b><br/><code>film-35</code> · wordmark</sub></td>
    <td align="center"><sub><b>📜 撕纸</b><br/><code>torn</code> · brand-model</sub></td>
    <td align="center"><sub><b>✨ 暗调毛玻璃</b><br/><code>frosted-noir</code> · brand-logo</sub></td>
  </tr>
</table>

<sub>上面是 720px 缩略图，全分辨率成品放在 <a href="data/samples/"><code>data/samples/</code></a>。</sub>

## 30 秒一张片

1. **把照片拖到窗口的任何位置。** 拍摄信息自动识别；HEIC 直接在浏览器里转换（用到时才加载 libheif），iPhone 照片不用先转格式。没有另选比例时，新照片的相框就是照片的形状：照片加四条边距，横拍竖拍都一样
2. **挑一种风格。** 风格页会自己打开，用你的照片预览每一种。自带六种调好的风格，你保存的排在下面，朋友发来的 `#p=` 链接也在这里粘贴。选中的风格用到整组照片，单独改过的会跳过。自带的风格用自己的比例；在「修图」里点**跟随照片**，相框就变回照片的形状。每一步都能用 ⌘Z 撤销，包括移除照片
3. **导出。** 质量、格式和拍摄信息都在一页里。单张 → JPEG / PNG；多张 → ZIP，在 Web Worker 里渲染。拍摄信息会保留在文件里（品牌 / 型号 / 焦距 / 光圈 / 快门 / ISO / 镜头 / 日期 / 地点），也可以去掉地点或全部去掉

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/01-desktop-main.png" alt="主界面，横拍的照片用了银盐相框" /></td>
    <td width="50%"><img src="docs/screenshots/02-desktop-looks.png" alt="风格页，用照片预览每种风格" /></td>
  </tr>
  <tr>
    <td align="center"><sub>照片列表、照片、面板并排，这里的比例是「跟随照片」</sub></td>
    <td align="center"><sub>风格页：每种风格都用你自己的照片预览</sub></td>
  </tr>
</table>

## 面板 · 风格是种子，不是皮肤

这是**一台引擎加一个风格库**，不是“固定相框 + 几个滑块”。风格和你的照片差一点意思时，引擎能做的都在照片旁边（竖屏手机和平板上在下面），不会挡住照片，分成四个标签：

- **修图** —— 用你的照片预览的相框、裁剪、固定比例或跟随照片、整体或单边的边距、圆角、阴影，以及相框自己的参数：撕边深度和暗边、做旧程度、齿孔、油墨和网点、背景图片
- **水印** —— 十种样式，用照片自己的拍摄信息预览；可以放在照片的任何一边或照片上；还有顶部标记，每一项信息都能单独开关和改正
- **贴纸** —— 你自己的 SVG 或 PNG，直接在照片或相框上拖动、缩放、旋转，可调不透明度、翻转和混合模式
- **拼贴** —— 两到四张照片放进一个相框

改出来的效果可以存成新风格、用链接分享，或者复制给其他照片。

也可以直接从照片上开始。点水印、顶部标记、贴纸或拼贴里的照片，面板就打开它的设置。拖照片的边可以改那一边的边距：用鼠标时直接拖边，触屏上先点一下照片，再拖边上的白色短线。比例选**跟随照片**时，边距设多少就是多少；比例固定时，边距是最少留多少。

按住滑块时面板会淡出，只剩照片和数值。触屏上手指横着动才会调滑块，竖着动只滚动面板。按住 ◐ 看刚打开这张照片时的样子；按 ◫ 把最近调的滑块并排显示成四档，点中意的那一档直接采用。

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/03-desktop-caption.png" alt="水印标签，照片用了拍立得相框" /></td>
    <td width="50%"><img src="docs/screenshots/04-desktop-lightsdown.png" alt="拖动滑块时面板淡出" /></td>
  </tr>
  <tr>
    <td align="center"><sub>水印样式，用照片自己的拍摄信息预览</sub></td>
    <td align="center"><sub>按住滑块，只剩照片和数值</sub></td>
  </tr>
</table>

## 直接在照片上裁剪和拉直

裁剪不会打开单独的窗口：点「裁剪」、双击照片或按 `C` 就开始。裁剪框停在中间，照片在后面移动：拖动照片、双指或滚轮缩放，拉四个角改变形状。比例可以锁定为五种常用比例之一、跟随相框（相框有固定比例时），或者自己填。会被裁掉的部分仍然看得到，只是暗下来。滑块向两边各能拉直将近 45°，两个按钮各转 90°，期间裁剪的形状不变；转回 0° 就是原来那一块。每次操作都能单独撤销，原文件不会被改动。

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/07-crop.png" alt="裁剪成 3:4，外面暗下来" /></td>
    <td width="50%"><img src="docs/screenshots/08-crop-angle.png" alt="拉直 10.5 度" /></td>
  </tr>
  <tr>
    <td align="center"><sub>裁剪：照片在裁剪框后面移动</sub></td>
    <td align="center"><sub>拉直：裁剪的形状不变</sub></td>
  </tr>
</table>

## 分享是一条链接，不是一份文件

一种风格就是写进链接里的 JSON 快照。复制 `#p=<code>` 链接发给对方，打开时自动套用。要分享**照片**，可以连接你自己的存储桶（AWS S3 / Cloudflare R2 / 阿里云 OSS）：上传照片、复制 `#s3=<code>` 链接，对方打开后就能在你的云相册里选照片导入，或者下载原图。这条链接里有存储桶的密钥，复制时应用会提醒。请求在浏览器里签名（aws4fetch，约 12 KB，第一次打开云相册时才加载），中间没有服务器。

<table>
  <tr>
    <td width="50%" align="center"><img src="docs/screenshots/05-mobile-main.png" alt="竖屏手机上的界面，照片的边上有白色短线" width="300" /></td>
    <td width="50%" align="center"><img src="docs/screenshots/06-mobile-looks.png" alt="竖屏手机上的风格页" width="300" /></td>
  </tr>
  <tr>
    <td align="center"><sub>手机上面板在照片下面；点一下照片就能拖边距</sub></td>
    <td align="center"><sub>手机上的风格页</sub></td>
  </tr>
</table>

## 工具箱里都有什么

| 维度 | 内容 |
|---|---|
| **相框** | 5 个家族 · 8 个手调相框 —— 编辑（`frosted-noir`）/ 画廊（`gallery-white`）/ 即影（`instax` · `torn`）/ 胶片（`film-35` · `film-mf` · `slide-mount`）/ 印刷（`halftone`，双色网点，七个参数）· 也可以不要相框 |
| **水印** | 4 个家族 · 10 种样式 —— 参数（`minimal-text` · `tech-stack` · `spec-grid` · `spec-rail`）/ 品牌（`brand-logo` · `brand-right`）/ 编辑（`wordmark` · `headline`）/ 标记（`date-lens` · `slate`）· 可放在照片下方、上方、左侧、右侧或照片上 |
| **引擎** | 每个渲染参数都能在界面上调，也能存进风格 · 自带六种风格 · `#p=<code>` 分享链接 |
| **输入** | JPEG / PNG / HEIC（用到时才加载 libheif）· 自动识别拍摄信息 · 缺镜头名时用 `LensInfo` 推出来 · 每张照片都能单独改正 |
| **输出** | 单张、选中的几张或全部 · JPEG / PNG · 三档质量 · 手机上直接分享或存到相册 · 拍摄信息可保留、去掉地点或全部去掉 |
| **构图** | 相框跟随照片，或用五种固定比例、自己填的比例 · 四边边距单独调，用滑块或直接在照片上拖 · 按固定或自己填的比例裁剪 · 拉直和旋转 · 2 / 3 / 4 张拼贴 · 地点从照片识别，或从地图 App 粘贴 · 渲染时才应用，原文件不动 |
| **云相册** | 你自己的存储桶（AWS S3 / Cloudflare R2 / 阿里云 OSS），在浏览器里签名 · `#s3=<code>` 分享链接 · 上传、导入、下载原图 |
| **平台** | 可安装的 PWA · 离线可用 · 中文 / 英文 · 每次修改都能撤销和重做 · 内置 Fujifilm · Sony · Leica · Nikon · Canon · Apple · Xiaomi · OPPO · Vivo · DJI · … 品牌 logo |
| **界面** | 照片始终不被挡住：桌面和横屏时面板在旁边，竖屏手机和平板在下面 · 点照片里的一部分就打开它的设置 · 键盘快捷键 · 横滑切换照片，双击放大，滑动面板不会误改滑块 · 返回键先关页面，丢照片之前会提醒 |

## 自己跑起来

```bash
git clone https://github.com/anois/photo-tools.git
cd photo-tools
npm install
npm run build       # 生成 logos.json + fonts.css
npm run dev         # → http://localhost:3000
```

不转译、不打包、无后台进程 —— `serve` 只是托管静态文件。

- **深入架构**（渲染管线、cfg / LOOK / 分享链接数据模型、frame & template 体系、PWA 缓存层、云端模块，加上"fork 改一改"时怎么加新相框 / 水印样式 / 比例 / 品牌 logo / 翻译字符串的步骤）→ [`docs/architecture.md`](docs/architecture.md)
- **部署**（GitHub Pages 工作流、其他静态托管、阿里云 OSS 国内镜像完整配置、自定义域名）→ [`docs/deploy.md`](docs/deploy.md)

## 🤖 由 Claude Code 维护

**本仓库的每一条 commit 都由 [Claude Code](https://claude.com/claude-code) session 产出。** 代码、相框定义、渲染数学、UI 接线、CSS、i18n 文案、这份 README、CHANGELOG、deploy workflow —— 可见历史里没有一行人类写下的代码，也不打算有。这是项目实际的运作模式，不是 marketing 语。

- **理论上不接受人类发起的 PR。** 请不要开 —— 它不会被合并。本仓库唯一的提交者身份就是 Claude Code 维护流水线
- **输入通道 = [GitHub Issue](https://github.com/anois/photo-tools/issues/new)。** 中文也行，几句话描述你想要什么。合理的 Issue 会被定时捞起来，交给一次 Claude Code session 实现 + 自测 + 写 CHANGELOG + 开 PR + （维护者本地验收之后）合并 + 自动部署
- **可审计**：每一条上线的改动都记到 [`public/CHANGELOG.md`](public/CHANGELOG.md)，应用里从 ⋯ 菜单的「更新日志」打开，有你还没看过的版本时会有一个小圆点；commit 历史是审计追溯线，PR 描述是 why-it-shipped 的记录

## License

代码部分采用 [MIT](LICENSE)。

仓库内同时打包了第三方资产，各自的 license 见原始声明：

- **Inter** 字体子集采用 [SIL Open Font License 1.1](https://fonts.google.com/specimen/Inter)
- **品牌 logo SVG**（`public/logos/*.svg`）来自 Wikimedia Commons 和 [simple-icons](https://simpleicons.org/)（CC0）。logo 本身归各自品牌商标持有人所有，这里仅用于个人照片元信息合成
- **Vendored 库** 各自的 upstream license：exifr (MIT) / piexifjs (MIT) / JSZip (MIT/GPL) / libheif-js (LGPL) / aws4fetch (MIT)

本项目是个人照片工具。bundled 第三方资产仅用于个人照片合成，不做再分发、不构成商业产品。bug 修复和出片质量优先于理论上的法律 hedging。

---

<div align="center">
<sub><a href="https://github.com/anois/photo-tools">github.com/anois/photo-tools</a> · 每一行都由 <a href="https://claude.com/claude-code">Claude Code</a> 产出</sub>
</div>
