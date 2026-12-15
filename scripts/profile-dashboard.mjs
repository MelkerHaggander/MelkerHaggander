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
function render(d,theme){
  const dark=theme==='dark';
  const c=dark?{bg:'#0d1117',panel:'#161b22',border:'#30363d',text:'#e6edf3',muted:'#9ba7b6',accent:'#56d4dd',track:'#21262d'}:{bg:'#ffffff',panel:'#f6f8fa',border:'#d0d7de',text:'#172033',muted:'#57606a',accent:'#087e8b',track:'#e5e9ef'};
  const fmt=n=>n.toLocaleString('en-US');
  const text=(x,y,s,size=13,color=c.muted,weight=400,anchor='start')=>'<text x="'+x+'" y="'+y+'" fill="'+color+'" font-size="'+size+'" font-weight="'+weight+'" text-anchor="'+anchor+'">'+esc(s)+'</text>';
  const rect=(x,y,w,h,fill,rx=8,stroke='none')=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+rx+'" fill="'+fill+'" stroke="'+stroke+'"/>';
  const stats=[['Contributions',d.total],['Active days',d.active],['Public source repos',d.repos],['Stars on those repos',d.stars]];
  const cards=stats.map(([label,value],i)=>{const x=28+i*216;return rect(x,69,196,76,c.panel,10,c.border)+text(x+14,92,label,12)+text(x+14,128,fmt(value),27,c.text,700)}).join('');
  const max=Math.max(1,...d.weeks);
  const bars=d.weeks.map((n,i)=>{const x=45+i*29,h=n?Math.max(3,Math.round(n/max*74)):3;return '<g><title>'+fmt(n)+' contributions</title>'+rect(x,200,19,74,c.track,4)+rect(x,274-h,19,h,n?c.accent:c.track,4)+'</g>'}).join('');
  const langs=d.languages.map(([name,count],i)=>{const y=205+i*20,w=Math.round(count/Math.max(1,d.languageTotal)*154);return text(480,y,name.length>17?name.slice(0,16)+'…':name,11,c.text,500)+rect(628,y-9,154,7,c.track,3)+rect(628,y-9,Math.max(1,w),7,c.accent,3)+text(851,y,fmt(count),11,c.muted,500,'end')}).join('')||text(480,212,'No primary languages reported.');
  return '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="340" viewBox="0 0 900 340" role="img" aria-labelledby="title desc"><title id="title">GitHub activity dashboard</title><desc id="desc">'+esc(fmt(d.total)+' contributions, '+fmt(d.active)+' active days, '+fmt(d.repos)+' public non-fork repositories, '+fmt(d.stars)+' stars. Longest streak '+d.longest+' days.')+'</desc><g font-family="system-ui, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif">'+rect(1,1,898,338,c.bg,15,c.border)+text(28,33,'DEVELOPER TELEMETRY',17,c.text,700)+text(28,53,'365-day activity · GitHub API',12)+text(872,33,'UPDATED '+d.asOf,11,c.accent,600,'end')+cards+rect(28,158,412,147,c.panel,10,c.border)+text(44,179,'CONTRIBUTIONS / LAST 12 WEEKS',12,c.text,700)+bars+text(44,292,'Longest streak: '+fmt(d.longest)+' days',11)+rect(464,158,408,147,c.panel,10,c.border)+text(480,179,'PRIMARY LANGUAGES / PUBLIC REPOS',12,c.text,700)+langs+text(28,325,'Public, owned, non-fork repositories · languages counted by repository, not lines of code',10)+text(872,325,'AUTO-REFRESH / DAILY',10,c.accent,600,'end')+'</g></svg>\n';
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
  const empty=summarize({weeks:[{contributionDays:[{date:'2026-01-01',contributionCount:0}]}]},[]);
  assert.equal(empty.total,0);assert.ok(render(empty,'dark').includes('No primary languages reported'));
  assert.throws(()=>summarize({weeks:[]},[]));
  console.log('Dashboard self-tests passed');
}else{
  const login=process.argv[2];if(!login||!/^[a-zA-Z0-9-]+$/.test(login))throw new Error('Usage: node scripts/profile-dashboard.mjs <github-login>');
  const data=await getData(login);await mkdir('dist/dashboard',{recursive:true});
  for(const theme of ['light','dark'])await writeFile('dist/dashboard/dashboard-'+theme+'.svg',render(data,theme));
  console.log('Generated dashboard SVGs');
}
