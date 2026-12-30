// RILLMARK_MAC_LATE_TEXT_ONLY=1 runs a disk-backed seek with its real
// prefix reply held. No fixture or expected value comes from the editor.
import assert from 'node:assert/strict';

export async function macLateText(exercise){
  const mib=Number(process.env.RILLMARK_LATE_MIB??64);
  assert.ok([16,64,1024].includes(mib));
  const size=mib*2**20,page=65536,last=size/page-1;
  const gap=(size-4*page)/2,gaps=[gap,gap];
  const pad=(start,n=1)=>{
    const rest=page*n-Buffer.byteLength(start)-4;
    return start+('a'.repeat(1020)+'\r\n\r\n').repeat(Math.floor(rest/1024))+
      'b'.repeat(rest%1024)+'\r\n\r\n';
  };
  const left='### 末页🌙\r\n\r\n**Moon** $x+\\frac{1}{2}+';
  const initial='\\sqrt{7}';
  const parts=[pad('\ufeff### Start\r\n\r\n'),pad('> Middle\r\n\r\n',2),
    pad(left+initial+'$ after **光**.\r\n\r\n')];
  const modify=value=>[parts[0],parts[1],parts[2].replace(initial,()=>value)];
  const draft=modify('\\sq'),fixed=modify('\\sqrt{5}'),deleted=modify('\\sqrt{}');
  const offset=left.replaceAll('\r','').length;
  let comparisons=0;
  const bands={
    init:{op:'initBands',parts,gaps},
    check(base,expected,{dirty,patches}){
      const changed=base[2]!==expected[2];
      assert.equal(dirty,changed);
      assert.equal(patches.length,Number(changed));
      if(!changed)return;
      const [p]=patches;
      assert.equal(p.offset,last*page);
      assert.equal(p.next,last*page+Buffer.byteLength(base[2]));
      assert.ok(p.original===base[2]&&p.text===expected[2]);
    },
    async disk(send,expected){
      const reply=await send({op:'checkBands',parts:expected,gaps});
      assert.deepEqual(reply,{length:last*page+Buffer.byteLength(expected[2]),firstDifference:null});
      comparisons++;
    }
  };
  await exercise(parts,async({p,key,delayRead,save,disk,check,history,open})=>{
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&!!flow.store?.pieces.length);
    const jump=()=>p.evaluate(({last,offset,n})=>
      flow.jump({page:last,offset},{page:last,offset:offset+n}),{last,offset,n:initial.length});
    const selected=()=>p.evaluate(()=>{
      const f=active.field;
      return [f===window.savedInput,f===document.activeElement,f.value.slice(f.selectionStart,f.selectionEnd)];
    });
    await ready();
    await delayRead(last-1,jump,async()=>{
      assert.equal(await p.evaluate(()=>{
        window.savedInput=active.field;
        return active.block.kind;
      }),'context-pending');
      assert.deepEqual(await selected(),[true,true,initial]);
      await key.insertText('\\sq');await check(parts,draft);
      assert.equal(await p.locator('.mac-tex-unknown').count(),0);
    },'readIndex');
    const token=p.locator('.mac-tex-unknown');
    await token.waitFor({timeout:10000});
    await token.click();
    assert.deepEqual(await selected(),[true,true,'\\sq']);
    await key.insertText('\\sqrt{5}');await check(parts,fixed);
    await p.locator('.inline-preview msqrt').waitFor();
    await key.press('ArrowLeft');
    await disk(parts);
    await save('liveSavePages',async()=>{
      await key.press('Backspace');await check(parts,deleted);
    });
    await disk(fixed);await check(fixed,deleted);
    await history();await check(fixed,fixed);
    await history();await check(fixed,draft);await disk(fixed);
    await history(true);await check(fixed,fixed);
    await history(true);await check(fixed,deleted);
    await history();await check(fixed,fixed);
    await open();await ready();await jump();
    await p.locator('.inline-preview msqrt').waitFor();
    assert.equal((await selected())[2],'\\sqrt{5}');
    await check(fixed,fixed);await disk(fixed);
    console.log(JSON.stringify({bytes:size,comparisons,editedBeforeIndex:true,deletedDuringSave:true}));
  },bands);
}
