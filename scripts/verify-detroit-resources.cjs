const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {spawn,execFileSync}=require('node:child_process');
const {createRequire}=require('node:module');
const {chromium}=createRequire(path.join(process.env.BROWSER_PATH,'package.json'))('playwright');
const read=p=>fs.readFileSync(p,'utf8');
const guide=read('detroit-resources.html');
const legacy=['index-redesign.html','dashboard.html','merchants.html','referrals.html','checkout.html','earn.html'];
const allowed=new Set([...legacy,'academy/index.html','index.html','handbook.html','js/unified-menu.js','sitemap.xml','detroit-resources.html','docs/ADSENSE_CONTENT_QUALITY_20261206.md','.github/workflows/detroit-resource-verify.yml','scripts/verify-detroit-resources.cjs']);
const diff=execFileSync('git',['diff','--name-only',process.env.BASE_SHA,'HEAD'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
for(const file of diff) assert.ok(allowed.has(file),'Unexpected change: '+file);
for(const file of legacy) assert.match(read(file),/<meta name="robots" content="noindex,follow">/);
for(const file of legacy.filter(p=>p!=='earn.html')){
  const old=execFileSync('git',['show',process.env.BASE_SHA+':'+file],{encoding:'utf8'});
  assert.equal(read(file).replace('\n  <meta name="robots" content="noindex,follow">',''),old,file+' differs beyond metadata');
}
assert.equal(read('ads.txt'),execFileSync('git',['show',process.env.BASE_SHA+':ads.txt'],{encoding:'utf8'}));
const sitemap=read('sitemap.xml');
const locs=[...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);
assert.equal(locs.length,16);
assert.equal(new Set(locs).size,16);
assert.ok(locs.includes('https://7trb.com/detroit-resources.html'));
for(const url of locs){const p=new URL(url).pathname.slice(1);assert.ok(fs.existsSync(p.endsWith('/')||!p?p+'index.html':p),url);}
assert.match(guide,/<link rel="canonical" href="https:\/\/7trb\.com\/detroit-resources\.html">/);
assert.doesNotMatch(guide,/adsbygoogle|googlesyndication|googletagmanager|<form\b|<script\b/i);
assert.doesNotMatch(read('earn.html'),/The value of 7TRB grows when it moves|Purchase directly through the ecosystem/);
assert.doesNotMatch(read('handbook.html'),/href="index.html#transparency"/);
for(const file of ['index.html','academy/index.html','handbook.html','js/unified-menu.js'])assert.ok(read(file).includes('/detroit-resources.html'),file);
const base='http://127.0.0.1:8765';
const server=spawn('python3',['-m','http.server','8765','--bind','127.0.0.1'],{stdio:'ignore'});
(async()=>{
let browser;
try{
  let ready=false;
  for(let i=0;i<40;i++){try{if((await fetch(base+'/detroit-resources.html')).ok){ready=true;break}}catch{};await new Promise(r=>setTimeout(r,250));}
  assert.ok(ready,'local server unavailable');
  for(const m of guide.matchAll(/href="(\/[^"]*)"/g)){const r=await fetch(base+m[1]);assert.ok(r.ok,'broken local link '+m[1]);}
  browser=await chromium.launch({headless:true});
  for(const width of [320,390,1440]){
    const ctx=await browser.newContext({viewport:{width,height:900}});
    await ctx.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
    const page=await ctx.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+'/detroit-resources.html');
    await page.getByRole('heading',{level:1,name:'Detroit community resources and action planner'}).waitFor();
    assert.equal(await page.locator('main article').count(),4);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1),false,'overflow at '+width);
    await page.evaluate(()=>{window.__printed=false;window.print=()=>{window.__printed=true}});
    await page.getByRole('button',{name:'Print action worksheet'}).click();
    assert.equal(await page.evaluate(()=>window.__printed),true);
    await page.emulateMedia({media:'print'});
    assert.equal(await page.locator('header').isVisible(),false);
    assert.equal(await page.getByRole('heading',{name:'A practical neighborhood action worksheet'}).isVisible(),true);
    await page.emulateMedia({media:'screen'});
    assert.deepEqual(errors,[],'standalone guide runtime errors');
    await page.getByRole('link',{name:'Life Academy',exact:true}).click();
    await page.waitForURL('**/academy/');
    await page.getByRole('link',{name:'Detroit community resources and action worksheet',exact:true}).click();
    await page.waitForURL('**/detroit-resources.html');
    // Existing Academy may depend on blocked third-party services; runtime gate applies only to the standalone guide.
    console.log('PASS resource layout, print control and Academy navigation at '+width+'px');
    await ctx.close();
  }
  const ctx=await browser.newContext({javaScriptEnabled:false});
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
  const page=await ctx.newPage();await page.goto(base+'/detroit-resources.html');
  assert.equal(await page.getByRole('heading',{level:1}).count(),1);
  assert.equal(await page.getByRole('heading',{name:'A practical neighborhood action worksheet'}).isVisible(),true);
  await ctx.close();
  console.log('PASS source scope, six noindex directives, unchanged ads.txt, 16 sitemap URLs, all guide internal links and readable no-JS content');
}finally{if(browser)await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exitCode=1;});
