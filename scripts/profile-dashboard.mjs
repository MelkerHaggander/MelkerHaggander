import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

function summarize(calendar,repos){
  const days=calendar.weeks.flatMap(w=>w.contributionDays).sort((a,b)=>a.date.localeCompare(b.date));
  if(!days.length || days.some(d=>!Number.isInteger(d.contributionCount)||d.contributionCount<0)) throw new Error('Invalid calendar');
  let longest=0,streak=0,previous=null;
  for(const d of days){
    const contiguous=previous===null||Date.parse(d.date)-Date.parse(previous)===86400000;
    streak=d.contributionCount>0?(contiguous?streak+1:1):0;
    longest=Math.max(longest,streak);previous=d.date;
  }
  const languages=new Map();
  for(const r of repos)if(r.primaryLanguage?.name)languages.set(r.primaryLanguage.name,(languages.get(r.primaryLanguage.name)||0)+1);
  return {total:days.reduce((a,d)=>a+d.contributionCount,0),active:days.filter(d=>d.contributionCount>0).length,longest,repos:repos.length,stars:repos.reduce((a,r)=>a+r.stargazerCount,0),weeks:calendar.weeks.slice(-12).map(w=>w.contributionDays.reduce((a,d)=>a+d.contributionCount,0)),languages:[...languages].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,5),languageTotal:[...languages.values()].reduce((a,b)=>a+b,0),asOf:days.at(-1).date};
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
  const stats=[['Contributions',d.total],['Active days',d.active],['Public source repos',d.repos],['Stars on those repos',d.stars]];
  const cards=stats.map(([label,value],i)=>{const x=28+i*218;return (i?rule(x-14,70,x-14,131):'')+text(x,86,label,13)+text(x,119,fmt(value),30,c.text,650)}).join('');
  const peak=Math.max(0,...d.weeks),max=Math.max(1,peak);
  const bars=d.weeks.map((n,i)=>{const x=28+i*32.5,h=n?Math.max(3,Math.round(n/max*74)):0;return '<g><title>'+fmt(n)+' contributions</title>'+(n?rect(x,252-h,22,h,c.accent,2):'')+'</g>'}).join('');
  const langs=d.languages.map(([name,count],i)=>{const y=192+i*21,w=Math.round(count/Math.max(1,d.languageTotal)*164);return '<g><title>'+esc(name)+': '+fmt(count)+' repositories</title>'+text(478,y,name.length>17?name.slice(0,16)+'…':name,12,c.text,500)+rect(628,y-9,164,7,c.track,2)+rect(628,y-9,Math.max(1,w),7,c.accent,2)+text(872,y,fmt(count),12,c.muted,500,'end')+'</g>'}).join('')||text(478,192,'No primary languages reported.');
  return '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="320" viewBox="0 0 900 320" role="img" aria-labelledby="title desc"><title id="title">GitHub activity dashboard</title><desc id="desc">'+esc(fmt(d.total)+' contributions, '+fmt(d.active)+' active days, '+fmt(d.repos)+' public non-fork repositories, '+fmt(d.stars)+' stars. Longest streak '+d.longest+' days.')+'</desc><g font-family="system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif">'+rect(0.5,0.5,899,319,c.bg,8,c.border)+text(28,31,'Activity overview',18,c.text,650)+text(28,50,'Last 365 days · GitHub API',12)+text(872,31,'Updated '+d.asOf,12,c.muted,500,'end')+rule(28,60,872,60)+cards+rule(28,142,872,142)+rule(450,154,450,281)+text(28,165,'Contributions · Last 12 weeks',13,c.text,600)+text(422,165,'Peak '+fmt(peak),11,c.muted,500,'end')+rule(28,253,422,253)+bars+text(28,276,'Longest streak: '+fmt(d.longest)+' days',12)+text(478,165,'Primary languages · Public repos',13,c.text,600)+langs+rule(28,290,872,290)+text(28,308,'Public, owned, non-fork repositories · languages counted by repository, not lines of code',11)+text(872,308,'Refreshed daily',11,c.muted,500,'end')+'</g></svg>\n';
}
async function graphql(query,variables){
  if(!process.env.GITHUB_TOKEN)throw new Error('GITHUB_TOKEN is required');
  const response=await fetch('https://api.github.com/graphql',{method:'POST',headers:{Authorization:'Bearer '+process.env.GITHUB_TOKEN,'Content-Type':'application/json','User-Agent':'profile-dashboard'},body:JSON.stringify({query,variables}),signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw new Error('GitHub API HTTP '+response.status);
  const result=await response.json();
  if(result.errors?.length)throw new Error(result.errors.map(e=>e.message).join('; '));
  if(!result.data)throw new Error('No GitHub data');
  return result.data;
}
async function getData(login){
  const now=new Date(),from=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()-364));
  const activity=await graphql('query($login:String!, $from:DateTime!, $to:DateTime!) { user(login:$login) { contributionsCollection(from:$from,to:$to) { contributionCalendar { weeks { contributionDays { date contributionCount } } } } } }',{login,from:from.toISOString(),to:now.toISOString()});
  if(!activity.user)throw new Error('User not found');
  const calendar=activity.user.contributionsCollection.contributionCalendar;
  const start=from.toISOString().slice(0,10),end=now.toISOString().slice(0,10);
  calendar.weeks=calendar.weeks.map(w=>({contributionDays:w.contributionDays.filter(d=>d.date>=start&&d.date<=end)})).filter(w=>w.contributionDays.length);
  const repos=[];let cursor=null;
  do{
    const data=await graphql('query($login:String!, $cursor:String) { user(login:$login) { repositories(first:100,after:$cursor,privacy:PUBLIC,isFork:false,ownerAffiliations:[OWNER]) { nodes { stargazerCount primaryLanguage { name } } pageInfo { hasNextPage endCursor } } } }',{login,cursor});
    if(!data.user)throw new Error('User not found');
    const page=data.user.repositories;repos.push(...page.nodes);
    if(page.pageInfo.hasNextPage&&(!page.pageInfo.endCursor||cursor===page.pageInfo.endCursor))throw new Error('Invalid pagination');
    cursor=page.pageInfo.hasNextPage?page.pageInfo.endCursor:null;
  }while(cursor);
  return summarize(calendar,repos);
}
if(process.argv.includes('--self-test')){
  const fixture={weeks:[{contributionDays:[{date:'2026-01-01',contributionCount:2},{date:'2026-01-02',contributionCount:3},{date:'2026-01-03',contributionCount:0},{date:'2026-01-04',contributionCount:1}]}]};
  const d=summarize(fixture,[{stargazerCount:3,primaryLanguage:{name:'C++ & test'}},{stargazerCount:1,primaryLanguage:null}]);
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
    assert.ok(svg.includes('C++ &amp; test: 1 repositories'));
  }
  const empty=summarize({weeks:[{contributionDays:[{date:'2026-01-01',contributionCount:0}]}]},[]);
  assert.equal(empty.total,0);assert.ok(render(empty,'dark').includes('No primary languages reported'));
  assert.throws(()=>summarize({weeks:[]},[]));
  console.log('Dashboard self-tests passed');
}else{
  const login=process.argv[2];if(!login||!/^[a-zA-Z0-9-]+$/.test(login))throw new Error('Usage: node scripts/profile-dashboard.mjs <github-login>');
  const data=await getData(login);await mkdir('dist/dashboard',{recursive:true});
  for(const theme of ['light','dark'])await writeFile('dist/dashboard/dashboard-v2-'+theme+'.svg',render(data,theme));
  console.log('Generated dashboard SVGs');
}
