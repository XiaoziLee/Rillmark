import {test} from './browser.mjs';
import {diskDrag} from './helpers/mac-disk-drag.mjs';
import {macTextPoint} from './helpers/mac-text-point.mjs';

await test(async(p,k,f,q)=>{
  const prepare=await diskDrag(p,k,q);
  const source='Before moonlight';
  for(const [via,target] of [[3,'Upstream'],[3,'waters'],[12,'Upstream'],[12,'waters']]){
    const {begin,last,show,check}=await prepare([source,8],[target,3],source);
    const middle=await macTextPoint(p,source,via);
    await show();
    await p.mouse.move(...begin);await p.mouse.down();
    await p.mouse.move(...middle,{steps:6});
    await p.mouse.move(...last);await p.mouse.up();
    await check();
  }
},{width:830,height:760});
console.log('Disk-backed drags use the initial press after moving either way within a plain paragraph, through delete and undo');
