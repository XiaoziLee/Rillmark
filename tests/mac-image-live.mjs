import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const requests=[];
  await p.route(/^https?:/,r=>{requests.push(r.request().url());return r.abort()});
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
    localStorage.setItem('rillmark.tab.formats','1');
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const pictures=q('.inline-sheet .inline-typeset-image');
  const stateOf=()=>p.evaluate(()=>[serialized(),dirty]);
  const selected=()=>f.evaluate(el=>[el.selectionStart,el.selectionEnd]);
  async function open(text,wait=false){
    await p.evaluate(async({text,wait})=>{
      sent.length=0;loadFile({name:'Moon.md',text});
      const c=document.createElement('canvas');c.width=48;c.height=28;
      window.readyImages=async()=>{
        for(const m of sent)if(m.op==='image')receiveImage(m.path,c.toDataURL());
        await Promise.all([...paper.querySelectorAll('img')].map(i=>i.decode()));
      };
      if(!wait)await readyImages();
      draw(blocks[0].end);
    },{text,wait});
  }
  const first='![🌙](./moon.png "night")',second='![🌙][moon]';
  const prose='在 **夜空** '+first+' 与 $x^2$ 之间 '+second+' 溪流';
  const text=prose+'\n\n[moon]: ./moon.png "night"';
  await open(text,true);
  assert.equal(await pictures.count(),2);
  await p.evaluate(()=>window.beforeImages=[...paper.querySelectorAll('.inline-sheet img')]);
  await k.type('abcd');
  await p.evaluate(()=>readyImages());
  assert.deepEqual(await p.evaluate(()=>[
    beforeImages.every(i=>i.isConnected&&i.width===48&&i.title==='night'&&i.alt==='🌙'),
    sent.filter(m=>m.op==='image').length,
    paper.querySelector('.inline-sheet strong')?.textContent,paper.querySelectorAll('.inline-sheet math').length
  ]),[true,1,'夜空',1]);
  assert.deepEqual(await stateOf(),[text.replace('溪流','溪流abcd'),true]);
  await k.press('Meta+z');assert.deepEqual(await stateOf(),[text,false]);

  await open(text);
  await pictures.nth(1).click();
  const at=prose.indexOf(second)+2;
  assert.deepEqual(await selected(),[at,at+2]);
  assert.equal(await pictures.count(),2);
  assert.equal(await q('.mac-picture-source').textContent(),second);
  assert.equal(await q('.inline-sheet .mac-text-selection').textContent(),'🌙');
  await k.insertText('月相');
  await k.press('Tab');
  assert.deepEqual(await selected(),[at+second.length-2,at+second.length-2]);
  assert.equal(await pictures.count(),2);
  assert.deepEqual(await pictures.evaluateAll(boxes=>boxes.map(b=>b.firstChild.alt)),['🌙','月相']);
  assert.deepEqual(await stateOf(),[text.replace(second,'![月相][moon]'),true]);
  await k.press('Meta+z');assert.deepEqual(await stateOf(),[text,false]);

  for(const prefix of ['### ','> ','- [x] ','- 周日\n- ','']){
    const block=prefix+'![](./moon.png) 正文 **粗体**';
    await open(block);
    await pictures.click();
    assert.deepEqual(await selected(),[prefix.length+2,prefix.length+2],prefix);
    await k.insertText('月影');
    assert.deepEqual(await stateOf(),[block.replace('![]','![月影]'),true]);
    await k.press('Tab');
    assert.equal(await pictures.locator('img').getAttribute('alt'),'月影');
    assert.equal(await q('.inline-sheet strong').textContent(),'粗体');
    await k.press('Meta+z');assert.deepEqual(await stateOf(),[block,false]);
  }
  const outer='前 ![未加载](https://example.invalid/moon.png) 后';
  await open(outer);
  await pictures.locator('.image-missing').click();
  assert.deepEqual(await selected(),[4,7]);
  assert.equal(await q('.inline-sheet .mac-link-address').textContent(),'https://example.invalid/moon.png');
  assert.deepEqual(await stateOf(),[outer,false]);
  assert.equal(await p.evaluate(()=>sent.some(m=>m.op==='image')),false);
  assert.deepEqual(requests,[]);
});
console.log('Mac inline pictures survive typing and late replies. Editing one label preserves sibling images and shared destinations');
