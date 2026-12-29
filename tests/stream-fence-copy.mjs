import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const result=await p.evaluate(async()=>{
    async function read(parts,options={}){
      try{
        return await streamCodeCopy.collect({origin:{page:0,offset:0},anchor:{page:0,offset:1},
          marker:'~',width:4,total:parts.length,read:async i=>parts[i],progress(){},check(){},...options});
      }catch(error){return error.message}
    }
    const source='  ~~~~rust\n\n  甲🌏  \n~~~\n~~~~ not close\n  ~~~~~  \n\n~~~~rust\n不要复制\n~~~~';
    const expected={code:'\n  甲🌏  \n~~~\n~~~~ not close',lines:4};
    for(let i=1;i<source.length;i++){
      const out=await read([source.slice(0,i),source.slice(i)]);
      if(JSON.stringify(out)!==JSON.stringify(expected))throw Error(i+' '+JSON.stringify(out));
    }
    const tick=String.fromCharCode(96).repeat(3);
    const opts={marker:tick[0],width:3,origin:{page:0,line:2},anchor:{page:1,offset:0}};
    return [
      await read(['引言\n\n'+tick+'js\n','\t正文\n\n'+tick],opts),
      await read(['~~~~\n原样\n~~~\n']),
      await read(['~~~~\n正文\n~~~~\n邻居\n'],{anchor:{page:0,offset:12}}),
      await read(['~~~~\n~~~~\n']),
      await read(['~~~~\n'+'x'.repeat(2097153)+'\n~~~~\n']),
      await read(['~~~~\n','尾\n~~~~'],{read:async i=>{if(i)throw Error('读盘失败');return '~~~~\n'}}),
      await read(['~~~~\n',...Array(129).fill(''),'\n~~~~']),
    ];
  });
  assert.deepEqual(result[0],{code:'\t正文\n',lines:2});
  for(const [i,rule] of [[1,/闭合/],[2,/变化/],[3,/为空/],[4,/过长/],[5,/读盘失败/],[6,/过长/]])
    assert.match(result[i],rule);
});

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(18000);
  const line='let item = "🌏token";\r\n';
  const body='\r\n~~~\r\n'+line.repeat(94000)+'\r\n';
  const source='\ufeff~~~~rust\r\n相邻代码\r\n~~~~\r\n\r\n~~~~rust\r\n'+body+
    '\r\n~~~~~\r\n\r\n~~~~rust\r\n下一段\r\n~~~~';
  await p.evaluate(async text=>{
    // Capture only the synthetic copy event, never the user's clipboard.
    window.receipts=[];
    document.execCommand=action=>{
      if(action!=='copy')return false;
      const e=new ClipboardEvent('copy',{clipboardData:new DataTransfer(),cancelable:true,bubbles:true});
      document.dispatchEvent(e);
      receipts.push(e.clipboardData.getData('text/plain'));
      return e.defaultPrevented;
    };
    await webOpen(new File([text],'长代码.md'));
  },source);
  assert.ok(await p.evaluate(()=>state.large));
  const begin=q('#paper .fragment-tools').first();
  await begin.getByText('复制整块代码').click();
  const box=q('#stream-code-copy'),ok=box.getByText('复制',{exact:true}),cancel=box.locator('button').first();
  await cancel.click();assert.equal(await p.evaluate(()=>receipts.length),0);
  await p.evaluate(async()=>{
    const at=state.text.indexOf('🌏token')+2;
    draw(at,at,{keepRange:true});
  });
  await k.insertText('修改');
  await k.press('Escape');
  await p.evaluate(()=>flow.jump({page:19,offset:3210},undefined,false));
  const button=q('.code-fragment .fragment-tools').first().getByText('复制整块代码');
  await button.click();
  await p.waitForFunction(()=>!document.querySelector('#stream-code-copy button:last-child')?.disabled||
    document.querySelector('#stream-code-copy button:last-child')?.hidden);
  assert.equal(await box.locator('output').innerText(),'共 '+body.split('\r\n').length+' 行，不含围栏标记。');
  assert.equal(await p.evaluate(()=>receipts.length),0);
  await ok.click();
  const expected=body.replaceAll('\r\n','\n').replace('🌏token','🌏修改token');
  assert.ok(await p.evaluate(text=>receipts.length===1&&receipts[0]===text,expected));
  assert.ok(await p.evaluate(()=>dirty&&!pageBusy&&pageEdits.size===1));
  await button.click();
  await p.evaluate(()=>loadFile({name:'新文件.md',text:'正文'}));
  assert.equal(await box.count(),0);
  assert.deepEqual(await p.evaluate(()=>[receipts.length,pageBusy,state.text]),[1,false,'正文']);
});
// A dense but non-paged document keeps its BOM, CRLF and terminal blanks
// on disk. The clipboard contains the same normalized source as a short fence.
await test(async(p,k,f,q)=>{
  const tick=String.fromCharCode(96).repeat(4);
  const content='\t  前\r\n'+'   中文 ` \r\n'.repeat(31000)+'下面这一行为空  \r\n';
  const doc='\ufeff正文\r\n\r\n'+tick+'text\r\n'+content+'\r\n'+tick;
  await p.evaluate(text=>{
    window.copied=[];
    document.execCommand=action=>{
      if(action!=='copy')return false;
      const e=new ClipboardEvent('copy',{clipboardData:new DataTransfer(),bubbles:true,cancelable:true});
      document.dispatchEvent(e);
      copied.push(e.clipboardData.getData('text/plain'));
      return e.defaultPrevented;
    };
    loadFile({name:'密集代码.md',text});
  },doc);
  const open=()=>q('.fragment-tools').first().getByText('复制整块代码').click();
  await open();
  assert.ok(await p.evaluate(()=>state.dense&&!state.large));
  const submit=q('#stream-code-copy button').last();
  await submit.click();
  assert.ok(await p.evaluate(({doc,content})=>copied.length===1&&copied[0]===content.replaceAll('\r\n','\n')&&
    !dirty&&serialized()===doc&&!pageBusy,{doc,content}));
  await open();
  await k.press('Escape');
  assert.ok(await p.evaluate(()=>copied.length===1&&!pageBusy));
  await p.evaluate(text=>loadFile({name:'未闭合.md',text}),doc.slice(0,-4));
  await open();
  assert.match(await q('#stream-code-copy output').textContent(),/闭合/);
  assert.ok(await submit.isHidden());
  await k.press('Escape');
  assert.ok(await p.evaluate(()=>copied.length===1&&!pageBusy&&!dirty));
},{width:380,height:540});
console.log('Whole fenced code, unchanged blanks, exact opener across windows, cancellation and size limits OK');
