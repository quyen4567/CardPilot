import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const script=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8').split('<script>')[1].split('</script>')[0].replace(/bootstrap\(\);\s*$/,'');
const el={classList:{add(){},remove(){},toggle(){}},addEventListener(){},style:{}};
const c=vm.createContext({console,Date,Intl,URL,Set,Map,JSON,Math,Number,String,Array,Object,
 document:{documentElement:el,querySelector:()=>el,querySelectorAll:()=>[],getElementById:()=>el},
 localStorage:{getItem:()=>null,setItem(){}},window:{},navigator:{},alert(){},setTimeout,clearTimeout});
vm.runInContext(script,c);const run=s=>vm.runInContext(s,c);
c.catalog=JSON.parse(fs.readFileSync(new URL('../cards.json',import.meta.url),'utf8')).cards;
run(`data.offers=catalog;data.profile={cardPath:'either',marketPath:'either'};data.savedCardIds=['8807'];
data.cards=[{id:1,name:'Amazing Business',type:'Business',opened:'2026-01-02',af:0,holdingStatus:'previous'}];`);
assert.equal(run("isLocalIssuerOffer(data.offers.find(o=>o.id===8807))"),true);
assert.equal(run('pathwayOffers().some(o=>o.id===8807)'),false);
assert.equal(run('marketOffers().some(o=>o.id===8807)'),false);
assert.equal(run('catalogCardsForAdd().some(o=>o.id===8807)'),true,'Keep existing-card lookup');
assert.equal(run('issuerLinkHTML(data.offers.find(o=>o.id===8807))'),'');
assert.doesNotMatch(run('savedCardsPage()'),/PNC Cash Rewards/);
assert.deepEqual(Array.from(run('data.savedCardIds')),['8807'],'Keep saved history');
assert.match(run('cards()'),/Amazing Business/);
assert.equal(run('data.cards[0].opened'),'2026-01-02');
for(const o of [{issuer:'New Local Bank',status:'regional'},{issuer:'New Local Bank',issuerScope:'local'},
 {issuer:'Chase',distributionScope:'branch-only'},{issuer:'California Bank & Trust',name:'Amazing Business'},
 {issuer:'Zions Bank'},{issuer:'Skyla Credit Union'}]){
 c.fixture=o;assert.equal(run('isLocalIssuerOffer(fixture)'),true);
 run('data.offers=[...catalog,{id:99999,...fixture}]');
 for(const p of ['personal','business','either']){
  run(`data.profile.cardPath='${p}';data.profile.marketPath='${p}'`);
  assert.equal(run('pathwayOffers().some(o=>o.id===99999)'),false);
  assert.equal(run('marketOffers().some(o=>o.id===99999)'),false);
 }
}
run("data.offers=catalog;data.profile.cardPath='either';data.profile.marketPath='either'");
assert.equal(run("marketOffers().some(o=>o.issuer==='Chase')"),true);
assert.equal(run("marketOffers().some(o=>o.issuer==='Navy Federal')"),true,'National membership cards retain separate eligibility checks');
assert.equal(run('offers().includes(`<b>${discoveryOffers().length}</b> total cards`)'),true,'Browse counts exclude hidden cards');
console.log('Issuer scope: local/regional discovery and application exclusions, wallet and saved history preservation passed.');
