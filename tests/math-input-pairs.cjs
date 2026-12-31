const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');

function typeCloser({value='$f(x)$',end=value.length-1,at=end-1,stale=false,previous=false,mac=true}={}){
  const row={start:1,end};
  let listener,position=at,handled=false;
  const field={value,setSelectionRange(a,b){assert.equal(a,b);position=a}};
  const cache={rows:[previous?{...row}:row],value:stale?value+' ':value};
  runInNewContext(readFileSync('ui/pairs.js','utf8')+'\npairSettings.bracket=true',{
    active:{field,inlineCache:cache,inlineEquation:row},state:{},streamSelection:{},syntaxFeatures:{},
    selection:()=>[at,at],desktop:true,window:{__rillMac:mac},composing:false,switching:false,pageBusy:false,
    markCaret(){},styleField(){},showCaret(){},
    paper:{addEventListener(name,handler){assert.equal(name,'beforeinput');listener=handler}}
  });
  listener({target:field,data:')',cancelable:true,inputType:'insertText',preventDefault(){handled=true}});
  return [handled,position-at];
}

test('an existing inline closer is only skipped inside the current Mac TeX body',()=>{
  assert.deepEqual(typeCloser(),[true,1]);
  for(const settings of [{stale:true},{previous:true},{mac:false},{value:')$x$',at:0},
    {value:'$x$)',end:2,at:3},{value:'\\(x\\)',end:3,at:4}]){
    assert.deepEqual(typeCloser(settings),[false,0]);
  }
});
test('only an odd run of TeX escapes makes the typed closer literal',()=>{
  for(let count=0;count<6;count++){
    assert.deepEqual(typeCloser({value:'$x'+'\\'.repeat(count)+')$'}),count%2?[false,0]:[true,1]);
  }
});
