import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {startPreedit} from './helpers/preedit.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const ime=await startPreedit(p);
  for(const [first,selected,last,selector] of [
    ['> **上游** ', '从 *太阳* 到', ' *海面*', 'blockquote'],
    ['- [x] **上游** ', '前\n- [ ] 中\n- [x] 后', ' *海面*\n- [ ] 继续', 'li:first-child'],
    ['### **上游** ', '甲\n\n- [ ] 乙', ' *海面*\n  - [x] 波纹\n    - [ ] 细节\n- [x] 暮色', 'h3'],
    ['> **上游** ', '甲\n> > 乙\n> 丙', ' *海面*', 'blockquote'],
    ['### **上游** ', '甲\n\n> 照片\n\n- [x] 乙', ' *海面*', 'h3'],
    ['**上游** ', '甲\n\n## 乙', ' *海面*', '.inline-sheet'],
    ['### **上游** ', '**甲** 和 *乙*', ' *海面* $x^2$', 'h3']
  ]){
    const text=first+selected+last,a=first.length,b=a+selected.length;
    await p.evaluate(({text,a,b})=>{
      state.inline=true;loadFile({name:'写作.md',text});draw(a,b,{keepRange:true});editCommands.orient('backward');
    },{text,a,b});
    const field=await f.elementHandle();
    const frozen=await q('.inline-sheet').elementHandle();
    const before=async()=>{
      assert.ok(await p.evaluate(text=>!dirty&&!composing&&serialized()===text,text));
      assert.deepEqual(await f.evaluate(el=>[active.start+el.selectionStart,active.start+el.selectionEnd,el.selectionDirection]),
        [a,b,'backward']);
      assert.equal(await q('.inline-sheet .mac-marked-text').count(),0);
    };
    await before();
    for(const data of ['c','chuan','<b>','**未定**']){
      await ime.compose(data);
      const row=q(selector==='.inline-sheet'?selector:'.inline-sheet '+selector).first();
      assert.equal(await row.locator('.mac-marked-text').count(),1,text);
      assert.equal(await row.locator('.mac-marked-text').textContent(),data);
      assert.equal(await row.locator('.mac-marked-text *').count(),0);
      assert.equal(await row.locator('strong').textContent(),'上游');
      assert.equal(await row.locator('em').textContent(),'海面');
      assert.equal(await q('.inline-sheet .mac-text-selection').count(),0);
      if(last.endsWith('$'))assert.equal(await row.locator('math msup').count(),1);
      if(first.startsWith('-'))assert.deepEqual(await q('.inline-sheet li').evaluateAll(rows=>rows.map(row=>row.querySelector('input').checked)),[true,false]);
      if(last.includes('波纹')){
        assert.equal(await q('.inline-sheet ul ul li').textContent(),'细节');
        assert.deepEqual(await q('.inline-sheet li input').evaluateAll(items=>items.map(i=>i.checked)),[true,false,true]);
      }
      assert.ok(await field.evaluate((el,text)=>el===document.activeElement&&el===active.field&&composing&&
        serialized()===text&&!dirty,text));
    }
    await ime.compose('');await before();
    assert.ok(await frozen.evaluate(sheet=>sheet===active.node.querySelector('.inline-sheet')));
    await ime.compose('chuan');await ime.commit('船');
    assert.equal(await p.evaluate(()=>serialized()),first+'船'+last);
    await k.press('Meta+z');await before();
  }
});
console.log('IME previews join visible Markdown at whole run boundaries and restore the original sheet on cancellation');
