import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const first='先记录窗边最亮的地方',second='再看看阴影里的细节';
  for(const editing of [true,false]){
    for(const [indent,where] of [['','upper'],['','lower'],['','right'],['','rule'],['> ','lower'],['> ','rule']]){
      const text='> '+first+'\n>\n> '+indent+second;
      const at=text.indexOf(second);
      await p.evaluate(({text,editing})=>{
        loadFile({name:'窗边.md',text});
        if(editing)draw(3);
      },{text,editing});
      const lines=q(editing?'.mac-quote-line':'#paper blockquote p');
      const a=await lines.first().boundingBox(),b=await lines.last().boundingBox();
      const rule=await q('#paper blockquote').last().boundingBox();
      const gap=b.y-a.y-a.height;
      assert.ok(gap>3);
      await p.mouse.click(where==='rule'?rule.x+1:b.x+(where==='right'?b.width-16:72),
        where==='rule'?b.y+b.height/2:a.y+a.height+gap*(where==='upper'?.25:.75));
      assert.deepEqual(await f.evaluate(el=>[el.selectionStart,el===document.activeElement,dirty]),
        [at,true,false],JSON.stringify({editing,indent,where}));
      assert.equal(await q('.inline-sheet').count(),1);
      await k.type('x');
      assert.equal(await p.evaluate(()=>serialized()),text.replace(second,'x'+second));
      await k.press('Meta+z');
      assert.deepEqual(await p.evaluate(()=>[serialized(),dirty,active.field.selectionStart]),[text,false,at]);
    }
  }
  // The renderer omits the trailing empty quote. Newline text nodes
  // in its HTML must not consume the source of the two identical lines.
  const tail='> 重复的行\n> 重复的行\n>\n> ';
  assert.deepEqual(await p.evaluate(text=>{
    loadFile({name:'重复.md',text});
    const b=blocks[0],p=b.node.querySelector('blockquote p');
    return [sourceOffset(b,p.firstChild,1),sourceOffset(b,p.lastChild,2)];
  },tail),[tail.indexOf('重复')+1,tail.lastIndexOf('重复')+1]);
});
console.log('Clicking a Mac quote gutter or the space between paragraphs edits the next visible text in reader and editor');
