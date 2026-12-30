import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.ipc={postMessage(){}};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const tex='\\frac{x_\\alpha}{y^\\beta}+'+'x+'.repeat(80)+'x';
  const term='$'+tex+'$';
  const stable=()=>p.evaluate(()=>strips.map(box=>[box.isConnected,box.scrollLeft]));
  async function open(text,pos){
    return p.evaluate(async({text,pos})=>{
      loadFile({name:'Water.md',text});draw(pos);await document.fonts.ready;
      window.strips=[...paper.querySelectorAll('.inline-sheet .mac-math-strip')];
      strips.forEach((box,i)=>box.scrollLeft=210+i*85);
    },{text,pos});
  }
  for(const prefix of ['### ','> ','> > ','- [ ] ','- first\n  - child ','> 1. ']){
    const text=prefix+'Before '+term+' after';
    await open(text,prefix.length);
    assert.deepEqual(await stable(),[[true,210]],prefix);
    await k.insertText('潮🌊');
    await k.press('ArrowRight');
    assert.deepEqual(await stable(),[[true,210]],prefix);
    assert.equal(await p.evaluate(()=>serialized()),prefix+'潮🌊Before '+term+' after');
    await k.press('Meta+z');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  }

  // Both formulas look identical. The second checkbox and its formula
  // must get new source addresses even though their DOM ancestors survive.
  const tasks='- [ ] First '+term+'\n- [ ] Second '+term;
  await open(tasks,tasks.indexOf('First'));
  await k.insertText('☀️ 晨 ');
  assert.deepEqual(await stable(),[[true,210],[true,295]]);
  await q('.mac-live-task').last().click();
  const edited=tasks.replace('First','☀️ 晨 First').replace('[ ] Second','[x] Second');
  assert.equal(await p.evaluate(()=>serialized()),edited);
  assert.deepEqual(await stable(),[[true,210],[true,295]]);
  await q('.inline-sheet .mac-math-strip').last().click({position:{x:40,y:14}});
  assert.deepEqual(await f.evaluate(t=>[t.selectionStart,t.value.slice(t.selectionStart,t.selectionEnd)]),
    [edited.lastIndexOf(tex),tex]);
  await k.insertText('z_\\Omega');
  assert.equal(await p.evaluate(()=>serialized()),edited.slice(0,edited.lastIndexOf(tex))+'z_\\Omega$');
  await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),edited);

  // Different hierarchy, tag or formula must create a fresh layout.
  const quote='> Morning '+term;
  await open(quote,quote.length);
  await f.fill('### Morning '+term);
  assert.equal(await q('.inline-sheet h3 math').count(),1);
  assert.equal((await stable())[0][0],false);
  await f.fill('### Morning $\\frac{1}{2}$');
  assert.equal(await q('.inline-sheet mfrac').textContent(),'12');
},{width:450,height:790});

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;window.sent=[];
    window.ipc={postMessage:raw=>sent.push(JSON.parse(raw))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const img='![月](./moon.png)',line='> - 星 '+img+' $x^2$\n> - 月 '+img+' $x^2$';
  await p.evaluate(async text=>{
    loadFile({name:'Moon.md',text});
    const canvas=document.createElement('canvas');canvas.width=64;canvas.height=24;
    for(const m of sent)if(m.op==='image')receiveImage(m.path,canvas.toDataURL());
    draw(text.indexOf('星'));
    window.kept=[...paper.querySelectorAll('.inline-sheet img,.inline-sheet msup')];
    await Promise.all(kept.filter(n=>n.localName==='img').map(n=>n.decode()));
  },line);
  await k.insertText('夜晚🌙');
  assert.deepEqual(await p.evaluate(()=>kept.map(n=>n.isConnected)),[true,true,true,true]);
  await q('.inline-sheet img').last().click();
  const after=line.replace('星','夜晚🌙星');
  assert.deepEqual(await f.evaluate(t=>[t.selectionStart,t.value.slice(t.selectionStart,t.selectionEnd)]),
    [after.lastIndexOf(img)+2,'月']);
  await k.insertText('月光');
  assert.equal(await p.evaluate(()=>serialized()),after.replace('月 ![月]','月 ![月光]'));
  await k.press('Meta+z');assert.equal(await p.evaluate(()=>serialized()),after);
});
console.log('Mac structured edits preserve each scrolled formula while updating checkbox handlers and source positions');
