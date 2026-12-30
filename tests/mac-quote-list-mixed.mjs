import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=text=>p.evaluate(text=>loadFile({name:'观测.md',text}),text);
  const check=async(text,pos,changed=true)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),active.start+el.selectionStart,active.start+el.selectionEnd,
    document.activeElement===el,dirty]),[text,pos,pos,true,changed]);
  const tags=()=>p.evaluate(()=>Array.from(paper.querySelectorAll('ul,ol,li'),el=>
    el.localName==='ol'?'ol'+el.start:el.localName).join(' '));
  for(const prefix of ['> ','> > ']){
    const quoted=text=>text.split('\n').map(s=>s?prefix+s:prefix.trimEnd()).join('\n');
    const base=quoted('### 观测\n\n- 河岸\n  1. 记数🌱\n  2. 记数🌱\n  3. 复核\n- 河口\n\n收尾');
    await open(base);const layout=await tags();
    assert.equal(layout,'ul li ol1 li li li li');
    await q('ol li').nth(1).click();await k.press('Meta+ArrowRight');
    const pos=base.lastIndexOf('🌱')+2;
    await check(base,pos,false);assert.equal(await tags(),layout);
    assert.equal(await q('.mac-structured li ol .inline-caret').count(),1);
    await k.press('Enter');
    const next=base.replace('  3. 复核','  3. \n'+prefix+'  4. 复核');
    const at=next.indexOf('  3. ')+5;
    await check(next,at);
    await k.press('Meta+z');await check(base,pos,false);
    await k.press('Meta+Shift+z');await check(next,at);
    await k.insertText('测温');
    await check(next.replace('3. ','3. 测温'),at+2);
    await k.press('Escape');
    assert.deepEqual(await q('ol li').allTextContents(),['记数🌱','记数🌱','测温','复核']);

    const other=quoted('10. 任务\n    - [x] 采样\n    - [ ] 记时\n11. 返回\n\n- 独立项');
    await open(other);const original=await tags();
    assert.equal(original,'ol10 li ul li li li ul li');
    const end=other.indexOf('记时')+2;
    await p.evaluate(end=>draw(end),end);
    assert.equal(await tags(),original);
    await k.press('Control+x');await check(other.replace('[ ]','[x]'),end);
    await k.press('Enter');await k.insertText('回收');
    const fresh=other.replace('[ ]','[x]').replace('记时','记时\n'+prefix+'    - [ ] 回收');
    await check(fresh,fresh.indexOf('回收')+2);
    assert.deepEqual(await q('.mac-live-task').evaluateAll(boxes=>boxes.map(b=>b.checked)),[true,true,false]);
    await k.press('Meta+z');await k.press('Meta+z');await k.press('Meta+z');await check(other,end,false);

    for(const [rows,expected] of [
      ['- 河岸\n\n  9. 起点\n  10. 终点\n- 河口','ul li ol9 li li li'],
      ['- 河岸\n  1. 读数\n  * 备注\n- 末项','ul li ol1 li ul li li'],
      ['- 河岸\n  1. 读数\n  2. 记录\n\n  备注\n\n  9. 补记','ul li ol1 li li ol9 li'],
      ['1. 甲\n   - 乙\n     1. 丙\n2. 丁','ol1 li ul li ol1 li li']
    ]){
      const note=quoted(rows);
      await open(note);assert.equal(await tags(),expected);
      await p.evaluate(at=>draw(at),note.length);
      assert.equal(await tags(),expected);await check(note,note.length,false);
      await k.insertText('🌿');await check(note+'🌿',note.length+2);
      assert.equal(await tags(),expected);
    }
  }
});
console.log('Quoted mixed lists retain their marker groups, distinct targets and exact quote depth');
