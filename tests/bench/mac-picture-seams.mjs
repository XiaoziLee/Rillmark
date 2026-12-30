// RILLMARK_MAC_PICTURE_SEAMS_ONLY=1. Seven images cross real 64 KiB
// read boundaries at different points in Markdown, alt text, and HTML.
import assert from 'node:assert/strict';
import {manuscript} from './mac-manuscript.mjs';

export async function macPictureSeams(exercise){
  const page=65536,rows=[];
  let text='\ufeff# 水位\r\n\r\n';
  const fill=n=>{
    const line='text '.repeat(47)+'\r\n\r\n';
    return line.repeat(Math.floor((n-4)/line.length))+'p'.repeat((n-4)%line.length)+'\r\n\r\n';
  };
  for(let n=1;n<=7;n++){
    const alt=n<=4?'潮水🌙':'潮水 &amp; 星';
    const raw=n<=4?'!['+alt+'](./潮水.png "低潮")':'<img src="./潮水.png" alt="'+alt+'" width="31" />';
    const fragment=['','!','![潮','](./',' "低','<im','&am','width="3'][n];
    const split=Buffer.byteLength(raw.slice(0,raw.indexOf(fragment)+fragment.length));
    assert.ok(raw.includes(fragment));
    const label='照片第'+n+'处',left='**'+label+'** $x^2$ ';
    text+=fill(n*page-split-Buffer.byteLength(text+left));
    const line=left+raw+'潮水测量。';
    assert.equal(Buffer.byteLength(text+left)+split,n*page);
    text+=line+'\r\n\r\n';
    rows.push({n,alt,raw,line,label,left,split});
  }
  const bands=manuscript(text),base=bands.init.parts[0];
  await exercise(base,async({p,key,check,disk,save,history,open})=>{
    await p.evaluate(()=>{
      const original=ipc.postMessage,c=document.createElement('canvas');
      c.width=31;c.height=20;
      const data=c.toDataURL();
      ipc.postMessage=raw=>{
        const m=JSON.parse(raw);
        if(m.op==='image'&&m.path==='./潮水.png')queueMicrotask(()=>receiveImage(m.path,data));
        else original(raw);
      };
      receiveImage('./潮水.png',data);
    });
    const row=async({n,label})=>{
      await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),n);
      await p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&!paper.hasAttribute('data-context-pending'));
      const image=p.locator('.flow-run p').filter({hasText:label}).locator('img');
      await image.waitFor({timeout:8000});
      await image.scrollIntoViewIfNeeded();
      await image.evaluate(i=>i.decode());
      return image;
    };
    const selected=()=>p.evaluate(()=>{
      const f=active.field;
      return [f.selectionStart,f.value.slice(f.selectionStart,f.selectionEnd)];
    });
    let next=base;await disk(base);
    for(const entry of [...rows].reverse()){
      const {n,raw,line,left,alt}=entry;
      const img=await row(entry);
      const [x,y]=await img.evaluate(i=>{
        const text=i.nextSibling,range=document.createRange();
        if(!text.data.startsWith('潮水'))throw Error('missing prose');
        range.setStart(text,1);range.collapse(true);
        const r=range.getBoundingClientRect();
        return [r.left,r.top+r.height/2];
      });
      await p.mouse.click(x,y);
      assert.deepEqual(await selected(),[left.length+raw.length+1,'']);
      await key.press('Backspace');
      await check(base,next.replace(line,()=>left+raw+'水测量。'));
      await history();await check(base,next);
      const picture=p.locator('.inline-sheet img');
      await picture.click({timeout:8000});
      if(raw.startsWith('<')){
        // Check the complete tag across the page boundary first.
        // A second click narrows the edit to its original quoted label.
        assert.deepEqual(await selected(),[left.length,raw]);
        assert.equal(await picture.getAttribute('width'),'31');
        await p.locator('.mac-picture-source .mac-picture-label').click();
      }
      assert.deepEqual(await selected(),[left.length+raw.indexOf(alt),alt]);
      assert.equal(await p.locator('.inline-sheet msup').count(),1);
      await key.insertText('水位'+n);
      next=next.replace(line,()=>line.replace(alt,'水位'+n));
      await check(base,next);
      await key.press('Escape');
    }
    await disk(base);await save('liveSavePages');await disk(next);await check(next,next);
    await open();await disk(next);await check(next,next);
    for(const entry of rows){
      const img=await row(entry);
      assert.equal(await img.getAttribute('alt'),'水位'+entry.n);
      if(entry.raw.startsWith('<'))assert.equal(await img.getAttribute('width'),'31');
    }
    console.log(JSON.stringify({bytes:100*2**20,finalBytes:100*2**20+Buffer.byteLength(next)-Buffer.byteLength(base),
      splitOffsets:rows.map(r=>r.split),comparisons:bands.comparisons}));
  },bands);
}
