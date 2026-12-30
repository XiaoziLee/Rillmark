import assert from 'node:assert/strict';

export async function illustrations(p,k,f,q){
  const network=[];
  await p.route(/^https?:/,r=>{network.push(r.request().url());return r.abort()});
  await p.addInitScript(()=>{
    window.__rillMac=true;window.paths=[];
    localStorage.setItem('rillmark.tab.formats','1');
    window.ipc={postMessage:s=>{
      const m=JSON.parse(s);
      if(m.op==='image'){
        paths.push(m.path);
        if(m.path==='./water.png')queueMicrotask(()=>receiveImage(m.path,window.river));
      }
    }};
  });
  await p.reload();await q('body[data-ready]').waitFor();
  const load=async text=>{
    await p.evaluate(text=>{
      const c=document.createElement('canvas');
      c.width=276;c.height=150;window.river=c.toDataURL();
      paths.length=0;
      loadFile({name:'River.md',text});
    },text);
    await p.evaluate(()=>Promise.all([...paper.querySelectorAll('img[data-path="./water.png"]')].map(i=>i.decode())));
  };
  const expect=async(text,dirty=false)=>{
    assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[text,dirty]);
    assert.deepEqual(network,[]);
  };
  const selected=async(start,value)=>{
    assert.equal(await q('#image-size[open]').count(),0);
    assert.deepEqual(await f.evaluate(el=>[el===document.activeElement,el.selectionStart,
      el.value.slice(el.selectionStart,el.selectionEnd)]),[true,start,value]);
  };
  const undo=async text=>{await k.press('Meta+z');await expect(text)};
  return {load,selected,undo,expect};
}
