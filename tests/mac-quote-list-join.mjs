import assert from 'node:assert/strict';
import {test} from './browser.mjs';
await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const open=(text,at)=>p.evaluate(({text,at})=>{loadFile({name:'合并.md',text});draw(at)},{text,at});
  const verify=async(text,at,changed=true)=>assert.deepEqual(await f.evaluate(el=>[
    serialized(),active.start+el.selectionStart,active.start+el.selectionEnd,dirty
  ]),[text,at,at,changed]);
  for(const [left,right,demoted,joined] of [
    ['> - 甲🌛','> - 乙','\n>\n>   乙','乙'],
    ['> > - [x] 甲','> > - [ ] 乙\n> > - 丙','\n> >\n> >   乙\n> >\n> > - 丙','乙\n> >\n> > - 丙'],
    ['> 9. 甲','> 10. 乙','\n>\n>    乙','乙']
  ]){
    const src=left+'\n'+right,before=src.indexOf('乙'),after=left.length+demoted.indexOf('乙');
    await open(src,before);
    await k.press('Backspace');await verify(left+demoted,after);
    await k.press('Backspace');await verify(left+joined,left.length);
    await k.press('Meta+z');await verify(left+demoted,after);
    await k.press('Meta+z');await verify(src,before,false);
    await k.press('Meta+Shift+z');await verify(left+demoted,after);
  }

  const prior='> ### 清晨\n>\n',rest='\n>\n> 晚安';
  for(const [first,tail,result] of [
    ['> - 父\n>   - 子🌙','>\n>   后记\n> - 尾','后记\n> - 尾'],
    ['> > - 父\n> >   - 子','> >\n> >   说明','说明'],
    ['> 9. 甲🌖','> 10. 乙\n> \n> 11. 丙','乙\n> \n> 10. 丙'],
    ['> - [ ] 甲','> - [x] 乙\n> - [x] 丙','乙\n> - [x] 丙'],
    ['> - 甲','>   乙\n> - 丙','乙\n> - 丙'],
    ['> - 甲','>   - 乙\n>   - 丙\n> - 丁','乙\n>   - 丙\n> - 丁']
  ]){
    const src=prior+first+'\n'+tail+rest,at=prior.length+first.length;
    await open(src,at);await k.press('Delete');await verify(prior+first+result+rest,at);
    await k.press('Meta+z');await verify(src,at,false);
    await f.evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',{inputType:'deleteContentForward',bubbles:true,cancelable:true})));
    await verify(prior+first+result+rest,at);
  }
  const first=prior+'> - [x] 甲';
  await open(first,first.length-1);await k.press('Backspace');await verify(prior+'> 甲',prior.length+2);
  await k.press('Meta+z');await verify(first,first.length-1,false);
  const protectedList='序言\n\n> - 甲\n> - 乙';
  await open(protectedList,2);await k.press('Delete');await verify(protectedList,2,false);
});
console.log('Mac quoted lists demote, join and undo one visible item at a time without flattening adjacent paragraphs');
