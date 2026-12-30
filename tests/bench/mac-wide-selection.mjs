import assert from 'node:assert/strict';
import {macTextPoint} from '../helpers/mac-text-point.mjs';

// The anchor disappears during real viewport replacement. Shift-click
// against the visible reader, then act on the final key without a delay.
export async function wideSelection(exercise){
  const page=65536,last=63;
  const title='North shore in May';
  const formula='\\(x_i^2+y_i^2\\)';
  const words=['### Observation','> '+title,'>','> x','>','> '+title+formula+' again','- [x] Water 🌱'];
  const lead=words.join('\r\n')+'\r\n\r\n';
  const pages=Array.from({length:last+1},(_,i)=>{
    const s=i===last?lead+'终点\r再见🌙':i?'Document '+i+' here\r\n\r\n':'\ufeff'+lead;
    if(i===last)return s;
    const room=page-Buffer.byteLength(s)-4,row='river '.repeat(42)+'\r\n\r\n';
    return s+row.repeat(Math.floor(room/row.length))+'!'.repeat(room%row.length)+'\r\n\r\n';
  });
  const source=pages.join('');
  const normalized=s=>s.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n');
  const plain=normalized(lead);
  for(const back of [false,true])await exercise(source,async({p,open,key,save,disk,check})=>{
    const anchor={page:back?18:45,offset:5},edge=back?0:last,point=offset=>({page:edge,offset});
    const rawIndex=({page,offset})=>pages.slice(0,page).join('').length+(page?0:1)+
      normalized(pages[page]).slice(0,offset).replaceAll('\n','\r\n').length;
    const first=plain.indexOf(title),second=plain.lastIndexOf(title),finish=point(second+title.length);
    const fixed=rawIndex(anchor),from=Math.min(fixed,rawIndex(finish)),to=Math.max(fixed,rawIndex(finish));
    const replacement=back?'溪🌱':'';
    const edited=source.slice(0,from)+replacement+source.slice(to);
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&!pendingSave);
    await ready();
    await p.evaluate(point=>flow.jump(point),anchor);
    await p.waitForFunction(()=>active?.field===document.activeElement);
    const scroll=async bottom=>{
      await p.evaluate(end=>{scrollPane.scrollTop=end?scrollPane.scrollHeight:0},bottom);
      await p.waitForFunction(end=>!flow.reading&&flow.store.pieces.at(end?-1:0).page===(end?flow.store.total-1:0),bottom);
    };
    for(const bottom of [!back,back,!back])await scroll(bottom);
    await p.waitForFunction(()=>!!paper.querySelector('blockquote')&&!flow.reading&&!active);
    const hit=await macTextPoint(p,title,3);
    await key.down('Shift');
    try{await p.mouse.click(...hit)}finally{await key.up('Shift')}
    const selection=async focus=>{
      await p.waitForFunction(()=>!!streamSelection.current?.data&&!flow.reading&&!pageBusy);
      const [a,b,value]=await p.evaluate(()=>{
        const s=streamSelection.current;
        return [s.anchor,s.focus,s.data.text];
      });
      assert.deepEqual([a,b],[anchor,focus]);
      const left=rawIndex(a),right=rawIndex(b);
      assert.ok(value===normalized(source.slice(Math.min(left,right),Math.max(left,right))));
    };
    const away=async()=>{
      await scroll(back);
      assert.ok(await p.evaluate(()=>{
        const {store,focus,anchor}=streamSelection.current;
        return store.local(focus)==null&&store.local(anchor)==null;
      }));
    };
    await selection(point(first+3));
    await away();
    await key.press('Meta+Shift+ArrowRight');await selection(point(first+title.length));
    await key.press('Shift+ArrowDown');await selection(point(plain.indexOf('> x')+3));
    await away();
    await key.press('Shift+ArrowDown');await selection(finish);
    await away();
    await key.press('Shift+ArrowRight');await selection(point(finish.offset+formula.length));
    await away();
    await key.press('Shift+ArrowLeft');
    if(replacement)await key.insertText(replacement);
    else await key.press('Backspace');
    await p.waitForFunction(()=>dirty&&!flow.reading&&!pageBusy);
    await check(source,edited);await disk(source);
    await key.press('Meta+z');await selection(finish);await check(source,source);
    await key.press('Meta+Shift+z');
    await p.waitForFunction(()=>dirty&&!flow.reading&&!pageBusy);
    await check(source,edited);
    await save('liveSavePages');await disk(edited);await check(edited,edited);
    await open();await ready();await check(edited,edited);await disk(edited);
  });
}
