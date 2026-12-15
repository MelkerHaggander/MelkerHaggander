import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

// Use the same anonymous, public contribution calendar that profile visitors see.
const DAY=86400000;
function parseCalendar(html,now=new Date()){
  const attr=(tag,name)=>tag.match(new RegExp('\\b'+name+'\\s*=\\s*(?:"([^"]*)"|\\x27([^\\x27]*)\\x27)','i'))?.slice(1).find(v=>v!==undefined);
  const tooltips=new Map();
  for(const [,tag,body] of html.matchAll(/<tool-tip\b([^>]*)>([\s\S]*?)<\/tool-tip>/gi)){
    const id=attr(tag,'for'),value=body.replace(/<[^>]*>/g,'').trim();
    const m=value.match(/^(No|[\d,]+)\s+contributions?\b/i);
    if(id&&m)tooltips.set(id,m[1].toLowerCase()==='no'?0:Number(m[1].replace(/,/g,'')));
  }
  const days=[];
  const seen=new Set();
  for(const [tag] of html.matchAll(/<(?:td|rect)\b[^>]*>/gi)){
    const date=attr(tag,'data-date'),level=attr(tag,'data-level'),count=attr(tag,'data-count');
    if(!date||!(/^\d{4}-\d{2}-\d{2}$/).test(date))continue;
    if(level===undefined&&count===undefined)continue;
    const value=count!==undefined?Number(count):tooltips.get(attr(tag,'id'))??(level==='0'?0:undefined);
    if(seen.has(date)||!Number.isSafeInteger(value)||value<0||!Number.isFinite(Date.parse(date)))throw new Error('Invalid or incomplete public contribution calendar');
    seen.add(date);days.push({date,contributionCount:value});
  }
  days.sort((a,b)=>a.date.localeCompare(b.date));
  const today=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate());
  if(days.length<365||days.length>371||Date.parse(days.at(-1).date)<today-DAY||Date.parse(days.at(-1).date)>today||days.some((d,i)=>i&&Date.parse(d.date)-Date.parse(days[i-1].date)!==DAY))throw new Error('Public contribution calendar is incomplete or stale');
  const heading=html.match(/([\d,]+)\s+contributions?\s+in\s+the\s+last\s+year/i);
  const total=days.reduce((a,d)=>a+d.contributionCount,0);
  if(heading&&Number(heading[1].replace(/,/g,''))!==total)throw new Error('Public calendar total does not match GitHub heading');
  const weeks=[];
  for(const d of days){
    if(!weeks.length||new Date(d.date+'T00:00:00Z').getUTCDay()===0)weeks.push({contributionDays:[]});
    weeks.at(-1).contributionDays.push(d);
  }
  return {weeks,totalContributions:total};
}
function summarize(calendar,repos,languageMaps,asOf){
  const days=calendar.weeks.flatMap(w=>w.contributionDays).sort((a,b)=>a.date.localeCompare(b.date));
  if(!days.length || days.some(d=>!Number.isSafeInteger(d.contributionCount)||d.contributionCount<0)) throw new Error('Invalid calendar');
  let longest=0,streak=0,previous=null;
  for(const d of days){
    const contiguous=previous===null||Date.parse(d.date)-Date.parse(previous)===DAY;
    streak=d.contributionCount>0?(contiguous?streak+1:1):0;
    longest=Math.max(longest,streak);previous=d.date;
  }
  const total=days.reduce((a,d)=>a+d.contributionCount,0);
  if(calendar.totalContributions!==undefined&&calendar.totalContributions!==total)throw new Error('Inconsistent contribution total');
  const languages=new Map();
  for(const map of languageMaps)for(const [name,bytes] of Object.entries(map)){
    if(!Number.isSafeInteger(bytes)||bytes<0)throw new Error('Invalid language byte count');
    if(bytes)languages.set(name,(languages.get(name)||0)+bytes);
  }
  if(repos.some(r=>!Number.isSafeInteger(r.stargazers_count)||r.stargazers_count<0))throw new Error('Invalid star count');
  return {total,active:days.filter(d=>d.contributionCount>0).length,longest,repos:repos.length,stars:repos.reduce((a,r)=>a+r.stargazers_count,0),weeks:calendar.weeks.slice(-12).map(w=>w.contributionDays.reduce((a,d)=>a+d.contributionCount,0)),languages:[...languages].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,5),languageTotal:[...languages.values()].reduce((a,b)=>a+b,0),asOf:asOf??days.at(-1).date};
}
const esc=s=>String(s).replace(/[&<>"']/g,v=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[v]));
const themes={
  light:{"bg":"#ffffff","text":"#171717","muted":"#595959","border":"#d0d7de","panel":"#fafafa","accent":"#262626","track":"#eaeaea"},
  dark:{"bg":"#0d1117","text":"#f0f6fc","muted":"#a0a9b5","border":"#30363d","panel":"#161b22","accent":"#e6edf3","track":"#30363d"},
};
function render(d,theme){
  const c=themes[theme];
  const fmt=n=>n.toLocaleString('en-US');
  const text=(x,y,s,size=13,color=c.muted,weight=400,anchor='start')=>'<text x="'+x+'" y="'+y+'" fill="'+color+'" font-size="'+size+'" font-weight="'+weight+'" text-anchor="'+anchor+'">'+esc(s)+'</text>';
  const rect=(x,y,w,h,fill,rx=4,stroke='none')=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+rx+'" fill="'+fill+'" stroke="'+stroke+'"/>';
  const rule=(x1,y1,x2,y2)=>'<path d="M'+x1+' '+y1+'L'+x2+' '+y2+'" stroke="'+c.border+'" fill="none"/>';
  const stats=[['Contributions',d.total],['Active days',d.active],['Public repos',d.repos],['Stars received',d.stars]];
  const cards=stats.map(([label,value],i)=>{const x=28+i*218;return (i?rule(x-14,70,x-14,131):'')+text(x,86,label,13)+text(x,119,fmt(value),30,c.text,650)}).join('');
  const peak=Math.max(0,...d.weeks),max=Math.max(1,peak);
  const bars=d.weeks.map((n,i)=>{const x=28+i*32.5,h=n?Math.max(3,Math.round(n/max*74)):0;return '<g><title>'+fmt(n)+' contributions</title>'+(n?rect(x,252-h,22,h,c.accent,2):'')+'</g>'}).join('');
  const langs=d.languages.map(([name,bytes],i)=>{const y=192+i*21,share=bytes/Math.max(1,d.languageTotal),w=Math.round(share*164);return '<g><title>'+esc(name)+': '+fmt(bytes)+' bytes</title>'+text(478,y,name.length>17?name.slice(0,16)+'…':name,12,c.text,500)+rect(628,y-9,164,7,c.track,2)+rect(628,y-9,Math.max(1,w),7,c.accent,2)+text(872,y,(share*100).toFixed(1)+'%',12,c.muted,500,'end')+'</g>'}).join('')||text(478,192,'No language data reported.');
  return '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="320" viewBox="0 0 900 320" role="img" aria-labelledby="title desc"><title id="title">GitHub activity dashboard</title><desc id="desc">'+esc(fmt(d.total)+' contributions, '+fmt(d.active)+' active days, '+fmt(d.repos)+' public repositories, '+fmt(d.stars)+' stars. Longest streak '+d.longest+' days.')+'</desc><g font-family="system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif">'+rect(0.5,0.5,899,319,c.bg,8,c.border)+text(28,31,'Activity overview',18,c.text,650)+text(28,50,'Past year · Public GitHub profile',12)+text(872,31,'Updated '+d.asOf,12,c.muted,500,'end')+rule(28,60,872,60)+cards+rule(28,142,872,142)+rule(450,154,450,281)+text(28,165,'Contributions · Last 12 weeks',13,c.text,600)+text(422,165,'Peak '+fmt(peak),11,c.muted,500,'end')+rule(28,253,422,253)+bars+text(28,276,'Longest streak: '+fmt(d.longest)+' days',12)+text(478,165,'Languages · Share of public source code',13,c.text,600)+langs+rule(28,290,872,290)+text(28,308,'Public owned repos (incl. forks) · language bytes from non-forks only',11)+text(872,308,'Refreshed daily',11,c.muted,500,'end')+'</g></svg>\n';
}
async function fetchGitHub(url,accept){
  // Never send a credential when fetching the public profile.
  const response=await fetch(url,{headers:{Accept:accept,'User-Agent':'profile-dashboard'},signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw new Error('GitHub HTTP '+response.status+' for '+new URL(url).pathname);
  return response;
}
async function getData(login){
  const now=new Date();
  const response=await fetchGitHub('https://github.com/users/'+login+'/contributions','text/html');
  const calendar=parseCalendar(await response.text(),now);
  const repos=[],seen=new Set();
  for(let page=1;;page++){
    const response=await fetchGitHub('https://api.github.com/users/'+login+'/repos?type=owner&per_page=100&page='+page,'application/vnd.github+json');
    const data=await response.json();
    if(!Array.isArray(data))throw new Error('Invalid repository response');
    for(const repo of data){
      if(repo.private!==false||repo.owner?.login?.toLowerCase()!==login.toLowerCase()||!Number.isSafeInteger(repo.id)||seen.has(repo.id)||typeof repo.fork!=='boolean'||typeof repo.name!=='string')throw new Error('Unexpected public repository');
      seen.add(repo.id);repos.push(repo);
    }
    if(data.length<100)break;
    if(page>=100)throw new Error('Repository pagination limit exceeded');
  }
  const languageMaps=[];
  const sources=repos.filter(r=>!r.fork);
  // Limit concurrency to avoid unnecessary API load.
  for(let i=0;i<sources.length;i+=5){
    const maps=await Promise.all(sources.slice(i,i+5).map(async r=>{
      const response=await fetchGitHub('https://api.github.com/repos/'+login+'/'+encodeURIComponent(r.name)+'/languages','application/vnd.github+json');
      const map=await response.json();
      if(!map||Array.isArray(map)||typeof map!=='object')throw new Error('Invalid language data');
      return map;
    }));
    languageMaps.push(...maps);
  }
  const result=summarize(calendar,repos,languageMaps,now.toISOString().slice(0,10));
  console.log('Verified public totals: '+result.total+' contributions, '+result.active+' active days, '+result.repos+' repositories, '+result.stars+' stars');
  return result;
}
if(process.argv.includes('--self-test')){
  const fixture={weeks:[{contributionDays:[{date:'2026-01-01',contributionCount:2},{date:'2026-01-02',contributionCount:3},{date:'2026-01-03',contributionCount:0},{date:'2026-01-04',contributionCount:1}]}]};
  const d=summarize(fixture,[{stargazers_count:3,fork:false},{stargazers_count:1,fork:true}],[{'C++ & test':100}]);
  assert.deepEqual([d.total,d.active,d.longest,d.repos,d.stars],[6,3,2,2,4]);
  assert.ok(render(d,'dark').includes('C++ &amp; test'));
  assert.ok(render(d,'light').includes('#ffffff'));
  const luminance=hex=>{
    const rgb=hex.slice(1).match(/.{2}/g).map(s=>parseInt(s,16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);
    return 0.2126*rgb[0]+0.7152*rgb[1]+0.0722*rgb[2];
  };
  const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)};
  for(const [theme,c] of Object.entries(themes)){
    for(const fg of [c.text,c.muted,c.accent])for(const bg of [c.bg,c.panel])assert.ok(contrast(fg,bg)>=4.5,theme+' text contrast');
    assert.ok(contrast(c.accent,c.track)>=3,theme+' chart contrast');
    const svg=render(d,theme);
    assert.ok(svg.includes(c.accent)&&svg.includes('Peak 6')&&svg.includes('Longest streak: 2 days'));
    assert.ok(svg.includes('C++ &amp; test: 100 bytes')&&svg.includes('100.0%'));
  }
  const empty=summarize({weeks:[{contributionDays:[{date:'2026-01-01',contributionCount:0}]}]},[],[]);
  assert.equal(empty.total,0);assert.ok(render(empty,'dark').includes('No language data reported'));
  assert.throws(()=>summarize({weeks:[]},[],[]));
  const testNow=new Date('2026-12-15T12:00:00Z');
  const cells=Array.from({length:365},(_,i)=>{
    const date=new Date(Date.UTC(2026,11,15)-(364-i)*DAY).toISOString().slice(0,10);
    return '<td data-date="'+date+'" data-level="'+(i===364?'1':'0')+'" id="day-'+i+'"></td>';
  }).join('');
  const sample='1 contribution in the last year'+cells+'<tool-tip for="day-364">1 contribution on December 15th.</tool-tip>';
  const parsed=parseCalendar(sample,testNow);
  assert.equal(parsed.totalContributions,1);
  assert.equal(summarize(parsed,[],[]).active,1);
  assert.throws(()=>parseCalendar(sample.replace('1 contribution in the last year','2 contributions in the last year'),testNow));
  assert.throws(()=>parseCalendar(sample.replace(/<tool-tip[\s\S]*<\/tool-tip>/,''),testNow));
  assert.throws(()=>parseCalendar('<html>Unrecognized calendar</html>',testNow));
  const mixture=summarize(fixture,[{stargazers_count:2,fork:false},{stargazers_count:3,fork:true}],[{Python:300,HTML:100},{Python:100,JavaScript:100}]);
  assert.deepEqual(mixture.languages,[['Python',400],['HTML',100],['JavaScript',100]]);
  assert.equal(mixture.languageTotal,600);
  assert.equal(mixture.repos,2);assert.equal(mixture.stars,5);
  assert.ok(render(mixture,'dark').includes('66.7%'));
  console.log('Dashboard self-tests passed');
}else{
  const login=process.argv[2];if(!login||!/^[a-zA-Z0-9-]+$/.test(login))throw new Error('Usage: node scripts/profile-dashboard.mjs <github-login>');
  const data=await getData(login);await mkdir('dist/dashboard',{recursive:true});
  for(const theme of ['light','dark'])await writeFile('dist/dashboard/dashboard-v3-'+theme+'.svg',render(data,theme));
  console.log('Generated dashboard SVGs');
}
