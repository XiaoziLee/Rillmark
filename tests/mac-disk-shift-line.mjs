import {test} from './browser.mjs';
import {diskMotion} from './helpers/mac-disk-motion.mjs';

await test(async(p,k,f,q)=>{
  const drag=await diskMotion(p,k,q);
  for(const [start,end,first,after] of [
    [['Upstream',3],['moonlight',4],'Before','moonlight'],
    [['Upstream',4],['morning',2],'轻舟','morning'],
    [['banks',3],['Bright',2],'Bright','waters'],
    [['banks',3],['Upstream',2],'Upstream','river**']
  ]){
    for(const left of [true,false]){
      const {text,selection,replace}=await drag(start,end);
      const a=text.indexOf(first),b=text.indexOf(after)+after.length;
      const step=back=>k.press(back?'Meta+Shift+ArrowLeft':'Meta+Shift+ArrowRight');
      await step(left);await selection(left?a:b);
      await step(!left);await selection(left?b:a);
      await step(left);await replace(left?a:b,left?'岸🌊':'');
    }
  }
},{width:830,height:760});
console.log('Command Shift after a disk drag selects to the visible Mac line edges and restores its anchor on undo');
