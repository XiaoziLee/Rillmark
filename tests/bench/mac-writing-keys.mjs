// A blank Mac draft. Use only keys and clicks until the save receipt.
import {test} from '../browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:raw=>sent.push(JSON.parse(raw))};
  });
  await p.emulateMedia({colorScheme:'light',reducedMotion:'reduce'});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(()=>rillNative({type:'opened',name:'平均速度.md',text:'',documentId:51}));
  const selected=()=>f.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd));
  const shot=async name=>{
    await p.waitForFunction(()=>!document.querySelector('#count').textContent.includes('统计')&&document.querySelector('#toast').hidden);
    await p.evaluate(async()=>{await document.fonts.ready;await new Promise(requestAnimationFrame)});
    assert.ok(await p.evaluate(()=>paper.scrollWidth<=paper.clientWidth));
    await p.screenshot({path:'test-results/keys-'+name+'.png',animations:'disabled'});
  };
  await f.focus();
  await k.type('###');await k.press('Space');await k.insertText('骑车去学校');
  await k.press('Enter');await k.type('>');await k.press('Space');
  await k.insertText('路上停了两分钟，算平均速度时要把这两分钟算进去吗？');
  await k.press('Enter');await k.press('Enter');
  await k.insertText('先记下路程和总时间');await k.press('Meta+d');
  assert.equal(await selected(),'时间');
  await k.press('Meta+b');await k.press('Meta+e');assert.equal(await selected(),'**时间**');
  await k.press('Meta+z');assert.equal(await selected(),'时间');
  await k.press('Meta+Shift+z');assert.equal(await selected(),'时间');
  await k.press('Meta+Alt+t');await q('#new-table [data-h="2"][data-w="3"]').hover();
  await q('.inline-sheet strong').waitFor();await shot('picker');await k.press('Escape');assert.equal(await selected(),'时间');
  await k.press('Meta+Alt+t');await q('#new-table [data-h="2"][data-w="3"]').click();
  for(const [i,cell] of ['路程','骑行','等红灯','4 千米','18 分钟','2 分钟'].entries()){
    if(i)await k.press('Tab');
    await k.insertText(cell);
  }
  await shot('table');
  await k.press('Meta+Shift+Enter');await k.press('Meta+Alt+b');
  const tex='\\bar{v}=\\frac{4}{(18+2)/60}=12';
  await k.type(tex);
  await q('.equation-preview mfrac').waitFor();await shot('math');
  await k.press('Meta+Enter');await k.insertText('从出发到到校共 20 分钟，平均速度是每小时 12 千米。');
  const result='### 骑车去学校\n\n> 路上停了两分钟，算平均速度时要把这两分钟算进去吗？\n\n先记下路程和总**时间**'+
    '\n\n| 路程 | 骑行 | 等红灯 |\n| --- | --- | --- |\n| 4 千米 | 18 分钟 | 2 分钟 |'+
    '\n\n$$\n'+tex+'\n$$\n\n从出发到到校共 20 分钟，平均速度是每小时 12 千米。';
  await k.press('Meta+/');assert.equal(await f.inputValue(),result);await k.press('Meta+/');
  await k.press('Meta+s');assert.equal(await p.evaluate(()=>sent.find(r=>r.op==='save')?.text),result);
  await p.evaluate(text=>{
    rillNative({type:'saved',name:'平均速度.md'});
    rillNative({type:'opened',name:'平均速度.md',text,documentId:52});
  },result);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[result,false]);
  assert.equal(await q('h3').first().textContent(),'骑车去学校');
  assert.equal(await q('#paper strong').textContent(),'时间');
  assert.equal(await q('td').last().textContent(),'2 分钟');
  assert.equal(await q('#paper mfrac').count(),1);await shot('read');
},{width:940,height:730});
console.log('Mac draft from typed heading and quote through selection, table, TeX, source, save payload and reload passed');
