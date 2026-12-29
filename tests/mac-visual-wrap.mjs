import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const letters='甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥';
  const open=(text,pos)=>p.evaluate(({text,pos})=>{loadFile({name:'窄栏.md',text});draw(pos)},{text,pos});
  const check=async(text,pos)=>{
    assert.deepEqual(await f.evaluate(el=>[el.selectionStart,el.selectionEnd,document.activeElement===el,dirty]),
      [pos,pos,true,false],text.slice(0,22));
  };
  const type=async(text,pos)=>{
    await k.insertText('新');
    assert.equal(await p.evaluate(()=>serialized()),text.slice(0,pos)+'新'+text.slice(pos));
    await k.press('Meta+z');assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
  };
  const link='甲[乙丙](https://example.org/'+'a'.repeat(130)+')';
  for(const prefix of ['','### ','> ','- [ ] ']){
    const text=prefix+link+letters.repeat(6),pos=prefix.length+link.length+2;
    await open(text,pos);
    // Read the line centers and nearest columns directly from WebKit.
    // The link address occupies multiple lines in the native textarea.
    const stops=await p.evaluate(pos=>{
      const cursor=paper.querySelector('.inline-caret'),node=cursor.nextSibling;
      const x=cursor.getBoundingClientRect().left,rows=new Map(),range=document.createRange();
      for(let i=0;i<node.length;i++){
        range.setStart(node,i);range.setEnd(node,i+1);
        const rect=range.getBoundingClientRect(),y=Math.round(rect.top),d=Math.abs(rect.left-x);
        if(!rows.has(y)||d<rows.get(y).d)rows.set(y,{d,pos:pos+i});
      }
      return [...rows.values()].slice(0,3).map(r=>r.pos);
    },pos);
    assert.equal(stops.length,3);assert.equal(stops[0],pos);
    for(const i of [1,2,1,0]){
      const up=await f.evaluate((el,n)=>el.selectionStart>n,stops[i]);
      await k.press(up?'ArrowUp':'ArrowDown');await check(text,stops[i]);
    }
    await k.press('ArrowDown');await type(text,stops[1]);
  }
  for(const [head,sep] of [['> ','\n>\n> '],['- [ ] ','\n- [x] '],['1. ','\n2. ']]){
    const plain=letters.slice(0,8),rich='甲**乙丙**'+plain.slice(3);
    const text=head+plain+sep+rich+sep+plain;
    const a=head.length+5,b=text.indexOf(rich)+9,c=text.lastIndexOf(plain)+5;
    await open(text,a);
    for(const [name,at] of [['ArrowDown',b],['ArrowDown',c],['ArrowUp',b],['ArrowUp',a]]){
      await k.press(name);await check(text,at);
    }
    await k.press('ArrowDown');await type(text,b);
  }
},{width:372,height:810});
console.log('Mac vertical arrows traverse wrapped projected text and structured rows without counting hidden addresses');
