import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async p=>{
  const result=await p.evaluate(()=>{
    const change=(page,before,after)=>({page,before,after});
    const point=(page,offset)=>({page,offset});
    const selection=(a,b)=>({start:point(2,a),end:point(6,b),direction:'backward',remote:true});
    // The leading ## lands back on its original page after the save, so
    // that page is no longer present in the host's undo patches.
    const action={
      changes:[change(1,'##','### '),change(2,'\t甲😀文','甲😀文'),change(6,'\r\n# 末行','\r\n### 末行')],
      selection:{formatted:true,before:selection(4,4),after:selection(3,6)}
    };
    const a=change(2,'\t甲😀文',' # 甲😀文');
    const b=change(6,'乙\r\n# 末行','乙\r\n### 末行');
    const projected=[change(2,a.before,'# 甲😀文'),b];
    const refused=[];
    function reject(edits,selection=action.selection){
      refused.push(mappedFormatSelection({...action,selection},edits)===undefined);
    }
    reject([a,b]); // unequal transformation
    reject([{...projected[0],before:'\t甲😀新'},b]); // changed context
    reject([projected[0]]); // missing page group
    reject([projected[0],{...b,page:3}]); // group merged
    reject([projected[0],{...b,before:b.before+b.before,after:b.after+b.before}]); // ambiguous
    reject(projected,{...action.selection,before:selection(3,4)}); // inside a UTF-16 surrogate
    reject(projected,{...action.selection,after:selection(3,8)}); // clipped endpoint
    reject(projected,{...action.selection,before:{...selection(4,4),start:point(4,0)}}); // unchanged hole
    return {refused,mapped:mappedFormatSelection(action,projected)};
  });
  assert.deepEqual(result.refused,Array(8).fill(true));
  const range=(a,b)=>({start:{page:2,offset:a},end:{page:6,offset:b},direction:'backward',remote:true});
  assert.deepEqual(result.mapped,{formatted:true,before:range(4,5),after:range(5,7)});
});
console.log('Post-save heading history maps both endpoints only for verified unambiguous changed runs');
