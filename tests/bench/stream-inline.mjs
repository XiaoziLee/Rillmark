import assert from 'node:assert/strict';

// RILLMARK_INLINE_ONLY=1. The expected bytes are independent of the editor's
// page-splicing code, with a BOM and each of CRLF, CR and LF in the fixture.
export async function inlineSave(exercise){
  const prefix='\ufeff序言\r\n\r\n左😀',middle='中段'+'a'.repeat(3*65536)+'终点';
  const tail='尾\n\n'+'尾'.repeat(740000);
  const body=m=>'选甲'+m+'\r\n\r\n'+m+middle+m+'\r\r'+m+'末';
  const source=prefix+body('')+tail;
  for(const [mark,shortcut] of [['**','Control+b'],['*','Control+i'],['`',null],['[','[']]){
    const pair=mark==='[';
    const updated=prefix+mark+body(pair?'':mark)+(pair?']':mark)+tail;
    await exercise(source,async({p,open,key,disk,check,save})=>{
      await p.waitForFunction(()=>state.large&&!pageBusy&&!flow.reading);
      await p.evaluate(async()=>{
        await flow.jump({page:0,offset:1});
        const records=await flow.store.fetch(0,4);
        const a={page:0,offset:pagePlain(records[0].text,0).indexOf('选甲')};
        const b={page:3,offset:pagePlain(records[3].text,3).indexOf('末尾')+1};
        if(a.offset<0||b.offset<=0)throw Error('fixture no longer crosses the intended pages');
        streamSelection.select(b,a);
      });
      const verify=async m=>{
        await p.waitForFunction(()=>!flow.reading&&!pageBusy&&!!streamSelection.current?.data&&
          !streamSelection.current.formatting);
        assert.deepEqual(await p.evaluate(text=>[streamSelection.current.span.direction,
          streamSelection.current.data.text===text],body(pair?'':m).replace(/\r\n?/g,'\n')),['backward',true]);
      };
      await verify('');
      if(pair)await p.evaluate(()=>{pairSettings.bracket=true});
      if(shortcut)await key.press(shortcut);
      else await p.evaluate(()=>executeEditorCommand('code'));
      await verify(mark);
      await check(source,updated);await disk(source);
      await key.press('Control+z');await verify('');await check(source,source);
      await key.press('Control+y');await verify(mark);await check(source,updated);
      await save('liveSavePages');await disk(updated);await check(updated,updated);
      await key.press('Control+z');await verify('');await check(updated,source);await disk(updated);
      await key.press('Control+y');await verify(mark);await check(updated,updated);
      await open();await disk(updated);
    });
  }
  console.log('Typed bracket pairs keep the original reversed selection through a real file save, undo and redo');
}
