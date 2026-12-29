import assert from 'node:assert/strict';

// Compare a previously captured page against a same-size changed disk
// page. Keep metadata current so only the actual byte comparison can warn.
export async function diskBatches(exercise){
  const base='x'.repeat(65532)+'\r\n\r\n';
  const source=base.repeat(44);
  for(const [conflict,auto] of [[true,false],[false,false],[true,true]])await exercise(source,async({p,disk})=>{
    await p.evaluate(({base,conflict,auto})=>{
      const post=ipc.postMessage;
      window.checkBatches=[];
      ipc.postMessage=text=>{
        const m=JSON.parse(text);
        if(m.op==='checkDisk'&&m.bases)checkBatches.push(m.bases.map(([n])=>n));
        post(text);
      };
      for(let page=1;page<42;page++)pageEdits.set(page,{
        page,offset:page*65536,next:(page+1)*65536,
        original:conflict&&page===40?'y'+base.slice(1):base,
        text:'改动'+page+base.slice(10)
      });
      status();
      if(auto)window.dispatchEvent(new Event('focus'));
      else diskChanges.check(true);
    },{base,conflict,auto});
    if(auto){
      await p.locator('#disk-warning').waitFor({state:'visible',timeout:30000});
      assert.equal(await p.locator('#disk-review').count(),0);
      assert.ok(await p.evaluate(()=>dirty&&diskChanges.conflict()&&pageEdits.get(40).text.startsWith('改动40')));
      await p.locator('#disk-warning').click();
    }
    if(conflict)await p.locator('#disk-review').waitFor({state:'visible',timeout:30000});
    else await p.waitForFunction(()=>document.querySelector('#toast').textContent.includes('42 个区段'),null,{timeout:30000});
    const batches=await p.evaluate(()=>checkBatches);
    assert.deepEqual(batches.map(b=>b.length),[16,16,10]);
    assert.equal(batches[2].includes(40),true);
    assert.equal(new Set(batches.flat()).size,42);
    await disk(source);
    if(!conflict)return;
    const selection=p.locator('#disk-review select');
    assert.equal(await selection.inputValue(),'40');
    assert.match(await selection.locator('option:checked').textContent(),/已修改.*上次核对有差异/);
    await p.locator('#disk-keep').click();
    await p.locator('#disk-review').waitFor({state:'detached'});
    // A locally removed edit does not repair the disk. Rechecking must
    // still start with the offending original and keep the warning.
    await p.evaluate(()=>{pageEdits.delete(40);diskChanges.check(true)});
    await p.locator('#disk-review').waitFor({state:'visible',timeout:30000});
    assert.equal(await selection.inputValue(),'40');
    assert.equal(await selection.locator('option:checked').textContent(),'第 41 区段 · 上次核对有差异');
    assert.deepEqual(await p.evaluate(()=>checkBatches[3].slice(0,10)),batches[2]);
    assert.ok(await p.evaluate(()=>dirty&&diskChanges.conflict()&&pageEdits.size===40&&
      pageEdits.get(39).text.startsWith('改动39')&&checkBatches.length===4));
    await p.locator('#disk-keep').click();
    await p.locator('#disk-review').waitFor({state:'detached'});
    await p.evaluate(()=>saveFile());
    await p.locator('#disk-review').waitFor({state:'visible'});
    await disk(source);
  });
}
