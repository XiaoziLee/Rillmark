// RILLMARK_MAC_GIB_PICTURES_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
// Exercise all three regions of a real 1 GiB temporary file. The image
// loader uses tiny test rasters. The Rust adapter owns every document byte.
import assert from 'node:assert/strict';
import {wheelTargets} from './mac-paragraph-scroll.mjs';
import {sampleRegions} from '../helpers/mac-sample-regions.mjs';

const bytes=2**30,region=2**21,page=65536,gap=(bytes-3*region)/2;
const path='./water.png',newPath='./evening.png',alt='潮🌙';
const pic=(name=alt,url=path)=>'!['+name+']('+url+' "Sky")';
const tag='<img src="./water.png" alt="潮🌙" width="32">';
const tex='\\frac{(a+b)^2}{2\\times x}',next='\\frac{x\\cdot y}{(1-x)^2}';
const labels=['河源','中游','河口'];
const line=(i,n,last=pic(),math=tex,html=tag)=>labels[i]+n+' 🫧 '+pic()+' $'+math+'$ '+html+' 与 '+last+' 末行。';
const parts=labels.map((_,i)=>Array.from({length:512},(_,n)=>{
  const s=(i===0&&n===0?'\ufeff':'')+line(i,n)+(n%3?'\r\n\r\n':'\n\n');
  return s+'p'.repeat(4096-Buffer.byteLength(s)-4)+'\r\n\r\n';
}).join(''));
const replace=(parts,index,prior,next)=>parts.map((s,i)=>{
  if(i!==index)return s;
  const pos=s.indexOf(prior);
  assert.ok(pos>=0&&pos===s.lastIndexOf(prior));
  return s.slice(0,pos)+next+s.slice(pos+prior.length);
});
const length=parts=>parts.reduce((n,s)=>n+Buffer.byteLength(s),2*gap);
assert.equal(length(parts),bytes);
export async function macGiBPictures(exercise){
  const bands=sampleRegions(parts,[gap,gap]);
  await exercise(parts,async({p,key,save,history,open,disk,check})=>{
    await p.evaluate(()=>{
      const post=ipc.postMessage,c=document.createElement('canvas');
      c.width=32;c.height=22;const src=c.toDataURL();
      ipc.postMessage=s=>{
        const {op,path}=JSON.parse(s);
        if(op==='image')queueMicrotask(()=>receiveImage(path,src));
        else post(s);
      };
      receiveImage('./water.png',src);
    });
    const {pick,report,windows}=wheelTargets(p);
    const ready=()=>p.waitForFunction(()=>state.large&&!flow.reading&&!pageBusy&&
      !paper.hasAttribute('data-context-pending')&&paper.querySelector('.flow-run img')?.naturalWidth===32);
    const seek=async offset=>{
      await key.press('Escape');
      await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),offset/page);
      await ready();
    };
    const selected=async(at,text)=>{
      assert.deepEqual(await p.evaluate(()=>{
        const f=active.field;
        return [f===document.activeElement,f.selectionStart,f.value.slice(f.selectionStart,f.selectionEnd)];
      }),[true,at,text]);
    };
    const images=p.locator('.inline-sheet img');
    await ready();await disk(parts);
    const h=await pick(1,67,'p',labels[0],'img:last-of-type');
    const caption=line(0,h).lastIndexOf(pic())+2;
    await selected(caption,alt);
    assert.equal(await images.count(),3);
    assert.equal(await p.locator('.inline-sheet .rm-frac-parens').count(),1);
    await key.type('Water');
    const first=replace(parts,0,line(0,h),line(0,h,pic('Water')));
    await check(parts,first);await history();await check(parts,parts);await selected(caption,alt);
    await history(true);await check(parts,first);
    await seek(bytes/2);
    const m=await pick(1,331,'p',labels[1],'img:nth-of-type(2)');
    const at=line(1,m).indexOf(tag);
    await selected(at,tag);
    await key.press('Backspace');
    const removed=replace(first,1,line(1,m),line(1,m,pic(),tex,''));
    await check(parts,removed);await history();await check(parts,first);await selected(at,tag);
    await history(true);await check(parts,removed);
    await p.locator('.inline-sheet mfrac').click();
    await selected(line(1,m).indexOf(tex),tex);
    await key.insertText(next);
    const second=replace(removed,1,line(1,m,pic(),tex,''),line(1,m,pic(),next,''));
    await check(parts,second);await history();await check(parts,removed);
    await history(true);await check(parts,second);await disk(parts);
    await seek(bytes-4*page);
    // The end can open bottom-aligned, up to 135 tall paragraphs
    // after the target. Keep the same threshold for every viewport.
    const j=await pick(-1,377,'p',labels[2],'img:last-of-type',640);
    await selected(line(2,j).lastIndexOf(pic())+2,alt);
    await key.insertText('夜潮');
    const third=replace(second,2,line(2,j),line(2,j,pic('夜潮')));
    await check(parts,third);
    const late=replace(third,2,line(2,j,pic('夜潮')),line(2,j,pic('夜潮',newPath)));
    await save('liveSavePages',async()=>{
      await p.locator('.mac-picture-source .mac-link-address').click();
      await selected(line(2,j,pic('夜潮')).lastIndexOf(path),path);
      await key.insertText(newPath);
      await check(parts,late);
    });
    await disk(third);await check(third,late);await history();await check(third,third);
    await selected(line(2,j,pic('夜潮')).lastIndexOf(path),path);
    await history(true);await check(third,late);
    await save('liveSavePages');await check(late,late);await disk(late);
    await open();await ready();await check(late,late);await disk(late);
    assert.ok(windows.size>=6);
    console.log(JSON.stringify({...report(),bytes,finalBytes:length(late),comparisons:bands.comparisons}));
  },bands);
}
