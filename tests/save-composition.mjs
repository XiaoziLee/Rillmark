import {startPreedit} from './helpers/preedit.mjs';
import assert from 'node:assert/strict';
import {test} from './browser.mjs';

const family='👨‍👩‍👧‍👦',accent='e\u0301';
for(const large of [false,true])await test(async(p,k,f,q)=>{
  await p.clock.install();
  await p.addInitScript(()=>{
    window.requests=[];
    window.ipc={postMessage:raw=>requests.push(JSON.parse(raw))};
    localStorage.setItem('rillmark.autoSave',JSON.stringify({minutes:1,large:true}));
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const {compose,commit}=await startPreedit(p);
  const writes=()=>p.evaluate(()=>requests.filter(r=>['save','saveAs','savePages','liveSavePages'].includes(r.op)));
  const raw='\ufeff原稿\r\n\r\n'+(large?'More.\n\n'.repeat(9000):'尾行\n');
  const open=async id=>{
    const info={type:'opened',name:'输入.md',documentId:id,text:raw,large,size:large?40*65536:Buffer.byteLength(raw),
      page:0,offset:0,next:65536,liveSave:true};
    await p.evaluate(info=>{requests.length=0;rillNative(info)},info);
    if(large)await k.press('Control+Home');
    else await q('#paper p').first().click();
    await f.fill(family+accent);
    await k.press('End');
  };
  for(const mode of ['menu','shortcut','auto','cancel']){
    await open(10+['menu','shortcut','auto','cancel'].indexOf(mode));
    await compose('we');await compose('wen');
    assert.ok(await p.evaluate(()=>composing&&!state.text.includes('wen')));
    if(mode==='menu'){
      await p.evaluate(()=>{runMenu('save-as');document.getElementById('save').click()});
    }else if(mode!=='auto'){
      await f.dispatchEvent('keydown',{key:'s',code:'KeyS',ctrlKey:true,isComposing:true,keyCode:229});
    }
    await p.clock.fastForward(61000);
    assert.deepEqual(await writes(),[]);
    assert.ok(await p.evaluate(()=>!JSON.stringify(requests.filter(r=>/draft/i.test(r.op))).includes('wen')));
    if(mode==='cancel')await compose('');
    else await commit('文');
    if(mode!=='auto'){
      await p.clock.fastForward(100);
      assert.equal((await writes()).length,1,'manual requests must not depend on a future auto-save tick');
    }
    await p.clock.fastForward(4000);
    const sent=await writes();
    assert.equal(sent.length,1,mode);
    const [write]=sent;
    const as=mode==='menu';
    assert.equal(write.op,large?(as?'savePages':'liveSavePages'):(as?'saveAs':'save'));
    if(large&&as)assert.equal(write.asNew,true);
    const expected=raw.replace('原稿',family+accent+(mode==='cancel'?'':'文'));
    assert.ok((large?write.patches[0].text:write.text)===expected,'save must include committed input only');
    if(large){
      if(as)await p.evaluate(()=>rillNative({type:'cancelled'}));
      else await p.evaluate(({id,documentId})=>rillNative({type:'liveSave',status:'failed',id,documentId,message:'cancel'}),write);
    }else await p.evaluate(()=>rillNative({type:'saved',name:'输入.md'}));
  }
  await open(20);
  await compose('old');
  await p.evaluate(()=>{saveFile();rillNative({type:'opened',name:'other.md',text:'',size:0,documentId:21})});
  await f.dispatchEvent('compositionend');
  await p.clock.fastForward(100);
  assert.deepEqual(await writes(),[]);
});
console.log('manual, Save As and automatic writes wait for committed IME text in ordinary and paged documents');
