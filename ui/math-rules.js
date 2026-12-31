// WebKit snaps the two edges of a fraction bar separately. A thin rule
// can vanish at one baseline and reappear in the next line. Latin Modern
// Math's natural fraction rule is .04 em. Give it a one-device-pixel minimum
// only where necessary, without changing TeX, print or the HTML exporter.
function macRuleWidth(size,ratio){
  return size>0&&ratio>0&&size*.04*ratio<1?Math.ceil(64/ratio)/64+'px':'';
}
// Inline hit testing compares the mounted tree to the parser's MathML.
// Ignore only our screen decoration, never an explicit TeX rule setting.
function sourceMathHTML(math){
  const html=math?.outerHTML;
  return html?.includes(' data-rm-rule=')?
    html.replace(/ data-rm-rule="" linethickness="[0-9.]+px"/g,''):html;
}
const watchMacRules=(()=>{
  if(!desktop||window.__rillMac!==true||!CSS.supports('font','-apple-system-body')||
      typeof ResizeObserver==='undefined')return ()=>{};
  const selector='mfrac:not([linethickness]),mfrac[data-rm-rule]';
  const pending=new Set();
  let frame,printing=false;
  function set(rule,width){
    if(width){
      rule.setAttribute('data-rm-rule','');
      rule.setAttribute('linethickness',width);
    }else{
      rule.removeAttribute('data-rm-rule');
      rule.removeAttribute('linethickness');
    }
  }
  function paint(){
    frame=null;
    const changes=[];
    for(const rule of pending){
      if(!rule.isConnected){observer.unobserve(rule);continue}
      const width=macRuleWidth(parseFloat(getComputedStyle(rule).fontSize),devicePixelRatio);
      if((rule.getAttribute('linethickness')||'')!==width)changes.push([rule,width]);
    }
    pending.clear();
    for(const [rule,width] of changes)set(rule,width);
  }
  // Batch the initial reads before first paint. A later zoom or font load
  // can resize a rule. Never write inside its own ResizeObserver callback.
  function queue(rule){
    if(printing)return;
    pending.add(rule);
    frame??=requestAnimationFrame(paint);
  }
  const observer=new ResizeObserver(rows=>rows.forEach(({target})=>queue(target)));
  function refresh(){paper.querySelectorAll(selector).forEach(queue)}
  function display(){
    matchMedia('(resolution: '+devicePixelRatio+'dppx)').addEventListener('change',()=>{
      display();refresh();
    },{once:true});
  }
  display();
  window.addEventListener('beforeprint',()=>{
    printing=true;pending.clear();
    paper.querySelectorAll('mfrac[data-rm-rule]').forEach(rule=>set(rule,''));
  });
  window.addEventListener('afterprint',()=>{printing=false;refresh()});
  return box=>box.querySelectorAll(selector).forEach(rule=>{observer.observe(rule);queue(rule)});
})();
