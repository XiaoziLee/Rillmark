import assert from 'node:assert/strict';

// A 7pt base and 5pt labels have the same spacing inside a fenced and
// an unfenced fraction. Probe the real baseline of each script.
export async function checkFractionPairs(q,expected){
  const scripts=await q('#paper .rm-frac-pair > msubsup').evaluateAll(async terms=>{
    const rect=n=>n.getBoundingClientRect();
    const mark=n=>n.appendChild(document.createElementNS(n.namespaceURI,'mspace'));
    const result=[];
    for(const px of [16,24,32,48]){
      for(const term of terms)term.closest('math').style.fontSize=px+'px';
      rect(terms[0]);await document.fonts.ready;
      result.push(terms.map(term=>{
        const [base,low,high]=term.children;
        const denom=!!term.closest('.rm-script-root,.rm-ratio-root')||term.closest('mfrac').lastElementChild.contains(term);
        const a=mark(base),b=mark(low),c=mark(high);
        const x=rect(base).left,y=rect(a).top;
        const metrics=[rect(b).top-y,y-rect(c).top,rect(low.firstElementChild).left-x,rect(high.firstElementChild).left-x,
          parseFloat(getComputedStyle(low).fontSize),parseFloat(getComputedStyle(high).fontSize),rect(term.parentElement).width].map(n=>+(n*10/px).toFixed(4));
        a.remove();b.remove();c.remove();
        return [term.textContent,denom,...metrics];
      }));
    }
    return result;
  });
  const peak=[0,0];
  for(const group of scripts){
    assert.equal(group.length,expected);
    for(const actual of group){
      const [term,denom,drop,rise,lowerX,upperX,lo,hi]=actual;
      // TeX Live \frac{x_i^2}{x_i^2} has script vbox shifts 1.99998
      // and 2.28116pt. Changing i to k or a digit changes the second
      // shift. Changing the exponent to j can raise the whole pair.
      let d=1.99998,r=denom?1.99998:3.01779;
      if(term[2]==='j'&&term[1]!=='n'){d=2.28116;r=3.38332}
      else if(denom&&term[2]==='j'){d=1.10160;r=3.38332}
      else if(denom&&'ij'.includes(term[1])){d=2.28116;r=2.41111}
      else if(denom&&term[1]==='k'){d=2.42104;r=2.41111}
      else if(denom&&/\d/.test(term[1])){d=2.17104;r=2.41111}
      const why=JSON.stringify({actual,d,r});
      peak[0]=Math.max(peak[0],Math.abs(drop-d));
      peak[1]=Math.max(peak[1],Math.abs(rise-r));
      assert.ok(Math.abs(drop-d)<.025&&Math.abs(rise-r)<.025,why);
      assert.ok(Math.abs(lo-5)<.01&&Math.abs(hi-5)<.01,why);
      const reference={x:[4.53473,4.53473],f:[3.89936,4.68408],T:[4.72327,5.79965]}[term[0]];
      if(reference){
        assert.ok(Math.abs(lowerX-reference[0])<.025,why);
        assert.ok(Math.abs(upperX-reference[1])<.025,why);
      }
    }
  }
  return peak;
}
