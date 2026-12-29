import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const letters='甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥',body='a+b+c+d+e+f+g+h';
  const formula='$$\n'+body+'\n$$',two='$$\n'+body+'\n+i+j+k+l+m+n+o\n$$';
  const open=(text,at)=>p.evaluate(({text,at})=>{loadFile({name:'上下移动.md',text});draw(at)},{text,at});
  const check=async(value,pos)=>assert.deepEqual(await f.evaluate(el=>[
    el.value,el.selectionStart,el.selectionEnd,el===document.activeElement,dirty]),[value,pos,pos,true,false]);
  const keys=async(...names)=>{for(const name of names)await k.press(name)};
  const edit=async(text,pos)=>{
    await k.insertText('Ω');
    assert.equal(await p.evaluate(()=>serialized()),text.slice(0,pos)+'Ω'+text.slice(pos));
    await k.press('Meta+z');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  };
  for(const prefix of ['', '### ', '> ', '- [ ] ']){
    const row=prefix+letters,text=row+'\n\n'+formula+'\n\n'+row;
    for(const up of [true,false]){
      const at=prefix.length+(up?3:12),start=up?text.length-row.length:0;
      await open(text,start+at);
      await keys(up?'ArrowUp':'ArrowDown');
      await check(formula,up?3+body.length:3);
      await keys(up?'ArrowDown':'ArrowUp');
      await check(row,at);await edit(text,start+at);
    }
  }
  for(const middle of [[formula],[two],[formula,two],[two,'短',formula]]){
    const text=[letters,...middle,letters].join('\n\n');
    for(const up of [true,false]){
      const col=up?3:12,end=text.length-letters.length;
      await open(text,(up?end:0)+col);
      const n=1+middle.reduce((n,v)=>n+(v===two?2:1),0);
      await keys(...Array(n).fill(up?'ArrowUp':'ArrowDown'));
      await check(letters,col);
      await edit(text,(up?0:end)+col);
    }
  }
  // A non-vertical action belongs to the TeX editor. Match a fresh direct
  // exit from the new TeX position instead of hard-coding a font width.
  const text=[letters,formula,letters].join('\n\n'),start=text.indexOf(body)+body.length;
  for(const mode of ['left','edit','pointer']){
    await open(text,start-(mode==='left'?1:0));await keys('ArrowDown');
    const actual=await f.evaluate(el=>el.selectionStart);
    assert.ok(actual>3);
    await open(text,text.length-letters.length+3);await keys('ArrowUp');
    if(mode==='left')await keys('ArrowLeft');
    if(mode==='edit'){await k.insertText('Ω');await keys('Backspace')}
    if(mode==='pointer')await f.dispatchEvent('pointerdown');
    await keys('ArrowDown');
    assert.equal(await f.inputValue(),letters);
    assert.equal(await f.evaluate(el=>el.selectionStart),actual,mode);
    assert.equal(await p.evaluate(()=>serialized()),text);
  }
});
console.log('Mac vertical arrows keep the original prose column through TeX, resetting it for editing and pointing');
