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
}
