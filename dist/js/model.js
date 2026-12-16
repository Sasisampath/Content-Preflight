/* Small deterministic source-of-truth checking engine for the sample workspace. */
(function(root){
  const fixtures=[
    {name:'Website',location:'Events page · event information',text:'The Partner Summit begins at 10:00 AM on 20 December. Join us for product updates and partner sessions.'},
    {name:'Brochure',location:'Sales brochure · page 4',text:'Join the Partner Summit on 20 December. The opening session starts at 11:00 AM. Registration opens at the venue.'},
    {name:'Partner guide',location:'Partner guide · section 2',text:'Event schedule: Partner Summit starts at 12:00 PM on 20 December. Please check in before the opening session.'}
  ];
  function findTimes(text){return Array.from(text.matchAll(/\b(0?[1-9]|1[0-2]):([0-5]\d)\s*(AM|PM)\b/gi)).map(m=>({raw:m[0],index:m.index,end:m.index+m[0].length,value:String(+m[1]).padStart(2,'0')+':'+m[2]+' '+m[3].toUpperCase()}))}
  function inspect(text,approved){
    const matches=findTimes(text),values=[...new Set(matches.map(m=>m.value))];
    if(values.length!==1)return {status:'unknown',actual:null,matches,values};
    return {status:values[0]===approved?'consistent':'conflict',actual:values[0],matches,values};
  }
  function repair(text,approved){const info=inspect(text,approved);if(info.status!=='conflict')return text;return text.replace(/\b(0?[1-9]|1[0-2]):([0-5]\d)\s*(AM|PM)\b/gi,approved)}
  function verify(sources,approved){
    const all=sources.map(d=>inspect(d.text,approved));
    const values=[...new Set(all.flatMap(a=>a.values))];
    const good=all.every(a=>a.status==='consistent');
    if(good)return {ok:true,answer:'The Partner Summit starts at '+approved+'.',label:'Verified against all '+all.length+' sources'};
    if(all.some(a=>a.status==='unknown'))return {ok:false,answer:'Cannot verify the answer. One or more sources lack an unambiguous event time.',label:'Insufficient evidence'};
    if(values.length>1)return {ok:false,answer:'Sources disagree: '+values.join(', ')+'.',label:'Conflicting evidence'};
    return {ok:false,answer:'Sources report '+values[0]+', but the approved event time is '+approved+'.',label:'Outdated evidence'};
  }
  const model={fixtures,findTimes,inspect,repair,verify};
  if(typeof module!=='undefined'&&module.exports)module.exports=model;else root.PreflightModel=model;
})(typeof globalThis==='undefined'?window:globalThis);
