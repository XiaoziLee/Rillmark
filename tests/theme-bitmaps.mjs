import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async p=>{
  const requests=[];
  p.on('request',r=>{if(/^https?:/.test(r.url()))requests.push(r.url())});
  const result=await p.evaluate(async()=>{
    const file=(path,bytes)=>{
      const f=new File([bytes],path.split('/').pop());
      Object.defineProperty(f,'webkitRelativePath',{value:path});
      return f;
    };
    const sheet=file('包/昼/文.css','');
    const parse=(path,images)=>themeBackgrounds.parse('body{background-image:url("'+path+'");color:black}',sheet,images);
    const canvas=document.createElement('canvas');
    canvas.width=11;canvas.height=7;
    canvas.getContext('2d').fillRect(0,0,11,7);
    const encode=type=>canvas.toDataURL('image/'+type);
    const png=readModule(encode('png').split(',')[1]);
    const good=file('包/昼/图/纹 理.png',png),wrong=file('包/夜/图/纹 理.png','ignore');
    const image=await parse('./图/纹 理.png',[wrong,good]);
    const formats=[];
    for(const type of ['png','jpeg','webp']){
      const url=encode(type);
      if(!url.startsWith('data:image/'+type+';'))continue;
      const data=readModule(url.split(',')[1]);
      const {background}=await parse('图.'+type,[file('包/昼/图.'+type,data)]);
      if(themeBackgrounds.valid(background)>0)formats.push(type);
    }
    const bad=[];
    async function deny(path,files,label=path){
      try{await parse(path,files);bad.push(label)}catch{}
    }
    for(const name of ['/图.png','../昼/图.png','file:///x.png','https://site/x.png','//server/x.png',
      '图.svg','图.gif','C:\\图.png','/dev/fake.jpg','%2e%2e/图.png','图.png?x=1','@图.png'])
      await deny(name,[file('包/昼/'+name,png)]);
    await deny('图/纹 理.png',[wrong],'sibling');
    await deny('图/纹 理.png',[good,good],'ambiguous');
    const large=png.slice();new DataView(large.buffer).setUint32(16,0x10000);
    const animated=new Uint8Array(png.length+12);
    animated.set(png.slice(0,33));animated.set([97,99,84,76],37);animated.set(png.slice(33),45);
    for(const [i,bytes] of [large,animated,png.slice(0,-5),'abc','<svg></svg>',new Uint8Array(8*1024*1024+1)].entries()){
      await deny('x.png',[file('包/昼/x.png',bytes)],'bad image '+i);
    }
    await deny('x.jpg',[file('包/昼/x.jpg',png)],'wrong extension');
    for(const value of ['<script>',btoa('https://host/pic'),btoa('<svg/>'),null,1]){
      try{themeBackgrounds.valid(value);bad.push(value)}catch{}
    }
    return {text:image.text,formats,bad,signature:image.background.slice(0,8)};
  });
  assert.deepEqual(result.bad,[]);
  assert.deepEqual(result.formats.slice(0,2),['png','jpeg']);
  assert.equal(result.signature,'iVBORw0K');
  assert.equal(result.text,'body{background-image:local;color:black}');
  assert.deepEqual(requests,[]);
});
console.log('Bounded static theme bitmap decoding, explicit relative matching and invalid inputs OK');
