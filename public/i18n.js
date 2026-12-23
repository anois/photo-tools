/* photo-tools — every text a person can see, in zh-CN and en.
 *
 * Markup names its text with data-i18n, data-i18n-aria-label or data-i18n-title,
 * code asks for it with I18N.t(key, vars). setLocale() fills the markup in again
 * and tells everyone registered with onChange().
 *
 * The first visit follows the browser's language; a choice is kept in localStorage.
 * npm run test:e2e checks that every key in use exists in both languages.
 */
(function () {
  'use strict';

  const STORAGE_KEY = 'phototools.locale';

  const DICT = {
    'zh-CN': {
      history: {
        undo: '撤销',
        redo: '重做',
        undoTitle: '撤销（⌘Z）',
        redoTitle: '重做（⇧⌘Z）',
        steps: {
          import: '导入一张照片',
          importMany: '导入 {n} 张照片',
          remove: '移除「{name}」',
          removeMany: '移除 {n} 张照片',
          look: '风格',
          frame: '相框',
          noFrame: '无边框',
          paperMargin: '纸边',
          exif: '拍摄信息',
          seal: '贴纸',
          background: '背景',
          collage: '拼贴',
          crop: '裁剪',
          rotation: '旋转',
          turn: '裁剪和旋转',
          aspect: '比例',
          margins: '边距',
          radius: '圆角',
          shadow: '阴影',
          caption: '水印',
          knob: '相框参数',
          several: '多项设置',
          many: '{what}（{n} 张）'
        }
      },
      topbar: { import: '导入', importTitle: '导入照片' },
      lang: { label: '语言' },
      look: {
        title: '风格',
        only: '只改这张',
        includeOwn: '也改这几张',
        userHead: '我的风格',
        userEmpty: '还没有。调好以后按「保存当前风格」。',
        save: '保存当前风格',
        namePrompt: '给这个风格起个名字',
        defaultName: '风格 {ts}',
        share: '复制分享链接',
        shareTitle: '把当前风格变成一条链接，可以发给别人',
        paste: '粘贴分享链接',
        pasteTitle: '从剪贴板贴入分享链接或分享码',
        pastePrompt: '把分享链接 / 分享码粘进来',
        pastedLabel: '分享来的风格',
        toOthers: '用到其他全部照片',
        toOthersTitle: '把这张照片的风格复制到其他全部照片，单独改过的先跳过；拍摄信息和裁剪不变',
        delete: '删除'
      },
      panel: {
        title: '编辑面板',
        edit: '修图',
        caption: '水印',
        stickers: '贴纸',
        collage: '拼贴',
        size: '展开或收起面板',
        close: '关闭',
        peek: '原图',
        peekTitle: '按住看原图',
        before: '修改前',
        beforeTitle: '按住看修改前',
        beforeHelp: '按住看修改前，双击把现在的样子记为修改前',
        tryValues: '试几档',
        tryHelp: '把刚调过的滑块分成 4 档，并排比较',
        tryHint: '点一条就采用它；不想改就再按「试几档」',
        leaving: '再按一次返回会离开，照片不会保留'
      },
      more: {
        title: '更多',
        shortcuts: '快捷键',
        keys: {
          import: '导入照片',
          photos: '下一张、上一张（方向键也可以）',
          tabs: '四个标签页',
          dragKey: '拖动',
          margin: '拖照片的边，改边距',
          clickKey: '点击',
          press: '点照片里的水印、贴纸或拼贴格，打开它的设置',
          crop: '裁剪（双击照片也可以），回车完成',
          wheelKey: '滚轮',
          wheel: '放大照片，再拖动查看，双击还原',
          peek: '按住看原图',
          undo: '撤销、重做',
          export: '打开导出，再按一次导出这张',
          exportAll: '导出全部照片',
          arrowsKey: '方向键',
          sticker: '移动贴纸，加 Shift 一次移动更多（先在贴纸页按 Tab 选中它）',
          pick: '按住再点照片：加选一张、选到这张为止',
          pickAll: '选中全部照片（焦点在照片列表时）',
          remove: '移除照片（焦点在照片列表时）；选中贴纸时移除贴纸',
          esc: '关闭当前打开的内容'
        }
      },
      topTemplate: {
        title: '顶部标记',
        none: '不显示',
        brandModel: '品牌和型号',
        brandOnly: '品牌',
        wordmark: '大字品牌名'
      },
      frame: {
        title: '相框',
        crop: '裁剪',
        aspect: '比例',
        aspectFit: '跟随照片',
        ratioToAll: '用到全部 {n} 张',
        aspectCustom: '自定义',
        aspectCustomWidth: '宽',
        aspectCustomHeight: '高',
        aspectCustomPresets: '常用比例',
        aspectCustomError: '宽高比要在 1:10 到 10:1 之间',
        margins: '边距',
        padding: '四边',
        eachSide: '分别调整四边',
        sidesTogether: '左右一起调',
        marginTight: '边距太小，会挤到这个相框的图案。建议至少：{sides}',
        marginAtLeast: '比例固定时，边距是最少留多少；选「跟随照片」，拖多少就是多少',
        marginCaption: '有水印的一边会留出水印的位置；想更窄，单独调这一边',
        marginPull: '也可以直接拖照片的边',
        marginPullTouch: '也可以在照片上改：点一下照片，拖边上的白色短线',
        marginMixed: '各边不同',
        paddingTop: '上',
        paddingRight: '右',
        paddingBottom: '下',
        paddingLeft: '左',
        more: '更多',
        captionH: '水印区高度',
        captionAuto: '自动',
        customBg: '背景图片',
        customBgHint: 'JPEG / PNG / HEIC，模糊后垫在照片下面',
        customBgClear: '移除',
        tornJitter: '撕边深度',
        tornStep: '撕边疏密',
        tornEdgeOpacity: '边缘深浅',
        filmMfAge: '复古程度',
        blur: '模糊',
        brightness: '亮度',
        saturation: '饱和度',
        bgDarken: '压暗',
        bgGrain: '颗粒',
        galMatWidth: '衬纸宽度',
        galLineSpacing: '两条线的间距',
        galLineWeight: '线条粗细',
        galLineColor: '线条颜色',
        galColor: { ink: '墨色', charcoal: '炭灰', warm: '棕色' },
        f35Sprocket: '片孔疏密',
        f35Grain: '边框颗粒',
        f35EdgePrint: '边缘文字',
        f35FrameNo: '张数编号',
        f35FrameNoOpt: { 'xx': 'XX', '1-36': '数字 24A', 'a-z': '字母 A–Z' },
        instaxSlab: '底部留白',
        instaxTint: '相纸颜色',
        instaxTintOpt: { pure: '纯白', cream: '奶油', aged: '旧纸' },
        instaxStamp: '日期',
        instaxRainbow: '彩虹条',
        slideMountColor: '卡纸颜色',
        slideMountColorOpt: { cream: '奶油', leather: '棕色', black: '黑色' },
        slideOuterRing: '外框颜色',
        slideOuterRingOpt: { wine: '酒红', brass: '黄铜', charcoal: '炭黑' },
        slidePebble: '纹理疏密',
        slideBevel: '照片凹进深度',
        htInk: '油墨颜色',
        htPaper: '纸张颜色',
        htCell: '网点间距',
        htPx: '颗粒大小',
        htAngle: '网点角度',
        htTone: '明暗',
        htShape: '网点形状',
        htShapeOpt: { cross: '十字线', round: '圆点', line: '线条', diamond: '菱形' },
        htCustomColor: '自定义颜色',
        noFrame: '无边框',
        noFrameNote: '无边框时只导出照片，比例、边距、圆角、阴影和水印不起作用',
        paperMargin: '带纸边',
        defaultReadout: '—',
        resetDefault: '恢复默认',
        radius: '圆角',
        captionOverlayLift: '离底边',
        shadow: '阴影',
        shadowBlur: '模糊',
        shadowOffset: '下移',
        shadowOpacity: '浓度',
        resetPhoto: '重置这张',
        resetPhotoTitle: '这张照片回到当前相框的默认样子（贴纸和背景图片不变）',
        styles: {
          'frosted-noir': '暗调毛玻璃',
          'gallery-white': '白衬画廊',
          instax: 'Instax',
          torn: '撕纸',
          'film-35': '35mm 胶片',
          'film-mf': '银盐印品',
          'slide-mount': '幻灯片',
          halftone: '半调网屏'
        }
      },
      preset: {
        factory: {
          frostedNoirStack: '暗调毛玻璃',
          tornPaperStack:   '撕纸',
          film35Stack:      '35mm 胶片',
          filmMfPrint:      '银盐印品',
          slideMountPrint:  '幻灯片',
          risoHalftone:     '半调网屏'
        }
      },
      caption: {
        style: '样式',
        content: '内容',
        position: '位置',
        side: { bottom: '下方', photo: '照片上', top: '上方', left: '左侧', right: '右侧' },
        where: { bottom: '下方', photo: '照片上', top: '上方', left: '左侧', right: '右侧' },
        noRoom: {
          bottom: '下方放不下，现在在{where}。加大下边距即可',
          top: '上方放不下，现在在{where}。加大上边距即可',
          left: '左侧放不下，现在在{where}。加大左边距即可',
          right: '右侧放不下，现在在{where}。加大右边距即可'
        },
        badgeOff: '顶部标记已关闭，和水印在同一个位置',
        captionDown: '水印已移到下方，和顶部标记在同一个位置',
        styleEmpty: '没有可显示的内容，请在下面打开开关或填写',
        tight: '这一侧比较窄，文字会靠近边缘。加大这一侧的边距会好些',
        patternOnTop: '这个相框的上边有图案，水印不能放在上方',
        noneHere: '这个相框不显示水印',
        noneWithoutFrame: '无边框时只导出照片，没有水印',
        templates: {
          'minimal-text': '单行参数',
          'tech-stack': '分行参数',
          'spec-grid': '参数方框 · 横排',
          'spec-rail': '参数方框 · 竖排',
          'brand-logo': '品牌在左',
          'brand-right': '品牌在右',
          wordmark: '大字品牌名',
          headline: '地点和日期',
          'date-lens': '日期和镜头',
          slate: '参数表格',
          passport: '邮戳'
        },
        fields: {
          brand: '品牌',
          model: '型号',
          focal: '焦距',
          aperture: '光圈',
          shutter: '快门',
          iso: 'ISO',
          lens: '镜头',
          date: '日期',
          author: '作者',
          flash: '闪光灯',
          gps: '地点'
        },
        compat: {
          narrow: '这个相框下方的位置不高，多行的样式会显得挤。可以换成「单行参数」或「日期和镜头」，或把水印区调高。'
        }
      },
      exif: {
        warn: '这个文件里没有拍摄信息，微信等平台会把它去掉。可以在下面自己填，或改用原图。',
        detected: '照片里是 {value}',
        notFound: '照片里没有',
        useDetected: '改回照片里的',
        badPlace: '请输入纬度和经度，例如 39.9042, 116.4074',
        flashAuto: '自动：{value}',
        flashFired: '已闪光',
        flashOff: '未闪光',
        resetAuto: '全部改回照片里的',
        toOthers: '复制到其他照片',
        toOthersTitle: '把你填写的拍摄信息复制到其他全部照片，没填的项不变',
        copyRaw: '复制原始拍摄信息',
        copyRawTitle: '把文件里关于这张照片的全部信息复制到剪贴板'
      },
      stickers: {
        add: '添加图片',
        hint: 'SVG 或 PNG，透明背景最合适',
        replace: '更换',
        remove: '移除',
        everywhere: '会出现在所有照片上',
        opacity: '不透明度',
        place: '位置',
        resetPlace: '恢复默认位置',
        size: '大小',
        angle: '角度',
        flip: '左右翻转',
        blend: '混合方式',
        blends: { normal: '正常', multiply: '正片叠底', screen: '滤色', overlay: '叠加', darken: '变暗', lighten: '变亮' },
        box: '贴纸：方向键移动，Delete 移除'
      },
      collage: {
        layout: '布局',
        off: '单张',
        h2: '左右',
        v2: '上下',
        h3: '三张横排',
        v3: '三张竖排',
        '2x2': '四格',
        photo: '第 {n} 张',
        choose: '选择照片',
        needsPhoto: '先导入第 1 张照片',
        clear: '移除'
      },
      export: {
        anyway: '仍然导出',
        quality: '质量',
        format: '格式',
        qualities: {
          standard: '标准',
          high: '高清',
          original: '原始'
        },
        qualityHelp: {
          standard: '发给朋友、发社交平台。文件最小，导出最快。',
          high: '打印或在大屏幕上看。文件约大 3–6 倍。',
          original: '和原片一样大，最慢。iPhone 上可能会小一些。'
        },
        one: '导出这张',
        selected: '导出选中 ({n})',
        all: '导出全部 ({n})',
        openTitle: '导出（⌘E）',
        exportCurrent: '导出',
        modalTitle: '正在导出',
        modalDoneTitle: '导出完成',
        modalDoneWithErrors: '导出完成，有照片失败',
        stageRender: '正在处理照片',
        stagePack: '正在打包',
        stageDone: '完成',
        currentPack: '正在生成 ZIP',
        currentDone: '已下载 ZIP',
        currentEmpty: '—',
        metadata: {
          head: '拍摄信息',
          keep: '全部保留',
          noGps: '去掉地点',
          none: '全部去掉',
          notice: '导出的文件里写有拍摄地点，可以在导出页里去掉。',
          help: {
            keep: 'JPEG 会带上相机、镜头、时间和拍摄地点。',
            noGps: 'JPEG 会带上相机、镜头和时间，不带拍摄地点。',
            none: '文件里不写任何拍摄信息。画面上的文字不受影响。',
            png: 'PNG 文件里不带拍摄信息。画面上的文字不受影响。'
          }
        }
      },
      share: {
        title: '照片好了',
        titleMany: '{n} 张照片好了',
        go: '分享 / 存到相册',
        goMany: '分享 / 存 {n} 张到相册',
        goPart: '分享 / 存第 {from}–{to} 张（共 {n} 张）',
        download: '下载文件',
        downloadZip: '下载 ZIP',
        location: '文件里写有拍摄地点。',
        stripLocation: '去掉地点',
        note: '这个浏览器没能分享。照片还在，可以改用下载。',
        failed: '{n} 张没有导出：'
      },
      canvas: {
        pane: '照片',
        dropHint: '拖入照片以导入',
        emptyTitle: '添加照片',
        emptySub: '点这里选择照片',
        emptySubDrop: '点这里选择，或把照片拖进来',
        rendering: '处理中'
      },
      stage: {
        margin: { l: '左边距', r: '右边距', t: '上边距', b: '下边距', lr: '左右边距' }
      },
      rail: {
        more: '更多操作',
        ariaList: '已导入照片',
        ariaPane: '照片列表',
        photos: '{n} 张照片',
        thisPhoto: '「这张」是 {name}',
        selected: '已选 {n}',
        endSelection: '取消选择',
        select: '选择多张',
        lookToSelected: '把这张的风格复制到选中的 {n} 张',
        infoToSelected: '把这张填写的拍摄信息复制到选中的 {n} 张',
        applyFrameFromHere: '把这张的风格复制到其他全部照片',
        applyExifFromHere: '把这张填写的拍摄信息复制到其他全部照片',
        removeOne: '移除',
        removeMany: '移除这 {n} 张'
      },
      status: {
        proofRepinned: '「修改前」已换成现在的样子',
        notAPhoto: '只能添加 JPEG、PNG 和 HEIC 照片',
        loadingAssets: '正在加载…',
        bundleFail: '没有加载完，请刷新页面再试',
        previewFail: '照片没有画出来：{msg}',
        exifFail: '拍摄信息读取失败',
        reading: '正在读取照片…',
        decodeFailMany: '{n} 张照片打不开，已跳过',
        decodeHeicFail: 'HEIC 照片打不开，文件可能已损坏',
        decodeUnsupported: '不支持 {mime} 格式',
        decodeBroken: '打不开，文件可能已损坏',
        heicDecoding: '正在转换 {n} 张 HEIC 照片…',
        noPhoto: '还没有照片',
        exifLoading: '拍摄信息还在读取，请稍后再试',
        copiedRaw: '原始拍摄信息已复制，共 {n} 项',
        copyFail: '复制失败，浏览器不允许使用剪贴板',
        onlyOne: '只有一张照片',
        alreadyThere: '已经导入过了',
        collageMissing: '拼贴还缺照片 {list}',
        collagesMissing: '{n} 张照片的拼贴还有空位',
        appliedFrame: '风格已复制到 {n} 张照片',
        appliedFrameSome: '复制到 {n} 张，跳过 {skipped} 张单独改过的',
        appliedFrameNone: '没有复制：其他 {skipped} 张都单独改过',
        appliedExif: '填写的拍摄信息已复制到 {n} 张照片',
        signatureLoaded: '贴纸已添加',
        sealRemoved: '贴纸已移除',
        signatureFail: '图片读取失败：{msg}',
        signatureTooBig: '图片太大（{mb} MB），上限 2 MB',
        customBgLoaded: '背景图片已添加',
        customBgRemoved: '背景图片已移除',
        customBgFail: '背景图片读取失败：{msg}',
        customBgTooBig: '背景图片太大（{mb} MB），上限 32 MB',
        customBgCompressing: '正在处理背景图片…',
        collagePartnerSet: '拼贴第 {n} 张已换成「{name}」',
        collagePartnerRemoved: '已从拼贴移除「{name}」',
        collagePartnerFail: '没有加进拼贴：{msg}',
        presetSaved: '已保存风格「{name}」',
        presetSaveFail: '没有保存：浏览器存储已满或被禁用。可以先删掉不用的风格，或移除贴纸再存。',
        photoReset: '这张照片已恢复默认',
        ratioOnlyHere: '只改了这张的比例',
        ratioAll: '比例已用到全部 {n} 张',
        photoRemoved: '已移除「{name}」',
        photosRemoved: '已移除 {n} 张照片',
        undone: '已撤销：{what}',
        redone: '已重做：{what}',
        presetApplied: '已套用风格「{name}」',
        presetAppliedAll: '风格「{name}」已用到全部 {n} 张照片',
        presetAppliedSome: '用到 {n} 张，跳过 {skipped} 张单独改过的',
        presetDeleted: '已删除风格「{name}」',
        presetBack: '风格「{name}」已恢复',
        presetShareCopied: '分享链接已复制',
        presetHashApplied: '已套用分享来的风格',
        presetHashBad: '分享链接无效',
        presetEmptyName: '名字不能为空',
        exporting: '正在导出…',
        exported: '已导出',
        exportedLocation: '已导出。文件里写有拍摄地点，可以在导出页里去掉',
        exportFail: '导出失败：{msg}',
        batchDone: '导出完成，{n} 张失败',
        s3Saved: '设置已保存',
        s3TestOk: '连接成功',
        s3TestFail: '连接失败：{msg}',
        s3MissingFields: '请先填好 Endpoint、Access Key ID 和 Secret Access Key',
        s3LinkCopied: '分享链接已复制，里面有你的密钥',
        s3UploadDone: '已上传 {n} 张',
        s3Loaded: '已从云相册导入 {n} 张',
        s3LoadedSome: '导入了 {n} 张，{bad} 张没有取到',
        s3HashBad: '云相册的分享链接无效'
      },
      s3: {
        cloudEntry: '云相册',
        settings: '云相册设置',
        provider: '服务商',
        providerAws: 'AWS S3',
        providerR2: 'Cloudflare R2',
        providerAliyun: '阿里云 OSS',
        endpoint: 'Endpoint（访问地址，自动生成，也可以改）',
        region: 'Region（地区）',
        bucket: 'Bucket（存储桶）',
        prefix: '文件夹（可以不填）',
        accountId: 'Account ID',
        accessKeyId: 'Access Key ID',
        secretAccessKey: 'Secret Access Key',
        toggleSecret: '显示或隐藏密钥',
        save: '保存',
        test: '测试连接',
        testing: '正在测试连接…',
        share: '复制分享链接',
        shareWarning: '这条链接里有你的密钥。拿到它的人都能修改或删除存储桶里的照片，请只发给信得过的人。',
        uploadCurrent: '上传已导入的照片',
        uploadLocal: '上传本地文件',
        refresh: '刷新',
        load: '导入选中',
        download: '下载原图',
        listing: '正在读取照片…',
        empty: '还没有从这里上传过照片',
        count: '共 {n} 张，点照片选中',
        picked: '已选 {n} 张',
        pickedMany: '已选 {n} 张，原图一次只能下载一张',
        loading: '正在取回照片 {done}/{total}…',
        loadFail: '没有取到照片：{msg}',
        downloading: '正在下载 {name}…',
        downloaded: '已下载 {name}',
        downloadFail: '下载失败：{msg}',
        unreachable: '连不上云存储。多半是存储桶没有允许这个网址访问（CORS），或者 Endpoint 填错了',
        refused: '云存储拒绝了访问（{status}）。请检查密钥和它的权限，以及 Region',
        missing: '云存储里找不到（{status}）。请检查存储桶的名字',
        httpError: '云存储返回错误 {status}',
        upload: {
          modalTitle: '正在上传',
          modalDoneTitle: '上传完成',
          modalDoneWithErrors: '上传完成，有照片失败',
          stageUpload: '正在上传照片',
          stageDone: '完成',
          currentEmpty: '—',
          currentDone: '已上传到云相册'
        },
        intro: '把照片原图存到你自己的云存储里，换一台设备也能打开。这个网页本身不提供空间，需要先在下面任意一家开通。',
        guideHeader: '怎么设置',
        guide: {
          aws: '<h4>① 建 S3 Bucket</h4><ol><li>登录 <a href="https://s3.console.aws.amazon.com" target="_blank" rel="noopener">AWS S3 控制台</a> → <b>Create bucket</b></li><li>命名 + 选 <b>Region</b>（如 <code>us-east-1</code>、<code>ap-southeast-1</code>）。下面的「Region」就填它</li><li>「Block all public access」<b>保持勾选</b>：照片用你的密钥读取，不需要公开</li></ol><h4>② 取得密钥（Access Key）</h4><ol><li>进 <a href="https://console.aws.amazon.com/iam" target="_blank" rel="noopener">IAM 控制台</a> → <b>Users</b> → <b>Create user</b></li><li>跳过 console access；下一步 <b>Attach policies directly</b> → 勾选 <code>AmazonS3FullAccess</code>（更安全的做法是只授权这一个 bucket）</li><li>用户创建完 → 进入用户详情 → <b>Security credentials</b> → <b>Create access key</b> → 用途选「Application running outside AWS」→ 保存出现的 <b>Access key ID</b> 和 <b>Secret access key</b>（关掉就再也看不到了）</li></ol><h4>③ 允许这个网页访问（CORS）</h4><ol><li>回到刚才的 bucket → <b>Permissions</b> tab → 下拉到 <b>Cross-origin resource sharing (CORS)</b> → <b>Edit</b></li><li>粘贴：</li></ol><pre>[\n  {\n    "AllowedOrigins": ["{origin}"],\n    "AllowedMethods": ["GET", "PUT", "DELETE", "HEAD"],\n    "AllowedHeaders": ["*"],\n    "ExposeHeaders": ["ETag"],\n    "MaxAgeSeconds": 3000\n  }\n]</pre><h4>④ 填写设置</h4><ul><li><b>Region</b> → 步骤①里选的 region（如 <code>us-east-1</code>）</li><li><b>Bucket</b> → 步骤①里起的 bucket 名</li><li><b>文件夹</b> → 想放的子目录（如 <code>trips/2026</code>，可留空）</li><li><b>Access Key ID / Secret</b> → 步骤②里复制下来的两段</li><li><b>Endpoint</b> → 留默认，自动拼成 <code>https://&lt;bucket&gt;.s3.&lt;region&gt;.amazonaws.com/</code></li></ul>',
          r2: '<h4>① 建 R2 Bucket</h4><ol><li>登录 <a href="https://dash.cloudflare.com" target="_blank" rel="noopener">Cloudflare Dashboard</a> → 左侧 <b>R2</b> → <b>Create bucket</b></li><li>命名 + 选 <b>Location hint</b>（如 <i>Asia-Pacific</i>、<i>Western Europe</i>）。R2 不用填 Region</li></ol><h4>② 取得密钥（Access Key）</h4><ol><li>R2 主页右上 → <b>Manage R2 API tokens</b> → <b>Create API token</b></li><li>Token name 任意；<b>Permissions</b> 勾「Object Read &amp; Write」；<b>Specify bucket</b> 选你刚建的那个；TTL 建议 90 天以上</li><li>创建后立刻保存 <b>Access Key ID</b> 和 <b>Secret Access Key</b>（关掉页面就再也看不到了）</li></ol><h4>③ 拿 Account ID</h4><p>R2 主页右侧 / Cloudflare 主控台右上的 <b>Account ID</b>（一串十六进制 ID）。下面的「Account ID」就填它。</p><h4>④ 允许这个网页访问（CORS）</h4><ol><li>进刚才的 bucket → <b>Settings</b> → 下拉到 <b>CORS Policy</b> → <b>Add CORS policy</b></li><li>粘贴：</li></ol><pre>[\n  {\n    "AllowedOrigins": ["{origin}"],\n    "AllowedMethods": ["GET", "PUT", "DELETE", "HEAD"],\n    "AllowedHeaders": ["*"],\n    "ExposeHeaders": ["ETag"],\n    "MaxAgeSeconds": 3000\n  }\n]</pre><h4>⑤ 填写设置</h4><ul><li><b>Account ID</b> → 步骤③</li><li><b>Bucket</b> → 步骤①里起的名字</li><li><b>文件夹</b> → 子目录，可留空</li><li><b>Access Key ID / Secret</b> → 步骤②</li><li><b>Endpoint</b> → 留默认，自动拼成 <code>https://&lt;account-id&gt;.r2.cloudflarestorage.com/&lt;bucket&gt;/</code></li></ul>',
          aliyun: '<h4>① 建 OSS Bucket</h4><ol><li>登录 <a href="https://oss.console.aliyun.com" target="_blank" rel="noopener">阿里云 OSS 控制台</a> → <b>创建 Bucket</b></li><li>选 <b>Region</b>（如 <code>oss-cn-hangzhou</code>、<code>oss-cn-shenzhen</code>）。下面的「Region」就填它，<code>oss-</code> 前缀填不填都行</li><li><b>读写权限</b> 选「私有」：照片用你的密钥读取，不需要公开</li></ol><h4>② 取得密钥（Access Key）（强烈建议用 RAM 子账号）</h4><ol><li>进 <a href="https://ram.console.aliyun.com" target="_blank" rel="noopener">RAM 访问控制</a> → <b>用户</b> → <b>创建用户</b></li><li>访问方式勾选「<b>OpenAPI 调用访问</b>」（不要勾控制台登录）</li><li>创建完成那一刻就要立刻保存 <b>AccessKey ID</b> 和 <b>AccessKey Secret</b>（关闭页面后就再也看不到了）</li><li>给该用户授权 <code>AliyunOSSFullAccess</code>（更安全的做法是只授权这一个 bucket）</li></ol><h4>③ 允许这个网页访问（CORS）</h4><ol><li>进刚才的 bucket → <b>权限管理</b> → <b>跨域设置</b> → <b>创建规则</b></li><li>来源（AllowedOrigin）：<code>{origin}</code></li><li>方法（AllowedMethod）：勾 GET / PUT / DELETE / HEAD</li><li>HTTP header（AllowedHeader）：<code>*</code></li><li>暴露 header（ExposeHeader）：<code>ETag</code></li><li>缓存（MaxAgeSeconds）：3000</li></ol><h4>④ 填写设置</h4><ul><li><b>Region</b> → 步骤①里的 region（<code>cn-hangzhou</code> 或 <code>oss-cn-hangzhou</code> 都行）</li><li><b>Bucket</b> → 步骤①里起的名字</li><li><b>文件夹</b> → 子目录，可留空</li><li><b>Access Key ID / Secret</b> → 步骤②</li><li><b>Endpoint</b> → 留默认，自动拼成 <code>https://&lt;bucket&gt;.oss-&lt;region&gt;.aliyuncs.com/</code></li></ul>'
        }
      },
      update: {
        available: '新版本已就绪',
        refresh: '刷新使用'
      },
      crop: {
        reset: '重置',
        done: '完成',
        free: '自由',
        asFrame: '跟随相框',
        ok: '确定',
        left: '左转 90°',
        right: '右转 90°',
        angle: '角度',
        back: '返回常用比例',
        collageNote: '拼贴：裁剪只用于第一张，旋转用于每一张'
      },
      changelog: {
        title: '更新日志',
        loading: '加载中…'
      }
    },

    'en': {
      history: {
        undo: 'Undo',
        redo: 'Redo',
        undoTitle: 'Undo (⌘Z)',
        redoTitle: 'Redo (⇧⌘Z)',
        steps: {
          import: 'import of a photo',
          importMany: 'import of {n} photos',
          remove: 'removal of “{name}”',
          removeMany: 'removal of {n} photos',
          look: 'look',
          frame: 'frame',
          noFrame: 'no frame',
          paperMargin: 'paper margin',
          exif: 'photo info',
          seal: 'sticker',
          background: 'background',
          collage: 'collage',
          crop: 'crop',
          rotation: 'rotation',
          turn: 'crop and rotation',
          aspect: 'aspect ratio',
          margins: 'margins',
          radius: 'corner radius',
          shadow: 'shadow',
          caption: 'caption',
          knob: 'frame setting',
          several: 'several settings',
          many: '{what} ({n} photos)'
        }
      },
      topbar: { import: 'Import', importTitle: 'Import photos' },
      lang: { label: 'Language' },
      look: {
        title: 'Looks',
        only: 'This photo only',
        includeOwn: 'Include them',
        userHead: 'My looks',
        userEmpty: 'None yet. Press “Save this look” when you like one.',
        save: 'Save this look',
        namePrompt: 'Name this look',
        defaultName: 'Look {ts}',
        share: 'Copy link',
        shareTitle: 'Turns this look into a link you can send',
        paste: 'Paste link',
        pasteTitle: 'Paste a share link or code from the clipboard',
        pastePrompt: 'Paste the share link or code',
        pastedLabel: 'Shared look',
        toOthers: 'Use on all other photos',
        toOthersTitle: 'Copies this look to all other photos, at first without those edited on their own; photo info and crop stay',
        delete: 'Delete'
      },
      panel: {
        title: 'Edit panel',
        edit: 'Edit',
        caption: 'Caption',
        stickers: 'Stickers',
        collage: 'Collage',
        size: 'Expand or shrink the panel',
        close: 'Close',
        peek: 'Original',
        peekTitle: 'Hold to see the original',
        before: 'Before',
        beforeTitle: 'Hold to see it before your changes',
        beforeHelp: 'Hold to see it before your changes; double-click to make this the new “before”',
        tryValues: 'Try values',
        tryHelp: 'Shows four values of the slider you just used, side by side',
        tryHint: 'Press a stripe to use it. “Try values” again changes nothing',
        leaving: 'Press back again to leave; the photos are not kept'
      },
      more: {
        title: 'More',
        shortcuts: 'Shortcuts',
        keys: {
          import: 'Import photos',
          photos: 'Next and previous photo (arrow keys work too)',
          tabs: 'The four tabs',
          dragKey: 'Drag',
          margin: 'Drag the photo\'s edge to change its margin',
          clickKey: 'Click',
          press: 'Click the caption, a sticker or a collage photo to open its settings',
          crop: 'Crop (or double-click the photo); Enter when done',
          wheelKey: 'Wheel',
          wheel: 'Zoom the photo, then drag it; double-click for all of it',
          peek: 'Hold to see the original',
          undo: 'Undo, redo',
          export: 'Open export; press again to export this photo',
          exportAll: 'Export all photos',
          arrowsKey: 'Arrows',
          sticker: 'Move the sticker, further with Shift (reach it with Tab on the Stickers page)',
          pick: 'Hold and click photos in the roll: selects one more, or all up to it',
          pickAll: 'Select all photos, with the focus in the roll',
          remove: 'Remove a photo, with the focus in the roll, or the sticker, with the focus on it',
          esc: 'Close what is open'
        }
      },
      topTemplate: {
        title: 'Top badge',
        none: 'None',
        brandModel: 'Brand + model',
        brandOnly: 'Brand',
        wordmark: 'Large name'
      },
      frame: {
        title: 'Frame',
        crop: 'Crop',
        aspect: 'Ratio',
        aspectFit: 'Match photo',
        ratioToAll: 'Use for all {n}',
        aspectCustom: 'Custom',
        aspectCustomWidth: 'Width',
        aspectCustomHeight: 'Height',
        aspectCustomPresets: 'Presets',
        aspectCustomError: 'The ratio must be between 1:10 and 10:1',
        margins: 'Margins',
        padding: 'All sides',
        eachSide: 'Each side',
        sidesTogether: 'Left and right together',
        marginTight: 'Too narrow for the pattern of this frame. Better at least: {sides}',
        marginAtLeast: 'With a fixed ratio, margins are the least there is. With “Match photo” they are exactly what you set.',
        marginCaption: 'The side with the caption keeps room for it. To go narrower, set that side on its own.',
        marginPull: 'Or drag the photo\'s edge.',
        marginPullTouch: 'Or on the photo: tap it, then drag a white bar.',
        marginMixed: 'Mixed',
        paddingTop: 'Top',
        paddingRight: 'Right',
        paddingBottom: 'Bottom',
        paddingLeft: 'Left',
        more: 'More',
        captionH: 'Height',
        captionAuto: 'auto',
        customBg: 'Background image',
        customBgHint: 'JPEG / PNG / HEIC, blurred behind the photo',
        customBgClear: 'Remove',
        tornJitter: 'Tear depth',
        tornStep: 'Tear density',
        tornEdgeOpacity: 'Edge darkness',
        filmMfAge: 'Aging',
        blur: 'Blur',
        brightness: 'Brightness',
        saturation: 'Saturation',
        bgDarken: 'Darken',
        bgGrain: 'Grain',
        galMatWidth: 'Mat width',
        galLineSpacing: 'Line spacing',
        galLineWeight: 'Line weight',
        galLineColor: 'Line color',
        galColor: { ink: 'Ink', charcoal: 'Charcoal', warm: 'Brown' },
        f35Sprocket: 'Film holes',
        f35Grain: 'Border grain',
        f35EdgePrint: 'Edge text',
        f35FrameNo: 'Frame number',
        f35FrameNoOpt: { 'xx': 'XX', '1-36': 'Number 24A', 'a-z': 'Letter A–Z' },
        instaxSlab: 'Bottom edge',
        instaxTint: 'Paper color',
        instaxTintOpt: { pure: 'White', cream: 'Cream', aged: 'Aged' },
        instaxStamp: 'Date',
        instaxRainbow: 'Rainbow',
        slideMountColor: 'Mount color',
        slideMountColorOpt: { cream: 'Cream', leather: 'Brown', black: 'Black' },
        slideOuterRing: 'Border color',
        slideOuterRingOpt: { wine: 'Wine', brass: 'Brass', charcoal: 'Charcoal' },
        slidePebble: 'Texture',
        slideBevel: 'Photo depth',
        htInk: 'Ink color',
        htPaper: 'Paper color',
        htCell: 'Dot spacing',
        htPx: 'Grain size',
        htAngle: 'Dot angle',
        htTone: 'Brightness',
        htShape: 'Dot shape',
        htShapeOpt: { cross: 'Cross', round: 'Round', line: 'Line', diamond: 'Diamond' },
        htCustomColor: 'Custom color',
        noFrame: 'No frame',
        noFrameNote: 'Without a frame only the photo is exported; ratio, margins, corners, shadow and caption have no effect',
        paperMargin: 'Paper margin',
        defaultReadout: '—',
        resetDefault: 'Reset',
        radius: 'Corners',
        captionOverlayLift: 'Lift',
        shadow: 'Shadow',
        shadowBlur: 'Blur',
        shadowOffset: 'Drop',
        shadowOpacity: 'Strength',
        resetPhoto: 'Reset photo',
        resetPhotoTitle: 'Puts this photo back to the defaults of its frame (sticker and background image stay)',
        styles: {
          'frosted-noir': 'Frosted noir',
          'gallery-white': 'Gallery white',
          instax: 'Instax',
          torn: 'Torn paper',
          'film-35': '35mm film',
          'film-mf': 'Silver print',
          'slide-mount': 'Slide mount',
          halftone: 'Halftone'
        }
      },
      preset: {
        factory: {
          frostedNoirStack: 'Frosted noir',
          tornPaperStack:   'Torn paper',
          film35Stack:      '35mm film',
          filmMfPrint:      'Silver print',
          slideMountPrint:  'Slide mount',
          risoHalftone:     'Halftone'
        }
      },
      caption: {
        style: 'Style',
        content: 'Content',
        position: 'Position',
        side: { bottom: 'Below', photo: 'On photo', top: 'Above', left: 'Left', right: 'Right' },
        where: { bottom: 'below the photo', photo: 'on the photo', top: 'above the photo', left: 'on the left', right: 'on the right' },
        noRoom: {
          bottom: 'No room below, so it is {where}. A larger bottom margin helps',
          top: 'No room above, so it is {where}. A larger top margin helps',
          left: 'No room on the left, so it is {where}. A larger left margin helps',
          right: 'No room on the right, so it is {where}. A larger right margin helps'
        },
        badgeOff: 'Top badge turned off; it shares this place',
        captionDown: 'Caption moved below; the badge shares its place',
        styleEmpty: 'This style has nothing to show now. Switch on a field below or fill it in',
        tight: 'This side is narrow, so the text is close to the edge. A larger margin there helps',
        patternOnTop: 'This frame has a pattern at the top, so the caption cannot go there',
        noneHere: 'This frame shows no caption',
        noneWithoutFrame: 'Without a frame only the photo is exported, so there is no caption',
        templates: {
          'minimal-text': 'One line',
          'tech-stack': 'Stacked',
          'spec-grid': 'Boxes, wide',
          'spec-rail': 'Boxes, tall',
          'brand-logo': 'Brand left',
          'brand-right': 'Brand right',
          wordmark: 'Large name',
          headline: 'Place and date',
          'date-lens': 'Date and lens',
          slate: 'Table',
          passport: 'Postmark'
        },
        fields: {
          brand: 'Brand',
          model: 'Model',
          focal: 'Focal length',
          aperture: 'Aperture',
          shutter: 'Shutter',
          iso: 'ISO',
          lens: 'Lens',
          date: 'Date',
          author: 'Author',
          flash: 'Flash',
          gps: 'Location'
        },
        compat: {
          narrow: 'There is little height below the photo in this frame, so styles with several lines look cramped. Try One line or Date and lens, or give the caption more height.'
        }
      },
      exif: {
        warn: 'This file holds no photo info; WeChat, Instagram and others remove it. Type it below, or use the original file.',
        detected: 'In the photo: {value}',
        notFound: 'Not in the photo',
        useDetected: 'Use what the photo says',
        badPlace: 'Enter latitude and longitude, for example 39.9042, 116.4074',
        flashAuto: 'Auto: {value}',
        flashFired: 'Fired',
        flashOff: 'Not fired',
        resetAuto: 'Clear what you typed',
        toOthers: 'Copy to other photos',
        toOthersTitle: 'Copies the photo info you typed to all other photos; fields you left empty stay as they are there',
        copyRaw: 'Copy raw photo info',
        copyRawTitle: 'Copies everything the file says about this photo to the clipboard'
      },
      stickers: {
        add: 'Add an image',
        hint: 'SVG or PNG, best with a transparent background',
        replace: 'Replace',
        remove: 'Remove',
        everywhere: 'Appears on every photo',
        opacity: 'Opacity',
        place: 'Position',
        resetPlace: 'Reset position',
        size: 'Size',
        angle: 'Angle',
        flip: 'Flip',
        blend: 'Blending',
        blends: { normal: 'Normal', multiply: 'Multiply', screen: 'Screen', overlay: 'Overlay', darken: 'Darken', lighten: 'Lighten' },
        box: 'Sticker: arrow keys move it, Delete removes it'
      },
      collage: {
        layout: 'Layout',
        off: 'Single',
        h2: '2 across',
        v2: '2 down',
        h3: '3 across',
        v3: '3 down',
        '2x2': '2 × 2',
        photo: 'Photo {n}',
        choose: 'Choose a photo',
        needsPhoto: 'Import photo 1 first',
        clear: 'Remove'
      },
      export: {
        anyway: 'Export anyway',
        quality: 'Quality',
        format: 'Format',
        qualities: {
          standard: 'Standard',
          high: 'High',
          original: 'Original'
        },
        qualityHelp: {
          standard: 'For messages and social media. Small and fast.',
          high: 'For prints and large screens. 3 to 6 times the size.',
          original: 'As large as the photo. Slow, smaller on iPhones.'
        },
        one: 'Export this photo',
        selected: 'Export selected ({n})',
        all: 'Export all ({n})',
        openTitle: 'Export (⌘E)',
        exportCurrent: 'Export',
        modalTitle: 'Exporting',
        modalDoneTitle: 'Exported',
        modalDoneWithErrors: 'Exported, some photos failed',
        stageRender: 'Drawing the photos',
        stagePack: 'Packing',
        stageDone: 'Done',
        currentPack: 'Making the ZIP',
        currentDone: 'ZIP downloaded',
        currentEmpty: '—',
        metadata: {
          head: 'Photo info',
          keep: 'Keep all',
          noGps: 'No location',
          none: 'Remove all',
          notice: 'The files say where the photos were taken. You can remove that on the export page.',
          help: {
            keep: 'JPEGs carry the camera, lens, time and where the photo was taken.',
            noGps: 'JPEGs carry the camera, lens and time, but not the location.',
            none: 'Nothing about the shot is written to the file. Text on the picture stays.',
            png: 'PNG files never carry photo info. Text on the picture stays.'
          }
        }
      },
      share: {
        title: 'Your photo is ready',
        titleMany: '{n} photos are ready',
        go: 'Share / save to Photos',
        goMany: 'Share / save {n} to Photos',
        goPart: 'Share / save {from}–{to} of {n}',
        download: 'Download file',
        downloadZip: 'Download ZIP',
        location: 'The file says where the photo was taken.',
        stripLocation: 'Remove location',
        note: 'This browser could not share them. The photos are still here: use download instead.',
        failed: '{n} not exported:'
      },
      canvas: {
        pane: 'Photo',
        dropHint: 'Drop photos to import',
        emptyTitle: 'Add photos',
        emptySub: 'Tap here to choose',
        emptySubDrop: 'Click to choose, or drop them here',
        rendering: 'Working'
      },
      stage: {
        margin: { l: 'Left margin', r: 'Right margin', t: 'Top margin', b: 'Bottom margin', lr: 'Left and right' }
      },
      rail: {
        more: 'More actions',
        ariaList: 'Imported photos',
        ariaPane: 'Photo roll',
        photos: '{n} photos',
        thisPhoto: '“This” is {name}',
        selected: '{n} selected',
        endSelection: 'end the selection',
        select: 'Select several',
        lookToSelected: 'Copy this look to the {n} selected',
        infoToSelected: 'Copy the info typed here to the {n} selected',
        applyFrameFromHere: 'Copy this look to all other photos',
        applyExifFromHere: 'Copy the info typed here to all other photos',
        removeOne: 'Remove',
        removeMany: 'Remove these {n}'
      },
      status: {
        loadingAssets: 'Loading…',
        proofRepinned: '“Before” now shows the picture as it is',
        notAPhoto: 'Only JPEG, PNG and HEIC photos can be added',
        bundleFail: 'Not everything was loaded. Refresh the page',
        previewFail: 'The photo could not be drawn: {msg}',
        exifFail: 'Could not read the photo info',
        reading: 'Reading the photos…',
        decodeFailMany: '{n} photos could not be opened and were skipped',
        decodeHeicFail: 'This HEIC photo could not be opened; the file may be damaged',
        decodeUnsupported: '{mime} files are not supported',
        decodeBroken: 'could not be opened; the file may be damaged',
        heicDecoding: 'Converting HEIC photos: {n}…',
        noPhoto: 'No photo yet',
        exifLoading: 'Still reading the photo info; try again in a moment',
        copiedRaw: 'Raw photo info copied, {n} entries',
        copyFail: 'Not copied: the browser does not allow the clipboard',
        onlyOne: 'There is only one photo',
        alreadyThere: 'Already imported',
        collageMissing: 'Collage photos missing: {list}',
        collagesMissing: 'Collages with empty places: {n}',
        appliedFrame: 'Look copied. Photos: {n}',
        appliedFrameSome: 'Copied to {n}, skipped {skipped} edited on their own',
        appliedFrameNone: 'Nothing copied: the other {skipped} were edited on their own',
        appliedExif: 'The photo info you typed was copied. Photos: {n}',
        signatureLoaded: 'Sticker added',
        sealRemoved: 'Sticker removed',
        signatureFail: 'Could not read the image: {msg}',
        signatureTooBig: 'Image too large ({mb} MB), the limit is 2 MB',
        customBgLoaded: 'Background image added',
        customBgRemoved: 'Background image removed',
        customBgFail: 'Could not read the background image: {msg}',
        customBgTooBig: 'Background image too large ({mb} MB), the limit is 32 MB',
        customBgCompressing: 'Preparing the background image…',
        collagePartnerSet: 'Photo {n} of the collage is now “{name}”',
        collagePartnerRemoved: 'Removed “{name}” from the collage',
        collagePartnerFail: 'Not added to the collage: {msg}',
        presetSaved: 'Saved look “{name}”',
        presetSaveFail: 'Not saved: browser storage is full or blocked. Delete a look you no longer use, or remove the sticker, then try again.',
        photoReset: 'Photo reset to defaults',
        ratioOnlyHere: 'Only this photo\'s ratio changed',
        ratioAll: 'Ratio used for all {n} photos',
        photoRemoved: 'Removed “{name}”',
        photosRemoved: 'Removed {n} photos',
        undone: 'Undone: {what}',
        redone: 'Redone: {what}',
        presetApplied: 'Applied look “{name}”',
        presetAppliedAll: 'Look “{name}” used on all {n} photos',
        presetAppliedSome: 'Used on {n}, skipped {skipped} edited on their own',
        presetDeleted: 'Deleted look “{name}”',
        presetBack: 'Look “{name}” is back',
        presetShareCopied: 'Share link copied',
        presetHashApplied: 'Applied the shared look',
        presetHashBad: 'This share link is not valid',
        presetEmptyName: 'The name cannot be empty',
        exporting: 'Exporting…',
        exported: 'Exported',
        exportedLocation: 'Exported. The file says where the photo was taken; you can remove that on the export page',
        exportFail: 'Export failed: {msg}',
        batchDone: 'Exported, but {n} failed',
        s3Saved: 'Settings saved',
        s3TestOk: 'The connection works',
        s3TestFail: 'Connection failed: {msg}',
        s3MissingFields: 'Fill in Endpoint, Access Key ID and Secret Access Key first',
        s3LinkCopied: 'Share link copied. It holds your keys',
        s3UploadDone: 'Photos uploaded: {n}',
        s3Loaded: 'Photos imported from the cloud: {n}',
        s3LoadedSome: 'Imported: {n}. Could not be fetched: {bad}',
        s3HashBad: 'This cloud gallery link is not valid'
      },
      s3: {
        cloudEntry: 'Cloud gallery',
        settings: 'Cloud settings',
        provider: 'Provider',
        providerAws: 'AWS S3',
        providerR2: 'Cloudflare R2',
        providerAliyun: 'Aliyun OSS',
        endpoint: 'Endpoint (filled in for you, can be changed)',
        region: 'Region',
        bucket: 'Bucket',
        prefix: 'Folder (optional)',
        accountId: 'Account ID',
        accessKeyId: 'Access Key ID',
        secretAccessKey: 'Secret Access Key',
        toggleSecret: 'Show or hide the secret',
        save: 'Save',
        test: 'Test connection',
        testing: 'Testing the connection…',
        share: 'Copy share link',
        shareWarning: 'This link holds your keys. Anyone who has it can change or delete the photos in your bucket. Send it only to people you trust.',
        uploadCurrent: 'Upload imported photos',
        uploadLocal: 'Upload files',
        refresh: 'Refresh',
        load: 'Import selected',
        download: 'Download original',
        listing: 'Reading the photos…',
        empty: 'No photos uploaded from here yet',
        count: 'Photos: {n}. Press one to select it',
        picked: '{n} selected',
        pickedMany: '{n} selected. Originals download one at a time',
        loading: 'Fetching photo {done} of {total}…',
        loadFail: 'No photo could be fetched: {msg}',
        downloading: 'Downloading {name}…',
        downloaded: 'Downloaded {name}',
        downloadFail: 'Download failed: {msg}',
        unreachable: 'The storage cannot be reached. Most likely the bucket does not allow this address (CORS), or the endpoint is wrong',
        refused: 'The storage refused access ({status}). Check the keys, their permissions and the region',
        missing: 'Not found in the storage ({status}). Check the name of the bucket',
        httpError: 'The storage answered with error {status}',
        upload: {
          modalTitle: 'Uploading',
          modalDoneTitle: 'Uploaded',
          modalDoneWithErrors: 'Uploaded, some photos failed',
          stageUpload: 'Uploading the photos',
          stageDone: 'Done',
          currentEmpty: '—',
          currentDone: 'They are in the cloud gallery'
        },
        intro: 'Keeps your original photos in cloud storage of your own, so that you can open them on another device. This page has no storage itself: you need an account with one of the services below.',
        guideHeader: 'How to set it up',
        guide: {
          aws: '<h4>① Create the S3 bucket</h4><ol><li>Sign in to the <a href="https://s3.console.aws.amazon.com" target="_blank" rel="noopener">AWS S3 console</a> → <b>Create bucket</b></li><li>Pick a name + a <b>Region</b> (e.g. <code>us-east-1</code>, <code>ap-southeast-1</code>). It goes into the "Region" field below</li><li>Keep <b>Block all public access</b> <b>checked</b>: the photos are read with your keys and need not be public</li></ol><h4>② Create an access key</h4><ol><li>Open the <a href="https://console.aws.amazon.com/iam" target="_blank" rel="noopener">IAM console</a> → <b>Users</b> → <b>Create user</b></li><li>Skip console access; on the next step <b>Attach policies directly</b> → tick <code>AmazonS3FullAccess</code> (safer: a policy for this one bucket only)</li><li>After the user is created → <b>Security credentials</b> tab → <b>Create access key</b> → choose "Application running outside AWS" → save the <b>Access key ID</b> and <b>Secret access key</b> right away (the secret is shown once only)</li></ol><h4>③ Allow this page to connect (CORS)</h4><ol><li>Back to your bucket → <b>Permissions</b> tab → scroll to <b>Cross-origin resource sharing (CORS)</b> → <b>Edit</b></li><li>Paste:</li></ol><pre>[\n  {\n    "AllowedOrigins": ["{origin}"],\n    "AllowedMethods": ["GET", "PUT", "DELETE", "HEAD"],\n    "AllowedHeaders": ["*"],\n    "ExposeHeaders": ["ETag"],\n    "MaxAgeSeconds": 3000\n  }\n]</pre><h4>④ Fill these fields</h4><ul><li><b>Region</b> → the region from step ①</li><li><b>Bucket</b> → the bucket name from step ①</li><li><b>Folder</b> → any subdirectory (e.g. <code>trips/2026</code>; may be empty)</li><li><b>Access Key ID / Secret</b> → from step ②</li><li><b>Endpoint</b> → leave as auto, becomes <code>https://&lt;bucket&gt;.s3.&lt;region&gt;.amazonaws.com/</code></li></ul>',
          r2: '<h4>① Create the R2 bucket</h4><ol><li>Sign in to the <a href="https://dash.cloudflare.com" target="_blank" rel="noopener">Cloudflare dashboard</a> → left nav <b>R2</b> → <b>Create bucket</b></li><li>Name it + pick a <b>Location hint</b> (e.g. APAC, WEUR). R2 needs no region</li></ol><h4>② Create an API token</h4><ol><li>From the R2 page top-right → <b>Manage R2 API tokens</b> → <b>Create API token</b></li><li>Any token name; <b>Permissions</b> → "Object Read &amp; Write"; <b>Specify bucket</b> → pick the one you created; TTL: 90 days or longer</li><li>After creation, save the <b>Access Key ID</b> and <b>Secret Access Key</b> immediately (page closes and the secret is gone)</li></ol><h4>③ Find the Account ID</h4><p>Right rail of the R2 page (or the top-right of the Cloudflare console): a hex string labelled <b>Account ID</b>. It goes into the "Account ID" field below.</p><h4>④ Allow this page to connect (CORS)</h4><ol><li>Back to your bucket → <b>Settings</b> → scroll to <b>CORS Policy</b> → <b>Add CORS policy</b></li><li>Paste:</li></ol><pre>[\n  {\n    "AllowedOrigins": ["{origin}"],\n    "AllowedMethods": ["GET", "PUT", "DELETE", "HEAD"],\n    "AllowedHeaders": ["*"],\n    "ExposeHeaders": ["ETag"],\n    "MaxAgeSeconds": 3000\n  }\n]</pre><h4>⑤ Fill these fields</h4><ul><li><b>Account ID</b> → step ③</li><li><b>Bucket</b> → step ①</li><li><b>Folder</b> → subdirectory, may be empty</li><li><b>Access Key ID / Secret</b> → step ②</li><li><b>Endpoint</b> → leave as auto, becomes <code>https://&lt;account-id&gt;.r2.cloudflarestorage.com/&lt;bucket&gt;/</code></li></ul>',
          aliyun: '<h4>① Create the OSS bucket</h4><ol><li>Sign in to the <a href="https://oss.console.aliyun.com" target="_blank" rel="noopener">Aliyun OSS console</a> → <b>Create Bucket</b></li><li>Pick a <b>Region</b> (e.g. <code>oss-cn-hangzhou</code>, <code>oss-cn-shenzhen</code>). The "Region" field below takes it with or without <code>oss-</code></li><li>Choose <b>Private</b> for "read/write permission": the photos are read with your keys and need not be public</li></ol><h4>② Get an access key (use a RAM sub-account, not the root key)</h4><ol><li>Open the <a href="https://ram.console.aliyun.com" target="_blank" rel="noopener">RAM access control</a> → <b>Users</b> → <b>Create user</b></li><li>Check <b>OpenAPI access</b> (do NOT enable console login)</li><li>Save the <b>AccessKey ID</b> and <b>AccessKey Secret</b> the moment they appear — the secret cannot be retrieved afterwards</li><li>Attach <code>AliyunOSSFullAccess</code> (safer: a policy for this one bucket only)</li></ol><h4>③ Allow this page to connect (CORS)</h4><ol><li>Back to your bucket → <b>权限管理 (Permissions)</b> → <b>跨域设置 (CORS)</b> → <b>Create rule</b></li><li>AllowedOrigin: <code>{origin}</code></li><li>AllowedMethod: GET / PUT / DELETE / HEAD</li><li>AllowedHeader: <code>*</code></li><li>ExposeHeader: <code>ETag</code></li><li>MaxAgeSeconds: 3000</li></ol><h4>④ Fill these fields</h4><ul><li><b>Region</b> → step ① (with or without the <code>oss-</code> prefix)</li><li><b>Bucket</b> → step ①</li><li><b>Folder</b> → subdirectory, may be empty</li><li><b>Access Key ID / Secret</b> → step ②</li><li><b>Endpoint</b> → leave as auto, becomes <code>https://&lt;bucket&gt;.oss-&lt;region&gt;.aliyuncs.com/</code></li></ul>'
        }
      },
      update: {
        available: 'New version available',
        refresh: 'Refresh'
      },
      crop: {
        reset: 'Reset',
        done: 'Done',
        free: 'Free',
        asFrame: 'Frame',
        ok: 'OK',
        left: 'Turn left 90°',
        right: 'Turn right 90°',
        angle: 'Angle',
        back: 'Back to the ratios',
        collageNote: 'Collage: the crop is for the first photo, the rotation for all'
      },
      changelog: {
        title: "What's new",
        loading: 'Loading…'
      }
    }
  };

  function getByPath(obj, path) {
    let cur = obj;
    for (const seg of path.split('.')) {
      if (cur == null) return undefined;
      cur = cur[seg];
    }
    return cur;
  }

  function interpolate(template, vars) {
    if (vars == null) return template;
    return template.replace(/\{(\w+)\}/g, (_, k) =>
      Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : '{' + k + '}'
    );
  }

  let current = (function detectInitial() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved && DICT[saved]) return saved;
    } catch (_) {}
    const nav = (navigator.language || 'en').toLowerCase();
    if (nav.startsWith('zh')) return 'zh-CN';
    return 'en';
  })();

  const listeners = new Set();

  // The texts name keys as a Mac does.
  const keyNames = /Mac|iPad|iPhone/.test(navigator.platform) ? (s) => s
    : (s) => s.replace(/⇧⌘/g, 'Ctrl+Shift+').replace(/⌘/g, 'Ctrl+');

  function t(key, vars) {
    const raw = getByPath(DICT[current], key) ?? getByPath(DICT.en, key);
    return typeof raw === 'string' ? interpolate(keyNames(raw), vars) : key;
  }

  function applyDom(root) {
    root = root || document;
    root.querySelectorAll('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      el.textContent = t(key);
    });
    root.querySelectorAll('[data-i18n-aria-label]').forEach((el) => {
      el.setAttribute('aria-label', t(el.getAttribute('data-i18n-aria-label')));
    });
    root.querySelectorAll('[data-i18n-title]').forEach((el) => {
      el.setAttribute('title', t(el.getAttribute('data-i18n-title')));
    });
    document.documentElement.setAttribute('lang', current);
  }

  function setLocale(loc) {
    if (!DICT[loc] || loc === current) return;
    current = loc;
    try { localStorage.setItem(STORAGE_KEY, loc); } catch (_) {}
    applyDom();
    listeners.forEach((fn) => { try { fn(loc); } catch (e) { console.error('[i18n]', e); } });
  }

  function getLocale() { return current; }

  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function locales() { return Object.keys(DICT); }

  window.I18N = { t, applyDom, setLocale, getLocale, onChange, locales };

  // Translate static markup as soon as the DOM is ready.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => applyDom(), { once: true });
  } else {
    applyDom();
  }
})();
