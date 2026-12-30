// RILLMARK_MAC_MATH_FALLBACK_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
const page=65536;
const formula='$$\\sq{x}\\label{here}$$';
const pad=(start='')=>{
  const size=page-Buffer.byteLength(start)-4;
  return start+('w'.repeat(1020)+'\r\n\r\n').repeat(Math.floor(size/1024))+'v'.repeat(size%1024)+'\r\n\r\n';
};
const source=Array.from({length:192},(_,i)=>{
  if(!i)return pad('\ufeff$$\\newcommand{\\sq}[1]{#1^2}$$\r\n\r\n');
  if(i<12)return pad('$$x='+i+'\\label{n'+i+'}$$\r\n\r\n');
  if(i===152)return pad(formula+'\r\n\r\nFrom $\\eqref{n11}$ to $\\eqref{later}$.\r\n\r\n');
  if(i===188)return pad('$$y\\label{later}$$\r\n\r\n');
  return pad();
}).join('');
assert.equal(Buffer.byteLength(source),192*page);

export async function macMathFallback(exercise){
  await exercise(source,async({p,key,edit,open,save,check,disk,history})=>{
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&flow.store?.pieces?.length);
    await ready();
    await p.evaluate(()=>{
      equationTags='all';state.inline=true;
      const send=ipc.postMessage;
      window.calls=[];
      ipc.postMessage=raw=>{
        const {op,first,count,withMath}=JSON.parse(raw);
        if(['readWindow','readMath','readIndex'].includes(op))calls.push({op,first,count,withMath});
        send(raw);
      };
    });
    const report=[];
    async function seek(glyph){
      await p.evaluate(async()=>{
        calls.length=0;
        await flow.jump({page:152,offset:3});
        const el=window.entered=active.field;
        const at=el.value.indexOf('x}');
        el.setSelectionRange(at,at+1,'backward');
      });
      await p.waitForFunction(g=>paper.querySelector('.equation-preview '+g)&&
        paper.querySelector('.equation-preview')?.textContent.endsWith('(13)')&&
        [...paper.querySelectorAll('[data-equation]')].map(a=>a.textContent).join(' ')==='(12) (14)',glyph,{timeout:25000});
      const result=await p.evaluate(()=>{
        const f=active.field;
        return {requests:calls.filter(r=>r.op==='readMath').map(r=>r.first),
          seeks:calls.filter(r=>r.withMath).length,pages:calls.reduce((n,r)=>n+(r.op==='readWindow'?r.count:0),0),
          selection:[f===entered,f===document.activeElement,f.value,f.value.slice(f.selectionStart,f.selectionEnd),f.selectionDirection]};
      });
      assert.deepEqual(result.selection,[true,true,formula,'x','backward']);
      assert.ok(result.pages<96);
      report.push(result);
      await key.press('Escape');
    }
    await seek('msup');
    assert.equal(report[0].seeks,1);assert.equal(report[0].requests[0],0);
    assert.ok(report[0].requests.some(p=>p>32));
    const revised=source.replace('#1^2','#1_2');
    await edit(0,'#1^2','#1_2');await check(source,revised);
    await seek('msub');await disk(source);
    await history();await check(source,source);await key.press('Escape');await seek('msup');
    await history(true);await check(source,revised);await key.press('Escape');await seek('msub');
    await save('liveSavePages');await disk(revised);await check(revised,revised);
    await open();await ready();await seek('msub');await disk(revised);await check(revised,revised);
    console.log(JSON.stringify({bytes:Buffer.byteLength(revised),report}));
  });
}
