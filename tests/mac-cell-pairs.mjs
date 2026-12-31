import assert from 'node:assert/strict';
import {test} from './browser.mjs';
import {macCells} from './helpers/mac-cells.mjs';
import {startPreedit} from './helpers/preedit.mjs';

await test(async(p,k,f,q)=>{
  const {cell,open,expect,select,menu}=await macCells(p,k,q);
  const sequence=await open('short','A');
  await k.type('(');await expect('A()',2);await sequence('A()');
  await k.press('Backspace');await expect('A',1);await sequence('A');
  await k.type('(x)y');await expect('A(x)y',5);await sequence('A(x)y');
  await k.press('Meta+Shift+ArrowLeft');await expect('A(x)y',0,5,'backward');
  await k.type('[');await expect('[A(x)y]',1,6,'backward');await sequence('[A(x)y]');
  for(const mode of ['short','dense','fragment','paged']){
    const raw='雨<Br />🌙\\|光<br>。',text='雨\n🌙|光\n。',at=text.length;
    const check=await open(mode,raw);
    await k.type('([');await expect(text+'([])',at+2);await check(raw+'([])');
    await k.type('"Moon"])');await expect(text+'(["Moon"])',at+10);await check(raw+'(["Moon"])');
    await k.insertText('【');await expect(text+'(["Moon"])【】',at+11);
    await k.press('Backspace');await check(raw+'(["Moon"])');
    await menu('undo');await expect(text+'(["Moon"])【】',at+11);
    await menu('redo');await check(raw+'(["Moon"])');
    for(const dir of ['backward','forward']){
      const verify=await open(mode,raw);
      await select(0,at-1,dir);
      await k.type('(');
      await expect('('+text.slice(0,-1)+')。',1,at,dir);await verify('('+raw.slice(0,-1)+')。');
      await k.insertText('“');
      await expect('(“'+text.slice(0,-1)+'”)。',2,at+1,dir);await verify('(“'+raw.slice(0,-1)+'”)。');
      await menu('undo');await expect('('+text.slice(0,-1)+')。',1,at,dir);
      await menu('undo');await expect(text,0,at-1,dir);await verify(raw);
      await menu('redo');await expect('('+text.slice(0,-1)+')。',1,at,dir);
    }
    const plain=await open(mode,'()');
    await select(1);await k.type(')');await plain('())');
    await menu('undo');await select(1);await k.press('Backspace');await plain(')');
    const styled=await open(mode,raw);
    await k.press('Meta+b');await k.type('(');await expect(text+'**()**',at+3);
    await styled(raw+'**()**');await k.type('X)');await expect(text+'**(X)**',at+5);
    await menu('undo');await styled(raw+'**()**');await menu('undo');await styled(raw);
  }
  // A single opening character would fit, but a pair would make the
  // physical row exceed 4096. Never lose the selected 4077 characters.
  const long='X'.repeat(4087),limit=await open('fragment','X');
  await k.insertText(long.slice(1));await limit(long);
  await select(5,4082);await k.type('(');
  await expect(long,5,4082,'backward');await limit(long);
  const markup=await open('fragment','风<BR/>🌙\\|光');
  await p.evaluate(()=>pairSettings.markup=true);
  await select(0,6);await k.type('*');await markup('*风<BR/>🌙\\|光*');
  await expect('*风\n🌙|光*',1,7,'backward');
  await menu('undo');await markup('风<BR/>🌙\\|光');
  const prose=await open('short','');
  await k.type("don't");await k.insertText('。');await k.type('\\(');await prose("don't。\\(");
  const quote=await open('short','');
  await k.type('"say \\"hi\\""');await quote('"say \\"hi\\""');
  const ime=await startPreedit(p);
  const cjk=await open('short','字');
  await ime.compose('hou');await ime.commit('【后】');await cjk('字【后】');
  await menu('undo');await cjk('字');
  assert.ok(await cell.evaluate(el=>el.dispatchEvent(new InputEvent('beforeinput',
    {bubbles:true,cancelable:true,isComposing:true,inputType:'insertText',data:'【'}))));
  await p.evaluate(()=>{pairSettings.bracket=false;pairSettings.quote=false});
  await k.type('("');await cjk('字("');
});
console.log('Mac cells pair only generated prose closers and preserve directed ranges across literal pipes, line breaks and history');
