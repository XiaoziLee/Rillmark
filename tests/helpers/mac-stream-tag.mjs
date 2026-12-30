import {test} from '../browser.mjs';
import assert from 'node:assert/strict';

export const macStreamTag=(action,tag,shortcut,inputType)=>test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.__rillMac=true;
    window.ipc={postMessage:async raw=>{
      const {op,first,count,id,documentId}=JSON.parse(raw);
      if(op==='readWindow')rillNative({type:'windowData',id,documentId,pages:await readWebPages(browserFile,first,count)});
    }};
  });
  p.setDefaultTimeout(10000);
  for(const raw of [false,true]){
    if(raw)await p.evaluate(action=>localStorage.setItem('rillmark.shortcuts.v1',JSON.stringify({[action]:'F6'})),action);
    await p.reload();await q('body[data-ready]').waitFor();
    await p.evaluate(async({raw,tag})=>{
      const left='\ufeffNote\r\n\r\n左🌊',right='右\n\n'+'长文\n\n'.repeat(280000);
      const rows=['潮汐','b'.repeat(65536)+'🌙','乙'];
      const open='<'+tag+'>',close='</'+tag+'>';
      const join=(on,eol)=>on?close+eol+open:eol;
      const body=on=>rows[0]+join(on,'\r\n\r\n')+rows[1]+join(on,'\r\r')+rows[2];
      const full=on=>left+(on?open:'')+body(on)+(on?close:'')+right;
      browserFile=new File([full(false)],'Sea.md');
      rillNative({type:'opened',documentId:23,...await readWebPage(browserFile,0)});
      state.raw=raw;
      await flow.jump({page:0,offset:1});
      const pages=await flow.store.fetch(0,2);
      const a={page:0,offset:pagePlain(pages[0].text,0).indexOf('潮汐')};
      const b={page:1,offset:pagePlain(pages[1].text,1).indexOf('乙右')+1};
      window.verify=async on=>{
        const item=streamSelection.current;
        const file=patchedWebDocument(browserFile,sortedPatches());
        const bytes=new TextDecoder('utf-8',{ignoreBOM:true}).decode(await file.arrayBuffer());
        return [bytes===full(on),item.data.text===body(on).replace(/\r\n?/g,'\n'),item.span.direction,
          dirty,document.activeElement.id,pageEdits.size];
      };
      streamSelection.select(raw?a:b,raw?b:a);
    },{raw,tag});
    async function check(on){
      await p.waitForFunction(()=>!!streamSelection.current?.data&&!streamSelection.current.formatting&&!flow.reading);
      assert.deepEqual(await p.evaluate(on=>verify(on),on),
        [true,true,raw?'forward':'backward',on,'stream-selection',on?2:0]);
    }
    await check(false);
    if(raw&&shortcut){await k.press(shortcut);await check(false)}
    const key=raw?'F6':shortcut;
    const menu=()=>p.evaluate(action=>executeEditorCommand(action),action);
    const toggle=()=>key?k.press(key):menu();
    await toggle();await check(true);
    if(!raw)assert.equal(await q('.flow-run '+tag).first().textContent(),'潮汐');
    await k.press('Meta+z');await check(false);
    await k.press('Meta+Shift+z');await check(true);
    await menu();await check(false);
    if(inputType)await p.evaluate(inputType=>document.activeElement.dispatchEvent(
      new InputEvent('beforeinput',{inputType,bubbles:true,cancelable:true})),inputType);
    else await menu();
    await check(true);
    await toggle();await check(false);
  }
});
