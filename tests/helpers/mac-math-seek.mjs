import {coldEdge} from './mac-cold-edge.mjs';

// Hold only the formula reply. The prose, headings and editable field are live.
export async function mathSeek(p,q,tail,offset){
  const open=await coldEdge(p,q);
  await p.evaluate(()=>{
    const source='$$\\newcommand{\\sq}[1]{#1^2}$$\n\n$$y\\label{early}$$\n\n';
    const page=window.edgePage;
    window.edgePage=i=>i?page(i):source+'a'.repeat(PAGE-source.length-2)+'\n\n';
    const host=ipc.postMessage;
    ipc.postMessage=raw=>{
      const {op,id,first,count,documentId}=JSON.parse(raw);
      if(op==='readMath'){
        window.releaseMath=(fail=false)=>{
          const nextPage=Math.min(40,first+count-Number(first+count<40));
          const pages={cursor:{nextPage,state:{}},candidates:first?[]:[{page:0}]};
          rillNative({type:'mathData',id,documentId,...(fail?{message:'暂时无法读取'}:{pages})});
        };
      }else{
        host(raw);if(op==='readIndex')queueMicrotask(indexReply);
      }
    };
    state.inline=true;equationTags='all';
  });
  await open(tail);
  await p.evaluate(async offset=>{
    fileInfo.mathIndex=true;
    await flow.jump({page:39,offset});
    window.initialField=active.field;
  },offset);
  await p.waitForFunction(()=>!!window.releaseMath);
}
