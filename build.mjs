import { cp, mkdir, rm } from 'node:fs/promises';
await rm('public-build',{recursive:true,force:true});
await cp('dist','public-build',{recursive:true});
const target='public-build/js/engine';
await mkdir(target,{recursive:true});
for(const file of ['preflight-engine.js','preflight-pdf.js','pdf.worker.min.mjs']){
  await cp('packages/preflight-engine/dist/'+file,target+'/'+file);
}
await cp('packages/preflight-engine/THIRD_PARTY_LICENSES.md',target+'/THIRD_PARTY_LICENSES.md');
await cp('frontend/workspace.js','public-build/js/workspace.js');
