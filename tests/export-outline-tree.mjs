import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  p.setDefaultTimeout(15000);
  const source='[toc]\n\n# 春\n\n### 同名\n\n###### 细节\n\n## 同名\n\n# 冬\n\n[下篇](#同名-1)\n';
  await p.evaluate(text=>{
    loadFile({name:'目录.md',text});
    sectionNumbers.set('tree');
  },source);
  await q('#export').click();await q('#html-options').click();
  await q('#html-settings [name=theme]').selectOption('reader');
  await q('#html-settings [name=outline]').check();
  await q('#html-settings [type=submit]').click();
  const download=async()=>{
    const pending=p.waitForEvent('download');
    await q('#export').click();await q('#export-html').click();
    return readFile(await (await pending).path(),'utf8');
  };
  const stream=()=>p.evaluate(async text=>{
    const chunks=[];
    const html=streamHtml('目录','',chunk=>chunks.push(chunk),false,()=>{},true);
    const parts=text.split(/(?=# 冬)/).map(text=>({text}));
    parts.forEach(part=>html.inspect(part));
    html.prepare();await html.header();
    for(const part of parts)await html.project(part);
    await html.footer();html.release();
    return chunks.join('');
  },source);
  const examine=async (html,flat)=>{
    assert.doesNotMatch(html,/<script\b| onclick=|data-heading=/i);
    const reader=await p.context().browser().newPage({viewport:{width:360,height:552}});
    try{
      await reader.setContent(html);
      const panel=reader.locator('#rm-outline');
      const links=panel.locator('a');
      const branches=panel.locator('li > details');
      assert.equal(await branches.count(),flat?0:2);
      const captions=async selector=>(await reader.locator(selector).allTextContents()).map(t=>t.replace(/\s/g,' '));
      assert.deepEqual(await captions('#rm-outline a'),await captions('article > :is(h1,h2,h3,h6)'));
      assert.deepEqual(await captions('#rm-outline a'),await captions('.doc-toc a'));
      assert.equal(await links.count(),5);
      assert.equal(await panel.locator(':scope > details > ol > li').count(),flat?5:2);
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth&&document.documentElement.scrollWidth<=innerWidth));
      if(flat){
        const positions=await links.evaluateAll(items=>items.map(el=>el.getBoundingClientRect().x));
        assert.equal(new Set(positions).size,1);
      }else{
        // Opening a parent link must leave its child controls operable.
        await links.first().click();
        assert.ok(await reader.locator('h1#rm-section-1').evaluate(h=>h.matches(':target')));
        const toggle=branches.nth(1).locator(':scope > summary');
        await toggle.focus();await reader.keyboard.press('Enter');
        assert.ok(await links.nth(2).isHidden());
        assert.ok(await links.nth(3).isVisible());
        await toggle.click({position:{x:6,y:12}});
        assert.ok(await links.nth(2).isVisible());
      }
      await links.nth(3).click();
      assert.ok(await reader.locator('h2#rm-section-4').evaluate(h=>h.matches(':target')));
      await panel.locator(':scope > details > summary').click();
      assert.ok(await links.first().isHidden());
    }finally{await reader.close()}
  };
  await examine(await download(),false);
  await examine(await stream(),false);
  await q('#outline').click();
  await q('#outline-flat').click();
  await k.press('Escape');
  await examine(await download(),true);
  await examine(await stream(),true);
  assert.equal(await p.evaluate(()=>dirty),false);
});
console.log('Offline HTML sidebars follow the current flat or collapsible outline in ordinary and streamed exports');
