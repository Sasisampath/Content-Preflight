/* Original canvas fallback for devices without WebGL. Shares Lumen's scroll state API. */
import { spectrum, verified } from './palette.js';
const [pink, magenta, violet, cyan] = spectrum;
const canvas=document.getElementById('gl'),ctx=canvas.getContext('2d');
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const S={hero:0,morph:0,morphIn:0,cta:0,intro:reduced?1:0};
let active=true;let W,H,D;
const mouse={x:0,y:0,sx:0,sy:0};const cp=(v)=>Math.min(1,Math.max(0,v));const mix=(a,b,t)=>a+(b-a)*t;const ease=t=>t*t*(3-2*t);
const N=950;
const dots=Array.from({length:N},(_,i)=>{
 const a=Math.random()*Math.PI*2,r=Math.sqrt(Math.random())*.82+.25,phase=Math.random()*6.28;
 const sheet=i%3,edge=Math.random()<.3;
 const doc=(spread)=>{let x=(Math.random()-.5)*.46,y=(Math.random()-.5)*.7;if(edge){if(Math.random()>.5)x=(Math.random()>.5?1:-1)*.23;else y=(Math.random()>.5?1:-1)*.35}else{y=-.24+Math.floor(Math.random()*8)*.065;x*=.75}return {x:x+(sheet-1)*spread,y:y+(spread<.45?(sheet-1)*.14:0)}};
 return{a,r,phase,hot:Math.random()>.85,size:.5+Math.random()*1.1,b:doc(.29),c:doc(.56)};
});
function resize(){W=innerWidth;H=innerHeight;D=Math.min(devicePixelRatio,1.25);canvas.width=W*D;canvas.height=H*D;ctx.setTransform(D,0,0,D,0,0)}
resize();addEventListener('resize',resize);
addEventListener('pointermove',e=>{mouse.x=(e.clientX/W-.5);mouse.y=(e.clientY/H-.5)},{passive:true});
let t=0,prev=performance.now(),m=0;
const rg=(x,y,r,stops)=>{let g=ctx.createRadialGradient(x,y,0,x,y,r);stops.forEach(([p,col])=>g.addColorStop(p,col));return g};
function ring(x,y,rx,ry,rot,col,width=1){ctx.beginPath();ctx.ellipse(x,y,rx,ry,rot,0,Math.PI*2);ctx.strokeStyle=col;ctx.lineWidth=width;ctx.stroke()}
function frame(now){
 requestAnimationFrame(frame);
 const dt=Math.min(.05,(now-prev)/1000);prev=now;if(!active)return;
 if(!reduced)t+=dt;mouse.sx=mix(mouse.sx,reduced?0:mouse.x,.065);mouse.sy=mix(mouse.sy,reduced?0:mouse.y,.065);
 const mob=W<900,h=ease(cp(S.hero)),mi=ease(cp(S.morphIn)),c=ease(cp(S.cta));
 m=mix(m,S.morph*(1-c),.09);
 const scale=Math.min(W*.33,H*.46)*(mob?.79:1),px=mix(mob?W/2:W*.76,mob?W/2:W*.77,h),py=mix(mob?H*.25:H*.44,H*.45,h);
 const x=mix(mix(px,mob?W/2:W*.75,mi),W/2,c)+mouse.sx*28;
 const y=mix(mix(py,mob?H*.25:H*.48,mi),H*.92,c)+mouse.sy*20;
 const R=scale*mix(1,.88,h)*mix(1,.77,mi)*mix(.64,1,ease(cp(S.intro)))*mix(1,1.5,c);
 ctx.clearRect(0,0,W,H);
 const shift=(h*.08+mi*.06-.04)*(1-c);
 const ramp=radius=>{
   const g=ctx.createLinearGradient(x-radius,y-radius*.55,x+radius,y+radius*.55);
   spectrum.forEach((color,i)=>g.addColorStop(cp([.10,.38,.61,.90][i]-shift),color));
   return g;
 };
 const light=ramp(R*.82);
 for(const [offset,color] of [[-.39,pink],[0,violet],[.39,cyan]]){
   const gx=x+R*offset,gy=y+R*offset*.55;
   ctx.fillStyle=rg(gx,gy,R,[[0,color+'1c'],[.55,color+'0a'],[1,color+'00']]);
   ctx.fillRect(gx-R,gy-R,2*R,2*R);
 }
 const coreAlpha=1-ease(cp(m));
 if(coreAlpha>.01){
   ctx.save();ctx.globalAlpha=coreAlpha;
   ctx.globalAlpha=coreAlpha*.72;
   ring(x,y,R*.64,R*.29,-.5+t*.045,light,1.2);
   ring(x,y,R*.78,R*.30,.58-t*.04,'#d9d7ff66',.8);
   ring(x,y,R*.47,R*.46,0,light,1);
   ctx.globalAlpha=coreAlpha;
   const r=R*.24;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);
   const g=ctx.createRadialGradient(x-r*.34,y-r*.4,r*.03,x,y,r);
   ctx.fillStyle=ramp(r);ctx.fill();
   g.addColorStop(0,'#fffaff');g.addColorStop(.22,'#e8e6ffd9');g.addColorStop(.42,'#16142fa8');g.addColorStop(.64,'#120e2822');g.addColorStop(.79,'#100f22e6');g.addColorStop(.96,'#c9c5ff55');g.addColorStop(1,'#140e22');ctx.fillStyle=g;ctx.fill();
   ctx.fillStyle=rg(x-r*.21,y-r*.27,r*.95,[[0,'#fff3'],[1,'#fff0']]);ctx.fill();
   ctx.restore();
 }
 const m1=ease(cp(m)),m2=ease(cp(m-1));
 if(m2>.65){
   ctx.save();ctx.globalAlpha=(m2-.65)*1.8;
   for(let j=-1;j<=1;j++){const dx=j*.56*R*1.25;ctx.fillStyle='rgba(110,226,154,.025)';ctx.strokeStyle='rgba(134,237,174,.45)';ctx.lineWidth=1;ctx.beginPath();ctx.roundRect(x+dx-.23*R*1.25,y-.35*R*1.65,.46*R*1.25,.7*R*1.65,7);ctx.fill();ctx.stroke();}
   ctx.restore();
 }
 const green=ease(cp((m2-.64)/.36));
 dots.forEach(d=>{
   const a=d.a+t*(.035+d.r*.025),ax=Math.cos(a)*R*d.r,ay=Math.sin(a)*R*d.r*.42+Math.sin(d.phase+t*.45)*7;
   const bx=d.b.x*R*1.85,by=d.b.y*R*1.85,cx=d.c.x*R*1.25,cy=d.c.y*R*1.65;
   let dx=mix(mix(ax,bx,m1),cx,m2),dy=mix(mix(ay,by,m1),cy,m2);
   const flight=Math.sin(m1*Math.PI)+Math.sin(m2*Math.PI);
   dx+=Math.cos(d.phase+t)*flight*20;dy+=Math.sin(d.phase+t)*flight*20;
   const opacity=(.35+d.size*.27)*S.intro;
   ctx.beginPath();ctx.arc(x+dx,y+dy,d.size,0,Math.PI*2);
   ctx.globalAlpha=opacity;
   ctx.fillStyle=light;ctx.fill();
   if(!d.hot){ctx.globalAlpha=opacity*.4;ctx.fillStyle='#e3e6ff';ctx.fill()}
   if(green>0){ctx.globalAlpha=green;ctx.fillStyle=d.hot?'#b7ffda':verified;ctx.fill()}
 });
 ctx.globalAlpha=1;
}
window.LUMEN={S,setActive(v){active=v},intro(){if(reduced)return;const start=performance.now();const step=now=>{S.intro=cp((now-start)/1100);if(S.intro<1)requestAnimationFrame(step)};requestAnimationFrame(step)}};
document.documentElement.classList.add('gl-ready','canvas-fallback');window.dispatchEvent(new Event('lumen:ready'));requestAnimationFrame(frame);
