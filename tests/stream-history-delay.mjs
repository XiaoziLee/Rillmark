import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,_f,q)=>{
  p.setDefaultTimeout(12000);
  for(const [raw,redo,mode] of [[true,false,'input'],[false,true,'input'],
    [false,false,'failed'],[true,true,'idle'],[true,false,'unaffected']]){
    // Retire the fixture through the editor, keeping the WebKit page
    // alive even if a scheduled frame starts another late Blob read.
    await p.waitForFunction(()=>!flow.reading&&!window.pendingReads);
    await p.evaluate(async raw=>{
      loadFile({name:'空白.md',text:''});
      window.waitingForRead=false;
      const page=n=>{
        const label='P'+String(n).padStart(2,'0')+'-'+(n===2||n===41?'ORIG':'base');
        const row='x'.repeat(508)+'\r\n\r\n';
        return (n?'':'\ufeff')+(label+'\r\n\r\n').padEnd(n?508:505,'x')+'\r\n\r\n'+row.repeat(127);
      };
      const original=Array.from({length:50},(_,i)=>page(i)).join('');
      window.matchesFile=async({changed,extra,index})=>{
        const label=changed?'改🌿':'ORIG';
        const text=original.replaceAll('ORIG',label);
        const at='P'+index+'-'+(index===41?label:'base');
        const bytes=await patchedWebDocument(browserFile,sortedPatches()).arrayBuffer();
        return new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes)===text.replace(at,at+extra);
      };
      await webOpen(new File([original],'跨窗口历史.md'));
      state.raw=raw;
      await flow.jump({page:2,offset:0});
    },raw);
    await k.press('Control+f');
    await q('#page-search input[type=search]').fill('ORIG');
    await q('#page-search input[type=text]').fill('改🌿');
    await q('#page-replace-all').click();
    await p.waitForFunction(()=>$('#page-search output')?.textContent.includes('已替换 2 处'));
    await k.press('Escape');
    if(redo){await k.press('Control+z');await p.waitForFunction(()=>!dirty&&!flow.reading)}
    const index=mode==='unaffected'?30:41;
    await p.evaluate(async({redo,index,mode})=>{
      await flow.jump({page:index,offset:redo||index===30?8:7});
      const store=flow.store,read=store.fetch;
      const gate=new Promise(resolve=>window.release=resolve);
      window.pendingReads=0;
      store.fetch=async(first,...rest)=>{
        window.pendingReads++;
        try{
          if(first<10){
            window.waitingForRead=true;
            await gate;
            if(mode==='failed')throw Error('测试拒读');
          }
          return await read(first,...rest);
        }finally{window.pendingReads--}
      };
    },{redo,index,mode});
    const current='P'+index+'-'+(index===30?'base':redo?'改🌿':'ORIG');
    const verify=async extra=>{
      const result=await p.evaluate(async args=>[flow.cursor(),dirty,await matchesFile(args),
        active?.field===document.activeElement,active?.field?.value.includes(args.label+args.extra)],
        {index,label:current,changed:redo,extra});
      assert.deepEqual(result,[{page:index,offset:current.length+extra.length},redo||!!extra,true,true,true],mode);
    };
    await k.press(redo?'Control+y':'Control+z');
    await p.waitForFunction(()=>window.waitingForRead);
    // Check the still-visible field before entering the next character.
    // Checking the edit map alone cannot detect this race.
    await verify('');
    if(mode==='input'||mode==='unaffected')await k.insertText('甲💡');
    await p.evaluate(()=>release());
    await p.waitForFunction(()=>!flow.reading);
    if(mode==='idle'){
      assert.equal(await p.evaluate(()=>flow.cursor().page),2,'an uninterrupted jump must still finish');
      continue;
    }
    if(mode==='failed'){
      assert.match(await q('#toast').textContent(),/测试拒读/);
      await verify('');await k.insertText('甲💡');
    }
    await verify('甲💡');
    await k.press('Control+z');await verify('');
    await k.press('Control+y');await verify('甲💡');
  }
});
console.log('Cold undo and redo update the visible field before delayed or failed reads and retain newer typing');
