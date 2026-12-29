import {test} from './browser.mjs';
import assert from 'node:assert/strict';

await test(async(p)=>{
  const result=await p.evaluate(()=>{
    const parse=sheet=>localThemeRules.parse(sheet).map(rule=>[rule.targets,[...rule.entries]]);
    const valid=parse('/* body */ #write h1, h2{color:#abc; font-weight:bold;}'+
      'body #write {max-width: 700px;font-family: "Songti SC", Georgia, serif;} pre code{letter-spacing:.01em;}');
    const invalid=[
      '@import "theme.css";','p{background:url(https://invalid.test/p)}',
      'header{color:#222}','#write button{color:#222}','p,footer{color:#222}',
      'p{font-family:url(file:///tmp/font)}','p{font-family:"remote"}',
      'p{background-color:var(--url)}','p{background:#000;pointer-events:none}',
      'p{z-index:100}','p{opacity:0}','p{position:fixed}','p{display:none}',
      'p{color:#fff!important}','p{font-size:0px}','p{margin-top:-20px}',
      'p{color:blue\\3b display:none}','h1:has(a){color:#345}','p::before{content:"x"}',
      '#write{max-width:0px}','p{font-weight:400;} trailing','.block{color:#000}',
      'x'.repeat(65537),'p{color:#333}'.repeat(121),'a'.repeat(30000)+'{}',
      'p{color:#333;}</style><script>window.changed=true</script>'
    ];
    const accepted=invalid.filter(text=>{try{parse(text);return true;}catch{return false;}});
    const layered=localThemeRules.compile(['#write h1{color:#830;line-height:1.5}',
      'h1{color:#043;font-weight:500}','h1{color:#046;}']);
    const contrast=localThemeRules.compile(['p{color:#fff;background:#fff}']);
    return {valid,accepted,layered,contrast};
  });
  assert.deepEqual(result.valid,[
    [['h1','h2'],[['color','#aabbcc'],['font-weight','bold']]],
    [['*'],[['max-width','700px'],['font-family','"Songti SC",Georgia,serif']]],
    [['pre code'],[['letter-spacing','0.01em']]]
  ]);
  assert.deepEqual(result.accepted,[]);
  assert.match(result.layered.css,/#paper \.block:not\(\.editing,\.source\)>h1\{color:#004466;line-height:1.5;font-weight:500\}/);
  assert.ok(result.contrast.adjusted);
  assert.match(result.contrast.css,/color:#000000;background-color:#ffffff/);
});
