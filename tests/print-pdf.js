import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';

// Poppler is optional for the browser test suite. A release verification
// run can make it mandatory with RILLMARK_PDF_CHECK=1.
const checked=process.env.RILLMARK_PDF_CHECK==='1';
export function pdfTool(name,args,pdf){
  const result=spawnSync(name,args,{input:pdf,maxBuffer:8*1024*1024});
  if(result.error?.code==='ENOENT'&&!checked)return null;
  assert.ifError(result.error);
  assert.equal(result.status,0,result.stderr.toString());
  return result.stdout;
}
export async function printPDF(page,name,count){
  const path=process.env.RILLMARK_PDF_OUTPUT;
  const pdf=await page.pdf({preferCSSPageSize:true,printBackground:true,
    ...(path?{path:path+'/'+name+'.pdf'}:{})});
  const pages=pdf.toString('latin1').match(/\/Type\s*\/Page\b/g);
  assert.equal(pages?.length,count);
  const body=pdfTool('pdftotext',['-layout','-','-'],pdf)?.toString('utf8').trimEnd().split('\f');
  if(body)assert.equal(body.length,count);
  const info=pdfTool('pdfinfo',['-'],pdf)?.toString('utf8');
  return {pdf,body,info};
}
export async function settings(q) {
  await q('#export').click();await q('#print-options').click();
  await q('#print-settings').waitFor();
  return name=>q('#print-settings [name="'+name+'"]');
}
