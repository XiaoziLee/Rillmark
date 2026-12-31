const {test}=require('node:test');
const {runInNewContext}=require('node:vm');
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
const source=['grid-mac-lines','grid-mac-format'].map(name=>readFileSync('ui/'+name+'.js','utf8')).join('\n');
function wrap(accepted=true,decline=false){
  let request,write,refreshes=0;
  const field={localName:'textarea',selectionStart:2,selectionEnd:7,selectionDirection:'backward'};
  const {macGridFormat,macGridLines}=runInNewContext(source+'\n;({macGridFormat,macGridLines})',{
    desktop:false,state:{},macGridLive:{refresh(){refreshes++}},
    active:{cellEdit(el,change){if(el===field)write=change;return accepted}},
    call(message){
      const {op,text,start,end}=message;
      if(op==='gridBreaks')return Array.from(text.matchAll(/<br[ ]*\/?>/gi),m=>[m.index,m.index+m[0].length]);
      request=message;
      if(decline)throw Error('escaped');
      return {text:text.slice(0,start)+'('+text.slice(start,end)+')'+text.slice(end),start:start+1,end:end+1};
    }
  });
  macGridLines.update(field,'甲<Br />🌟|光<BR>乙');
  const result=macGridFormat.pair(field,'(',false);
  return {request,write,refreshes,result};
}
test('paired cell selections map both raw breaks and retain UTF-16 direction',()=>{
  const {request,write,refreshes,result}=wrap();
  assert.deepEqual({...request},{op:'edit',action:'pair',text:'甲<Br />🌟|光<BR>乙',start:7,end:15,value:'('});
  assert.equal(write.raw,'甲<Br />(🌟|光<BR>)乙');
  assert.equal(write.value,'甲\n(🌟|光\n)乙');
  assert.deepEqual([...write.selection],[3,8,'backward']);
  assert.equal(result,write);
  assert.equal(refreshes,1);
});
test('a rejected cell write consumes the key while a literal escape uses native typing',()=>{
  const refused=wrap(false),literal=wrap(true,true);
  assert.equal(refused.result,false);
  assert.equal(literal.result,undefined);
  assert.equal(literal.write,undefined);
  assert.equal(refused.refreshes+literal.refreshes,0);
});
