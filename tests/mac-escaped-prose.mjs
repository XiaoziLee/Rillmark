import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:s=>sent.push(JSON.parse(s))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,at)=>p.evaluate(({text,at})=>{
    sent.length=0;loadFile({name:'Bay.md',text});if(at!=null)draw(at);
  },{text,at});
  const stateNow=()=>p.evaluate(()=>[serialized(),dirty]);
  const prose=':smile: 🌊 \\*晨光\\* \\#岸 \\:smile: 终点 **海湾** \\(\\frac{1}{2}\\) [\\[潮\\]](a.md)';
  for(const prefix of ['','### ','> ','- [x] ','- 先行\n- ']){
    const line=prefix+prose,text='\ufeff'+line+'\r\n\r\nSecond.';
    await open(text);
    const point=await q('#paper strong').first().evaluate(el=>{
      const node=el.previousSibling,at=node.data.indexOf('终');
      const r=new Range();r.setStart(node,at);r.setEnd(node,at+1);
      const b=r.getBoundingClientRect();return [b.left+b.width*.15,b.top+b.height/2];
    });
    await p.mouse.click(...point);
    assert.equal(await f.evaluate(e=>active.start+e.selectionStart),line.indexOf('终'),line);
    const sheet=q('.inline-sheet');
    assert.equal(await sheet.locator('mfrac').count(),1);
    assert.equal(await sheet.locator('strong').textContent(),'海湾');
    assert.equal(await sheet.locator('a').textContent(),'[潮]');
    assert.ok((await sheet.textContent()).includes('🌊 *晨光* #岸 :smile: 终点'));
    await k.insertText('新');
    assert.deepEqual(await stateNow(),[text.replace('终','新终'),true]);
    await k.press('Meta+z');assert.deepEqual(await stateNow(),[text,false]);
  }
  const line='🌊 \\*潮\\* 尾 $\\lambda_\\pm$ \x60\\#\x60';
  await open(line,line.length);
  const marks=q('.inline-sheet .inline-punctuation');
  assert.deepEqual(await marks.allTextContents(),['*','*']);
  await marks.first().click();
  const index=line.indexOf('*');
  assert.equal(await f.evaluate(el=>el.selectionStart),index);
  assert.ok((await q('.inline-sheet').textContent()).includes('\\*潮*'));
  await k.press('Delete');
  const edited=line.slice(0,index)+line.slice(index+1);
  assert.deepEqual(await stateNow(),[edited,true]);
  await k.press('Meta+z');assert.deepEqual(await stateNow(),[line,false]);
  await k.press('Meta+Shift+z');assert.deepEqual(await stateNow(),[edited,true]);
  await k.press('Meta+s');
  assert.equal(await p.evaluate(()=>sent.filter(m=>m.op==='save').at(-1).text),edited);
  await open('\\# 海',3);
  assert.equal(await q('.inline-sheet').textContent(),'# 海');
  assert.equal(await q('#paper h1').count(),0);
});
console.log('Escaped punctuation retains exact source offsets, adjacent styles and TeX through click, delete, history and save');
