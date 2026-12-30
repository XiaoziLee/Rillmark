import assert from 'node:assert/strict';

// RILLMARK_INLINE_ONLY=1. The expected bytes are independent of the editor's
// page-splicing code, with a BOM and each of CRLF, CR and LF in the fixture.
export async function inlineSave(exercise,macTags=false){
  const prefix='\ufeff序言\r\n\r\n左😀',middle='中段'+'a'.repeat(3*65536)+'终点';
  const tail='尾\n\n'+'尾'.repeat(740000);
  const body=(open,close=open)=>'选甲'+close+'\r\n\r\n'+open+middle+close+'\r\r'+open+'末';
  const source=prefix+body('')+tail;
  const samples=macTags?[
    ['<u>','Meta+u','</u>'],['<mark>','Meta+Shift+h','</mark>'],
    ['<sup>',null,'</sup>','sup'],['<sub>',null,'</sub>','sub'],['<kbd>',null,'</kbd>','kbd']
  ]:[['**','Control+b'],['*','Control+i'],['`',null],['[','[',']']];
  for(const [mark,shortcut,close=mark,action='code'] of samples){
    const pair=mark==='[';
    const selected=pair?body(''):body(mark,close);
    const updated=prefix+mark+selected+close+tail;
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
          streamSelection.current.data.text===text],(m?selected:body('')).replace(/\r\n?/g,'\n')),['backward',true]);
      };
      await verify('');
      if(pair)await p.evaluate(()=>{pairSettings.bracket=true});
      if(shortcut)await key.press(shortcut);
      else await p.evaluate(action=>executeEditorCommand(action),action);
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
  console.log(samples.length,'formats keep the reversed selection through a real file save, undo and redo');
}
