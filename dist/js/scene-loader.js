/* Use the Lumen WebGL scene where supported; an original Canvas2D scene otherwise. */
const test=document.createElement('canvas');
let webgl;
try { webgl=test.getContext('webgl2',{failIfMajorPerformanceCaveat:true}) } catch(e) {}
if(webgl){
  const lose=webgl.getExtension('WEBGL_lose_context');if(lose)lose.loseContext();
  import('./scene.js').catch(()=>{const canvas=document.querySelector('#gl');const fresh=canvas.cloneNode(false);canvas.replaceWith(fresh);import('./fallback-scene.js')})
}else import('./fallback-scene.js').catch(()=>{});
