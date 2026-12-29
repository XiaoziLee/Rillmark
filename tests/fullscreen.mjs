import assert from 'node:assert/strict';
import {test} from './browser.mjs';

const selected=field=>field.evaluate(el=>[
  el.selectionStart,el.selectionEnd,el.selectionDirection,el===document.activeElement,el===window.selectedField
]);
const mark=field=>field.evaluate(el=>{
  el.focus();el.setSelectionRange(1,4,'backward');window.selectedField=el;
});
const wanted=[1,4,'backward',true,true];

await test(async(p,k,f,q)=>{
  await f.fill('前🌍星空');await mark(f);
  await q('#view').click();await q('#fullscreen').click();
  await p.waitForFunction(()=>document.fullscreenElement===document.documentElement);
  await q('#window-screen').waitFor();
  assert.deepEqual(await selected(f),wanted);
  await q('#window-screen').click();
  await p.waitForFunction(()=>!document.fullscreenElement);
  assert.deepEqual(await selected(f),wanted);
  assert.equal(await f.inputValue(),'前🌍星空');
  await k.press('Control+/');
  await mark(f);await q('#window-screen').click();
  await p.waitForFunction(()=>document.fullscreenElement===document.documentElement);
  await p.evaluate(()=>document.exitFullscreen());
  await p.waitForFunction(()=>!document.body.classList.contains('fullscreen'));
  assert.deepEqual(await selected(f),wanted);
  await p.addInitScript(()=>Object.defineProperty(Element.prototype,'requestFullscreen',{value:()=>Promise.reject(Error())}));
  await p.reload();await q('body[data-ready]').waitFor();
  await q('#view').click();await q('#fullscreen').click();
  assert.match(await q('#toast').innerText(),/全屏/);
  assert.ok(await q('#window-screen').isHidden());
},{width:365,height:720});

async function desktopPage(p,platform,custom){
  await p.addInitScript(({platform,custom})=>{
    Object.defineProperty(navigator,'platform',{value:platform});
    if(custom)localStorage.setItem('rillmark.shortcuts.v1',JSON.stringify(custom));
    window.messages=[];
    window.ipc={postMessage:t=>messages.push(JSON.parse(t))};
  },{platform,custom});
  await p.reload();await p.waitForSelector('body[data-ready]');
  const reply=info=>p.evaluate(info=>rillNative(info),info);
  return {reply,screen:active=>reply({type:'fullscreen',active}),
    actions:()=>p.evaluate(()=>messages.filter(m=>m.op==='fullscreen').map(m=>m.action))};
}

await test(async(p,k,f,q)=>{
  const {reply,screen,actions}=await desktopPage(p,'Win32');
  const text='宽度变化后的段落重新换行。'.repeat(3)+'\n\n';
  await reply({type:'opened',name:'稿.md',text:text.repeat(42)+'前🌍星空\n\n'+text.repeat(18),size:65,documentId:9});
  await q('#workspace').click();
  await reply({type:'folder',root:true,key:'root',name:'稿件',entries:[]});
  await p.evaluate(()=>{
    const b=blocks.find(b=>b.node.textContent.trim()==='前🌍星空');
    draw(b.start+1);
    scrollPane.scrollTop+=active.field.getBoundingClientRect().top-235;
  });
  await mark(f);
  const ratio=()=>p.evaluate(()=>{
    const rect=scrollPane.getBoundingClientRect();
    return (caretY(active.field)-rect.top)/rect.height;
  });
  const before=await ratio();
  await f.dispatchEvent('keydown',{key:'F11',code:'F11',isComposing:true});
  await k.press('Shift+F11');await k.press('Control+F11');
  assert.deepEqual(await actions(),[]);
  await k.down('F11');await k.down('F11');await k.up('F11');
  assert.deepEqual(await actions(),['toggle']);
  await screen(true);
  await p.setViewportSize({width:1390,height:950});
  await p.waitForFunction(y=>{
    const rect=scrollPane.getBoundingClientRect();
    return Math.abs((caretY(active.field)-rect.top)/rect.height-y)<.025;
  },before);
  assert.deepEqual(await selected(f),wanted);
  assert.ok(await q('#workspace-panel').isVisible());
  await k.press('Control+f');await q('#find-panel').waitFor();
  await k.press('Escape');
  assert.deepEqual(await actions(),['toggle']);
  await k.press('Escape');
  assert.deepEqual(await actions(),['toggle','exit']);
  await screen(false);
  await reply({type:'menu',command:'fullscreen'});
  assert.deepEqual(await actions(),['toggle','exit','toggle']);
  await screen(true);await screen(false);
  assert.ok(await q('#window-screen').isHidden());
  assert.equal(await p.evaluate(()=>state.text),text.repeat(42)+'前🌍星空\n\n'+text.repeat(18));
},{width:806,height:583});

await test(async(p,k,f,q)=>{
  const {actions}=await desktopPage(p,'MacIntel');
  await f.fill('前🌍星空');await mark(f);
  await k.press('F11');
  assert.deepEqual(await actions(),[]);
  await k.press('Control+Meta+f');
  assert.deepEqual(await actions(),['toggle']);
  assert.equal(await q('#find-panel').count(),0);
  assert.deepEqual(await selected(f),wanted);
  await k.press('Meta+f');await q('#find-panel').waitFor();
  await k.press('Escape');
});

await test(async(p,k,f,q)=>{
  const {actions}=await desktopPage(p,'Linux x86_64',{bold:'F11'});
  await f.fill('新稿');await f.selectText();
  await k.press('F11');
  assert.deepEqual(await actions(),[]);
  assert.equal(await f.inputValue(),'**新稿**');
  await q('#view').click();assert.equal(await q('#fullscreen kbd').textContent(),'');
  await q('#fullscreen').click();
  assert.deepEqual(await actions(),['toggle']);
});

await test(async(p,k,f,q)=>{
  const choose=p.waitForEvent('filechooser');
  await q('#open').click();
  await (await choose).setFiles({name:'长文.md',mimeType:'text/markdown',
    buffer:Buffer.from('前🌍星空\n\n'+'段落行\n\n'.repeat(192000))});
  await q('.flow-run p').first().click();await mark(f);
  await q('#view').click();await q('#fullscreen').click();
  await p.waitForFunction(()=>document.fullscreenElement);
  await q('#window-screen').click();
  await p.waitForFunction(()=>!document.fullscreenElement);
  assert.deepEqual(await selected(f),wanted);
  assert.ok(await p.evaluate(()=>state.large&&!dirty&&flow.store.pieces.length<=3));
});
