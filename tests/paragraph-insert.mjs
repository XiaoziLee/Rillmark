import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const open=(text,pos)=>p.evaluate(([text,pos])=>{
    loadFile({text,name:'插入.md'});
    draw(pos);
  },[text,pos]);
  const command=name=>p.evaluate(name=>executeEditorCommand('insert-'+name),name);
  const blank=async()=>{
    assert.deepEqual(await p.evaluate(()=>[active?.field?.value,active?.field===document.activeElement]),['',true]);
    await k.insertText('新段');
  };
  const table='|甲|乙|\n|---|---|\n|一|二|';
  for(const block of ['甲🌏\n乙','~~~rust\n# example\n~~~','$$\nx^2\n$$',table]){
    for(const side of ['before','after']){
      const s='# 开始\n'+block+'\n# 末段';
      await open(s,s.indexOf(block)+1);
      if(block===table){
        assert.ok(await q('.grid-editor input:focus').count());
        await command(side);
      }else await q('#headings').selectOption('insert-'+side);
      await blank();
      assert.equal(await p.evaluate(()=>state.text),side==='before'?
        '# 开始\n\n新段\n\n'+block+'\n# 末段':'# 开始\n'+block+'\n\n新段\n\n# 末段');
      await k.press('Control+z');
      await k.press('Control+z');
      assert.equal(await p.evaluate(()=>serialized()),s);
    }
  }
  for(const [side,source,expected] of [
    ['before','首段','新段\n\n首段'],['after','末段','末段\n\n新段'],
    ['after','末段\n','末段\n\n新段\n'],['before','\ufeff首段\r\n\r\n下文\n','\ufeff新段\r\n\r\n首段\r\n\r\n下文\n']
  ]){
    await open(source,0);
    await command(side);await blank();
    assert.equal(await p.evaluate(()=>serialized()),expected);
    await k.press('Control+z');await k.press('Control+z');
    assert.equal(await p.evaluate(()=>serialized()),source);
    await k.press('Control+y');await k.press('Control+y');
    assert.equal(await p.evaluate(()=>serialized()),expected);
  }
  await open('甲\n\n乙\n\n丙',3);
  await q('#source').click();
  await f.evaluate(n=>n.setSelectionRange(3,3));
  await command('after');await k.insertText('新段');
  assert.equal(await f.inputValue(),'甲\n\n乙\n\n新段\n\n丙');
  await f.dispatchEvent('compositionstart');
  await command('after');
  assert.equal(await f.inputValue(),'甲\n\n乙\n\n新段\n\n丙');
  await f.dispatchEvent('compositionend');
});

await test(async(p,k,f,q)=>{
  const head='~~~rust\r\n'+'let x=1;\n'.repeat(600);
  const prefix='\ufeff'+'x'.repeat(65536-3-4-Buffer.byteLength(head)-1)+'\r\n\r\n';
  const block=head+'🌏\n~~~';
  const tail='\r\n\r\n# 文末标题\n\n';
  await p.evaluate(async parts=>{
    await webOpen(new File([...parts,'后续段落\n\n'.repeat(180000)],'跨页.md'));
    await flow.jump({page:1,offset:1});
  },[prefix,block,tail]);
  for(const side of ['before','after']){
    await p.evaluate(()=>flow.jump({page:1,offset:1}));
    await p.evaluate(side=>executeEditorCommand('insert-'+side),side);
    assert.deepEqual(await p.evaluate(()=>[active?.field?.value,active?.field===document.activeElement]),['',true]);
    await k.insertText('新增');
    const raw=await p.evaluate(()=>flow.store.pieces.map(x=>x.raw).join(''));
    const next=raw.slice(prefix.length,raw.indexOf('# 文末标题'));
    assert.equal(next.replace(/\r\n/g,'\n'),side==='after'?
      block.replace(/\r\n/g,'\n')+'\n\n新增\n\n':'新增\n\n'+block.replace(/\r\n/g,'\n')+'\n\n');
    assert.ok(raw.startsWith(prefix)&&next.includes(block)&&raw.includes(tail));
    await k.press('Control+z');await k.press('Control+z');
    await p.waitForFunction(()=>!dirty&&!pageEdits.size);
  }
});
