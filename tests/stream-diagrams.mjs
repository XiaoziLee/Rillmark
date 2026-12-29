import assert from 'node:assert/strict';
import {test} from './browser.mjs';

await test(async(p,k,f,q)=>{
  const source='~~~mermaid\nflowchart LR\nA[草稿] --> B[定稿]\n~~~\n\n'+
    '~~~mermaid\ngraph LR; Z -->\n~~~\n\n'+'~~~js\n<script>bad()</script>\n~~~';
  const write=async()=>p.evaluate(async text=>{
    let body='';
    const stream=streamHtml('图解','',chunk=>body+=chunk);
    await stream.project({text,first:true});
    await stream.project({text,first:false});
    await stream.project({text,first:false,literal:true,ending:true});
    return body;
  },source);
  const inspect=async html=>p.evaluate(html=>{
    const article=document.createElement('article');
    article.innerHTML=html;
    return [
      article.querySelectorAll('svg.diagram-flow').length,
      [...article.querySelectorAll('.diagram-node text')].map(n=>n.textContent),
      article.querySelectorAll('code.language-mermaid').length,
      article.querySelectorAll('.language-js').length,
      article.querySelector('.stream-source').textContent,
      article.querySelectorAll('script,foreignObject,[href],[src],[onclick],button,textarea').length,
    ];
  },html);
  assert.deepEqual(await inspect(await write()),[2,['草稿','定稿','草稿','定稿'],2,2,source,0]);
  await p.evaluate(text=>loadFile({name:'设置.md',text}),source);
  await q('.diagram-toggle').first().click();
  assert.deepEqual(await inspect(await write()),[0,[],4,2,source,0]);
});
