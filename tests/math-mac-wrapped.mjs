import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,pos)=>p.evaluate(({text,pos})=>{loadFile({name:'多行.md',text});draw(pos)},{text,pos});
  const prefix='动能与速度\n\n',suffix='\n\n> 再看第二行';
  for(const [left,right] of [['$$\n','\n$$'],['$$','$$'],['\\[\n','\n\\]'],['~~~ math\n','\n~~~']]){
    const body='E=mc^2+\nv^2+1',value=left+body+right,source=prefix+value+suffix;
    for(const up of [true,false]){
      const pos=left.length+(up?2:body.length-2);
      await open(source,prefix.length+pos);
      // Inspect before the event loop gets a turn. A delayed jump can
      // send a fast subsequent character straight into the closing $$.
      const result=await f.evaluate((el,key)=>{
        const e=new KeyboardEvent('keydown',{bubbles:true,cancelable:true,key});
        el.dispatchEvent(e);
        return [e.defaultPrevented,active.field.value,active.field.selectionStart,dirty];
      },up?'ArrowUp':'ArrowDown');
      const to=result[2];
      assert.deepEqual(result,[true,up?'动能与速度':'> 再看第二行',up?to:3,false]);
      if(up)assert.ok(to>0&&to<5);
      await k.insertText('甲');assert.equal(await p.evaluate(()=>serialized()),
        up?source.slice(0,to)+'甲'+source.slice(to):source.replace('再看','再甲看'));
      await open(source,prefix.length+pos);
      await k.press(up?'ArrowDown':'ArrowUp');
      assert.equal(await f.inputValue(),value);
      assert.equal(await f.evaluate(el=>el.selectionStart>el.value.indexOf('+')),up);
    }
  }
  await p.setViewportSize({width:350,height:650});
  const body='x + '.repeat(24)+'1',value='$$\n'+body+'\n$$',source=prefix+value+suffix;
  for(const up of [true,false]){
    const pos=3+Math.floor(body.length/2);
    await open(source,prefix.length+pos);
    await k.press(up?'ArrowUp':'ArrowDown');assert.equal(await f.inputValue(),value);
    const caret=await f.evaluate(el=>el.selectionStart);
    assert.ok(up?caret<pos&&caret>=3:caret>pos&&caret<=body.length+3);
    await k.press('Shift+'+(up?'ArrowUp':'ArrowDown'));assert.equal(await f.inputValue(),value);
    assert.equal(await p.evaluate(()=>serialized()),source);
  }
});
console.log('Mac block math leaves on the outer visible row without delaying typing or stealing native wrapped lines');
