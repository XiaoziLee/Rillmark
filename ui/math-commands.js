// A small offline catalogue of commands handled by math-core. Values are
// [description, snippet, wrap index]. The map's keys never come from markup.
function texCommands(templates,physics=false,display=false){
  const entries=new Map();
  for(const item of templates){
    const env=/^\\begin\{(\w+)\}/.exec(item[1]);
    // Only letters belong to a TeX control word. The following underscore
    // is the template's first subscript, as in \sum_{i=1}.
    const name=env?.[1]??/^\\([A-Za-z]+)/.exec(item[1])?.[1];
    if(name)entries.set(name,item);
  }
  for(const [name,label,args] of [
    ['dfrac','行间分式','{«a»}{«b»}'],['tfrac','行内分式','{«a»}{«b»}'],
    ['substack','多行上下限','{«i=1»\\\\«j=1»}'],
    ['intop','按版式摆放上下限的积分','_{«a»}^{«b»} «f(x)»\\,dx'],
    ['ointop','沿闭合曲线积分','_{«C»} «f(z)»\\,dz'],
    ['prod','连乘','_{«i=1»}^{«n»} «a_i»'],['overline','上划线','{«x»}'],
    ['underline','下划线','{«x»}'],['vec','向量','{«v»}'],['hat','帽号','{«x»}'],
    ['bar','短横线','{«x»}'],['dot','点号','{«x»}'],['ddot','双点','{«x»}'],
    ['text','文本','{«text»}'],['mathrm','正体','{«x»}'],['mathbf','粗体','{«x»}'],
    ['mathcal','花体','{«F»}'],['mathbb','双线体','{«R»}'],['operatorname','算子','{«op»}'],
    ['mathop','自定义算子与上下限','{«f»}\\limits_{«x»}'],
    ['smash','不计高度和深度，可加 [t] 或 [b]','{«x»}'],
    ['mathclap','零宽公式，居中','{«x»}'],['mathllap','零宽公式，向左','{«x»}'],
    ['mathrlap','零宽公式，向右','{«x»}'],
    ['tag','公式编号','{«1»}'],['label','公式标签','{«eq»}'],
    ['eqref','带括号引用编号','{«eq»}'],['ref','引用编号','{«eq»}']
  ])entries.set(name,[label,'\\'+name+args]);
  entries.set('matrix',['无括号矩阵','\\begin{matrix}\n«a» & «b» \\\\\n«c» & «d»\n\\end{matrix}']);
  const symbols=[
    'alpha:α beta:β gamma:γ delta:δ epsilon:ϵ varepsilon:ε zeta:ζ eta:η theta:θ vartheta:ϑ',
    'iota:ι kappa:κ lambda:λ mu:μ nu:ν xi:ξ pi:π rho:ρ sigma:σ tau:τ upsilon:υ phi:ϕ varphi:φ chi:χ psi:ψ omega:ω',
    'Gamma:Γ Delta:Δ Theta:Θ Lambda:Λ Xi:Ξ Pi:Π Sigma:Σ Upsilon:Υ Phi:Φ Psi:Ψ Omega:Ω',
    'infty:∞ partial:∂ nabla:∇ pm:± mp:∓ times:× div:÷ cdot:· ast:∗ circ:∘ otimes:⊗ oplus:⊕',
    'leq:≤ geq:≥ neq:≠ approx:≈ equiv:≡ sim:∼ propto:∝ perp:⊥ parallel:∥ in:∈ notin:∉',
    'cup:∪ cap:∩ subset:⊂ subseteq:⊆ supset:⊃ supseteq:⊇ emptyset:∅ forall:∀ exists:∃ neg:¬',
    'to:→ rightarrow:→ leftarrow:← leftrightarrow:↔ Rightarrow:⇒ Leftarrow:⇐ Leftrightarrow:⇔ mapsto:↦',
    'ldots:… cdots:⋯ vdots:⋮ ddots:⋱ sin:sin cos:cos tan:tan cot:cot arcsin:arcsin arccos:arccos',
    'arctan:arctan log:log ln:ln exp:exp min:min max:max det:det gcd:gcd quad:空格 qquad:双倍空格',
    'iint:∬ iiint:∭ iiiint:⨌ oiint:∯ oint:∮ idotsint:多重积分 sup:sup inf:inf arg:arg deg:deg dim:dim ker:ker hom:hom',
    'limsup:上极限 liminf:下极限 sinh:sinh cosh:cosh tanh:tanh coth:coth sec:sec csc:csc Pr:Pr lg:lg',
    'varlimsup:上极限（上横线） varliminf:下极限（下横线） varinjlim:归纳极限（右箭头） varprojlim:射影极限（左箭头）',
    'Re:ℜ Im:ℑ varnothing:∅ varpi:ϖ varrho:ϱ varsigma:ς varkappa:ϰ subsetneq:⊊ supsetneq:⊋ nsubseteq:⊈ nsupseteq:⊉',
    'notni:∌ setminus:∖ land:∧ lor:∨ iff:⟺ implies:⟹ impliedby:⟸ lnot:¬ dots:… mid:∣ nmid:∤ ne:≠ ge:≥ le:≤',
    'll:≪ gg:≫ simeq:≃ cong:≅ asymp:≍ prec:≺ succ:≻ uparrow:↑ downarrow:↓ gets:← hookrightarrow:↪',
    'longrightarrow:⟶ longleftarrow:⟵ longleftrightarrow:⟷ Longrightarrow:⟹ Longleftarrow:⟸ Longleftrightarrow:⟺',
    'angle:∠ triangle:△ bullet:∙ star:⋆ odot:⊙ oslash:⊘ ominus:⊖ bigoplus:⨁ bigotimes:⨂ bigcup:⋃ bigcap:⋂ coprod:∐',
    'hbar:ℏ ell:ℓ aleph:ℵ therefore:∴ because:∵'
  ];
  for(const token of symbols.join(' ').split(' ')){
    const [name,symbol]=token.split(':');
    entries.set(name,[symbol,'\\'+name]);
  }
  const commands=[
    ['mathfrak','哥特体'],['mathscr','手写体'],['mathtt','等宽体'],['mathsf','无衬线体'],
    ['mathit','斜体'],['bm','粗斜体'],['boldsymbol','粗体符号'],['boxed','方框'],
    ['cancel','删除斜线'],['xcancel','删除交叉线'],['bcancel','删除反斜线'],
    ['overbrace','上花括号','{«a+b»}^{«n»}'],['underbrace','下花括号','{«a+b»}_{«n»}'],
    ['overset','上方标注','{«a»}{«=»}'],['underset','下方标注','{«a»}{«=»}'],
    ['widehat','宽帽号'],['check','倒帽号'],['breve','短音符'],['acute','尖音符'],['grave','重音符'],
    ['widetilde','宽波浪号','{«xy»}'],['widecheck','宽倒帽号','{«xy»}'],['utilde','下波浪号','{«xy»}'],
    ['dddot','三点'],['ddddot','四点'],['tilde','波浪号'],['pmod','模','{«n»}'],
    ['xrightarrow','带标注右箭头'],['xleftarrow','带标注左箭头'],['xleftrightarrow','带标注双向箭头'],
    ['overrightarrow','上方右箭头','{«AB»}'],['overleftarrow','上方左箭头','{«AB»}'],
    ['textbf','粗体文本'],['textit','斜体文本'],['textrm','衬线文本'],['textsf','无衬线文本'],
    ['textnormal','普通文本','{«文本»}'],['mbox','原字号文本','{«文本»}'],
    ['texttt','等宽文本'],['phantom','占位'],['vphantom','垂直占位'],['hphantom','水平占位'],
    ['ce','化学式','{«H2O»}']
  ];
  if(physics)commands.push(
    ['dv','常导数','{«y»}{«t»}'],['pdv','偏导数','{«u»}{«x»}'],['dd','微分',' «x»'],
    ['derivative','高阶常导数','[«2»]{«y»}{«x»}'],
    ['partialderivative','高阶偏导数','[«2»]{«f»}{«x»}'],
    ['pderivative','混合偏导数','{«f»}{«x»}{«y»}'],
    ['differential','高阶微分','[«2»]{«x»}'],
    ['abs','绝对值'],['norm','范数'],['bra','左矢'],['ket','右矢'],['braket','内积','{«a»}{«b»}'],
    ['ev','期望值'],['comm','对易子','{«A»}{«B»}'],['acomm','反对易子','{«A»}{«B»}'],
    ['vb','粗体向量'],['order','大 O 记号']
  );
  for(const [name,label,args='{«x»}'] of commands)entries.set(name,[label,'\\'+name+args]);
  const square='«a» & «b» \\\\\n«c» & «d»';
  for(const [name,label,body=square] of [
    ['Bmatrix','花括号矩阵'],['vmatrix','行列式'],['Vmatrix','双竖线矩阵'],['smallmatrix','小矩阵'],
    ['psmallmatrix','圆括号小矩阵'],['bsmallmatrix','方括号小矩阵'],['Bsmallmatrix','花括号小矩阵'],
    ['vsmallmatrix','小行列式'],['Vsmallmatrix','双竖线小矩阵'],
    ['array','分列数组','{cc}\n'+square],['gathered','多行居中','«a=b» \\\\\n«c=d»']
  ])entries.set(name,[label,'\\begin{'+name+'}'+(name==='array'?'':'\n')+body+'\n\\end{'+name+'}']);
  const pairs='{2}\n«x» &= «a» &\\quad «y» &= «b» \\\\\n«u» &= «c» &\\quad «v» &= «d»';
  const lines='\n«x» &= «a+b» \\\\\n&= «c»';
  const cases='\n«x» & «x>0» \\\\\n«0» & «x\\leq0»';
  const environments=[
    ['alignedat','多组对齐',pairs],['dcases','行间分段',cases],
    ['rcases','右侧分段',cases],['drcases','右侧行间分段',cases]
  ];
  if(display){
    entries.set('displaylines',['多行居中，共用编号','\\displaylines{«x+y» \\\\\n«y+z»}']);
    entries.set('intertext',['对齐行间说明','\\intertext{«因此»}']);
    entries.set('shortintertext',['紧凑行间说明','\\shortintertext{«且»}']);
    entries.set('newcommand',['声明含默认参数的命令','\\newcommand{\\«pair»}[2][«x»]{«(#1,#2)»}']);
    entries.set('providecommand',['仅在命令未定义时声明','\\providecommand{\\«pair»}[2][«x»]{«(#1,#2)»}']);
    entries.set('DeclareMathOperator',['声明算子','\\DeclareMathOperator{\\«rank»}{«rank»}']);
    environments.push(['split','分行共用编号',lines]);
    for(const [name,label,body] of [
      ['equation','单个等式','\n«x»=«a+b»'],['align','多行对齐',lines],
      ['eqnarray','三列等式','\n«x» &=& «a+b» \\\\\n«y» &=& «c»'],
      ['alignat','多列对齐',pairs],['gather','多行居中','\n«x=a» \\\\\n«y=b»'],
      ['multline','长式换行','\n«a+b+c» \\\\\n«+d+e=f»']
    ])environments.push([name,label,body],[name+'*',label+' · 无编号',body]);
  }
  for(const [name,label,body] of environments){
    entries.set(name,[label,'\\begin{'+name+'}'+body+'\n\\end{'+name+'}']);
  }
  for(const name of ['matrix','pmatrix','bmatrix','Bmatrix','vmatrix','Vmatrix',
    'smallmatrix','psmallmatrix','bsmallmatrix','Bsmallmatrix','vsmallmatrix','Vsmallmatrix']){
    entries.set(name+'*',['矩阵列对齐 · l / c / r','\\begin{'+name+'*}[«r»]\n'+square+'\n\\end{'+name+'*}']);
  }
  return entries;
}

// Scan only the current TeX field on an explicit \end request. Consume
// escaped slashes, percent signs and comments before inspecting names.
function texClosingName(source,catalog){
  const stack=[];
  for(const [token,kind,name] of source.matchAll(/\\(begin|end)\s*\{([A-Za-z]{1,32}\*?)\}|\\(?:[A-Za-z]+|.)|%[^\n]*/gu)){
    if(kind==='begin')stack.push(name);
    else if(kind==='end'){
      if(stack.pop()!==name)return;
    }else if(token==='\\begin'||token==='\\end')return;
  }
  const name=stack.at(-1);
  if(catalog.get(name)?.[1].startsWith('\\begin{'))return name;
}

function texCompletions(text,offset,bounds,catalog){
  if(!bounds||offset<=bounds.start||offset>bounds.end)return;
  // Limit lookbehind even on a long single-line display. A pair of
  // backslashes ends a matrix row and does not start a command.
  const before=text.slice(Math.max(bounds.start,offset-256),offset);
  const match=/\\(?:(begin|end)\{([a-zA-Z]{0,32}\*?)|([a-zA-Z]{1,32}))$/.exec(before);
  if(!match)return;
  let i=match.index;
  while(i>0&&before[i-1]==='\\')i--;
  if((match.index-i)%2||/(^|[^\\])(?:\\\\)*%[^\n]*$/.test(before))return;
  const [,env]=match,prefix=match[2]??match[3];
  const from=offset-match[0].length;
  const to=offset+Number(!!env&&text[offset]==='}');
  if(env==='end'||(!env&&prefix==='end')){
    const name=texClosingName(text.slice(bounds.start,from),catalog);
    if(!name||(env&&!name.startsWith(prefix)))return;
    const end='\\end{'+name+'}';
    const stop=to+Number(!env&&text.startsWith('{}',to))*2;
    const rest=text.slice(stop,bounds.end);
    if(rest.startsWith('{')||rest.trimStart().startsWith(end))return;
    return {items:[['结束当前环境',end,0,end]],from,to:stop};
  }
  const items=[];
  for(const [name,snippet] of catalog){
    if(!name.startsWith(prefix))continue;
    const [label,pattern]=snippet;
    const environment=pattern.startsWith('\\begin{');
    if(env&&!environment)continue;
    // Do not intercept Enter for a complete, valid standalone control word.
    if(name===prefix&&(!pattern.includes('«')||['sum','int','lim','prod','dd'].includes(name)))return;
    const command='\\'+name;
    let replacement=pattern;
    if(!environment&&text[to]==='{')replacement=command;
    if(replacement===command&&/[A-Za-z]/.test(text[to]??''))replacement+=' ';
    items.push([label,replacement,0,environment?'\\begin{'+name+'}':command]);
  }
  if(items.length){
    const rank=command=>command==='\\begin{'+prefix+'}'?0:command.startsWith('\\begin{')?2:1;
    items.sort((a,b)=>rank(a[3])-rank(b[3]));
    return {items:items.slice(0,8),from,to};
  }
}
