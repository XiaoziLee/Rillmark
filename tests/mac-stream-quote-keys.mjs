import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const rows=Array.from({length:10950},(_,i)=>'> Shore 🌊 '+i+' **echo** and *river* '+'.'.repeat((i*i+13*i)%31));
  for(const separator of ['\n>\n','\n','\n> \n']){
    const text=rows.join(separator);
    const cuts=await p.evaluate(text=>{
      loadFile({name:'Waves.md',text});
      const {ranges}=call({op:'streamRanges',text,first:true,last:true,limit:4096});
      return ranges.filter(r=>r.partial&&r.kind==='quote').map(r=>r.end);
    },text);
    const samples=separator==='\n'?[cuts[9]]:[false,true].map(leading=>
      cuts.slice(4,-1).find(cut=>/^> ?\n/.test(text.slice(cut,cut+3))===leading));
    for(const cut of samples){
      assert.ok(cut,'exercise markers on both sides of a render boundary');
      const left=text.lastIndexOf(separator,cut-1),right=left+separator.length+2;
      assert.equal(text.slice(left,right),separator+'> ');
      const joined=text.slice(0,left)+text.slice(right);
      const check=async(expect,at)=>{
        const [exact,pos,live]=await p.evaluate(s=>[serialized()===s,active.start+active.field.selectionStart,
          !!active.node.querySelector('.mac-structured .mac-quote-line .inline-caret')],expect);
        assert.ok(exact,'the edit must join only these two quoted lines');
        assert.equal(pos,at);assert.ok(live);
      };
      for(const [key,pos] of [['Delete',left],['Backspace',right]]){
        await p.evaluate(pos=>draw(pos),pos);
        await check(text,pos);
        await k.press(key);await check(joined,left);
        await k.press('Meta+z');await check(text,pos);
        await k.press('Meta+Shift+z');await check(joined,left);
        await k.press('Meta+z');await check(text,pos);await k.press('Escape');
      }
    }
  }
},{width:880,height:720});
console.log('Mac long quote joins can cross unmounted runs on either side of a paragraph marker');
