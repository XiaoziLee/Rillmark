import {test} from './browser.mjs';
import {macTextPoint} from './helpers/mac-text-point.mjs';
import assert from 'node:assert/strict';

await test(async(p,k,f,q)=>{
  await p.addInitScript(()=>{window.__rillMac=true;window.ipc={postMessage(){}}});
  await p.reload();await q('body[data-ready]').waitFor();
  const token='\\(x_i+\\frac{a}{b}\\)';
  const doc='### North bank\n\n> Upstream :smile: '+token+' in the morning\n\nBelow green banks';
  const edge=right=>q('#paper math').first().evaluate((m,right)=>{
    const r=m.getBoundingClientRect();
    return [r.left+r.width*(right ? .76 : .24),r.top+r.height/2];
  },right);
  for(const dense of [false,true])for(const mode of ['editor','reader','within','shift','origin',
      'cold-out','cold-in','cold-same','cold-cross','to-editor']){
    for(const right of [false,true]){
      const text=doc+(dense?'\n\nLow hills'.repeat(3500):'');
      const same=['within','cold-in','cold-same'].includes(mode);
      const word=same?'Upstream':(right!==(mode==='cold-cross'))?'green':'North';
      const x=text.indexOf(word)+2,y=text.indexOf(token)+(right?token.length:0);
      const [a,b]=[Math.min(x,y),Math.max(x,y)];
      const at=mode==='editor'||mode==='origin'?text.indexOf('morning')+2:x;
      await p.evaluate(text=>{
        state.inline=syntaxFeatures.emoji=true;loadFile({name:'Shore.md',text});
      },text);
      const start=await macTextPoint(p,word,2);
      if(!mode.startsWith('cold-'))await p.evaluate(at=>draw(at),at);
      const end=await edge(right);
      const reverse=['origin','cold-out','cold-same','cold-cross','to-editor'].includes(mode);
      const from=reverse?end:start,to=reverse?start:end;
      if(mode==='shift'){
        await k.down('Shift');
        try{await p.mouse.click(...to)}finally{await k.up('Shift')}
      }else{
        await p.mouse.move(...from);await p.mouse.down();
        await p.mouse.move(...to,{steps:10});await p.mouse.up();
      }
      const selected=async()=>assert.deepEqual(await p.evaluate(()=>{
        const f=active?.field;
        return f&&[active.start+f.selectionStart,active.start+f.selectionEnd,
          f.selectionDirection,document.activeElement===f,dirty];
      }),[a,b,(reverse?x<y:y<x)?'backward':'forward',true,false],JSON.stringify({dense,mode,right}));
      await selected();
      await k.press('Backspace');
      assert.ok(await p.evaluate(s=>serialized()===s&&dirty,text.slice(0,a)+text.slice(b)));
      await k.press('Meta+z');await selected();
      assert.ok(await p.evaluate(s=>serialized()===s,text));
    }
  }
},{width:830,height:760});
