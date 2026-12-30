// RILLMARK_MAC_END_BLOCKS_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
import assert from 'node:assert/strict';
import {source} from './mac-tail.mjs';

export async function macEndBlocks(exercise){
  const header='| 日期 | 事件 |\r\n| --- | ---: |\r\n';
  const row='| 重复 | 月🌙\\|光 |';
  for(const [label,tail,at] of [
    ['code','~~~rust\r\nlet n = 2;\r\n~~~',5],
    ['math','$$\r\nT = 2\\pi\\sqrt{L/g}\r\n$$',4],
    ['grid',header+(row+'\r\n').repeat(8)+row,2],
    ['fragment',header+(row+'\r\n').repeat(15500)+row,2]
  ]){
    const text=source+tail,base=text.length-at;
    const insert=label==='math'?'+3':'末';
    const edited=text.slice(0,base)+insert+text.slice(base);
    const deleted=text.slice(0,base)+insert.slice(0,-1)+text.slice(base);
    const table=label==='grid'||label==='fragment';
    await exercise(text,async({p,key,check,disk,save,delayRead,open})=>{
      const last=Math.ceil(Buffer.byteLength(text)/65536)-1;
      const end=()=>key.press('Meta+ArrowDown');
      const ready=async suffix=>{
        await p.waitForFunction(()=>!flow.reading&&!pageBusy&&active&&!paper.hasAttribute('data-context-pending'));
        const actual=await p.evaluate(()=>{
          const f=document.activeElement,b=f.getBoundingClientRect(),s=scrollPane.getBoundingClientRect();
          return [active.block.kind,f.matches('.grid-editor input')?f.value:
            f.value?.slice(0,f.selectionStart).split('\n').at(-1),f.selectionStart===f.selectionEnd,
            b.bottom>s.top&&b.top<s.bottom,!!active.fragmentCell];
        });
        assert.deepEqual(actual,[label==='grid'?'table':label==='fragment'?'table-fragment':label,
          (table?'月🌙|光':label==='code'?'let n = 2;':'T = 2\\pi\\sqrt{L/g}')+suffix,true,true,label==='fragment']);
      };
      await delayRead(last-1,end,async()=>{
        await p.waitForFunction(()=>!flow.reading&&paper.hasAttribute('data-context-pending')&&
          !!active?.field&&active.field===document.activeElement);
      },'readIndex');
      await ready('');
      await check(text,text);
      await key.insertText(insert);await check(text,edited);
      await key.press('Backspace');await check(text,deleted);
      await key.press('Meta+z');
      await p.waitForFunction(()=>!flow.reading&&!pageBusy);
      await check(text,edited);
      await ready(insert);
      if(table){
        await key.insertText('春');
        await check(text,text.slice(0,base)+insert+'春'+text.slice(base));
        await p.evaluate(()=>rillNative({type:'menu',command:'undo'}));
        await ready(insert);await check(text,edited);
      }
      await key.press('Meta+Home');
      await p.waitForFunction(()=>!flow.reading&&state.text.startsWith('### 河边日记 0'));
      await end();await ready(insert);await check(text,edited);
      await save('liveSavePages');await disk(edited);await check(edited,edited);
      if(table){
        await ready(insert);
        await key.press('Meta+z');await ready('');await check(edited,text);await disk(edited);
        await key.press('Meta+Shift+z');await ready(insert);await check(edited,edited);
      }
      await open();await end();await ready(insert);await disk(edited);
      if(table){
        const added=s=>text.slice(0,base)+insert+s+text.slice(base);
        await key.insertText('风');
        await save('liveSavePages',async()=>key.insertText('雪'));
        await ready(insert+'风雪');await disk(added('风'));await check(added('风'),added('风雪'));
        await key.press('Meta+z');await ready(insert+'风');await check(added('风'),added('风'));
        await key.press('Meta+Shift+z');await ready(insert+'风雪');await check(added('风'),added('风雪'));
      }
      console.log(label,Buffer.byteLength(edited),'bytes with mixed line endings and BOM verified after open');
    });
  }
  for(const count of [1,15501]){
    const body=header+(row+'\r\n').repeat(count)+'\r\n'+source.slice(1);
    const original='\ufeff'+body,leading='\ufeff起点🌙\r\n\r\n'+body;
    await exercise(original,async({p,key,open,check,disk,save})=>{
      const cell=p.locator('.grid-editor input:focus');
      await key.press('Meta+Home');await cell.waitFor();
      assert.equal(await cell.inputValue(),'日期');
      assert.equal(await p.evaluate(()=>!!active.fragmentCell),count>1);
      await cell.evaluate(el=>el.setSelectionRange(1,1));
      await key.press('ArrowUp');
      await p.waitForFunction(()=>active?.field===document.activeElement&&active.field.value==='');
      await check(original,original);
      await key.insertText('起点🌙');await check(original,leading);
      await key.press('Meta+z');await cell.waitFor();
      assert.deepEqual(await cell.evaluate(el=>[el.value,el.selectionStart]),['日期',1]);
      await check(original,original);
      await key.press('Meta+Shift+z');
      await p.waitForFunction(()=>active?.field?.value==='起点🌙'&&!flow.reading);
      await check(original,leading);
      await save('liveSavePages');await disk(leading);
      await open();await key.press('Meta+Home');
      await p.waitForFunction(()=>active?.field?.value==='起点🌙'&&!flow.reading);
      await check(leading,leading);
      await p.locator('#paper th').first().click();await cell.waitFor();
      assert.equal(await cell.inputValue(),'日期');
      await key.insertText('甲');
      const edited=await cell.inputValue();
      assert.equal(edited.replace('甲',''),'日期');
      const final=leading.replace('日期',edited);
      await check(leading,final);await save('liveSavePages');await disk(final);
      console.log('Leading text before',count,'rows retained the BOM, CRLF and editable header');
    });
  }
  for(const count of [1,15501])for(const eol of ['','\r\n']){
    const base=source+header+(row+'\r\n').repeat(count-1)+row,original=base+eol;
    const draft=base+'\r\n\r\n方向🌙'+eol,final=base+'\r\n\r\n方向🌙末'+eol;
    await exercise(original,async({p,key,open,check,disk,save})=>{
      const cell=p.locator('.grid-editor input:focus');
      const end=async()=>{
        await key.press('Meta+End');await cell.waitFor();
        assert.equal(await cell.inputValue(),'月🌙|光');
        assert.equal(await p.evaluate(()=>!!active.fragmentCell),count>1);
      };
      await end();await key.press('ArrowDown');
      await p.waitForFunction(()=>active?.field===document.activeElement&&active.field.value==='');
      await check(original,original);await disk(original);
      await key.insertText('方向🌙');await check(original,draft);
      await key.press('Meta+z');await cell.waitFor();await check(original,original);
      assert.deepEqual(await cell.evaluate(el=>[el.value,el.selectionStart]),['月🌙|光',5]);
      await key.press('Meta+Shift+z');
      await p.waitForFunction(()=>!flow.reading&&active?.field?.value==='方向🌙');
      await check(original,draft);
      await save('liveSavePages',async()=>key.insertText('末'));
      await disk(draft);await check(draft,final);
      await key.press('Meta+z');await p.waitForFunction(()=>!flow.reading&&!dirty);await check(draft,draft);
      await key.press('Meta+Shift+z');await p.waitForFunction(()=>!flow.reading&&dirty);await check(draft,final);
      await save('liveSavePages');await disk(final);
      await open();await disk(final);await check(final,final);
      console.log('After',count,'rows, verified late text with',eol?'terminal CRLF':'no terminal newline');
    });
  }
}
