import {test} from './browser.mjs';
import assert from 'node:assert/strict';

// A focused 4 KiB fragment survives virtualisation. Moving to its logical
// neighbour must not use the next still-mounted DOM node as an offset.
await test(async(p,k)=>{
  for(const mode of ['source','rendered','dense'])for(const [left,blank] of [[false,false],[true,false],[false,true]]){
    const at=left?24576:4096;
    const body='x'.repeat(at)+(blank?' '.repeat(44000)+'y'.repeat(14000):'y'.repeat(38000));
    await p.evaluate(async({body,at,mode,left})=>{
      if(mode==='dense')loadFile({name:'段落.md',text:body+'\n\n段落'.repeat(3000)});
      else await webOpen(new File([body,'z'.repeat(2500000)],'离屏.md'));
      if(mode==='source')toggleSource();
      draw(at,at,{left:!left});
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      scrollPane.scrollTop=left?0:12000;
    },{body,at,mode,left});
    await p.waitForFunction(left=>{
      const i=blocks.indexOf(active?.block);
      return left?blocks[i-1]?.end<active?.start:blocks[i+1]?.start>active?.end;
    },left);
    const position=()=>p.evaluate(()=>[active?.start,active?.end,active?.start+active?.field?.selectionStart,dirty]);
    assert.deepEqual(await position(),[left?at:at-4096,left?at+4096:at,at,false],mode);
    if(blank){
      // Even if the only intervening characters are spaces, this is a
      // single physical line, never an inter-paragraph separator.
      await k.press('Delete');
      assert.ok(await p.evaluate(({body,at})=>state.text.startsWith(body.slice(0,at)+body.slice(at+1)),{body,at}));
      await k.press('Control+z');
      await p.waitForFunction(()=>!dirty&&!!active?.field);
      continue;
    }
    await k.press(left?'ArrowLeft':'ArrowRight');
    assert.deepEqual(await position(),[left?at-4096:at,left?at:at+4096,at,false],mode);
    await k.insertText('插入');
    assert.ok(await p.evaluate(({body,at})=>state.text.startsWith(body.slice(0,at)+'插入'+body.slice(at)),{body,at}));
    await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&!!active?.field);
  }
});
