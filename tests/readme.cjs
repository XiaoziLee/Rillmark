// Run without a browser. Both front pages describe the published Mac
// archives, which can be older than the local Cargo package version.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync,existsSync}=require('node:fs');
const read=file=>readFileSync(file,'utf8');
const pages=['README.md','README.zh-CN.md'].map(read);
const launch=read('docs/Launch.md');
const project='https://github.com/XiaoziLee/Rillmark';
const version=launch.match(/\*\*(\d+\.\d+\.\d+)\*\*/)[1];

test('both README headers show the same high-resolution Mac app icon in light and dark mode',()=>{
  const file='docs/images/rillmark-icon.png';
  for(const [i,page] of pages.entries()){
    const header=page.slice(0,page.indexOf('<h1'));
    assert.deepEqual([...header.matchAll(/(?:src|srcset)="([^"]+)"/g)].map(m=>m[1]),[file]);
    assert.ok(header.includes(i?'alt="溪墨应用图标"':'alt="Rillmark app icon"'));
  }
  const png=readFileSync(file);
  assert.equal(png.subarray(1,4).toString(),'PNG');
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[512,512]);
  for(let p=8;p<png.length;p+=png.readUInt32BE(p)+12){
    assert.ok(['IHDR','sRGB','IDAT','IEND'].includes(png.toString('ascii',p+4,p+8)));
  }
});

test('both readmes lead to two separate published ZIPs and local language-specific artwork',()=>{
  for(const [index,page] of pages.entries()){
    const urls=Array.from(page.matchAll(/href="([^"]+\.zip)"/g),match=>match[1]);
    assert.deepEqual(urls,['arm64','x86_64'].map(arch=>
      project+'/releases/download/v'+version+'-macos-'+arch+'/Rillmark-'+version+'-macOS-'+arch+'.zip'));
    assert.ok(page.indexOf(urls[1])<page.indexOf('## '));
    assert.ok(page.includes(index?'href="README.md"':'href="README.zh-CN.md"'));
    const assets=Array.from(page.matchAll(/(?:src|srcset)="([^"]+)"/g),match=>match[1]);
    assert.equal(new Set(assets).size,46);
    for(const file of assets){
      if(file.startsWith('docs/mac-0.33.37/')){
        assert.match(file,/\/night-watch-(light|dark)(-narrow)?\.png$/);
        const png=readFileSync(file);
        assert.equal(png.readUInt32BE(16),file.includes('narrow')?784:1080);
        assert.ok(png.readUInt32BE(20)>=480);
        continue;
      }
      if(file.startsWith('docs/mac-0.33.36/')){
        assert.match(file,/\/shot-log-(light|dark)(-narrow)?\.png$/);
        const png=readFileSync(file);
        assert.equal(png.readUInt32BE(16),file.includes('narrow')?784:840);
        assert.ok(png.readUInt32BE(20)>500);
        continue;
      }
      if(file.startsWith('docs/mac-0.33.35/')){
        assert.match(file,/\/buoy-(light|dark)(-narrow)?\.png$/);
        const png=readFileSync(file);
        assert.equal(png.readUInt32BE(16),file.includes('narrow')?784:1544);
        assert.ok(png.readUInt32BE(20)>800);
        continue;
      }
      if(file.startsWith('docs/mac-0.33.34/')){
        assert.match(file,/\/drift-(light|dark)(-narrow)?\.png$/);
        const png=readFileSync(file);
        assert.equal(png.readUInt32BE(16),file.includes('narrow')?784:1544);
        assert.ok(png.readUInt32BE(20)>650);
        continue;
      }
      if(file.startsWith('docs/mac-0.33.33/')){
        assert.match(file,/\/garden-(light|dark)(-narrow)?\.png$/);
        const png=readFileSync(file);
        assert.equal(png.readUInt32BE(16),file.includes('narrow')?784:1544);
        assert.ok(png.readUInt32BE(20)>500);
        continue;
      }
      if(file.startsWith('docs/mac-0.33.32/')){
        assert.match(file,/\/bend-(light|dark)(-narrow)?\.png$/);
        const png=readFileSync(file);
        assert.equal(png.readUInt32BE(16),file.includes('narrow')?784:1544);
        assert.ok(png.readUInt32BE(20)>=400);
        continue;
      }
      if(file.startsWith('docs/mac-0.33.31/')){
        assert.match(file,/\/river-(light|dark)(-narrow)?\.png$/);
        const png=readFileSync(file);
        assert.equal(png.readUInt32BE(16),file.includes('narrow')?784:1544);
        assert.ok(png.readUInt32BE(20)>950);
        continue;
      }
      assert.match(file,/^docs\/(?:images\/[a-z-]+\.(?:png|webp)|mac-0\.33\.28\/(?:narrow|detail)(?:-dark)?\.png)$/);
      assert.ok(existsSync(file),file);
      if(file.endsWith('.webp'))assert.equal(file.includes('-en-'),index===0,file);
      if(file.startsWith('docs/mac-')){
        const png=readFileSync(file);
        assert.equal(png.readUInt32BE(16),file.includes('detail')?882:2268,file);
        assert.ok(png.readUInt32BE(20)>=700,file);
      }
    }
    const links=Array.from(page.matchAll(/\]\(([^)]+)\)/g),match=>match[1]);
    for(const dest of links){
      if(dest.startsWith(project+'/'))continue;
      assert.ok(dest.startsWith('docs/')&&existsSync(dest),dest);
    }
  }
});

test('both install guides and the launch report link to the same two Mac releases as the badges',()=>{
  const tags=['arm64','x86_64'].map(arch=>project+'/releases/tag/v'+version+'-macos-'+arch);
  for(const text of [read('docs/Quickstart.md'),read('docs/开始使用.md'),launch]){
    const links=Array.from(text.matchAll(/\]\(([^)]+\/releases\/tag\/[^)]+)\)/g),m=>m[1]);
    assert.deepEqual(links,tags);
  }
  const checksums=[...launch.matchAll(/ZIP SHA-256 for `([^`]+)`\n\n`([a-f0-9]{64})`/g)];
  assert.equal(checksums.length,2);
  assert.equal(new Set(checksums.map(m=>m[2])).size,2);
  for(const page of pages){
    const archives=[...page.matchAll(/href="[^"]+\/([^/"]+\.zip)"/g)].map(m=>m[1]);
    assert.deepEqual(archives,checksums.map(m=>m[1]));
  }
  const badge=readFileSync('docs/images/mac-preview.png');
  for(const [index,page] of pages.entries()){
    const mark=page.match(/src="docs\/images\/mac-preview\.png" width="(\d+)" alt="([^"]+)"/);
    assert.ok(mark);
    assert.ok(Math.abs(badge.readUInt32BE(16)/3-Number(mark[1]))<=1);
    assert.ok(mark[2].startsWith(index?version+' 试写版':'Preview '+version+' ·'));
    assert.ok(page.includes(index?'**下载版 '+version+'**':'**Downloads · '+version+'**'));
  }
});

test('the writing examples match the published downloads and sample files in both languages',()=>{
  const watch=read('docs/mac-0.33.37/Night-watch.md').split('\n>\n');
  assert.equal(watch.length,72);
  assert.equal(watch[48],'> **02:00** A faint light moves east.');
  assert.ok(watch[49].startsWith('> **02:10**'));
  const shots=read('docs/mac-0.33.36/River-day.md').split('\n').filter(line=>line.startsWith('1. '));
  assert.equal(shots.length,144);
  assert.equal(shots[64],'1. **10:40** · A cormorant spreads its wings');
  const drift=read('docs/mac-0.33.34/Drift.md');
  assert.ok(drift.includes('```javascript\nconst meters = 12;\nconst seconds = 3;\nconst speed = meters / seconds;\n```\n\nIts average speed'));
  const garden=read('docs/mac-0.33.33/Garden.md');
  assert.ok(garden.includes('Adding a path\n-------------\n'));
  assert.ok(garden.includes('$\\frac{[x+2]^2}{x^2}$'));
  const bend=read('docs/mac-0.33.32/Bend.md');
  assert.deepEqual(bend.split('\n').filter(line=>line.endsWith('[^map]')).map(line=>line.split('**')[1]),['dawn','dusk']);
  assert.equal(bend.split('[^map]:').length,2);
  assert.match(bend,/\*footbridge\* at mile 3\./);
  const note=read('docs/mac-0.33.27/Shadow.md');
  const icon=read('docs/images/Logo.md');
  const river=read('docs/images/River.md');
  assert.ok(river.includes('![River at dawn](./stream-light.png)'));
  assert.ok(river.includes('\\frac{(2x)^2}{x^2}'));
  assert.equal(icon.split('./stream-light.png').length,3);
  assert.ok(icon.includes('![River at 1x](./stream-light.png)'));
  assert.ok(existsSync('docs/images/stream-dark.png'));
  const row=note.split('\n').find(line=>line.startsWith('| Height per meter |'));
  assert.equal(row.split('|')[2].trim(),'$\\frac{\\sin\\theta}{\\cos\\theta}$');
  for(const [index,page] of pages.entries()){
    const heading=index?'动手试写':'Writing examples';
    const example=page.split('## '+heading+'\n')[1].split('\n## ')[0];
    for(const link of ['Night-watch.md','night-watch-light.png','02:00','02:10','**Shift+Return**','**⌘/**','A second light follows.'])
      assert.ok(example.split('<details>')[0].includes(link));
    for(const link of ['River-day.md','shot-log-light.png','10:40','`cormorant`','`heron`','**⌘D**','**⌘Z**','**⌘/**','`1.`',
      'Drift.md','drift-light.png','`speed`','**↓**','**↑**',
      'Off-course.md','buoy-light.png','\\frac{3}{5}=60\\%',
      'Garden.md','garden-light.png','### Adding a path','⌘3','⌘/','⌘Z',
      'Bend.md','bend-light.png','dawn','dusk','mile 3','mile 4','↩2',
      'River.md','River at dawn','Sunrise','./stream-dark.png','river-light.png'])
      assert.ok(example.split('<details>')[1].split('</details>')[0].includes(link));
    assert.ok(example.indexOf('<details>')<example.indexOf('Logo.md')&&example.indexOf('</details>')>example.indexOf('Shadow.md'));
    assert.ok(page.includes('href="#'+heading.toLowerCase().replace(' ','-')+'"'));
    for(const term of ['**'+version+'**','Logo.md','./stream-dark.png','docs/mac-0.33.30/picture.png','Tab','Height per meter','\\tan\\theta','⌘Z','Shadow.md','narrow.png','detail-dark.png'])
      assert.ok(example.includes(term),term);
    assert.ok(example.includes(index?'图片上方':'above the picture'));
    assert.ok(example.includes(index?'图下的路径':'path below it'));
    assert.ok(example.includes(index?'docs/构建与测试.md':'docs/Build.md'));
    assert.ok(example.includes(index?'连续输入':'in one go'));
    assert.ok(example.includes(index?'按一次 **⌘Z**':'**⌘Z** once'));
    assert.ok(!example.includes('/releases/download/'));
  }
});

test('Mac startup times on both pages match the five published samples in each row',()=>{
  const rows=launch.split('\n').filter(line=>line.startsWith('| ')&&line.includes('**'));
  assert.equal(rows.length,12);
  const medians=rows.map(row=>{
    const cells=row.split('|').map(s=>s.trim()).slice(2,-1);
    const samples=cells.slice(0,-1).map(Number);
    assert.equal(samples.length,5);
    assert.ok(samples.every(n=>Number.isInteger(n)&&n>0));
    const median=samples.sort((a,b)=>a-b)[2];
    assert.equal(cells.at(-1),'**'+median+'**');
    return median;
  });
  for(const page of pages){
    const results=Array.from(page.matchAll(/\| (\d+) ms \| (\d+) ms \|/g),m=>[Number(m[1]),Number(m[2])]);
    assert.deepEqual(results,[1,3,4,5].map(i=>[medians[i],medians[6+i]]));
    assert.ok(page.includes('**'+version+'**'));
  }
});
