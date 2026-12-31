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

function cellStep(value,at,key,options={}){
  let listen,selection,edit;
  const input={value,selectionStart:at,selectionEnd:options.until??at,
    setSelectionRange(a,b){selection=[a,b]}};
  const ui={field:input,last:options.stale?'old':value,cell:{start:1,end:value.length-1,raw:value}};
  runInNewContext(readFileSync('ui/pairs.js','utf8')+'\npairSettings.bracket=true',{
    active:{mathUI:ui,cellEdit(){}},macGridHistory:{owns:()=>true},state:{inline:!options.off},syntaxFeatures:{},desktop:true,window:{__rillMac:true},
    composing:false,switching:false,pageBusy:false,
    macGridFormat:{
      canEdit(field,raw){return field===input&&raw===value&&!options.busy},
      snippet(field,row,a,b,plan,next){edit=[a,b,plan.end,next];return !options.refused}
    },
    macGridLive:{refresh(){}},
    call({text,action,value:key}){
      if(action!=='block-pair'||key!=='{'||text)throw Error('not an empty argument');
      return {text:'{}'};
    },
    paper:{addEventListener(name,listener){listen=listener}}
  });
  let prevented=false;
  listen({target:input,inputType:key==='Backspace'?'deleteContentBackward':'insertText',
    data:key,cancelable:true,preventDefault(){prevented=true}});
  return [prevented,selection,edit];
}
test('a table equation uses local UTF-16 positions and no write for a matching closer',()=>{
  assert.deepEqual(cellStep('$🌙^{}$',5,'}'),[true,[6,6],undefined]);
  assert.deepEqual(cellStep('$🌙^{}$',5,'Backspace'),[true,undefined,[4,6,4,'$🌙^$']]);
  assert.deepEqual(cellStep('$🌙^$',4,'{'),[true,undefined,[4,4,5,'$🌙^{}$']]);
  assert.equal(cellStep('$🌙^$',4,'{',{refused:true})[0],false);
});
test('cell groups are inactive across a stale source, selection, escape or editor transition',()=>{
  const native=[false,undefined,undefined];
  for(const options of [{stale:true},{until:5},{busy:true},{off:true}])
    assert.deepEqual(cellStep('$f(x)$',4,')',options),native);
  assert.deepEqual(cellStep('$x\\{}$',4,'Backspace'),native);
  assert.deepEqual(cellStep('$x\\}$',3,'}'),native);
  assert.deepEqual(cellStep('$x^a$',3,'{'),native);
});
test('only an odd run of TeX escapes makes the typed closer literal',()=>{
  for(let count=0;count<6;count++){
    assert.deepEqual(typeCloser({value:'$x'+'\\'.repeat(count)+')$'}),count%2?[false,0]:[true,1]);
  }
});
