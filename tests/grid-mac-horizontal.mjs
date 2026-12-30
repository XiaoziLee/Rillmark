import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const table='| t | Rate |\r\n| --- | ---: |\n| a | 🌊\\|岸 |\r\n|  | e\u0301cole |\n';
  const cell=q('#paper .grid-editor input:focus');
  const expect=async(row,col,value,at,end=at)=>{
    assert.deepEqual(await p.evaluate(()=>{
      const el=document.activeElement;
      return [+el.dataset.row,+el.dataset.col,el.value,el.selectionStart,el.selectionEnd];
    }),[row,col,value,at,end]);
  };
  const move=(start,end=start)=>cell.evaluate((el,[a,b])=>el.setSelectionRange(a,b),[start,end]);
  for(const prefix of ['','Memo.\n\n'.repeat(4100)]){
    const source='\ufeff'+prefix+table;
    const same=async(text=source)=>{
      assert.ok(await p.evaluate(({text,edited})=>serialized()===text&&dirty===edited,
        {text,edited:text!==source}));
    };
    await p.evaluate(text=>loadFile({name:'Measurements.md',text}),source);
    await k.press('Meta+End');await expect(2,1,'e\u0301cole',6);
    await k.press('ArrowRight');await expect(2,1,'e\u0301cole',6);await same();
    await move(0);await k.press('ArrowLeft');await expect(2,0,'',0);
    await k.press('ArrowLeft');await expect(1,1,'🌊|岸',4);
    await k.press('ArrowRight');await expect(2,0,'',0);
    await k.press('ArrowRight');await expect(2,1,'e\u0301cole',0);
    await k.press('ArrowRight');await expect(2,1,'e\u0301cole',2);
    await k.press('ArrowLeft');await expect(2,1,'e\u0301cole',0);
    await k.press('ArrowLeft');await k.insertText('雨');
    await same(source.replace('|  |','| 雨 |'));
    await k.press('Meta+z');await expect(2,0,'',0);await same();
    await k.press('ArrowLeft');await move(0,4);
    await k.press('ArrowLeft');await expect(1,1,'🌊|岸',0);
    await k.press('ArrowLeft');await expect(1,0,'a',1);
    await k.press('ArrowRight');await expect(1,1,'🌊|岸',0);
    await k.press('ArrowRight');await expect(1,1,'🌊|岸',2);
    await k.press('Shift+ArrowLeft');await expect(1,1,'🌊|岸',0,2);
    await k.press('ArrowRight');await expect(1,1,'🌊|岸',2);
    await move(0);
    assert.ok(await cell.evaluate(el=>{
      const dispatch=opts=>el.dispatchEvent(new KeyboardEvent('keydown',
        {key:'ArrowLeft',bubbles:true,cancelable:true,...opts}));
      const native=[{shiftKey:true},{metaKey:true},{ctrlKey:true},{altKey:true},{isComposing:true}];
      if(!native.every(dispatch))return false;
      el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}));
      const composing=dispatch({});
      el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true}));
      return composing;
    }));
    await expect(1,1,'🌊|岸',0);
    await k.press('ArrowLeft');await move(0);await k.press('ArrowLeft');
    await expect(0,1,'Rate',4);
    await k.press('ArrowRight');await expect(1,0,'a',0);
    await k.insertText('北|');await same(source.replace('| a |','| 北\\|a |'));
    await k.press('Meta+z');await expect(1,0,'a',0);await same();
    await k.press('Meta+Shift+z');await expect(1,0,'北|a',2);
    await k.press('Meta+z');await same();
  }
});
console.log('Mac left and right cross cells at collapsed edges, leaving selection, graphemes, source bytes and undo intact');
