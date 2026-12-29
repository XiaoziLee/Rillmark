import {test} from './browser.mjs';
import assert from 'node:assert/strict';
await test(async p=>{
  const result=await p.evaluate(()=>{
    const data=new Map(),storage=()=>({getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)});
    const list=wordList(storage);
    list.use("\uFEFFtest\r\napple\nApple\ncan’t\rélève\nRillmark\nhi\npencil");
    const samples=['testt','tset','tst','rest','Aplpe','HIi','PENCL','app','te','other'];
    const near=samples.map(s=>list.suggest(s));
    const known=["can't",'e\u0301le\u0300ve','apple','test','missing'].map(list.known);
    let invalid=0;
    for(const s of ['','a b','<tag>','ok\n1','x'.repeat(65)])try{list.use(s)}catch{invalid++}
    const ok=list.learn('Codex');
    const second=wordList(storage);
    list.save(true);
    second.forget('codex');
    const third=wordList(storage);
    const broken=wordList(()=>{throw Error('denied')});
    broken.use('world');
    return {near,known,invalid,ok,second:[second.size(),second.entries()],
      third:[third.size(),third.entries(),third.stored()],broken:[broken.save(true),broken.learn('alpha'),broken.known('Alpha')]};
  });
  assert.deepEqual(result,{near:[['test'],['test'],['test'],['test'],['Apple'],['Hi'],['PENCIL'],[],[],[]],
    known:[true,true,true,true,false],invalid:5,ok:true,second:[0,[]],third:[7,[],true],broken:[false,false,true]});
});
