import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const letters='戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥'.repeat(6);
  const formula=' $\\frac{x_\\alpha^\\beta}{y_\\Gamma^\\delta}$';
  for(const [prefix,token] of [['','&amp;'],['','&#x1F30A;'],['',':smile:'],['','--'],['','...'],['','\\*'],
      ['### ','&#x1F30A;'],['> ',':smile:'],['- [ ] ','&NotEqualTilde;']]){
    const text=prefix+'前文甲乙'+token+letters+formula;
    const at=prefix.length+2;
    const stops=await p.evaluate(async({text,at})=>{
      syntaxFeatures.smart=syntaxFeatures.emoji=true;
      loadFile({name:'Rows.md',text});draw(at);await document.fonts.ready;
      window.startField=active.field;
      const x=paper.querySelector('.inline-caret').getBoundingClientRect().left;
      const rows=new Map(),node=paper.querySelector('.inline-punctuation,.inline-alias').nextSibling;
      const range=new Range();
      for(let i=0;i<node.length;i++){
        range.setStart(node,i);range.setEnd(node,i+1);
        const b=range.getBoundingClientRect(),y=Math.round(b.top),d=Math.abs(b.left-x);
        if(!rows.has(y)||rows.get(y).d>d)rows.set(y,{pos:text.indexOf(node.data)+i,d});
      }
      return [...rows.values()].slice(1,3).map(o=>o.pos);
    },{text,at});
    assert.equal(stops.length,2);
    for(const [key,pos] of [['ArrowDown',stops[0]],['ArrowDown',stops[1]],['ArrowUp',stops[0]],
        ['ArrowUp',at],['ArrowDown',stops[0]]]){
      await k.press(key);
      assert.deepEqual(await f.evaluate(el=>[el===startField,el===document.activeElement,
        el.selectionStart,el.selectionEnd,dirty]),[true,true,pos,pos,false],prefix+token+' '+key);
    }
    assert.equal(await q('.inline-sheet .rm-frac-pair').count(),2);
    await k.insertText('新');
    const edit=text.slice(0,stops[0])+'新'+text.slice(stops[0]);
    assert.equal(await p.evaluate(()=>serialized()),edit);
    await k.press('Meta+z');
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,false]);
    await k.press('Meta+Shift+z');
    assert.equal(await p.evaluate(()=>serialized()),edit);
  }
},{width:372,height:780});
console.log('Mac arrows cross displayed aliases, escapes and entities at the painted column beside Greek fractions');
