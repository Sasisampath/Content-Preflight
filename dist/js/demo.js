(()=>{
 const M=window.PreflightModel;
 const $=s=>document.querySelector(s);
 let docs=M.fixtures.map(d=>({...d})),approved='10:00 AM',selected=1,baseline=M.verify(docs,approved),pending=false;
 const nameFor={consistent:'Consistent',conflict:'Conflict',unknown:'Needs evidence'};
 function getResults(){return docs.map(d=>M.inspect(d.text,approved))}
 function highlight(text,info){
   const el=$('#evidence-text');el.replaceChildren();let start=0;
   info.matches.forEach(m=>{
     el.append(document.createTextNode(text.slice(start,m.index)));const mark=document.createElement('mark');mark.textContent=m.raw;if(info.status==='consistent')mark.className='correct';el.append(mark);start=m.end;
   });
   el.append(document.createTextNode(text.slice(start)));
 }
 function render(){
   const results=getResults(),good=results.filter(r=>r.status==='consistent').length,bad=results.filter(r=>r.status==='conflict').length,unknown=results.filter(r=>r.status==='unknown').length;
   $('#source-count').textContent=docs.length;$('#conflict-count').textContent=bad;$('#healthy-count').textContent=good;$('#unknown-count').textContent=unknown;$('#hub-time').textContent=approved;
   $('#map-nodes').replaceChildren(...docs.map((d,i)=>{
     const r=results[i],b=document.createElement('button');b.type='button';b.className='map-node '+r.status+(i===selected?' selected':'');b.setAttribute('aria-pressed',String(i===selected));b.setAttribute('aria-label',d.name+', '+nameFor[r.status]+', '+(r.actual||'unknown time'));
     const name=document.createElement('span');name.className='node-name';name.textContent=d.name;
     const value=document.createElement('b');value.textContent=r.actual||'Unclear';
     const label=document.createElement('small');label.textContent=nameFor[r.status];
     b.append(name,value,label);b.onclick=()=>{selected=i;$('#edit-area').hidden=true;render();$('#map-nodes').children[i].focus({preventScroll:true});};return b;
   }));
   const d=docs[selected],r=results[selected];$('#evidence-meta').textContent=d.location;
   const tag=$('#evidence-status');tag.className=r.status==='consistent'?'pill-ok':r.status==='conflict'?'pill-warn':'pill-unknown';tag.textContent=nameFor[r.status];
   highlight(d.text,r);$('#actual-value').textContent=r.actual||'Unclear';$('#actual-value').className=r.status==='consistent'?'green-text':r.status==='conflict'?'red-text':'neutral-text';$('#expected-value').textContent=approved;
   $('#proposal').textContent=r.status==='conflict'?'Proposed correction: replace '+r.actual+' with '+approved+'.':r.status==='consistent'?'No correction required. This source matches the approved time.':'Review the source manually. No safe automatic replacement was found.';
   $('#approve').disabled=pending||r.status!=='conflict';$('#edit').disabled=pending;
   $('#answer-test').disabled=pending;
   $('#scan-status').textContent=pending?'Approved time changed. Run a scan to update the results.':'Latest scan: '+bad+' conflict'+(bad!==1?'s':'')+' · '+good+' consistent · '+unknown+' need evidence.';
   $('#before-answer').textContent=baseline.answer;const beforeLabel=$('.answer-card:first-child .answer-result');beforeLabel.textContent=baseline.label;beforeLabel.className='answer-result '+(baseline.ok?'green-text':'warn-text');
 }
 function invalidate(){const card=$('#after-card');card.classList.remove('passed','failed');$('#after-answer').textContent='Run the answer test using the current source text.';$('#after-status').textContent='Not tested';$('#after-status').className='answer-result'}
 function rescan(){pending=false;$('#approved').value=approved;$('#edit-area').hidden=true;render();invalidate()}
 $('#approved').addEventListener('change',()=>{pending=$('#approved').value!==approved;$('#edit-area').hidden=true;render();invalidate()});
 $('#scan').addEventListener('click',()=>{const newVal=$('#approved').value;if(newVal!==approved){approved=newVal;baseline=M.verify(docs,approved)}rescan();$('#impact-map').animate([{opacity:.5},{opacity:1}],{duration:260});});
 $('#approve').addEventListener('click',()=>{if(pending)return;const d=docs[selected];if(M.inspect(d.text,approved).status!=='conflict')return;d.text=M.repair(d.text,approved);rescan();$('#evidence').animate([{boxShadow:'0 0 0 0 #7de2a540'},{boxShadow:'0 0 24px 5px #7de2a530'},{boxShadow:'0 0 0 0 #7de2a500'}],{duration:700});});
 $('#edit').addEventListener('click',()=>{if(pending)return;$('#edit-area').hidden=false;$('#source-edit').value=docs[selected].text;$('#source-edit').focus()});
 $('#save-edit').addEventListener('click',()=>{if(pending)return;docs[selected].text=$('#source-edit').value.trim();rescan()});
 $('#cancel-edit').addEventListener('click',()=>{$('#edit-area').hidden=true});
 $('#answer-test').addEventListener('click',()=>{if(pending)return;const result=M.verify(docs,approved),card=$('#after-card');$('#after-answer').textContent=result.answer;$('#after-status').textContent=result.label;$('#after-status').className='answer-result '+(result.ok?'green-text':'warn-text');card.classList.toggle('passed',result.ok);card.classList.toggle('failed',!result.ok);});
 $('#reset').addEventListener('click',()=>{docs=M.fixtures.map(d=>({...d}));approved='10:00 AM';selected=1;baseline=M.verify(docs,approved);rescan()});
 document.querySelectorAll('[data-open-source]').forEach(b=>b.addEventListener('click',()=>{selected=+b.dataset.openSource;$('#edit-area').hidden=true;render();if(window.preflightGoTo)window.preflightGoTo($('#demo'));else $('#demo').scrollIntoView({behavior:'smooth'});}));
 render();invalidate();
})();
