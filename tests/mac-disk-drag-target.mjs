import {test} from './browser.mjs';
import {diskDrag} from './helpers/mac-disk-drag.mjs';

await test(async(p,k,f,q)=>{
  const prepare=await diskDrag(p,k,q);
  for(const [source,target] of [['Upstream','moonlight'],['waters','Before'],['morning','banks']]){
    for(const fast of [true,false]){
      const {begin,last,show,check}=await prepare([source,3],[target,3],target);
      await show();
      if(fast){
        // Deliver both events before the next animation frame can
        // replace the target textarea with a fresh reading paragraph.
        await p.evaluate(({begin,last})=>{
          const send=(name,[x,y],buttons)=>document.elementFromPoint(x,y).dispatchEvent(
            new PointerEvent(name,{bubbles:true,cancelable:true,pointerId:12,pointerType:'mouse',
              button:0,buttons,clientX:x,clientY:y}));
          send('pointerdown',begin,1);
          send('pointermove',last,1);
          send('pointerup',last,0);
        },{begin,last});
      }else{
        await p.mouse.move(...begin);await p.mouse.down();
        await p.mouse.move(...last);await p.mouse.up();
      }
      await check();
    }
  }
},{width:830,height:760});
console.log('A disk selection ending in a plain editing field uses the release glyph even before the first preview frame');
