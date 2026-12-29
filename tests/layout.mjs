import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async(p,k,f,q)=>{
  for(const desktop of [false,true]){
    if(desktop){
      await p.addInitScript(()=>window.ipc={postMessage(){}});
      await p.reload();
      await p.waitForSelector('body[data-ready]');
    }
    await p.evaluate(()=>rillNative({type:'opened',name:'超长文档名'.repeat(25)+'.md',text:'# 目录\n\n文字'}));
    for(const width of [320,360,490,491,520,680,681,770,1040]){
      await p.setViewportSize({width,height:620});
      const bounds=await p.evaluate(()=>{
        const nodes=[...document.querySelectorAll('header nav,header,body')];
        return {overflow:nodes.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.id||n.tagName),
          name:document.querySelector('#name').offsetWidth,
          outside:[...document.querySelectorAll('header button')].filter(n=>n.offsetWidth&&
            (n.getBoundingClientRect().left<0||n.getBoundingClientRect().right>innerWidth+1)).map(n=>n.id)};
      });
      assert.deepEqual(bounds.overflow,[],JSON.stringify({width,desktop,bounds}));
      assert.deepEqual(bounds.outside,[]);
      assert.ok(bounds.name>32,JSON.stringify({width,desktop,bounds}));
      if(width===320||width===520){
        await q('#view').click();
        const panel=await q('#view-panel').boundingBox();
        const bar=await q('header').boundingBox();
        assert.ok(panel.y>=bar.height-3);
        await k.press('Escape');
        await q('#find-button').click();
        assert.ok((await q('#find-panel').boundingBox()).y>=bar.height);
        await k.press('Escape');
      }
    }
  }
});
console.log('Narrow Web and desktop windows preserve all header controls and long names OK');
