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
await cp('frontend/brand.js','public-build/js/brand.js');
await cp('frontend/brand-core.js','public-build/js/brand-core.js');
await cp('frontend/auth-client.js','public-build/js/auth-client.js');
// Libraries and fonts are served from the site itself, so the page needs no other host.
const vendor='public-build/vendor',modules='node_modules/';
await mkdir(vendor+'/fonts',{recursive:true});
await cp(modules+'three/build/three.module.min.js',vendor+'/three/three.module.min.js');
for(const dir of ['postprocessing','shaders'])await cp(modules+'three/examples/jsm/'+dir,vendor+'/three/addons/'+dir,{recursive:true});
await cp(modules+'three/LICENSE',vendor+'/three/LICENSE');
for(const file of ['gsap.min.js','ScrollTrigger.min.js','SplitText.min.js'])await cp(modules+'gsap/dist/'+file,vendor+'/gsap/'+file);
await cp(modules+'lenis/dist/lenis.min.js',vendor+'/lenis/lenis.min.js');
await cp(modules+'lenis/LICENSE',vendor+'/lenis/LICENSE');
await mkdir(vendor+'/fflate',{recursive:true});
await cp(modules+'fflate/esm/browser.js',vendor+'/fflate/fflate.js');
await cp(modules+'fflate/LICENSE',vendor+'/fflate/LICENSE');
await cp(modules+'@fontsource-variable/geist/files/geist-latin-wght-normal.woff2',vendor+'/fonts/geist-latin-wght-normal.woff2');
await cp(modules+'@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2',vendor+'/fonts/geist-mono-latin-wght-normal.woff2');
await cp(modules+'@fontsource-variable/geist/LICENSE',vendor+'/fonts/LICENSE');
// Fraunces (SIL Open Font Licence) for headings, and Preline UI's Stepper plugin (MIT) for the onboarding.
for(const style of ['normal','italic'])await cp(modules+'@fontsource-variable/fraunces/files/fraunces-latin-wght-'+style+'.woff2',vendor+'/fonts/fraunces-latin-wght-'+style+'.woff2');
await cp(modules+'@fontsource-variable/fraunces/LICENSE',vendor+'/fonts/LICENSE-fraunces');
await mkdir(vendor+'/preline',{recursive:true});
await cp(modules+'preline/dist/stepper-non-auto.mjs',vendor+'/preline/stepper.mjs');
await cp(modules+'preline/LICENSE',vendor+'/preline/LICENSE');
// Sign-in: supabase-js (MIT), served from this site.
await mkdir(vendor+'/supabase',{recursive:true});
await cp(modules+'@supabase/supabase-js/dist/umd/supabase.js',vendor+'/supabase/supabase.js');
await cp(modules+'@supabase/supabase-js/LICENSE',vendor+'/supabase/LICENSE');
