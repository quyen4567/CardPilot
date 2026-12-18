import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const script=html.split('<script>')[1].split('</script>')[0].replace(/bootstrap\(\);\s*$/,'');
const storage=new Map();
const element={classList:{add(){},remove(){},toggle(){}},addEventListener(){},scrollIntoView(){},style:{}};
const context=vm.createContext({console,Date,Intl,URL,Set,Map,JSON,Math,Number,String,Array,Object,
  document:{documentElement:element,querySelector:()=>element,querySelectorAll:()=>[],getElementById:()=>element},
  localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},
  window:{scrollTo(){}},navigator:{},alert(){},setTimeout,clearTimeout});
vm.runInContext(script,context);
const base={issuer:'Fixture',type:'Business',bonus:200,unit:'cash',af:0,verified:true,
  verifiedDate:new Date().toISOString().slice(0,10),tags:['cash'],issuerUrl:'https://issuer.example/card',
  issuerUrlVerified:true,spendPeriod:'3 months',offerState:'verified-current'};
const run=code=>vm.runInContext(code,context);
const catalog=JSON.parse(fs.readFileSync(new URL('../cards.json',import.meta.url),'utf8'));
const reviewedAt=Date.parse(catalog.generatedAt);
context.reviewedCatalog=catalog.cards;
context.Date=class extends Date {
  constructor(...args){super(...(args.length?args:[reviewedAt]));}
  static now(){return reviewedAt;}
};
const fields={simpleSpend:{value:''},simpleFee:{value:''},simpleBonusRank:{value:''}};
context.document.getElementById=id=>fields[id]||element;
const getCandidateIds=()=>Array.from(run('refinementCandidates()'),({offer})=>offer.id);

// Exercise the net option through the same wizard and results flow as the existing modes.
context.unitedPersonal=context.reviewedCatalog.filter(c=>[8008,8010].includes(c.id));
run(`data.offers=unitedPersonal;data.cards=[];data.profile={};
  chooseSimpleGoal('bonus');chooseSimplePath('personal');data.profile.reduceMotion=true`);
assert.match(run('simpleWizard()'),/value="netBonus">Highest net first-year welcome bonus value/);
fields.simpleSpend.value='5000';
fields.simpleFee.value='any';
fields.simpleBonusRank.value='estimatedBonus';
run('finishSimpleSearch()');
for(const basis of ['low','high']){
  run(`data.profile.bonusEstimateBasis='${basis}'`);
  assert.deepEqual(getCandidateIds(),[8010,8008]);
}
fields.simpleBonusRank.value='netBonus';
run('finishSimpleSearch()');
assert.equal(run('primaryBonusRank()'),'netBonus');
assert.equal(run("JSON.parse(localStorage.getItem('cardpilotData')).profile.simpleBonusRank"),'netBonus');
assert.match(run('simpleBonusRankHTML()'),/value="netBonus" selected/);
for(const basis of ['low','high']){
  run(`data.profile.bonusEstimateBasis='${basis}'`);
  assert.deepEqual(getCandidateIds(),[8008,8010]);
}
const netResults=run('apply()');
assert.match(netResults,/after the first-year annual fee\. Excludes purchase rewards and ongoing benefits/);
assert.match(netResults,/id="bonusEstimateBasis"/);
assert.match(netResults,/After first-year annual fee:<\/b> \$840–\$1,015/);
assert.match(netResults,/After first-year annual fee:<\/b> \$385–\$610/);
assert.match(netResults,/\$0 first year, then \$150/);
run("data.profile.feePref='250'");
assert.deepEqual(getCandidateIds(),[8008],'The existing annual fee filter still applies');
run("data.profile.subSpendPref='1000'");
assert.deepEqual(getCandidateIds(),[],'The existing spend filter still applies');
run("data.profile.feePref='any';data.profile.subSpendPref='5000';data.offers=unitedPersonal.map(o=>({...o,verifiedDate:'2026-10-01'}))");
assert.deepEqual(getCandidateIds(),[],'Stale offers stay outside the ranked results');

const cashFixture={...base,id:9910,name:'Fixed cash',type:'Personal',bonus:100,af:200,spend:500,
  verifiedDate:new Date(reviewedAt).toISOString().slice(0,10)};
context.netFixtures=[
  cashFixture,
  {...cashFixture,id:9911,name:'Unknown currency',unit:'Unmapped points',bonus:10000,bonusCashExtra:50,tags:['points']},
  {...cashFixture,id:9912,name:'Restricted award',unit:'Test travel credits',bonusRestricted:true,bonusCashExtra:50},
  {...cashFixture,id:9913,name:'Missing fee',af:null},
  {...cashFixture,id:9914,name:'Variable amount',bonusIsUpTo:true},
  {...cashFixture,id:9915,name:'No standard bonus',bonus:0,offerState:'no-standard-public-sub'}
];
run('data.offers=netFixtures');
assert.deepEqual(getCandidateIds(),[9910],'A known negative net offer must rank ahead of unknowns');
assert.match(run('apply()'),/After first-year annual fee:<\/b> -\$100/);
assert.match(run('apply()'),/Net bonus estimates unavailable \(3\)/);
assert.doesNotMatch(run('apply()'),/Net bonus estimates unavailable \(4\)/);
run("data.profile.refineRank='efficiency'");
assert(getCandidateIds().includes(9911),'A missing net valuation must not remove confirmed offers from an independent refinement');

const netRange=code=>run(`JSON.stringify(netWelcomeBonusRange(${code}))`);
assert.equal(netRange('netFixtures[0]'),'{"low":-100,"high":-100}');
assert.equal(netRange('{...netFixtures[0],firstYearAnnualFee:30}'),'{"low":70,"high":70}');
assert.equal(netRange('{...netFixtures[0],af:100}'),'{"low":0,"high":0}');
assert.equal(netRange('{...netFixtures[0],firstYearAnnualFee:-1}'),'null');
assert.equal(netRange('{...netFixtures[0],firstYearAnnualFee:"0"}'),'null');
for(let i=1;i<6;i++)assert.equal(netRange(`netFixtures[${i}]`),'null');

// Keep certificate valuation coverage independent of the rotating public Hyatt offer.
context.netHyatt={...cashFixture,id:8012,name:'Hyatt certificate fixture',issuer:'Chase',af:95,
  bonus:4,unit:'Category 1–4 Hyatt Free Night Awards',bonusIsCertificate:true,
  welcomeFreeNights:{type:'hyattCat1to4',count:4,checkedDate:cashFixture.verifiedDate}};
context.netHilton=context.reviewedCatalog.find(c=>c.id===8110);
assert.equal(netRange('netHyatt'),'{"low":265,"high":865}');
assert.equal(netRange('netHilton'),'{"low":425,"high":720}');
assert.equal(netRange('{...netHyatt,welcomeFreeNights:undefined}'),'null');
assert.equal(netRange('{...netHilton,welcomeFreeNights:{...netHilton.welcomeFreeNights,checkedDate:"2026-10-01"}}'),'null');
assert.equal(netRange('{...netHyatt,perks:[{value:9999}],annualCredits:9999}'),netRange('netHyatt'));

context.netPair=[context.netHilton,context.netHyatt];
const firstNetPairId=()=>run("primaryBonusCandidates(netPair.map(offer=>({offer,fit:{score:0}})),'netBonus')[0].offer.id");
run("data.profile.bonusEstimateBasis='low'");
assert.equal(firstNetPairId(),8110);
run("data.profile.bonusEstimateBasis='high'");
assert.equal(firstNetPairId(),8012);

run("data.offers=[...unitedPersonal,netFixtures[0]];data.profile.refineRank='overall'");
const establishedModes=[
  ['estimatedBonus',[8010,8008,9910]],
  ['pointsBonus',[8010,8008]],
  ['cashBonus',[9910]]
];
for(const [mode,expected] of establishedModes){
  run(`data.profile.simpleBonusRank='${mode}'`);
  assert.deepEqual(getCandidateIds(),expected);
  assert.equal(run('showsNetBonusEstimates()'),false);
}
console.log('Net first-year welcome-bonus ranking and results checks passed.');

const eliteId=8202;
context.elite=context.reviewedCatalog.find(card=>card.id===eliteId);
context.peer={...cashFixture,id:9916,name:'Comparable cash offer',bonus:1000,af:0};
const rankPair=()=>Array.from(run("primaryBonusCandidates([elite,peer].map(offer=>({offer,fit:{score:0}})),'netBonus')"),({offer})=>offer.id);
const rankedElite=()=>JSON.parse(run('JSON.stringify(bonusNetForRanking(elite))'));
const eliteNetText=()=>run('netWelcomeBonusText(elite,welcomeBonusValues(elite))');
run("data.profile.applyRelationships=true;data.offers=[elite,peer];data.catalogLoadStatus='live'");
for(const basis of ['low','high']){
  run(`data.profile.bonusEstimateBasis='${basis}'`);
  for(const [tier,expected,order] of [
    ['none',{low:605,high:830},[9916,eliteId]],
    ['citigold',{low:750,high:975},[9916,eliteId]],
    ['private',{low:1200,high:1425},[eliteId,9916]]
  ]){
    run(`data.profile.relationships={citi:'${tier}'}`);
    assert.deepEqual(rankedElite(),expected);
    assert.deepEqual(rankPair(),order);
    assert.equal(netRange('elite'),'{"low":605,"high":830}');
  }
}
assert.match(eliteNetText(),/After first-year annual fee:<\/b> \$605–\$830/);
assert.match(eliteNetText(),/With Citigold Private Client, if eligible:<\/b> \$1,200–\$1,425/);
assert.match(eliteNetText(),/\$595 first-year relationship statement credit. Citi bills the \$595 fee in full/);
assert.match(eliteNetText(),/At renewal: \$450 after the \$145 relationship statement credit/);
assert.equal(run('annualFeeLabel(elite)'),'$595');
assert.match(run('calmOfferCard({offer:elite})'),/With Citigold Private Client, if eligible/);
run("data.profile.relationships.citi='citigold'");
assert.match(eliteNetText(),/With Citigold, if eligible:<\/b> \$750–\$975/);
run("data.profile.relationships.citi='private';setRelationshipUse(false)");
assert.equal(run("JSON.parse(localStorage.getItem('cardpilotData')).profile.applyRelationships"),false);
assert.doesNotMatch(eliteNetText(),/relationship statement credit/);
assert.deepEqual(rankedElite(),{low:605,high:830});
assert.deepEqual(rankPair(),[9916,eliteId]);
run('setRelationshipUse(true)');
assert.deepEqual(rankedElite(),{low:1200,high:1425});
for(const overrides of [
  'relationshipStatementCredits:undefined', 'af:550', 'firstYearAnnualFee:0',
  'verifiedDate:"2026-10-01"', 'status:"closed-new"', 'issuer:"Fixture"',
  'relationshipStatementCredits:{...elite.relationshipStatementCredits,private:{firstYear:740,renewal:145}}'
]){
  assert.equal(run(`citiRelationshipCredit({...elite,${overrides}})`),null,overrides);
}
assert.equal(run('annualFeeLabel({...elite,firstYearAnnualFee:0})'),'$0 first year, then $595');
assert.equal(run('bonusNetForRanking({...elite,bonusRestricted:true})'),null);
run("data.profile.bonusEstimateBasis='low'");
assert.deepEqual(Array.from(run("primaryBonusCandidates([elite,peer].map(offer=>({offer,fit:{score:0}})),'estimatedBonus')"),({offer})=>offer.id),[eliteId,9916]);
run("data.profile.feePref='250';data.profile.subSpendPref='any';data.profile.simpleBonusRank='netBonus'");
assert.deepEqual(getCandidateIds(),[9916]);
console.log('Citi relationship amounts, ranking, fee labels, and saved preference checks passed.');
