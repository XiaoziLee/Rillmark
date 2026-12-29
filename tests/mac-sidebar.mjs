import assert from 'node:assert/strict';
import {test} from './browser.mjs';

async function host(p,mac=true){
  await p.addInitScript(mac=>{
    window.__rillMac=mac;
    window.messages=[];
    window.ipc={postMessage:raw=>{
      const m=JSON.parse(raw);messages.push(m);
      if(m.op==='readWindow'){
        const {first,count,documentId,id}=m;
        readWebPages(window.disk,first,count).then(pages=>rillNative({type:'windowData',documentId,id,pages}));
      }
    }};
  },mac);
  await p.reload();await p.waitForSelector('body[data-ready]');
  return command=>p.evaluate(command=>rillNative({type:'menu',command:'mac-'+command}),command);
}
const folder=p=>p.evaluate(()=>rillNative({type:'folder',root:true,name:'稿件',key:'r',
  entries:['甲.md','乙.md'].map((name,i)=>({key:'leaf'+i,name,folder:false}))}));
const focused=(p,selector)=>p.evaluate(selector=>document.activeElement.matches(selector),selector);

await test(async(p,k,f,q)=>{
  const command=await host(p);
  const text=Array.from({length:44},(_,i)=>'## 第'+i+'节\n\n'+'一二三四五六七八九十'.repeat(18)+'\n\n').join('');
  const at=text.indexOf('一二三',text.indexOf('## 第18节'))+35;
  await p.evaluate(({text,at})=>{
    rillNative({type:'opened',name:'写作.md',text,documentId:9});
    draw(at);active.field.setSelectionRange(35,42,'backward');
    active.field.scrollIntoView({block:'center'});
    window.edit=active.field;
  },{text,at});
  const initial=await p.evaluate(()=>caretY(edit));
  const retained=async()=>{
    assert.deepEqual(await p.evaluate(()=>[edit===active?.field,edit.selectionStart,edit.selectionEnd,
      edit.selectionDirection,dirty]),[true,35,42,'backward',false]);
    const y=await p.evaluate(()=>caretY(edit));
    assert.ok(Math.abs(y-initial)<3,'line moved '+(y-initial)+'px');
  };
  await command('sidebar');
  assert.ok(await focused(p,'#workspace-choose'));
  assert.ok(await p.evaluate(()=>!messages.some(m=>m.op==='chooseFolder')));
  await command('sidebar');await retained();
  assert.ok(await focused(p,'#paper textarea'));
  await command('articles');await command('articles');
  assert.equal(await p.evaluate(()=>messages.filter(m=>m.op==='chooseFolder').length),1);
  await folder(p);
  assert.ok(await focused(p,'#workspace-filter'));
  assert.equal(await q('#workspace-modes [aria-pressed=true]').textContent(),'文章列表');
  await q('#workspace-filter').fill('甲');
  await command('tree');
  assert.equal(await q('#workspace-modes [aria-pressed=true]').textContent(),'文件树');
  assert.equal(await q('#workspace-filter').inputValue(),'甲');
  assert.equal(await q('.workspace-file').count(),1);
  await retained();
  await command('search');
  assert.ok(await focused(p,'#folder-search input'));
  await k.press('Escape');await command('outline');
  assert.ok(await focused(p,'#outline-panel input'));
  assert.equal(await q('#outline-panel.docked').count(),1);
  assert.equal(await q('body.workspace-open.outline-pinned').count(),1);
  await retained();
  await q('#outline-panel input').fill('17');
  await command('outline-popover');
  assert.equal(await q('#outline-panel.docked').count(),0);
  assert.equal(await q('#outline-panel input').inputValue(),'17');
  assert.equal(await q('.outline-title').count(),1);
  await command('outline');await command('outline');
  await retained();
  await k.press('Escape');await retained();
  assert.ok(await focused(p,'#paper textarea'));
  await command('sidebar');await retained();
  await k.insertText('春🌙');
  assert.ok(await p.evaluate(value=>state.text===value,text.slice(0,at)+'春🌙'+text.slice(at+7)));
  await k.press('Control+z');
  assert.ok(await p.evaluate(value=>state.text===value,text));
});

await test(async(p,k,f,q)=>{
  const command=await host(p);
  await f.fill('# 题目\n\n正文');
  await command('search');
  await p.evaluate(()=>rillNative({type:'cancelled'}));
  assert.ok(await focused(p,'#paper textarea'));
  assert.equal(await q('#folder-search').count(),0);
  await command('search');await folder(p);
  assert.ok(await focused(p,'#folder-search input'));
  await k.press('Escape');
  assert.ok(await focused(p,'#paper textarea'));
  await command('tree');
  await q('#workspace-outline').click();
  await command('outline');
  assert.equal(await q('#outline-panel').count(),1);
  assert.ok(await q('#workspace-panel').isHidden());
  await k.press('Escape');
  await p.evaluate(()=>toggleSource());
  await command('outline-popover');
  assert.equal(await q('#outline-panel').count(),0);
  assert.match(await q('#toast').textContent(),/源码/);
  await command('tree');await k.press('Escape');
  assert.ok(await focused(p,'#raw'));
  await q('#mac-open-sidebar').click();
  assert.ok(await q('#workspace-panel').isVisible());
  await q('#mac-open-sidebar').click();
  assert.ok(await q('#workspace-panel').isHidden());
  assert.ok(await focused(p,'#raw'));
},{width:700,height:600});

await test(async(p,k,f,q)=>{
  const command=await host(p);
  await p.evaluate(async()=>{
    const page='a'.repeat(65534)+'\r\n';
    window.disk=new File([page.repeat(36)],'跨段.md');
    rillNative({type:'opened',documentId:1,...await readWebPage(disk,0)});
    streamSelection.select({page:3,offset:12},{page:0,offset:5});
  });
  const ready=()=>p.waitForFunction(()=>!!streamSelection.current?.data&&!flow.reading);
  await ready();
  await command('tree');await folder(p);
  await q('#workspace-filter').fill('甲');
  await k.press('Backspace');
  assert.ok(await p.evaluate(()=>!dirty&&!!streamSelection.current));
  await k.press('Escape');
  assert.ok(await focused(p,'#stream-selection'));
  await command('search');await k.press('Escape');
  assert.ok(await focused(p,'#stream-selection'));
  await command('outline-popover');await k.press('Escape');
  assert.ok(await focused(p,'#stream-selection'));
  await k.insertText('已改🌿');
  await p.waitForFunction(()=>dirty);
  assert.equal(await p.evaluate(()=>pageEdits.get(0).text),'aaaaa已改🌿');
  await k.press('Control+z');await ready();
  await command('tree');await command('sidebar');
  assert.deepEqual(await p.evaluate(()=>streamSelection.current?.anchor),{page:3,offset:12});
  await k.press('Delete');await p.waitForFunction(()=>dirty);
  assert.equal(await p.evaluate(()=>pageEdits.get(0).text),'aaaaa');
  await k.press('Control+z');await ready();
  await command('outline');await k.press('Escape');
  assert.ok(await p.evaluate(()=>{
    const e=new ClipboardEvent('cut',{bubbles:true,cancelable:true,clipboardData:new DataTransfer()});
    const expected=streamSelection.current.data.text;
    document.activeElement.dispatchEvent(e);
    return e.defaultPrevented&&dirty&&e.clipboardData.getData('text/plain')===expected;
  }));
});

await test(async(p,k,f,q)=>{
  const command=await host(p);
  await p.evaluate(async()=>{
    const line=s=>s.padEnd(62,' ')+'\r\n';
    const text=line('| ID | 值 | 尾 |')+line('| --- | --- | --- |')+
      Array.from({length:34000},(_,i)=>line('| r'+i+' | v'+i+' | t'+i+' |')).join('');
    window.disk=new File([text],'长表格.md');
    rillNative({type:'opened',documentId:2,...await readWebPage(disk,0)});
    const at=state.text.indexOf('| r5 |');
    draw(at+2,at+2,{fragmentRow:at,col:1,still:true});
  });
  await k.press('Alt+Shift+ArrowDown');
  const cells=q('.table-fragment [aria-selected=true]');
  assert.equal(await cells.count(),2);
  await command('tree');await folder(p);
  await q('#workspace-filter').fill('甲');
  await k.press('Control+Shift+Backspace');
  assert.equal(await cells.count(),2);
  assert.ok(await p.evaluate(()=>!dirty));
  await q('#mac-open-sidebar').click();
  assert.ok(await focused(p,'#stream-grid-selection'));
  await command('outline-popover');await k.press('Escape');
  assert.ok(await focused(p,'#stream-grid-selection'));
  assert.equal(await cells.count(),2);
  await k.press('Delete');
  await p.waitForFunction(()=>dirty);
  assert.ok(await p.evaluate(()=>pageEdits.get(0).text.includes('| r5 |  | t5 |')&&
    pageEdits.get(0).text.includes('| r6 |  | t6 |')));
});

await test(async(p,k,f,q)=>{
  const command=await host(p,false);
  await command('articles');await command('outline');
  assert.ok(await q('#workspace-panel').isHidden());
  assert.equal(await q('#outline-panel').count(),0);
  assert.ok(await p.evaluate(()=>!messages.some(m=>m.op==='chooseFolder')));
});
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>window.__rillMac=true);
  await p.reload();await q('body[data-ready]').waitFor();
  assert.equal(await p.evaluate(()=>macSidebar.run('mac-outline')),false);
  assert.equal(await q('#outline-panel').count(),0);
});
console.log('Mac View commands open the requested workspace and outline without displacing the editor');
