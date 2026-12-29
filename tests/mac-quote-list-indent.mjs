import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const select=(text,s)=>p.evaluate(({text,s})=>{
    const a=text.indexOf(s),b=a+s.length;
    loadFile({name:'行程.md',text});draw(a,b);
    active.field.setSelectionRange(a,b,'backward');
  },{text,s});
  const verify=async(text,s,changed=true)=>assert.deepEqual(await f.evaluate(t=>[
    serialized(),active.start+t.selectionStart,active.start+t.selectionEnd,t.selectionDirection,dirty
  ]),[text,text.indexOf(s),text.indexOf(s)+s.length,'backward',changed]);
  for(const [indent,outdent] of [['Meta+]','Meta+['],['Tab','Shift+Tab']]){
    const text='> ### 记录\n>\n> - 清晨\n> - [x] 午后\n>   复测🌖\n>   - 水温\n> - 傍晚\n>\n> 收笔';
    const nested=text.replace('> - [x] 午后\n>   复测🌖\n>   - 水温','>   - [x] 午后\n>     复测🌖\n>     - 水温');
    const word='复测🌖';
    await select(text,word);await k.press(indent);await verify(nested,word);
    await k.press('Meta+z');await verify(text,word,false);
    await k.press('Meta+Shift+z');await verify(nested,word);
    await k.press(outdent);await verify(text,word,false);
  }
  const text='> > - 父🌙\n> > - 乙\n> > \n> > - 丙\n> > - 丁';
  const moved='> > - 父🌙\n> >   - 乙\n> > \n> >   - 丙\n> > - 丁';
  const range='乙\n> > \n> > - 丙',after='乙\n> > \n> >   - 丙';
  await select(text,range);await k.press('Tab');await verify(moved,after);
  await k.press('Shift+Tab');await verify(text,range,false);
  await select(text,'父🌙');await k.press('Tab');await verify(text,'父🌙',false);
  const groups='> - 甲\n> - 乙\n>\n> 末段';
  await select(groups,'乙\n>\n> 末段');await k.press('Tab');await verify(groups,'乙\n>\n> 末段',false);
});
console.log('Mac quoted list indentation follows wrapped entries and preserves reverse selections, loose separators and undo');
