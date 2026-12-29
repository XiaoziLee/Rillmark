import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{
    window.outbox=[];
    window.ipc={postMessage:text=>outbox.push(JSON.parse(text))};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  const last=op=>p.evaluate(op=>outbox.filter(item=>item.op===op).at(-1),op);
  const open=async()=>{
    await p.evaluate(()=>diskChanges.check(true));
    const {documentId,id}=await last('checkDisk');
    await reply({type:'diskCheck',documentId,id,status:'modified'});
    await q('#disk-compare').click();
    return last('previewDisk');
  };
  const box=q('#disk-review'),marked=box.locator('mark');
  const show=async fields=>reply({type:'diskPreview',...await last('previewDisk'),...fields});
  const text='\ufeff甲\r\n乙\n隔行\n末尾';
  const file={type:'opened',name:'对照.md',text,size:27,documentId:61};
  await reply(file);
  assert.deepEqual(await open(),{op:'previewDisk',documentId:61,id:2,page:0});
  assert.ok(await q('#disk-compare').isDisabled());
  await show({documentId:60,text:'错误文稿'});
  assert.ok(await q('#disk-compare').isDisabled());
  await show({text:'甲\n<img src=x>\n隔行\n外部末尾',size:32});
  assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth));
  assert.equal(await box.locator('img').count(),0);
  assert.match(await marked.first().innerText(),/BOM.*甲.*CRLF/);
  assert.match(await marked.last().innerText(),/<img src=x>/);
  assert.equal(await q('#disk-prev').isDisabled(),true);
  await q('#disk-next').click();
  assert.equal(await marked.first().textContent(),'末尾');
  assert.equal(await marked.last().textContent(),'外部末尾');
  await q('#disk-prev').click();
  await q('#disk-compare').click();
  await show({text,revised:true});
  assert.match(await box.innerText(),/再次变化.*原文一致/);
  await q('#disk-compare').click();
  await show({text:'x'.repeat(4095)+'🌏长段'});
  await q('#disk-forward').click();
  assert.equal(await marked.last().textContent(),'🌏长段');
  await q('#disk-compare').click();
  await show({message:'读取失败'});
  assert.equal(await marked.count(),0);
  await k.press('Escape');
  assert.equal(await p.evaluate(()=>serialized()),text);
  const first={...file,large:true,size:40*65536,text:'\ufeff甲\r\n\r\n'+'正文\n\n'.repeat(7000),page:0,offset:0,next:65536,documentId:62};
  await reply(first);
  await k.press('Control+Home');await f.fill('我的甲');
  const request=await open();
  assert.equal(request.page,0);
  await show({text:'\ufeff别人的甲\r\n\r\n',fragment:true});
  assert.match(await box.innerText(),/仅对照第 1 区段/);
  assert.match(await marked.first().innerText(),/我的甲/);
  assert.match(await marked.last().innerText(),/别人的甲/);
  await q('#disk-compare').click();
  await reply({...file,documentId:63,text:'下一份文稿'});
  await show({text:'过期请求'});
  assert.ok(await box.isHidden());
  assert.equal(await p.evaluate(()=>state.text),'下一份文稿');
  assert.equal(await p.evaluate(()=>{
    let seed=934;
    const take=n=>(seed=(seed*16807)%2147483647)%n;
    const row=()=>['中文','📝','abc','\ufeffBOM',''][take(5)]+['\n','\r','\r\n'][take(3)];
    for(let r=0;r<200;r++){
      const a=Array.from({length:take(150)},row).join('');
      const b=Array.from({length:take(150)},row).join('');
      let at=0,result='';
      for(const h of diskDifferences(a,b)){
        if(h.a<at||h.x<h.a||h.y<h.b)return false;
        result+=a.slice(at,h.a)+b.slice(h.b,h.y);
        at=h.x;
      }
      if(result+a.slice(at)!==b)return false;
    }
    return true;
  }),true);
},{width:360,height:680});
