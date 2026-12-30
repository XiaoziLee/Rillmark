// node site/build.mjs <fresh output directory> [path to built release snapshot]
import {copyFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {homepage, repository, version, downloads} from './release.mjs';
import {examples, renderer} from './examples.mjs';

const folder = fileURLToPath(new URL('.', import.meta.url));
const out = resolve(process.argv[2]);
const render = renderer(resolve(process.argv[3] || '.'));
const glyphs = {
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="3.8" ry="9"/><path d="M3 12h18"/>',
  up: '<path d="M5 19 19 5M6 5h13v13"/>',
  down: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v4a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-4"/>',
  code: '<path d="m7 6-5 6 5 6m10-12 5 6-5 6M14 4l-4 16"/>',
  eye: '<path d="M2 12q10-16 20 0-10 16-20 0Z"/><circle cx="12" cy="12" r="3"/>',
  lines: '<path d="M4 5h16M4 10h11M4 15h16M4 20h9"/>',
  math: '<path d="M18 3h-2q-3 0-4 6l-1 6q-1 6-4 6H5m2-11h10"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M10 10v10"/>',
  file: '<path d="M6 3h8l5 5v13H6ZM14 3v6h5M9 13h7M9 17h5"/>',
  plus: '<path d="M4 12h16M12 4v16"/>',
};
const icon = name => `<svg class="icon ${name}" width="20" height="20" aria-hidden="true" viewBox="0 0 24 24" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" stroke="currentColor" fill="none">${glyphs[name]}</svg>`;
const brand = `<a href="#top" class="brand"><img width="48" height="48" src="mark.svg" alt="">Rillmark</a>`;
const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function page(zh) {
  const t = (en, cn) => zh ? cn : en;
  const lang = t('en', 'zh-CN');
  const title = t('Rillmark — Live Markdown editor for Mac', 'Rillmark 溪墨 · Mac 上的实时 Markdown 编辑器');
  const summary = t('Write Markdown and see headings, equations and tables as you type. Download Rillmark for Apple silicon or Intel Macs running macOS 13 or later.',
                    '在 Mac 上边写边看 Markdown 排版，支持标题、公式和表格。下载适用于 Apple 芯片或 Intel 芯片的 Rillmark 溪墨，需 macOS 13 或更高版本。');
  const labels = [t('Apple silicon', 'Apple 芯片'), t('Intel Mac', 'Intel 芯片')];
  const samples = examples(zh);
  const shortcut = t('Quick start', '使用指南');
  const quick = repository + '/blob/main/docs/' + t('Quickstart.md','开始使用.md');
  return `<!doctype html>
<html lang="${lang}" id="top">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'; base-uri 'none'; form-action 'none'">
  <meta name="referrer" content="no-referrer">
  <title>${title}</title>
  <meta name="description" content="${summary}">
  <meta name="theme-color" content="#fbf7f0">
  <meta property="og:title" content="${title}">
  <meta property="og:description" content="${summary}">
  <meta property="og:image" content="${homepage}river.webp">
  <meta property="og:url" content="${homepage}${t('', 'zh.html')}">
  <meta property="og:type" content="website">
  <link rel="canonical" href="${homepage}${t('', 'zh.html')}">
  <link rel="alternate" hreflang="en" href="${homepage}">
  <link rel="alternate" hreflang="zh-CN" href="${homepage}zh.html">
  <link rel="alternate" hreflang="x-default" href="${homepage}">
  <link rel="icon" href="icon.png" type="image/png" sizes="64x64">
  <link rel="stylesheet" href="page.css">
  <script src="examples.js" defer></script>
</head>
<body>
  <div class="scene" aria-hidden="true"><img src="river.webp" width="2022" height="778" alt="" fetchpriority="high"></div>
  <header class="mast">
    ${brand}
    <nav aria-label="${t('Main', '导航')}">
      <a class="jump" href="#examples">${t('Examples','示例')}</a>
      <a href="#install">${t('Install', '安装')}</a>
      <a href="${repository}">GitHub ${icon('up')}</a>
      <a class="language" href="${t('zh.html','index.html')}" hreflang="${t('zh-CN','en')}" lang="${t('zh-CN','en')}">${icon('globe')}${t('中文','English')}</a>
    </nav>
  </header>
  <main>
    <section class="intro" aria-labelledby="name">
      <h1 id="name">Rillmark</h1>
      <p class="subtitle">${t('Markdown for Mac, formatted as you type.', '溪墨 · 在 Mac 上写 Markdown，边写边排版。')}</p>
      <div class="downloads" id="download">
        ${downloads.map(({url,file},i) => `<a href="${url}" download="${file}" class="download ${i?'intel':'apple'}">
          ${icon('down')}<span><small>${t('Download for','下载 Mac 版')}</small>${labels[i]}</span>
        </a>`).join('\n        ')}
      </div>
      <div class="meta">
        <a href="${repository}/releases">${t(`v${version} Preview`, `v${version} 预览版`)}</a>
        <span>macOS 13+<b> · DMG</b></span>
        <a class="chip-help" href="#install">${t('Which chip?', '该选哪一个？')}</a>
      </div>
    </section>

    <section id="examples" aria-label="${t('Markdown examples', 'Markdown 示例')}">
      <div class="window">
        <div class="titlebar">
          <div class="lights" aria-hidden="true"><i></i><i></i><i></i></div>
          <span class="filename">${icon('file')}<span id="file">${samples[0][0]}</span></span>
          <button id="toggle" aria-pressed="false" aria-controls="pages" hidden>
            <span>${icon('code')}${t('Source','源码')}</span><span>${icon('eye')}${t('Preview','预览')}</span>
          </button>
        </div>
        <div id="pages">
          ${samples.map(([file, label, hint, text],i) => `<article id="note-${i}" data-file="${file}" aria-label="${label}"${i?' hidden':''}>
            <div class="rendered">${render(text).replaceAll(/ style="text-align: (right|left)"/g,' class="$1"')}</div>
            <pre hidden><code>${escape(text)}</code></pre>
          </article>`).join('\n          ')}
        </div>
        <div class="switcher" role="group" aria-label="${t('Choose an example','切换示例')}" hidden>
          ${samples.map(([,label],i) => `<button aria-controls="note-${i}" aria-pressed="${!i}">${icon(['lines','math','table'][i])}${label}</button>`).join('\n          ')}
        </div>
      </div>
      <div class="hint" aria-live="polite">${samples.map(([, , hint],i)=>`<p${i?' hidden':''}>${hint}</p>`).join('')}</div>
    </section>

    <section id="install" aria-labelledby="guide">
      <div class="summary">
        <img src="mark.svg" width="94" height="94" alt="">
        <h2 id="guide">${t('Install on Mac', '在 Mac 上安装')}</h2>
        <p>${t('Requires macOS 13 or later. The app interface is currently in Simplified Chinese.', '需要 macOS 13 或更高版本。当前预览版的界面语言为简体中文。')}</p>
        <a class="external" href="${quick}">${shortcut} ${icon('up')}</a>
      </div>
      <div class="instructions">
        <ol>
          <li>
            <h3>${t('Check your chip', '查看芯片型号')}</h3>
            <p>${t('Open the Apple menu and choose <strong>About This Mac</strong>. If “Chip” shows an Apple M series, choose Apple silicon. If “Processor” shows Intel, choose Intel Mac.', '点开左上角的苹果菜单，选择<strong>关于本机</strong>。如果“芯片”一栏显示 Apple M 系列，选 Apple 芯片版。如果“处理器”一栏显示 Intel，选 Intel 芯片版。')}</p>
            <div class="files">${downloads.map(({url,file,bytes},i) => `<a href="${url}" download="${file}">${icon('down')} ${labels[i]} <small>${(bytes/1e6).toFixed(1)} MB</small></a>`).join('')}</div>
          </li>
          <li><h3>${t('Drag Rillmark to Applications', '拖入“应用程序”')}</h3>
            <p>${t('Open the downloaded .dmg file. Drag Rillmark onto the Applications folder, then eject the disk image.', '双击下载的 .dmg 文件，将 Rillmark 拖到右侧的“应用程序”文件夹，然后推出磁盘映像。')}</p>
          </li>
          <li><h3>${t('Open Rillmark', '打开溪墨')}</h3>
            <p>${t('Launch Rillmark from Applications. Apple hasn’t notarized this preview, so macOS may block the first launch. You can also ', '从“应用程序”打开 Rillmark。此预览版未经 Apple 公证，macOS 可能会阻止首次打开。你也可以')}<a href="${repository}/blob/main/docs/Build.md">${t('build from source', '从源码构建')}</a>${t('. Try a copy of your document first.', '。建议先用文档副本试用。')}</p>
          </li>
        </ol>
        <details>
          <summary>${t('Verify the downloads', '核对安装包')} <span>SHA-256</span> ${icon('plus')}</summary>
          <p>${t('Compare the SHA-256 of your DMG with the value below or on its release page. Both apps are ad hoc signed. The Intel build was tested under Rosetta on Apple silicon.', '请将 DMG 的 SHA-256 与下方或发布页上的校验值比对。两个版本均为临时签名。Intel 版已在 Apple 芯片的 Mac 上通过 Rosetta 测试。')}</p>
          ${downloads.map(({release,file,hash}) => `<div class="digest"><a class="external" href="${release}">${file} ${icon('up')}</a><code>${hash}</code></div>`).join('\n          ')}
        </details>
      </div>
    </section>
  </main>
  <footer class="mast">
    ${brand}
    <nav aria-label="${t('Resources','更多资源')}">
      <a href="${quick}">${shortcut}</a>
      <a href="${repository}/releases">${t('Releases','版本记录')}</a>
      <a href="${repository}">GitHub ${icon('up')}</a>
    </nav>
  </footer>
</body>
</html>
`;
}

// Use a new directory. Never copy a checkout or a previous output tree.
const pages = [page(false), page(true)];
mkdirSync(out);
for (const [name, contents] of [['.nojekyll', ''], ['index.html', pages[0]], ['zh.html', pages[1]]]) {
  writeFileSync(join(out,name), contents, {flag:'wx'});
}
for (const [source, name] of [['../mac/mark.svg','mark.svg'], ['../assets/Rillmark-64.png','icon.png'],
                              ['river.webp','river.webp'], ['page.css','page.css'], ['examples.js','examples.js']]) {
  copyFileSync(join(folder,source), join(out,name));
}
