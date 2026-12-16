/* Motion choreography adapted from Vantle's MIT-licensed Lumen template. */
(() => {
  const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>Array.from(r.querySelectorAll(s));
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine=matchMedia('(pointer:fine)').matches;
  const setS=(k,v)=>{if(window.LUMEN)window.LUMEN.S[k]=v};
  const fullMotion=!!(window.gsap&&window.ScrollTrigger&&window.SplitText)&&!reduce;
  let lenis=null, storyTrigger=null;
  if(fullMotion){
    gsap.registerPlugin(ScrollTrigger,SplitText);
    if(window.Lenis){lenis=new Lenis({lerp:.085,smoothWheel:true,wheelMultiplier:.95});lenis.on('scroll',ScrollTrigger.update);gsap.ticker.add(t=>lenis.raf(t*1000));gsap.ticker.lagSmoothing(0);}
  }else document.documentElement.classList.add('no-motion');
  const goto=(el)=>{if(!el)return;if(el.id==='platform'&&storyTrigger){const y=storyTrigger.start+2;lenis?lenis.scrollTo(y,{duration:1.25}):window.scrollTo({top:y,behavior:'smooth'});return}lenis?lenis.scrollTo(el,{offset:el.id==='top'?0:-76,duration:1.25}):el.scrollIntoView({behavior:reduce?'auto':'smooth',block:'start'});};
  window.preflightGoTo=goto;
  $$('a[href^="#"]').forEach(a=>a.addEventListener('click',e=>{const id=a.getAttribute('href');if(id.length>1&&$(id)){e.preventDefault();goto($(id));}}));
  const nav=$('#nav');
  addEventListener('scroll',()=>nav.classList.toggle('scrolled',scrollY>40),{passive:true});
  if('IntersectionObserver' in window){
    const active=new Set();
    const io=new IntersectionObserver(entries=>{entries.forEach(e=>e.isIntersecting?active.add(e.target):active.delete(e.target));if(window.LUMEN)window.LUMEN.setActive(active.size>0)},{rootMargin:'10% 0px'});
    $$('[data-gl]').forEach(s=>io.observe(s));
  }
  $$('.spot').forEach(c=>c.addEventListener('pointermove',e=>{const r=c.getBoundingClientRect();c.style.setProperty('--x',e.clientX-r.left+'px');c.style.setProperty('--y',e.clientY-r.top+'px');}));
  if(fine&&!reduce){
    const u=$('.hero-universe');
    addEventListener('pointermove',e=>{if(scrollY>innerHeight)return;const x=(e.clientX/innerWidth-.5)*20,y=(e.clientY/innerHeight-.5)*17;u.style.setProperty('--mx',x+'px');u.style.setProperty('--my',y+'px');},{passive:true});
  }
  if(fullMotion&&fine)$$('.magnetic').forEach(el=>{
    el.addEventListener('mousemove',e=>{const r=el.getBoundingClientRect();const x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2;
      gsap.to(el,{x:x*.22,y:y*.3,'--light-x':x*.32+'px','--light-y':y*.2+'px' ,duration:.4,ease:'power3.out',overwrite:true})});
    el.addEventListener('mouseleave',()=>gsap.to(el,{x:0,y:0,'--light-x':'0px','--light-y':'0px',duration:.7,ease:'power3.out',overwrite:true}));
  });
  const intro=()=>{if(window.LUMEN){if(reduce)window.LUMEN.S.intro=1;else window.LUMEN.intro();}};
  if(window.LUMEN)intro();else addEventListener('lumen:ready',intro,{once:true});
  if(!fullMotion)return;
  const stages=$$('.stage'),huds=$$('.hud .tag');
  let current=-1;
  const showStage=i=>{
    if(current===i)return;
    const prev=current;current=i;$('#railNum').textContent=String(i+1).padStart(2,'0');
    stages.forEach((s,k)=>{
      gsap.killTweensOf(s.children);
      if(k===i){s.classList.add('on');gsap.fromTo(s.children,{y:32,opacity:0,filter:'blur(6px)'},{y:0,opacity:1,filter:'blur(0px)',duration:.7,ease:'expo.out',stagger:.06,overwrite:true})}
      else if(k===prev){s.classList.remove('on');gsap.set(s.children,{clearProps:'all'});}
      else s.classList.remove('on');
    });
    huds.forEach(h=>gsap.to(h,{opacity:+h.dataset.hud===i?1:0,y:+h.dataset.hud===i?0:10,duration:.45,overwrite:true}));
  };
  const init=()=>{
    try{
      SplitText.create($('.hero h1'),{type:'words,lines',mask:'lines',autoSplit:true,onSplit:s=>gsap.from(s.words,{yPercent:110,rotate:3,opacity:0,duration:1.15,ease:'expo.out',stagger:.075,delay:.18})});
      gsap.fromTo('[data-hero-fade]',{y:23,opacity:0,filter:'blur(4px)'},{y:0,opacity:1,filter:'blur(0px)',duration:.95,stagger:.08,ease:'power3.out',delay:.35,clearProps:'filter'});
      gsap.from('.nav',{y:-24,opacity:0,duration:.8,ease:'power3.out',delay:.1});
      gsap.from('.hero-doc',{opacity:0,scale:.9,y:28,duration:1.1,ease:'expo.out',stagger:.13,delay:.45,clearProps:'transform,opacity'});
      gsap.to('.hero-copy',{yPercent:-12,opacity:.1,ease:'none',scrollTrigger:{trigger:'.hero',start:'top top',end:'bottom 20%',scrub:true}});
      gsap.to('.hero-universe',{y:-55,opacity:.15,ease:'none',scrollTrigger:{trigger:'.hero',start:'45% top',end:'bottom top',scrub:true}});
      gsap.fromTo('.telemetry',{y:0,opacity:1},{immediateRender:false,y:-30,opacity:0,ease:'none',scrollTrigger:{trigger:'.hero',start:'60% top',end:'bottom top',scrub:true}});
      ScrollTrigger.create({trigger:'.hero',start:'top top',endTrigger:'.statement',end:'bottom 70%',scrub:true,onUpdate:s=>setS('hero',s.progress)});
      ScrollTrigger.create({trigger:'.morph',start:'top bottom',end:'top top',onUpdate:s=>setS('morphIn',s.progress)});
      ScrollTrigger.create({trigger:'.cta',start:'top bottom',end:'top 15%',onUpdate:s=>setS('cta',s.progress)});
      const map=p=>p<.14?0:p<.42?(p-.14)/.28:p<.58?1:p<.86?1+(p-.58)/.28:2;
      storyTrigger=ScrollTrigger.create({trigger:'.morph',start:'top top',end:()=>'+='+innerHeight*2.8,pin:true,scrub:true,onUpdate:s=>{
        const m=map(s.progress);setS('morph',m);$('#railBar').style.transform='scaleX('+s.progress+')';showStage(m<.5?0:m<1.5?1:2);
      }});
      showStage(0);
      SplitText.create('.fill-text',{type:'lines',linesClass:'line',autoSplit:true,onSplit:s=>s.lines.map(l=>gsap.to(l,{backgroundPosition:'0% 0',ease:'none',scrollTrigger:{trigger:l,start:'top 83%',end:'bottom 46%',scrub:true}}))});
      gsap.from('.statement-foot',{opacity:0,y:20,duration:.8,scrollTrigger:{trigger:'.statement-foot',start:'top 92%'}});
      $$('[data-split]').forEach(el=>SplitText.create(el,{type:'lines',mask:'lines',autoSplit:true,onSplit:s=>gsap.from(s.lines,{yPercent:105,duration:1.05,ease:'expo.out',stagger:.08,scrollTrigger:{trigger:el,start:'top 86%'}})}));
      $$('[data-reveal-one]').forEach(el=>gsap.from(el,{y:22,opacity:0,duration:.8,ease:'power3.out',scrollTrigger:{trigger:el,start:'top 90%'}}));
      $$('[data-reveal]').forEach(g=>gsap.fromTo(g.children,{y:45,opacity:0},{y:0,opacity:1,duration:.9,ease:'power3.out',stagger:.1,clearProps:'transform,opacity',scrollTrigger:{trigger:g,start:'top 85%'}}));
      if(innerWidth>900){
        gsap.fromTo('#mock',{rotateX:12,scale:.94,y:32},{rotateX:0,scale:1,y:0,ease:'none',scrollTrigger:{trigger:'#mock',start:'top 100%',end:'top 35%',scrub:.6}});
        const cards=$$('.stack-card');cards.forEach((card,i)=>{if(i<cards.length-1)gsap.to(card,{scale:.94,filter:'brightness(.56)',ease:'none',scrollTrigger:{trigger:cards[i+1],start:'top bottom',end:'top 120px',scrub:true}})});
        cards.forEach(card=>gsap.from(card.querySelector('.visual'),{clipPath:'inset(12% 12% 12% 12% round 20px)',opacity:.2,duration:1.15,ease:'expo.out',scrollTrigger:{trigger:card,start:'top 80%'}}));
      }
      gsap.fromTo('.cta h2',{scale:.92},{scale:1,ease:'none',scrollTrigger:{trigger:'.cta',start:'top bottom',end:'top 20%',scrub:true}});
      gsap.from('.wordmark',{yPercent:35,opacity:0,ease:'none',scrollTrigger:{trigger:'.footer',start:'top bottom',end:'bottom bottom',scrub:true}});
      addEventListener('load',()=>ScrollTrigger.refresh());
    }catch(e){console.warn('Motion fallback',e);document.documentElement.classList.add('no-motion');}
  };
  Promise.race([document.fonts.ready,new Promise(r=>setTimeout(r,1800))]).then(init);
})();
