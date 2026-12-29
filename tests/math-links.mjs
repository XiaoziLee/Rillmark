import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
await test(async(p,k,f,q)=>{
  const md='前向 $\\eqref{eq:one}$，未知 $\\ref{missing}$\n\n'+
    '正文\n\n'.repeat(50)+'$$\ny=x^2\\label{eq:one}\n$$\n\n后向 $\\ref{eq:one}$';
  await p.evaluate(text=>loadFile({name:'方程.md',text}),md);
  await q('#inline').click();await q('#equation-tags').selectOption('all');
  assert.equal(await q('#paper a[data-equation][href]').count(),0);
  const reader=await p.context().browser().newPage();
  const requests=[];
  reader.on('request',r=>requests.push(r.url()));
  try{
    for(const id of ['#export-html','#export-plain']){
      const save=p.waitForEvent('download');
      await q('#export').click();await q(id).click();
      const html=await readFile(await (await save).path(),'utf8');
      await reader.goto('about:blank');await reader.setContent(html);
      const links=reader.locator('article a[href]');
      assert.deepEqual(await links.allTextContents(),['(1)','1']);
      assert.deepEqual(await links.evaluateAll(items=>items.map(n=>n.getAttribute('href'))),['#rm-eq-eq:one','#rm-eq-eq:one']);
      assert.equal(await reader.locator('[id="rm-eq-eq:one"]').count(),1);
      await links.first().click({timeout:4000});
      await reader.waitForFunction(()=>location.hash==='#rm-eq-eq:one'&&scrollY>0,null,{timeout:4000});
    }
    assert.deepEqual(requests,[]);
  }finally{await reader.close()}
  const invalid=await p.evaluate(()=>{
    const el=document.createElement('div');
    for(const name of ['same','same','bad/target','a%20b']){
      const target=document.createElement('span'),link=document.createElement('a');
      link.dataset.equation='#rm-eq-'+name;target.id=link.dataset.equation.slice(1);
      link.textContent='(1)';el.append(target,link);
    }
    projectMathLinks(el);
    return el.querySelectorAll('a[href]').length;
  });
  assert.equal(invalid,0);
  assert.deepEqual(await p.evaluate(()=>[serialized(),dirty]),[md,false]);
});
console.log('Only unique rendered equations link in styled and plain offline HTML, including forward references');
