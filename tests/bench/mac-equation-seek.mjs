// RILLMARK_MAC_EQUATIONS_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
// Compile native/examples/document_io first. RILLMARK_EQUATION_MIB=1024
// exercises a real GiB file without sending the gap text over the test pipe.
import assert from 'node:assert/strict';

const mib=Number(process.env.RILLMARK_EQUATION_MIB||64);
assert.ok([16,64,256,1024].includes(mib));
const size=mib*2**20,page=65536,gap=(size-4*page)/2;
const fill=(a,b='')=>{
  const n=page-Buffer.byteLength(a+b)-4;
  return a+('w'.repeat(1020)+'\r\n\r\n').repeat(Math.floor(n/1024))+'z'.repeat(n%1024)+'\r\n\r\n'+b;
};
const formula='$$\\sq{z}\\label{last}$$';
const macro='$$\\newcommand{\\sq}[1]{#1^2}$$';
const prefix='### 文末🌙\r\n\r\n';
const parts=[
  fill('\ufeff### 观测点\r\n\r\n'+macro+'\r\n\r\n','~~~text\r\n$$x=0$$\r\n'),
  fill('$$notMath$$\r\n~~~\r\n\r\n','$$\r\nx=1\\lab')+fill('el{middle}\r\n$$\r\n\r\n'),
  fill(prefix+formula+'\r\n\r\nSee $\\eqref{middle}$\r\n\r\n')
];
const offset=prefix.replaceAll('\r','').length+3;
const gaps=[gap,gap];
assert.equal(parts.reduce((s,v)=>s+Buffer.byteLength(v),2*gap),size);
const altered=parts.map((s,i)=>i===0?s.replace('#1^2','#1_2'):s);
const bands={
  init:{op:'initBands',parts,gaps},
  async disk(send,expected){
    const reply=await send({op:'checkBands',parts:expected,gaps});
    assert.deepEqual(reply,{length:size,firstDifference:null});
  },
  check(base,expected,{dirty,patches}){
    const changed=expected[0]!==base[0];
    assert.equal(dirty,changed);assert.equal(patches.length,Number(changed));
    if(changed){
      const [patch]=patches;
      assert.equal(patch.offset,0);assert.equal(patch.next,page);
      assert.equal(patch.text,expected[0]);assert.equal(patch.original,base[0]);
    }
  }
};

export async function macEquationSeek(exercise){
  await exercise(parts,async({p,key,edit,open,save,check,disk})=>{
    const results=[];
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&flow.store?.pieces?.length);
    await ready();
    await p.evaluate(()=>{
      state.inline=true;equationTags='all';
      const send=window.ipc.postMessage;
      window.ipc.postMessage=raw=>{
        const {op,first,count,withMath}=JSON.parse(raw);
        if(window.requests&&['readWindow','readMath','readIndex'].includes(op))window.requests.push([op,first,count,withMath]);
        return send(raw);
      };
    });
    const jump=async(which,glyph)=>{
      const start=performance.now();
      await p.evaluate(async({page,offset})=>{
        window.requests=[];
        await flow.jump({page,offset});
        const f=active?.field;
        if(!f||f!==document.activeElement||f.readOnly||f.disabled||!f.isConnected||!f.getClientRects().length)
          throw Error('tail editor was not ready for input');
        window.tailInput=f;
        const at=f.value.indexOf('z}');
        if(at<0)throw Error('the target did not contain the selected symbol');
        f.setSelectionRange(at,at+1,'backward');
      },{page:size/page-1,offset});
      // Provisional Markdown source accepts typing before its incoming
      // continuation state and the earlier TeX definitions are known.
      const editableMs=Math.round(performance.now()-start);
      const preview=p.locator('.equation-preview');
      await preview.waitFor();
      const previewMs=Math.round(performance.now()-start);
      try{
        await p.waitForFunction(glyph=>{
          const el=document.querySelector('.equation-preview');
          return !!el?.querySelector(glyph)&&el.textContent.includes('(3)')&&
            document.querySelector('a[data-equation]')?.textContent==='(2)';
        },glyph,{timeout:Math.max(18000,mib*180)});
      }catch(err){
        console.error(await p.evaluate(()=>[active?.block.kind,active?.field?.value?.slice(0,80),
          document.querySelector('.equation-preview')?.textContent?.slice(0,100),
          document.querySelector('a[data-equation]')?.textContent,mathIndex(flow.store).next,requests.length,
          document.querySelector('#toast')?.textContent]));
        throw err;
      }
      const resolvedMs=Math.round(performance.now()-start);
      const result=await p.evaluate(()=>{
        const calls=op=>requests.filter(r=>r[0]===op);
        const el=active.field;
        return {pages:calls('readWindow').reduce((n,r)=>n+r[2],0),scans:calls('readMath').length,
          index:calls('readIndex').length,hints:calls('readIndex').filter(r=>r[3]).length,selection:[el===tailInput,document.activeElement===el,
            el.value.slice(el.selectionStart,el.selectionEnd),el.selectionDirection],
          text:el.value,native:fileInfo.mathIndex===true};
      });
      assert.deepEqual(result.selection,[true,true,'z','backward']);
      assert.equal(result.text,formula);
      if(result.native){
        assert.deepEqual([result.hints,result.scans],[1,0]);
        assert.ok(result.pages<=16,JSON.stringify(result));
      }
      results.push({which,editableMs,previewMs,resolvedMs,...result});
      console.log(which,JSON.stringify(results.at(-1)));
    };
    await jump('opening','msup');await check(parts,parts);
    await key.press('Escape');
    await edit(0,'#1^2','#1_2');await check(parts,altered);
    await key.press('Escape');
    await jump('unsaved','msub');await check(parts,altered);await disk(parts);
    await save('liveSavePages');await disk(altered);await check(altered,altered);
    await open();await ready();await jump('reopened','msub');await check(altered,altered);await disk(altered);
    console.log(JSON.stringify({bytes:size,results}));
  },bands);
}
