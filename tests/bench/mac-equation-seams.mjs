// RILLMARK_MAC_EQUATION_LINE_ONLY=1 RILLMARK_EQUATION_SEAMS=1.
// Put a known byte of each expression at a real 64 KiB read boundary.
// Input and output are built without using editor positions or page edits.
import assert from 'node:assert/strict';

export async function macEquationSeams(exercise,bands){
  const page=65536,region=8*page;
  const samples=[];
  let base='\ufeff# 观测日志\r\n\r\n';
  const fill=length=>{
    const line='plain text '.repeat(24)+'\r\n\r\n';
    assert.ok(length>line.length);
    return line.repeat(Math.floor((length-4)/line.length))+'x'.repeat((length-4)%line.length)+'\r\n\r\n';
  };
  for(const n of [1,2,3,4,5,6,7]){
    const dollar=n%2===0;
    const left=dollar?'$':'\\(',right=dollar?'$':'\\)';
    const tex='\\frac{'+n+'}{\\sqrt{x+1}}';
    const atom=left+tex+right;
    const cuts=[1,1,5,9,16,atom.length-1,atom.length-1];
    const label='观测第'+n+'行';
    const head='潮汐🌙 **'+label+'** ';
    const at=n*page-cuts[n-1];
    base+=fill(at-Buffer.byteLength(base+head))+head;
    assert.equal(Buffer.byteLength(base),at);
    base+=atom+'，记录水位。\r\n\r\n';
    assert.equal(Buffer.from(base)[n*page],atom.charCodeAt(cuts[n-1]));
    samples.push({n,label,tex});
  }
  base+=fill(region-Buffer.byteLength(base));
  assert.equal(Buffer.byteLength(base),region);
  const init={...bands.init,parts:[base,...bands.init.parts.slice(1)]};
  await exercise(base,async({p,key,save,history,open,disk,check})=>{
    const focus=async({n,label,tex})=>{
      await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),n);
      await p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&
        !paper.hasAttribute('data-context-pending'));
      const row=p.locator('.flow-run p').filter({hasText:label});
      await row.locator('mfrac').first().click();
      const selected=await p.evaluate(()=>{
        const f=active.field;
        return [f.value.slice(f.selectionStart,f.selectionEnd),f===document.activeElement];
      });
      assert.deepEqual(selected,[tex,true]);
    };
    let next=base;
    await disk(base);
    for(const entry of samples){
      const {n,tex}=entry;
      await focus(entry);
      await key.press('Backspace');await check(base,next.replace(tex,''));
      await history();await check(base,next);
      const value='y_{'+n+'}';
      await key.insertText(value);
      next=next.replace(tex,value);
      await check(base,next);
      await key.press('Escape');
    }
    await disk(base);
    await save('liveSavePages');
    await disk(next);await check(next,next);
    await open();await disk(next);await check(next,next);
    for(const {n,label} of samples){
      await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),n);
      await p.waitForFunction(()=>!flow.reading&&!pageBusy&&!paper.hasAttribute('data-context-pending'));
      const row=p.locator('.flow-run p').filter({hasText:label});
      await row.locator('msub').waitFor();
      assert.equal(await row.locator('msub mn').textContent(),String(n));
    }
    console.log(JSON.stringify({bytes:100*2**20,finalBytes:100*2**20+Buffer.byteLength(next)-region,
      boundaries:samples.length,comparisons:4}));
  },{...bands,init});
}
