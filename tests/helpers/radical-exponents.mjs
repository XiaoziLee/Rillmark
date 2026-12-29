import assert from 'node:assert/strict';

// TeX sets the entire radicand in cramped style. Even the top term of
// a nested fraction uses the lower 1.99998pt script baseline shift.
export async function crampedExponentRise(q,selector,rows){
  const rises=await q(selector).evaluateAll(async powers=>{
    const rect=n=>n.getBoundingClientRect();
    const mark=n=>n.appendChild(document.createElementNS(n.namespaceURI,'mspace'));
    const result=[];
    for(const size of [16,24,32,48]){
      for(const term of powers)term.closest('math').style.fontSize=size+'px';
      rect(powers[0]);await document.fonts.ready;
      for(const pair of powers){
        const [base,exponent]=pair.children;
        const a=mark(base),b=mark(exponent);
        const rise=rect(a).top-rect(b).top;
        a.remove();b.remove();
        result.push(rise*10/size);
      }
    }
    return result;
  });
  assert.equal(rises.length,4*rows.reduce((n,[tex])=>n+tex.split('^').length-1,0));
  const liftError=Math.max(...rises.map(h=>Math.abs(h-1.99998)));
  assert.ok(liftError<.025,String(liftError));
  if(process.env.RILLMARK_MATH_METRICS)console.log('Largest cramped exponent error (pt)',liftError);
}
