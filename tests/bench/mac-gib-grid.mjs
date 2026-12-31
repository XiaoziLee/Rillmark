// RILLMARK_MAC_GIB_GRID_ONLY=1 RILLMARK_ENGINE=webkit node tests/bench/history-threshold.mjs
// Jump between three tables, then navigate by wheel, pointer and keys.
// Each has the same visible data. A wrong row or region must fail the test.
import assert from 'node:assert/strict';
import {wheelTargets} from './mac-paragraph-scroll.mjs';
import {sampleRegions} from '../helpers/mac-sample-regions.mjs';

const size=2**30,region=2**21,page=65536,gap=(size-3*region)/2;
const seam=1535,value='月🌙\\|光',formula='$x^2$',rate='$\\frac{d\\theta}{dt}$';
const row=(tag,n,label=value,math=formula)=>'| '+tag+n+' | '+label+' | '+math+' |';
const split=Buffer.byteLength('| C'+seam+' | 月🌙\\');
const parts=['A','B','C'].map(tag=>{
  const header='| Index | Moon | Speed |\r\n| --- | --- | --- |\r\n';
  const prefix=tag==='A'?'\ufeff':'';
  const text=prefix+'s'.repeat(1024-split-Buffer.byteLength(prefix+header)-4)+'\r\n\r\n'+header+
    Array.from({length:2047},(_,i)=>{
      const s=row(tag,i),end=i%5?'\r\n':'\n';
      return s+' '.repeat(1024-Buffer.byteLength(s+end))+end;
    }).join('')+'\r\n'+'t'.repeat(split-4)+'\r\n';
  assert.equal(Buffer.byteLength(text),region);
  assert.equal(Buffer.from(text)[24*page-1],92);
  assert.equal(Buffer.from(text)[24*page],124);
  return text;
});
const change=(prior,i,n,label,math)=>{
  const tag='ABC'[i],before=row(tag,n);
  const at=prior[i].indexOf(before);
  assert.ok(at>=0&&at===prior[i].lastIndexOf(before));
  return prior.map((s,j)=>i===j?s.replace(before,()=>row(tag,n,label,math)):s);
};
export const gridFixture={parts,size,page,gap,change};

export async function macGiBGrid(exercise){
  const bands=sampleRegions(parts,[gap,gap]);
  await exercise(parts,async({p,key,save,disk,check,open})=>{
    const {pick,report,windows}=wheelTargets(p);
    const cell=p.locator('.table-fragment input:focus');
    const expect=async(label,value,col=1)=>{
      await p.waitForFunction(()=>!flow.reading&&!pageBusy&&active?.fragmentCell?.input===document.activeElement);
      assert.deepEqual(await cell.evaluate(el=>[el.closest('tr').cells[0].textContent,el.value,+el.dataset.col]),
        [label,value,col]);
    };
    const jump=async offset=>{
      await key.press('Escape');
      await p.evaluate(page=>flow.jump({page,offset:0},undefined,false),offset/page);
      await p.waitForFunction(()=>!flow.reading&&!pageBusy&&!paper.hasAttribute('data-context-pending')&&
        paper.querySelector('.table-fragment'));
    };
    const visible=(direction,n,tag,col=2)=>pick(direction,n,'.table-fragment tbody tr',tag,'td:nth-child('+col+')');
    // A fetched page can hold more rows than the virtual viewport mounts.
    // Bring the row on screen and visit the exact cell with the keyboard.
    const reach=async(direction,tag,n,text,following='月🌙|光')=>{
      let i=await visible(direction,n-direction*5,tag);
      assert.ok(Math.abs(i-n)<32);
      while(i!==n){
        const dir=i<n?1:-1;
        await key.press(dir>0?'ArrowDown':'ArrowUp');i+=dir;
        if(i!==n)await expect(tag+i,i===n+1?following:'月🌙|光');
      }
      await expect(tag+n,text);
    };
    const replace=async text=>{await key.press('Meta+e');await key.insertText(text)};
    await disk(parts);await p.evaluate(()=>state.inline=true);
    const h=await visible(1,238,'A',3);
    await expect('A'+h,formula,2);await replace(rate);
    const a=change(parts,0,h,value,rate);
    await expect('A'+h,rate,2);await check(parts,a);await key.press('Escape');
    const rendered=()=>p.locator('.table-fragment tr').filter({has:p.getByText('A'+h,{exact:true})}).locator('mfrac .rm-frac-product');
    await rendered().first().waitFor();
    console.log('Rendered angular speed in row A'+h);
    await jump(size/2);
    const m=await visible(1,1240,'B');
    await expect('B'+m,'月🌙|光');await key.press('Meta+e');await key.press('Delete');
    const b=change(a,1,m,'');
    await expect('B'+m,'');await check(parts,b);
    const throughEmpty=async()=>{
      await key.press('ArrowRight');await expect('B'+m,formula,2);
      assert.equal(await cell.evaluate(el=>el.selectionStart),0);
      await key.press('ArrowLeft');await expect('B'+m,'');
    };
    await throughEmpty();
    await key.press('Meta+z');await expect('B'+m,'月🌙|光');await check(parts,a);
    await key.press('Meta+Shift+z');await expect('B'+m,'');await check(parts,b);
    console.log('Deleted and replayed row B'+m);
    await jump(size-4*page);
    const j=seam;
    await reach(-1,'C',j,'月🌙|光');
    const draft=change(b,2,j,'月🌙北\\|南光'),final=change(b,2,j,'月🌙北\\|南风光');
    await replace('月🌙北|南光');await key.press('ArrowLeft');
    await expect('C'+j,'月🌙北|南光');await check(parts,draft);await disk(parts);
    await save('liveSavePages',async()=>key.insertText('风'));
    await expect('C'+j,'月🌙北|南风光');await disk(draft);await check(draft,final);
    const replay=async base=>{
      await key.press('Meta+z');await expect('C'+j,'月🌙北|南光');await check(base,draft);
      assert.equal(await cell.evaluate(el=>el.selectionStart),6);
      await key.press('Meta+Shift+z');await expect('C'+j,'月🌙北|南风光');await check(base,final);
      assert.equal(await cell.evaluate(el=>el.selectionStart),7);
    };
    await replay(draft);await save('liveSavePages');await disk(final);await replay(final);
    console.log('Verified both saves and cell history in row C'+j);
    await open();await check(final,final);await disk(final);
    await jump(2*page);await reach(1,'A',h,'月🌙|光');await key.press('Escape');
    await rendered().first().waitFor();
    assert.equal(await rendered().count(),2);
    await jump(size/2);await reach(1,'B',m,'');await throughEmpty();
    await jump(size-4*page);await reach(-1,'C',j,'月🌙北|南风光');
    await check(final,final);await disk(final);
    // Repair an unavailable picture while the save acknowledgement is
    // withheld. Preserve the quoted title, pipe, equation and other GiB.
    await p.evaluate(()=>{
      const post=ipc.postMessage,canvas=document.createElement('canvas');
      canvas.width=32;canvas.height=20;
      const data=canvas.toDataURL();
      ipc.postMessage=raw=>{
        const {op,path}=JSON.parse(raw);
        if(op==='image')queueMicrotask(()=>receiveImage(path,path==='./bay.png'?data:null));
        else post(raw);
      };
    });
    const previous='./海.png',next='./bay.png';
    const mixed=path=>'月🌙北\\|南风光 ![Sky](<'+path+'> "Sky") $\\frac{2x+1}{\\sin(2x+1)}$';
    const shown=path=>mixed(path).replace('\\|','|');
    const withOld=change(b,2,j,mixed(previous)),withNew=change(b,2,j,mixed(next));
    await replace(shown(previous));await expect('C'+j,shown(previous));await check(final,withOld);
    const start=shown(previous).indexOf('Sky');
    await cell.evaluate((el,n)=>el.setSelectionRange(n,n+3),start);
    const bar=p.locator('.mac-cell-picture');
    await bar.locator('.image-missing').waitFor();
    await bar.locator('.mac-picture-address').click();
    const picked=()=>cell.evaluate(el=>el.value.slice(el.selectionStart,el.selectionEnd));
    assert.equal(await picked(),previous);
    await save('liveSavePages',async()=>key.type(next));
    await expect('C'+j,shown(next));await disk(withOld);await check(withOld,withNew);
    await key.press('Meta+z');await expect('C'+j,shown(previous));
    assert.equal(await picked(),previous);await check(withOld,withOld);
    await key.press('Meta+Shift+z');await expect('C'+j,shown(next));await check(withOld,withNew);
    await save('liveSavePages');await disk(withNew);
    await open();await jump(size-4*page);await reach(-1,'C',j,shown(next));
    await check(withNew,withNew);await disk(withNew);
    const sheet=p.locator('.mac-cell-sheet');
    assert.equal(await sheet.locator('img').evaluate(async img=>{await img.decode();return img.naturalWidth}),32);
    assert.equal(await sheet.locator('mfrac .rm-frac-series').count(),1);
    assert.equal(await sheet.locator('mfrac .rm-frac-parens').count(),1);
    console.log('Verified delayed picture repair, selection, compound fraction and reopen in row C'+j);
    // Work in the next row. The prior picture, its pipe and its fraction
    // must survive deleting this entire HTML image and undoing the edit.
    const tag=label=>'<img src="./bay.png" width="30" alt="'+label+'">';
    const withTag=change(withNew,2,j+1,tag('Sun'));
    const renamed=change(withNew,2,j+1,tag('Bay'));
    const empty=change(withNew,2,j+1,'');
    const label='C'+(j+1);
    await key.press('ArrowDown');await expect(label,'月🌙|光');
    await replace(tag('Sun'));await expect(label,tag('Sun'));
    await check(withNew,withTag);
    const picture=sheet.locator('img');
    const clickPhoto=async()=>{
      await cell.scrollIntoViewIfNeeded();
      await picture.evaluate(el=>el.decode());
      const rect=await picture.boundingBox();
      await p.mouse.click(rect.x+rect.width/2,rect.y+rect.height/2);
    };
    await clickPhoto();assert.equal(await picked(),tag('Sun'));
    const inline=p.locator('.mac-picture-inline img');
    assert.equal(await inline.evaluate(async img=>{await img.decode();return img.width}),30);
    await key.press('Backspace');await expect(label,'');await check(withNew,empty);
    await key.press('Meta+z');await expect(label,tag('Sun'));await check(withNew,withTag);
    assert.equal(await picked(),tag('Sun'));
    await bar.locator('.mac-picture-caption').click();
    assert.equal(await picked(),'Sun');
    await save('liveSavePages',async()=>key.type('Bay'));
    await disk(withTag);await expect(label,tag('Bay'));await check(withTag,renamed);
    await key.press('Meta+z');await expect(label,tag('Sun'));await check(withTag,withTag);
    assert.equal(await picked(),'Sun');
    await key.press('Meta+Shift+z');await expect(label,tag('Bay'));await check(withTag,renamed);
    await save('liveSavePages');await disk(renamed);
    await open();await jump(size-4*page);await reach(-1,'C',j,shown(next),tag('Bay'));
    await key.press('ArrowDown');await expect(label,tag('Bay'));
    await clickPhoto();assert.equal(await picked(),tag('Bay'));
    await check(renamed,renamed);await disk(renamed);
    console.log('Verified whole tag deletion, undo, late caption edit and reopen in row '+label);
    // Wrap a reverse selection spanning an escaped pipe just beyond the
    // seam. Commit its new formula while an earlier snapshot is saving.
    const target=j+2,tagged='C'+target;
    const text=body=>'月(🌙|)光'+body;
    const paired=body=>change(renamed,2,target,text(body).replace('|','\\|'));
    await key.press('ArrowDown');await expect(tagged,'月🌙|光');
    await cell.evaluate(el=>el.setSelectionRange(1,4,'backward'));
    await key.type('(');await expect(tagged,text(''));await check(renamed,paired(''));
    const selection=()=>cell.evaluate(el=>[el.selectionStart,el.selectionEnd,el.selectionDirection]);
    assert.deepEqual(await selection(),[2,5,'backward']);
    await key.press('Meta+z');await expect(tagged,'月🌙|光');await check(renamed,renamed);
    assert.deepEqual(await selection(),[1,4,'backward']);
    await key.press('Meta+Shift+z');await expect(tagged,text(''));
    await cell.evaluate(el=>el.setSelectionRange(el.value.length,el.value.length));
    await key.insertText(' $x^2$');await key.press('ArrowLeft');
    await p.locator('.inline-preview').waitFor();
    await key.type('_{');await expect(tagged,text(' $x^2_{}$'));
    const pending=paired(' $x^2_{}$'),filled=paired(' $x^2_{i}$');
    await key.press('Backspace');await check(renamed,paired(' $x^2_$'));
    await key.press('Meta+z');await check(renamed,pending);
    await save('liveSavePages',async()=>key.type('i}'));
    await disk(pending);await check(pending,filled);
    await key.press('Meta+z');await check(pending,pending);
    await key.press('Meta+Shift+z');await check(pending,filled);
    await save('liveSavePages');await disk(filled);
    await open();await jump(size-4*page);await reach(-1,'C',target,text(' $x^2_{i}$'));
    await check(filled,filled);await disk(filled);
    console.log('Verified wrapping, empty groups, late TeX input, two saves and reopen in row '+tagged);
    assert.ok(windows.size>=6);
    console.log(JSON.stringify({...report(),seam,bytes:size,comparisons:bands.comparisons}));
  },bands);
}
