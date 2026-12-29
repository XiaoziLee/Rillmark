import assert from 'node:assert/strict';

// R1022 starts at 64 KiB. The earlier edit moves it onto a new byte
// boundary while a two-row paste still addresses both original pages.
export async function gridSave(exercise){
  const fixed=(s,eol='\r\n')=>s.padEnd(64-eol.length,' ')+eol;
  const head=fixed('| ID | Value | Tail |')+fixed('| --- | :---: | ---: |');
  const source=head+Array.from({length:35000},(_,i)=>fixed('| r'+i+' | v'+i+' | t'+i+' |',i%7?'\r\n':'\n')).join('');
  assert.equal(source.indexOf('| r1022 |'),65536);
  const first=source.replace('v3 |','先前编辑 |');
  const pasted=first.replace('v1021 | t1021','甲\\|乙 | e\u0301')
    .replace('v1022 | t1022','制\t表 | 👩🏽‍💻');
  async function focus(p,row){
    await p.evaluate(n=>{
      const at=state.text.indexOf('| r'+n+' |');
      if(at<0)throw Error('missing table row '+n);
      draw(at+2,at+2,{fragmentRow:at,col:1,still:true});
    },row);
  }

  async function select(p,key){
    await focus(p,1021);
    await key.press('Alt+Shift+ArrowDown');
    await p.waitForFunction(()=>paper.querySelectorAll('[aria-selected=true]').length===2&&!flow.reading);
    await key.press('Shift+ArrowRight');
    await p.waitForFunction(()=>paper.querySelectorAll('[aria-selected=true]').length===4);
  }
  async function paste(p){
    await p.evaluate(()=>{
      const target=document.activeElement;
      if(target.id!=='stream-grid-selection')throw Error('lost rectangle focus');
      const e=new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()});
      e.clipboardData.setData('text/plain','甲|乙\te\u0301\r\n"制\t表"\t👩🏽‍💻\r\n');
      if(target.dispatchEvent(e))throw Error('paste bypassed rectangle');
    });
  }
  await exercise(source,async({p,key,save,disk,check,open})=>{
    const ready=()=>p.waitForFunction(()=>state.large&&!pageBusy&&!flow.reading);
    await ready();
    await focus(p,3);
    await p.locator('.table-fragment input:focus').fill('先前编辑');
    await check(source,first);
    await save('liveSavePages',async()=>{
      await disk(source);
      await select(p,key);
      await paste(p);
      await check(source,pasted);
      await disk(source);
    });
    await disk(first);
    await check(first,pasted);
    async function undoRedo(base){
      for(const [shortcut,expected] of [['Control+z',first],['Control+y',pasted]]){
        await key.press(shortcut);
        await ready();
        await check(base,expected);
        await disk(base);
      }
    }
    await undoRedo(first);
    await save('liveSavePages');
    await disk(pasted);
    await check(pasted,pasted);
    await undoRedo(pasted);
    await open();
    await ready();
    await check(pasted,pasted);
    await disk(pasted);
  });

  // The tables are byte-for-byte identical. While locating the second one,
  // a paste meant for its cells must never silently affect the first one.
  const lead=source+'\r\n'+'\n'.repeat(35*65536-source.length-2);
  assert.equal(Buffer.byteLength(lead),35*65536);
  const twice=lead+source;
  const expected=lead+pasted.replace('先前编辑 |','v3 |');
  await exercise(twice,async({p,key,check,disk,save,open})=>{
    const ready=()=>p.waitForFunction(()=>state.large&&!pageBusy&&!flow.reading);
    await ready();
    await select(p,key);
    // Intercept just the first distant text read. All writes, retries, index
    // reads and reopen operations continue through the Rust file adapter.
    await p.evaluate(()=>{
      const send=window.ipc.postMessage;
      window.ipc.postMessage=raw=>{
        const msg=JSON.parse(raw);
        if(msg.op!=='readWindow'||msg.first!==35)return send(raw);
        window.ipc.postMessage=send;
        window.failGridRead=()=>rillNative({type:'windowData',id:msg.id,
          documentId:msg.documentId,message:'模拟相邻长表读取失败'});
      };
      window.moveToSecond=()=>flow.jump({page:36,offset:0},undefined,false);
      window.moving=moveToSecond();
    });
    await p.waitForFunction(()=>window.failGridRead&&flow.reading);
    await paste(p);
    await check(twice,twice);
    assert.equal(await p.evaluate(async()=>{failGridRead();return await moving}),false);
    await ready();
    await check(twice,twice);
    await disk(twice);
    assert.equal(await p.evaluate(()=>moveToSecond()),true);
    await ready();
    await select(p,key);
    await paste(p);
    await check(twice,expected);
    await save('liveSavePages');
    await disk(expected);
    await check(expected,expected);
    for(const [command,body] of [['Control+z',twice],['Control+y',expected]]){
      await key.press(command);
      await ready();
      await check(expected,body);
      await disk(expected);
    }
    await open();
    await ready();
    await check(expected,expected);
    await disk(expected);
  });
}
