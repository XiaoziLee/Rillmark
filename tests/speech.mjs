import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  const sent=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))sent.push(r.url())});
  await p.addInitScript(()=>{
    window.ipc={postMessage:()=>{}};
    const synth=new EventTarget();
    window.utterances=[];window.events=[];
    const remote={name:'Remote',localService:false,lang:'zh-CN',default:true};
    window.voices=[remote];
    Object.assign(synth,{
      getVoices:()=>voices,
      speak:item=>{if(!item.voice?.localService)throw Error('online voice');utterances.push(item)},
      pause:()=>events.push('pause'),resume:()=>events.push('resume'),cancel:()=>events.push('cancel')
    });
    Object.defineProperty(window,'speechSynthesis',{value:synth,configurable:true});
    Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class{constructor(t){this.text=t}}});
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const open=()=>p.evaluate(()=>rillNative({type:'menu',command:'speech'}));
  const dialog=q('#read-aloud'),play=q('#speech-play');
  const count=()=>p.evaluate(()=>utterances.length);
  const line='初夏的风吹过湖面。'.repeat(20);
  const text=line+line+'👨‍👩‍👧‍👦读完。';
  await open();assert.ok(await dialog.isHidden());
  await f.fill('首'+text+'尾');
  const select=()=>f.evaluate((el,n)=>{el.focus();el.setSelectionRange(1,1+n,'backward')},text.length);
  await select();await open();
  assert.equal(await count(),0);assert.ok(await play.isDisabled());
  assert.equal(await q('#speech-voice option').count(),0);
  await p.evaluate(()=>{
    voices.push({name:'Alex',localService:true,lang:'en-US'},{name:'小云',localService:true,lang:'zh-CN'});
    speechSynthesis.dispatchEvent(new Event('voiceschanged'));
  });
  assert.equal(await q('#speech-voice option').count(),2);
  assert.match(await q('#speech-voice').inputValue(),/小云/);
  assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth));
  await q('#speech-rate').selectOption('1.25');await play.click();
  assert.deepEqual(await p.evaluate(()=>[utterances[0].text,utterances[0].voice.name,utterances[0].rate]),[line,'小云',1.25]);
  await play.click();assert.equal(await play.textContent(),'继续');
  await p.evaluate(()=>utterances[0].onend());
  assert.equal(await count(),1);
  await play.click();assert.equal(await count(),2);
  await p.evaluate(()=>utterances[1].onend());assert.equal(await count(),3);
  await p.evaluate(()=>utterances[2].onend());
  assert.equal(await p.evaluate(()=>utterances.map(u=>u.text).join('')),text);
  assert.match(await dialog.locator('p').textContent(),/已读完/);
  await play.click();await q('#speech-stop').click();
  await play.click();await p.evaluate(()=>utterances[3].onend());
  assert.equal(await count(),5);
  await p.evaluate(()=>{voices.splice(2);utterances[4].onend()});
  assert.equal(await count(),5);
  assert.match(await dialog.locator('p').textContent(),/已不可用/);
  await play.click();await k.press('Escape');
  await p.evaluate(()=>utterances[5].onend());
  assert.equal(await count(),6);
  assert.deepEqual(await p.evaluate(()=>events),['pause','resume','cancel','cancel']);
  await select();await q('#read-selection').click();assert.ok(await dialog.isVisible());
  await q('#speech-close').click();
  await select();await k.press('Shift+F10');
  await q('#prose-menu [data-action=speech]').click();
  assert.ok(await dialog.isVisible());
  await play.click();await p.evaluate(()=>utterances[6].onerror());
  assert.match(await dialog.locator('p').textContent(),/中断/);
  await k.press('Escape');assert.equal(await f.inputValue(),'首'+text+'尾');
  await p.evaluate(()=>Object.defineProperty(window,'speechSynthesis',{value:undefined}));
  await select();await open();
  assert.ok(await play.isDisabled());
  assert.match(await dialog.locator('p').textContent(),/不支持/);
  assert.deepEqual(sent,[]);
},{width:360,height:550});
console.log('Local selection speech handles delayed voices, identical segments, pause, cancellation, loss of voice and absent API');
