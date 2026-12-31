// A single program extends well beyond the mounted portion. Keep every line
// the same byte width so changing viewport width affects only visual wrapping.
export const line=n=>'const item'+String(n).padStart(4,'0')+' = "river '+String(n).padStart(4,'0')+'"; // '+'r'.repeat(42);
export const program=Array.from({length:2900},(_,i)=>line(i)).join('\n');
export const source='First\n\n~~~javascript\n'+program+'\n~~~\n\nEnd';

export async function macCode(p,q,wrap='wrap',width){
  await p.addInitScript(({wrap,width})=>{
    window.__rillMac=true;
    window.ipc={postMessage(){}};
    localStorage.setItem('rillmark.fence',JSON.stringify({wrap,width}));
  },{wrap,width});
  await p.reload();await q('body[data-ready]').waitFor();
  await p.evaluate(async text=>{
    loadFile({name:'River.md',text});
    await document.fonts.ready;
    window.settleCode=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
    await settleCode();
  },source);
}

export async function atSeam(p){
  await p.evaluate(async()=>{
    const b=blocks.find(b=>b.literal);
    scrollPane.scrollTop+=b.node.getBoundingClientRect().bottom-280;
    await settleCode();
  });
  await p.waitForFunction(()=>blocks.filter(b=>b.literal).length>=2);
}
