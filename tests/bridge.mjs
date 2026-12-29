import {inflateSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
const dir=process.env.RILLMARK_PREVIEW==='1'?'target/preview':'dist';
const html=readFileSync(dir+'/index.html','utf8');
const encoded=html.match(/const bytes = readModule\('([A-Za-z0-9+/=]+)'\)/)?.[1];
assert(encoded,'editor must embed its offline WASM module');
const raw=Buffer.from(encoded,'base64');
const size=html.match(/return await unpackModule\(bytes,([0-9]+)\)/)?.[1];
const core=size?inflateSync(raw):raw;
if(size)assert.equal(core.length,Number(size));
const {instance} = await WebAssembly.instantiate(core);
const syntaxFeatures={};
const call = runInNewContext(readFileSync('ui/bridge.js','utf8')+';connect(core)',{core:instance.exports,TextEncoder,TextDecoder,syntaxFeatures});
assert.throws(()=>call({op:'other'}));
for (const n of [1,30000,1]){
  const text='🥝'.repeat(n);
  assert.equal(call({op:'render',text})[0].end,n*2);
  assert.equal(call({op:'edit',action:'bold',text,start:0,end:n*2}).text,'**'+text+'**');
}
const scripts={op:'render',text:'x^2^'};
assert.equal(call(scripts)[0].html,'<p>x^2^</p>\n');
syntaxFeatures.superscript=true;
assert.equal(call(scripts)[0].html,'<p>x<sup>2</sup></p>\n');
assert.equal(scripts.syntax,undefined);
console.log('Rust/WASM bridge OK');
