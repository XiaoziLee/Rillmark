const {spawnSync}=require('node:child_process');
const args=process.argv.slice(2);
let reuse=false;
while(args[0]?.startsWith('--')){
  const flag=args.shift();
  if(flag==='--reuse')reuse=true;
  else if(flag==='--preview')process.env.RILLMARK_PREVIEW='1';
  else if(/^--engine=(chromium|firefox|webkit)$/.test(flag))process.env.RILLMARK_ENGINE=flag.split('=')[1];
  else throw Error('Unknown test option '+flag);
}
const engine=process.env.RILLMARK_ENGINE||'chromium';
if(engine!=='chromium'&&!process.env.PLAYWRIGHT_BROWSERS_PATH&&require('node:fs').existsSync('target/browsers'))
  process.env.PLAYWRIGHT_BROWSERS_PATH=require('node:path').resolve('target/browsers');
console.log('Engine',engine);
const requested=args.map(name=>name.replace(/^tests\//,'').replace(/\.mjs$/,'')+'.mjs');
const available=require('node:fs').readdirSync('tests').filter(file=>file.endsWith('.mjs')&&file!=='browser.mjs').sort();
for (const file of requested) if (!available.includes(file)) throw Error('Unknown test: '+file);
const suites=requested.length?requested:available;
const failures=[];
async function run(){
  if(reuse){
    const {withBrowserGroup}=await import('./browser.mjs');
    // Close the process periodically to bound engine memory. Repetitions
    // must import distinct suite modules while sharing the same helper.
    for(let i=0;i<suites.length;i+=10){
      await withBrowserGroup(async()=>{
        for(let j=i;j<Math.min(i+10,suites.length);j++){
          const suite=suites[j];
          process.stdout.write(suite+'   ');
          try{await import('./'+suite+'?iteration='+j)}
          catch(error){failures.push(suite);console.error(error)}
        }
      });
    }
    return;
  }
  for(const suite of suites){
    process.stdout.write(suite+'   ');
    const result=spawnSync(process.execPath,['tests/'+suite],{stdio:'inherit'});
    if(result.status!==0)failures.push(suite);
  }
}
run().then(()=>{
  console.log(suites.length-failures.length+'/'+suites.length+' suites passed');
  if(failures.length){console.error(failures);process.exitCode=1}
},error=>{console.error(error);process.exitCode=1});
