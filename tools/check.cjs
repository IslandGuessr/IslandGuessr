'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const E=require('../engine.js'),root=path.join(__dirname,'..'),context={window:{}};
vm.runInNewContext(fs.readFileSync(path.join(root,'data/islands.js'),'utf8'),context);
const islands=Array.from(context.window.ISLANDS);
assert.equal(islands.length,1560);assert.equal(new Set(islands.map(i=>i.id)).size,islands.length);
assert.equal(new Set(islands.map(i=>i.path)).size,islands.length);
for(const i of islands){assert.ok(i.id&&i.atoll&&i.fact&&i.source.startsWith('https://'));assert.ok(i.lat>-.8&&i.lat<8&&i.lon>72&&i.lon<74);assert.ok(i.span>0&&i.span<15);assert.match(i.path,/^(M[\d.,L-]+Z)+$/);const nums=i.path.match(/-?\d+(?:\.\d+)?/g).map(Number);assert.ok(nums.every(n=>n>=0&&n<=600));}
assert.equal(islands.filter(i=>i.name).length,1131);
assert.equal(islands.filter(i=>i.category==='Uninhabited Island').length,963);
assert.ok(islands.some(i=>i.name==='Fuvahmulah'));
for(const i of islands){
  assert.ok(i.area>0 && i.size && i.rank>=1 && i.rank<=i.total);
  assert.doesNotMatch(i.fact,/LD\d+/);
}
const midnight=Date.parse('2026-12-24T19:00:00Z');
assert.equal(E.dateKey(E.dayNumber(midnight-1)),'2026-12-24');assert.equal(E.dateKey(E.dayNumber(midnight)),'2026-12-25');
const cycle=Array.from({length:1131},(_,i)=>E.dailyIndex(21000+i,1131));assert.equal(new Set(cycle).size,1131);
assert.equal(E.dailyIndex(21000,1131),E.dailyIndex(22131,1131));
assert.equal(E.dailyIndex(21000,0),-1);
assert.equal(E.EPOCH_DAY,20811);
assert.equal(E.MAX_GUESSES,6);
assert.equal(E.normalize("Malé'"),'male');
assert.equal(E.normalize(null),'');
assert.equal(E.navigation({lat:0,lon:0},{lat:1,lon:0}).direction,'N');
assert.equal(E.navigation({lat:0,lon:0},{lat:0,lon:1}).direction,'E');
assert.equal(E.navigation({lat:0,lon:0},{lat:0,lon:0}).km,0);
assert.ok(Math.abs(E.navigation({lat:0,lon:0},{lat:1,lon:0}).km-111.195)<.01);
const win={finished:true,won:true,guesses:['a','b']},loss={finished:true,won:false,guesses:['a','b','c','d','e','f']};
assert.deepEqual(E.summarize({100:win,101:win,102:loss,103:win},103),{played:4,wins:3,rate:75,current:1,best:2,distribution:[0,3,0,0,0,0]});
assert.equal(E.summarize({100:win,101:win},102).current,2);assert.equal(E.summarize({100:win},102).current,0);
assert.equal(E.summarize({100:win,101:{finished:false,won:false,guesses:[]}},101).played,1);
assert.equal(E.summarize(null,101).played,0);
for(const file of ['index.html','styles.css','app.js','engine.js','sw.js','icon.svg','manifest.webmanifest'])assert.ok(fs.existsSync(path.join(root,file)));
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');assert.ok(!/<(?:script|link)[^>]+(?:src|href)="https?:/i.test(html),'No remote runtime assets');
console.log(`PASS: ${islands.length} valid island records; daily boundary, full cycle, navigation, normalization, streaks and static assets.`);

vm.runInNewContext(fs.readFileSync(path.join(root,'data/coasts.js'),'utf8'),context);
const outlines=context.window.COASTS;
assert.equal(Object.keys(outlines).length,islands.length);
let vertices=0;
for(const island of islands){
  let left=180,right=-180,top=-90,bottom=90;
  for(const ring of outlines[island.id]){
    assert.ok(ring.length>=6 && ring.length%2===0);
    let x=0,y=0;
    for(let i=0;i<ring.length;i+=2){
      x+=ring[i];y+=ring[i+1];vertices++;
      left=Math.min(left,x/1e6);right=Math.max(right,x/1e6);
      top=Math.max(top,y/1e6);bottom=Math.min(bottom,y/1e6);
    }
  }
  assert.ok(Math.abs((left+right)/2-island.lon)<.000002);
  assert.ok(Math.abs((top+bottom)/2-island.lat)<.000002);
}
assert.equal(vertices,382562);
console.log('PASS: All shoreline bounds match island coordinates, '+vertices+' vertices.');
