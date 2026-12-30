import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {startPreedit} from './helpers/preedit.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const ime=await startPreedit(p);
  for(const dense of [false,true])for(const back of [false,true]){
    const left='\ufeff开篇\r\n\r\n### 流向 🌊',gap='\n\r\n- [x] ';
    const right='湖面 **微光**\r\n\r\n> 留下原文\n'+(dense?'\r\n下一节\r\n'.repeat(3500):'');
    const text=left+gap+right,edited=left+'平静的'+right;
    const a=left.slice(1).replaceAll('\r\n','\n').length,b=a+8;
    await p.evaluate(({text,at})=>{loadFile({name:'输入.md',text});draw(at)},{text,at:back?b:a});
    await k.press(back?'Shift+ArrowLeft':'Shift+ArrowRight');
    const selection=async()=>assert.deepEqual(await f.evaluate(el=>[active.start+el.selectionStart,
      active.start+el.selectionEnd,el.selectionDirection,el===document.activeElement,!!active.node.querySelector('.mac-live-task:checked')]),
      [a,b,back?'backward':'forward',true,true]);
    await selection();
    const original=await f.elementHandle();
    const heading=q('.inline-sheet h3'),top=(await heading.boundingBox()).y;
    const oldSheet=await q('.inline-sheet').elementHandle();
    await ime.compose('shui');
    assert.equal(await q('.inline-sheet h3 .mac-marked-text').count(),1);
    assert.equal(await q('.inline-sheet .mac-live-task').count(),0);
    await ime.compose('');
    await selection();
    assert.ok(await oldSheet.evaluate(el=>el===active.node.querySelector('.inline-sheet')));
    assert.equal(await q('.mac-marked-text').count(),0);
    for(const spelling of ['p','ping','pingjingde']){
      await ime.compose(spelling);
      assert.equal(await heading.textContent(),'流向 🌊'+spelling+'湖面 微光');
      assert.equal(await heading.locator('.mac-marked-text').textContent(),spelling);
      assert.equal(await heading.locator('strong').textContent(),'微光');
      assert.ok(Math.abs((await heading.boundingBox()).y-top)<1);
      assert.equal(await q('.inline-sheet .mac-text-selection').count(),0);
      assert.ok(await original.evaluate((el,text)=>el===document.activeElement&&el===active.field&&
        composing&&serialized()===text&&!dirty,text));
    }
    await ime.commit('平静的');
    const check=async(s,changed)=>assert.ok(await p.evaluate(({s,changed})=>
      !composing&&serialized()===s&&dirty===changed&&document.activeElement===active.field,{s,changed}));
    await check(edited,true);
    assert.equal(await q('.inline-sheet h3 strong').textContent(),'微光');
    await k.press('Meta+z');await check(text,false);await selection();
    await k.press('Meta+Shift+z');await check(edited,true);
    await k.press('Meta+z');await check(text,false);await selection();
    await k.insertText('安静的');await check(left+'安静的'+right,true);
  }
},{width:830,height:720});
console.log('Composing across paragraph markers keeps uncommitted candidates out of the document and restores selected tasks with a single undo');
