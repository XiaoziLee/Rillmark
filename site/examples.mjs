// Examples are rendered at build time by the same Markdown engine as the Mac app.
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {version} from './release.mjs';

export function renderer(root) {
  const manifest = readFileSync(join(root, 'Cargo.toml'), 'utf8');
  if (!manifest.split('\n').includes(`version = "${version}"`)) {
    throw Error(`Build examples from the ${version} release snapshot`);
  }
  const path = join(root, 'target/wasm32-unknown-unknown/release/rillmark.wasm');
  const core = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(path))).exports;
  return text => {
    const data = Buffer.from(JSON.stringify({op: 'render', inline: true, text}));
    const address = core.input(data.length);
    new Uint8Array(core.memory.buffer, address, data.length).set(data);
    const ptr = core.execute();
    const reply = JSON.parse(Buffer.from(core.memory.buffer, ptr, core.length()));
    if (reply.error) throw Error(reply.error);
    const html = reply.ok.map(block => block.html).join('\n').trim();
    if (!html.startsWith('<h1>') || /<(?:img|a|script|style|iframe)\b| on\w+=/i.test(html)) {
      throw Error('Only local typeset text belongs in the samples');
    }
    return html;
  };
}

export function examples(zh) {
  return zh ? [
    ['山谷.md', '写作', '输入 <kbd>###</kbd> 再按空格，开始写三级标题。', `# 山谷里的回声

我在溪边拍了一下手。**两秒后**，对岸的石壁也拍了一下。

> 一声在这里，另一声在河的那边。

### 溪边笔记

站到下游的木桥上，再听一次回声。`],
    ['回声.md', '公式', '在 Rillmark 里点一下分式，就能修改 TeX 公式。', String.raw`# 石壁有多远？

声音来回用了 **2 秒**。按声速每秒 340 米估算，

$$
d = \frac{340 \times 2}{2} = 340\,\mathrm{m}
$$

从岸边到石壁是单程，所以要除以二。`],
    ['记录.md', '表格', '在最后一个单元格按 <kbd>Tab</kbd>，表格会多出一行。', `# 沿溪测量

在三个地方停下来，记下听到回声的时间。

| 地点 | 回声用时 | 距离 |
| :--- | ---: | ---: |
| 木桥 | 1 秒 | 170 米 |
| 河岸 | 2 秒 | 340 米 |
| 渡口 | 3 秒 | 510 米 |`],
  ] : [
    ['Valley.md', 'Writing', 'Type <kbd>###</kbd> and press <kbd>Space</kbd> to start a heading.', `# Echo in the Valley

I clap once. **Two seconds later**, the cliff claps back.

> One sound here, another on the far side of the river.

### Field notes

Walk downstream to the wooden bridge and listen again.`],
    ['Echo.md', 'Equations', 'Click the fraction in Rillmark to edit its TeX in place.', String.raw`# How far is the cliff?

The echo takes **two seconds** to return. Sound travels at 340 m/s.

$$
d = \frac{340 \times 2}{2} = 340\,\mathrm{m}
$$

Divide by two because the sound makes the trip twice.`],
    ['Distances.md', 'Tables', 'Press <kbd>Tab</kbd> in the last cell to add a row.', `# Along the river

We timed the echo at three stops along the bank.

| Location | Echo time | Distance |
| :--- | ---: | ---: |
| Bridge | 1 s | 170 m |
| Riverbank | 2 s | 340 m |
| Ferry | 3 s | 510 m |`],
  ];
}
