import {test} from './browser.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

await test(async p=>{
  const font=await readFile('assets/lm-math/latinmodern-math.otf');
  const answer=await p.evaluate(async binary=>{
    const build=(name,path,data)=>{
      const file=new File([data],name);
      Object.defineProperty(file,'webkitRelativePath',{value:path});return file;
    };
    const css=build('主题.css','主题/主题.css','');
    const face=build('正文.otf','主题/资源/正文.otf',readModule(binary));
    const content=path=>'@font-face {font-family:"自选 字体";src:url("'+path+'") format("opentype");font-weight:bold;}\np {font-family:"自选 字体", serif}';
    const raw=content('./资源/正文.otf');
    const {text,faces}=await themeFonts.parse(raw,css,[face,css]);
    const valid=themeFonts.valid(faces);
    const name=[...themeFonts.names(faces,2).values()][0];
    let caught=0;
    for(const candidate of ['https://bad.invalid/file.otf','../正文.otf','/正文.otf','.file.otf','missing.ttf','file:///目录/a.otf','正文.svg']){
      try{await themeFonts.parse(content(candidate),css,[face])}catch{caught++}
    }
    for(const files of [[face,face],[build('正文.otf','其他/资源/正文.otf',readModule(binary))],
        [build('正文.otf','主题/资源/正文.otf','OTTO invalid bytes')]]){
      try{await themeFonts.parse(raw,css,files)}catch{caught++}
    }
    for(const change of [{data:'not=valid!'},{weight:700},{style:'url(x)'},{family:'a;}'},{data:'A'.repeat(2200000)}]){
      try{themeFonts.valid([{...faces[0],...change}])}catch{caught++}
    }
    return {text,valid,name,weight:faces[0].weight,count:faces.length,caught};
  },font.toString('base64'));
  assert.equal(answer.caught,15);
  assert.equal(answer.count,1);assert.equal(answer.valid,font.length);
  assert.equal(answer.name,'RillmarkLocal2Family0');assert.equal(answer.weight,'700');
  assert.doesNotMatch(answer.text,/url|otf|@/);
});
