// RILLMARK_MAC_PARAGRAPHS_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
// Exercise real pointer and wheel events with native/examples/document_io.
// No seek, draw, selection assignment, or clipboard serialization as the oracle.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const title=n=>'### 日落'+n+'🌅';
const tasks=n=>'8. 镜头'+n+'\r\n9. 光线'+n+'\r\n   记录亮度\r\n10. 落日'+n;
const inserted=(n,word)=>'8. 镜头'+n+'\r\n9. '+word+'\r\n10. 光线'+n+'\r\n    记录亮度\r\n11. 落日'+n;
const quote=n=>'> 晨'+n+'\r\n>\r\n> 夜'+n;
const source='\ufeff'+Array.from({length:1100},(_,i)=>{
  const start=[title(i),tasks(i),quote(i),''].join('\r\n\r\n');
  return start+'i'.repeat(3072-Buffer.byteLength(start)-4)+'\r\n\r\n';
}).join('')+'文末\n混合\r换行🌱';

export function wheelTargets(p){
  const windows=new Set(),targets=[];
  let steps=0;
  const pick=async(direction,limit,selector,prefix,hit,maxSteps=320)=>{
    await p.locator('#scroll').hover();
    for(let j=0;j<maxSteps;j++){
      await p.mouse.wheel(0,direction*620);steps++;
      const {first,candidate}=await p.evaluate(async({direction,limit,selector,prefix,hit})=>{
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const box=scrollPane.getBoundingClientRect(),first=flow.store.pieces[0].page;
        if(!flow.reading&&!pageBusy&&!paper.hasAttribute('data-context-pending')){
          for(const node of paper.querySelectorAll('.flow-run '+selector)){
            // Task inputs can be followed by a renderer-inserted newline.
            const r=node.getBoundingClientRect(),label=node.textContent.trimStart();
            if(r.top<box.top+12||r.bottom>box.bottom-12||!label.startsWith(prefix))continue;
            const n=parseInt(label.slice(prefix.length),10);
            if((n-limit)*direction<0)continue;
            const target=hit?node.querySelector(hit)?.getBoundingClientRect():r;
            if(target)return {first,candidate:{n,x:hit?target.left+target.width/2:r.right-32,y:target.top+target.height/2}};
          }
        }
        return {first};
      },{direction,limit,selector,prefix,hit});
      windows.add(first);
      if(process.env.RILLMARK_SCROLL_TRACE&&!(j%60))console.log('wheel',prefix,j,first,await p.evaluate(({prefix,selector})=>{
        const top=scrollPane.getBoundingClientRect().top;
        const row=[...paper.querySelectorAll('.flow-run '+selector)].find(el=>
          el.textContent.startsWith(prefix)&&el.getBoundingClientRect().bottom>=top);
        return [row?parseInt(row.textContent.slice(prefix.length),10):null,Math.round(scrollPane.scrollTop),flow.reading];
      },{prefix,selector}));
      if(!candidate)continue;
      const {n,x,y}=candidate;
      await p.mouse.click(x,y);
      const focused=await p.evaluate(()=>{
        const input=document.activeElement;
        if(input===active?.fragmentCell?.input)return input.closest('tr').cells[0].textContent;
        return input===active?.field?input.value:null;
      });
      assert.ok(focused?.includes(prefix+n),'click did not select '+prefix+n+' at wheel step '+steps);
      targets.push(n);
      return n;
    }
    throw Error('did not reach '+prefix+limit+' after '+maxSteps+' attempts, '+steps+' total steps');
  };
  return {pick,windows,report:()=>({steps,targets,windows:[...windows]})};
}

export async function macParagraphScroll(exercise){
  await exercise(source,async({p,key,open,check,disk,history,save})=>{
    await p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&paper.querySelector('.flow-run h3'));
    const {pick,windows,report}=wheelTargets(p);
    let base=source;
    const commit=async text=>{
      await save('liveSavePages');await disk(text);base=text;await check(base,text);
    };
    const h=await pick(1,88,'h3','日落');
    await key.press('Meta+ArrowLeft');await key.press('ArrowRight');await key.press('ArrowRight');
    await key.press('Enter');
    const split=source.replace(title(h),'### 日落\r\n\r\n### '+h+'🌅');
    await check(base,split);
    await history();await check(base,source);await history(true);await check(base,split);
    await key.insertText('余晖');
    const a=source.replace(title(h),'### 日落\r\n\r\n### 余晖'+h+'🌅');
    await check(base,a);await key.press('Escape');

    const l=await pick(1,175,'ol > li:first-child','镜头');
    await key.press('Meta+ArrowRight');await key.press('Enter');
    const empty=a.replace(tasks(l),inserted(l,''));
    await check(base,empty);
    await key.press('Delete');await check(base,a);
    await history();await check(base,empty);await key.insertText('测光');
    const b=a.replace(tasks(l),inserted(l,'测光'));
    await check(base,b);await key.press('Escape');

    const q=await pick(-1,51,'blockquote p:first-child','晨');
    await key.press('Meta+ArrowRight');await key.press('Delete');
    const c=b.replace(quote(q),'> 晨'+q+'夜'+q);
    await check(base,c);
    assert.ok(windows.size>=3,'expected multiple Rust windows');
    await disk(source);await commit(c);
    await history();await check(base,b);await disk(c);await commit(b);
    await history(true);await check(base,c);await disk(b);await commit(c);
    await open();await disk(c);await check(c,c);
    console.log(JSON.stringify({...report(),bytes:Buffer.byteLength(c),
      sha256:createHash('sha256').update(c).digest('hex')}));
  });
}
