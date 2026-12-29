import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const line=(s,eol='\r\n')=>s.padEnd(64-eol.length,' ')+eol;
const header=line('| ID | Value | Tail |')+line('| --- | :---: | ---: |');
const row=i=>line('| r'+i+' | v'+i+' | t'+i+' |',i%7===0?'\n':'\r\n');
const source=header+Array.from({length:35000},(_,i)=>row(i)).join('').trimEnd();
async function setup(p,text=source){
  await p.evaluate(async text=>{
    await webOpen(new File([text],'长表多行.md'));
    window.atData=i=>{
      const at=i==null?0:state.text.indexOf('| r'+i+' |');
      if(at<0)throw Error('missing data row');
      draw(at+2,at+2,{fragmentRow:at,col:1,still:true});
    };
  },text);
}
async function rectangle(p,k,i,up=false){
  await p.evaluate(i=>atData(i),i);
  await k.press('Alt+Shift+Arrow'+(up?'Up':'Down'));
  await p.waitForFunction(()=>paper.querySelectorAll('[aria-selected=true]').length===2&&!flow.reading);
}
async function saved(p,q,expected){
  await p.keyboard.press('Escape');
  const ready=p.waitForEvent('download');
  await q('#save').click();
  const actual=await readFile(await (await ready).path());
  assert.ok(actual.equals(Buffer.from(expected)),'unexpected changes outside the chosen rows');
}

export {setup,rectangle,saved,source,row,header};
