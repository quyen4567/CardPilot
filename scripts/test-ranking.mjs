import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const script=html.split('<script>')[1].split('</script>')[0].replace(/bootstrap\(\);\s*$/,'');
const storage=new Map();
const element={classList:{add(){},remove(){},toggle(){}},addEventListener(){},scrollIntoView(){},focus(){},style:{}};
const context=vm.createContext({console,Date,Intl,URL,Set,Map,JSON,Math,Number,String,Array,Object,
  document:{documentElement:element,querySelector:()=>element,querySelectorAll:()=>[],getElementById:()=>element},
  localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},
  window:{scrollTo(){}},navigator:{},alert(){},setTimeout,clearTimeout});
vm.runInContext(script,context);
const base={issuer:'Fixture',type:'Business',bonus:200,unit:'cash',af:0,verified:true,
  verifiedDate:new Date().toISOString().slice(0,10),tags:['cash'],issuerUrl:'https://issuer.example/card',
  issuerUrlVerified:true,spendPeriod:'3 months',offerState:'verified-current'};
context.fixtures=[
  {...base,id:1,name:'Purchase required',spend:3000},
  {...base,id:2,name:'Approval only',spend:0},
  {...base,id:3,name:'Unknown requirement',spend:null},
  {...base,id:4,name:'Personal approval only',type:'Personal',spend:0,bonus:1000},
];
vm.runInContext("data.offers=fixtures;data.cards=[];data.profile={cardPath:'business',interests:['none'],subInterests:{},relationships:{},feePref:'any',subSpendPref:'10000plus',ownedCardMode:'include',refineCardType:'Personal'}",context);
const run=code=>vm.runInContext(code,context);
assert.equal(run('offerFit(data.offers[0]).status'),'consider');
assert.equal(run('offerFit(data.offers[1]).status'),'consider');
assert.equal(run('offerFit(data.offers[2]).status'),'verify');
assert.equal(run('rankedOffers()[0].offer.id'),2,'Equal bonuses must favor $0 required spend over $3,000');
assert.equal(run('rankedOffers().at(-1).offer.id'),3,'Unknown spend must not be treated as zero');
assert.equal(run('refinementCandidates()[0].offer.id'),2);
assert.equal(run('refinementCandidates().some(x=>x.offer.type!=="Business")'),false);
run("data.profile.refineRank='efficiency'");
assert.equal(run('refinementCandidates()[0].offer.id'),1,'Finite bonus return must not divide by zero');
assert.equal(run('refinementCandidates().some(x=>x.offer.id===3)'),false,'Unverified offers must not displace confirmed matches');
run("data.profile.relationships={bofaPersonal:'premier',bofaBusiness:'none'}");
assert.equal(run("bofaTierBonus('Business')"),0,'Personal status must not boost business rewards');
run("data.profile.relationships.bofaBusiness='platinum-honors'");
assert.equal(run("bofaTierBonus('Business')"),0.75);
// Exercise the real reviewed catalog with a business search and a saved
// banking relationship, not just the isolated sorting fixtures above.
context.reviewedCatalog=JSON.parse(fs.readFileSync(new URL('../cards.json',import.meta.url),'utf8')).cards;
const reviewedAt=Date.parse(JSON.parse(fs.readFileSync(new URL('../cards.json',import.meta.url),'utf8')).generatedAt);
context.Date=class extends Date {
  constructor(...args){super(...(args.length?args:[reviewedAt]));}
  static now(){return reviewedAt;}
};
run("data.offers=reviewedCatalog;data.profile.cardPath='business';data.profile.refineRank='overall'");
const reviewedIds=new Set([7001,7002,7003,7004,7005,7006,7007,7008,7009,7010,7011,7401,7402,7403,7404]);
const actual=run('refinementCandidates()');
assert(actual.length>0,'The reviewed catalog must produce business recommendations');
assert(actual.every(x=>x.offer.type==='Business'&&x.offer.verified===true),'Pending Amex records must not enter the confirmed recommendation pool');
assert(actual.some(x=>reviewedIds.has(x.offer.id)),'The search must include reviewed business offers');
assert.equal(run('data.offers.find(x=>x.id===7010).bonus'),90000,'United numeric bonus must exclude employee-card miles and PQP');
assert.equal(run('data.offers.find(x=>x.id===7007).bonus'),150000);
assert.equal(run('data.offers.find(x=>x.id===7007).additionalBonus'),10000);
assert.equal(run('data.offers.find(x=>x.id===7201).bonus'),150000,'Venture X Business must not price the full tiered maximum against first-tier spend');
assert.equal(run('data.offers.find(x=>x.id===7201).spend'),40000);
assert.equal(run('data.offers.find(x=>x.id===7201).maximumCombinedBonus'),300000);
assert.equal(run('data.offers.find(x=>x.id===7501).spendPeriod'),'180 days','Preserve day-based deadlines without converting to calendar months');
// Restricted currencies and certificates must not inflate cash or point values.
for(const id of [8507,8816]){
  context.reviewOffer=context.reviewedCatalog.find(c=>c.id===id);
  assert.equal(run('cashWelcomeValue(reviewOffer)'),0,`Restricted reward ${id} must not be cash`);
  assert.equal(run('bonusValueRange(reviewOffer)'),null);
  assert.equal(run('offerEstimatedSubValue(reviewOffer)'),0);
}
// Exercise certificate valuation with a fixed offer while the live Hyatt bonus changes.
const hyattCertificates={...base,id:8012,name:'Hyatt certificate fixture',issuer:'Chase',type:'Personal',
  bonus:4,unit:'Category 1–4 Hyatt Free Night Awards',spend:5000,af:95,bonusIsCertificate:true,
  verifiedDate:new Date(reviewedAt).toISOString().slice(0,10),tags:['hotel','hyatt'],
  welcomeFreeNights:{type:'hyattCat1to4',count:4,checkedDate:new Date(reviewedAt).toISOString().slice(0,10)}};
const hotelOfferFor=id=>id===8012?hyattCertificates:context.reviewedCatalog.find(card=>card.id===id);
const hotelOffers=[
  [8012,0,0,360,960,5000,95,0],
  [8016,0,0,324,840,3000,95,0],
  [8109,245,280,365,630,2000,0,70000],
  [8110,455,520,575,870,3000,150,130000],
  [7111,525,600,645,950,8000,195,150000],
];
for(const [id,beforeLow,beforeHigh,low,high,spend,fee,points] of hotelOffers){
  context.reviewOffer=hotelOfferFor(id);
  assert.equal(run('offerEstimatedSubValue(reviewOffer,"low")'),low);
  assert.equal(run('offerEstimatedSubValue(reviewOffer,"high")'),high);
  assert.equal(run('offerEstimatedSubValue({...reviewOffer,welcomeFreeNights:undefined},"low")'),beforeLow);
  assert.equal(run('offerEstimatedSubValue({...reviewOffer,welcomeFreeNights:undefined},"high")'),beforeHigh);
  assert.equal(run('offerEstimatedSubValue({...reviewOffer,welcomeFreeNights:{...reviewOffer.welcomeFreeNights,checkedDate:"2026-10-01"}},"high")'),beforeHigh);
  // Expiration invalidates both points and free nights, even when the base value was zero.
  for (const metric of ['offerEstimatedSubValue(expired,"high")','subReturnRange(expired)','bonusNetForRanking(expired)']) {
    assert.equal(run(`(() => {const expired={...reviewOffer,offerExpires:"2026-12-02"};return ${metric}})()`),null);
  }
  assert.equal(run('offerEstimatedSubValue({...reviewOffer,welcomeFreeNights:{...reviewOffer.welcomeFreeNights,count:1.5}},"high")'),beforeHigh);
  assert.equal(run('subReturnRange(reviewOffer).low'),low/spend*100);
  assert.equal(run('subReturnRange(reviewOffer).high'),high/spend*100);
  assert.equal(run('pointsWelcomeBonus(reviewOffer)'),points);
  assert.equal(run('fixedCashWelcomeBonus(reviewOffer)'),0);
  assert.equal(run('cashWelcomeValue(reviewOffer)'),0);
  assert.match(run('bonusValueText(reviewOffer)'),/Estimated accommodation savings.*expires unused saves \$0/);
  assert.match(run('rankedBonusEstimateHTML(reviewOffer)'),/After first-year annual fee/);
  assert(run('rankedBonusEstimateHTML(reviewOffer)').includes(
    new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:0}).format(low-fee)));
}
context.reviewOffer=context.reviewedCatalog.find(c=>c.id===8110);
assert.match(run('currentOfferLabel(reviewOffer)'),/130,000 Hilton points \+ 1 free-night award/i);
assert.equal(run('welcomeBonusValues({...reviewOffer,spendQualifiedBonus:100000},100000).high'),400);
assert.match(run('netWelcomeBonusText({...reviewOffer,firstYearAnnualFee:0},welcomeBonusValues(reviewOffer))'),/\$575–\$870/);
assert.equal(run('netWelcomeBonusText({...reviewOffer,af:null},welcomeBonusValues(reviewOffer))'),'');
assert.equal(run("welcomeFreeNightValue(reviewedCatalog.find(c=>c.id===8111))"),null,'Aspire renewal award must stay out of welcome bonus');
context.hotelSubset=context.reviewedCatalog.filter(card=>[8012,8016,8109,8110,7111,8014,7006].includes(card.id))
  .map(card=>card.id===8012?hyattCertificates:card);
const idsFor=rank=>run(`primaryBonusCandidates(hotelSubset.map(offer=>({offer,fit:{score:0}})),'${rank}').map(x=>x.offer.id).join()`);
run("data.profile.bonusEstimateBasis='low'");
assert.equal(idsFor('estimatedBonus'),'7006,8014,7111,8110,8109,8012,8016');
run("data.profile.bonusEstimateBasis='high'");
assert.equal(idsFor('estimatedBonus'),'7006,8012,7111,8110,8014,8016,8109');
assert.equal(idsFor('pointsBonus'),'7111,8014,8110,8109,7006');
assert.equal(idsFor('cashBonus'),'');
delete context.hotelSubset;
run("delete data.profile.bonusEstimateBasis");
context.reviewOffer=context.reviewedCatalog.find(c=>c.id===8817);
assert.equal(run('offerCashValue(reviewOffer)'),0,'Bilt Cash must not be unrestricted cash');
assert.equal(run('pointCurrency(reviewOffer)'),'bilt','Palladium points remain points');
context.reviewOffer=context.reviewedCatalog.find(c=>c.id===8704);
assert.ok(run('reviewOffer.bonus > 0 && reviewOffer.additionalBonus > 0'),'Wyndham offer must retain separate base and conditional tiers');
assert.equal(run('reviewOffer.maximumCombinedBonus'),run('reviewOffer.bonus + reviewOffer.additionalBonus'),'Combined bonus must equal the two tiers, not a stale commercial offer');
assert.ok(run('reviewOffer.additionalRequirement'),'Conditional tier must disclose its requirement');
assert.ok(run('reviewOffer.hist > 0'),'Historical offer must remain recorded');
// Test ranking logic with fixed synthetic amounts; live offer amounts may change independently.
assert.equal(run('welcomeBonusValues({...reviewOffer,bonus:45000,additionalBonus:55000,maximumCombinedBonus:100000}).high'),run('welcomeBonusValues({...reviewOffer,bonus:45000,additionalBonus:45000,maximumCombinedBonus:90000}).high'),'Conditional bonus changes must not inflate base ranking value');
// The default compares cash and points, with separate rankings available by choice.
assert.match(run('home()'),/chooseSimpleGoal\('bonus'\)/);
assert.doesNotMatch(run('home()'),/chooseSimpleGoal\('cashBonus'\)/);
run("chooseSimpleGoal('bonus');chooseSimplePath('business');data.profile.reduceMotion=true");
const bonusWizard=run('simpleWizard()');
const defaultBonusRank=bonusWizard.match(/<option value="([^"]+)" selected>Cash and travel points/)[1];
assert.equal(defaultBonusRank,'estimatedBonus');
assert.match(bonusWizard,/value="cashBonus">Highest cash welcome bonus/);
assert.match(bonusWizard,/value="pointsBonus">Highest point bonus/);
const fields={simpleSpend:{value:'10000plus'},simpleFee:{value:'any'},simpleBonusRank:{value:defaultBonusRank}};
context.document.getElementById=id=>fields[id]||element;
run('finishSimpleSearch()');
assert.equal(run('primaryBonusRank()'),'estimatedBonus');
assert.match(run('apply()'),/Cash and travel points are ranked together/);
const mixedBusiness=run('refinementCandidates().map(({offer})=>offer.id)');
assert(mixedBusiness.includes(7204),'Include Spark Cash Plus by default');
assert(mixedBusiness.includes(7010),'Include United Business miles by default');

fields.simpleBonusRank.value='cashBonus';
run('finishSimpleSearch()');
assert.equal(run('primaryBonusRank()'),'cashBonus');
const refinementPanel=run('refinementPanelHTML()');
assert.match(refinementPanel,/What matters next\?/);
assert.doesNotMatch(refinementPanel,/refineCardTypeSelect|Highest cash welcome bonus|Highest point bonus|Personal|Business/);
for(const priority of ['rewards','categoryRewards','efficiency','hist100']){
  assert(refinementPanel.includes(`value="${priority}"`));
}
const cashBonuses=run('refinementCandidates().map(({offer})=>({id:offer.id,bonus:offer.bonus,unit:offer.unit,spend:offer.spend,type:offer.type}))');
assert.equal(cashBonuses[0].id,7204,'Spark Cash Plus must rank first among business cash offers at the widest limits');
assert(cashBonuses.every(({unit,type})=>unit==='cash'&&type==='Business'));
assert(cashBonuses.every((offer,i)=>i===0||cashBonuses[i-1].bonus>=offer.bonus));
run("data.profile.subSpendPref='10000';data.profile.feePref='0'");
const limitedCashBonuses=run('refinementCandidates()');
assert(limitedCashBonuses.length>0);
assert(limitedCashBonuses.every(({offer})=>offer.spend<=10000&&offer.af===0));
assert.equal(run("fixedCashWelcomeBonus(data.offers.find(o=>o.id===8112))"),0,'Separate statement credits must not enter the cash ranking');
assert.equal(run("fixedCashWelcomeBonus(data.offers.find(o=>o.id===8816))"),0,'Restricted Bilt Cash must not enter the cash ranking');
assert.equal(run("fixedCashWelcomeBonus({unit:'cash / UR',bonus:200})"),200,'Advertised fixed cash remains cash when the issuer also allows points');

fields.simpleBonusRank.value='pointsBonus';
run('finishSimpleSearch()');
assert.equal(run('primaryBonusRank()'),'pointsBonus');
assert.match(run('apply()'),/Ranked by the number of points or miles/);
run('simpleGo(2)');
assert.match(run('simpleWizard()'),/value="pointsBonus" selected/);
const pointBonuses=run('refinementCandidates().map(({offer})=>({id:offer.id,bonus:pointsWelcomeBonus(offer),type:offer.type}))');
assert(pointBonuses.length>0);
assert(pointBonuses.every(({bonus,type})=>bonus>0&&type==='Business'));
assert(pointBonuses.every((offer,i)=>i===0||pointBonuses[i-1].bonus>=offer.bonus));
assert(pointBonuses.some(({id})=>id===7010),'Keep the airline offer in the raw-miles ranking');
assert(!pointBonuses.some(({id})=>id===7204),'Exclude fixed cash from the points ranking');
fields.refineRankSelect={value:'efficiency'};
run('applyRefinement()');
assert.equal(run('primaryBonusRank()'),'pointsBonus','Fine-tune must preserve the welcome bonus choice');
assert.equal(run('data.profile.cardPath'),'business','Fine-tune must reuse the original card type');
assert.equal(run('data.profile.subSpendPref'),'10000plus');
assert.equal(run('data.profile.feePref'),'any');
const refinedPoints=run('refinementCandidates().map(({offer})=>({id:offer.id,ratio:subReturnRange(offer)?.low??-1}))');
assert(refinedPoints.every(({id})=>pointBonuses.some(o=>o.id===id)));
assert(refinedPoints.every((offer,i)=>i===0||refinedPoints[i-1].ratio>=offer.ratio));
run('clearRefinement()');
assert.equal(run('nextPriority()'),'overall');
assert.equal(run('refinementCandidates().map(({offer})=>offer.id).join()'),pointBonuses.map(o=>o.id).join());
run("simpleStep=0");
assert.match(run('apply()'),/onclick="compareCashAndTravelBonuses\(\)">Compare cash and travel points/);
run('compareCashAndTravelBonuses()');
assert.equal(run('primaryBonusRank()'),'estimatedBonus');
assert.equal(run('refinementCandidates().map(({offer})=>offer.id).join()'),mixedBusiness.join());
assert.equal(run("JSON.parse(localStorage.getItem('cardpilotData')).profile.simpleBonusRank"),'estimatedBonus');

assert.equal(run("pointsWelcomeBonus({unit:'Free Night Awards',bonus:4,bonusIsCertificate:true})"),0);
assert.equal(run("pointsWelcomeBonus({unit:'OneKeyCash',bonus:250,bonusRestricted:true})"),0);
assert.equal(run("pointsWelcomeBonus({unit:'Avios',bonus:75000})"),75000);
assert.equal(run("pointsWelcomeBonus(data.offers.find(o=>o.id===7201))"),150000,'Use the bonus tied to the displayed spend tier');
run("chooseSimpleGoal('travel');chooseSimplePath('personal')");
assert.doesNotMatch(run('simpleWizard()'),/id="simpleBonusRank"/);

const fullReview=JSON.parse(fs.readFileSync(new URL('../staging/offer-review-118.json',import.meta.url),'utf8'));
assert.equal(fullReview.records.length,118);
assert.equal(new Set(fullReview.records.map(c=>c.id)).size,118);
assert.equal(fullReview.records.filter(c=>c.status==='confirmed').length,fullReview.confirmedCount);
for(const record of fullReview.records){
  const card=context.reviewedCatalog.find(c=>c.id===record.id);
  assert(record.evidence.sourceUrl);
  // Business Altitude Connect and Citi Strata Elite were verified after this review.
  if(card&&![7504,8202].includes(card.id))assert.equal(card.verified,record.status==='confirmed');
}
context.fetch=async()=>({ok:true,json:async()=>({cards:context.reviewedCatalog})});
await run('loadCatalog()');
run("data.profile.cardPath='either';data.profile.marketPath='either'");
const usb=run("marketOffers().filter(card=>card.issuer==='U.S. Bank')");
assert.equal(usb.length,13,'Browse must include the complete public U.S. Bank lineup');
assert.equal(usb.filter(card=>card.type==='Business').length,5);
const secured=usb.filter(card=>/secured/i.test(card.name));
assert.equal(secured.length,3,'The loaded catalog must retain the secured cards');
assert(secured.every(card=>card.issuerUrlVerified&&card.bonus===0));
assert.equal(run('recommendationPool().some(({offer})=>isSecuredOffer(offer))'),false);
const connect=usb.find(card=>card.id===7504);
assert.equal(connect.name,'Business Altitude Connect','Reuse the archived product identity');
assert.equal(connect.verified,true);
assert.equal(connect.firstYearAnnualFee,0);
assert.equal(connect.af,95);
console.log('Ranking and relationship regression checks passed.');

// Reviewed airline catalog fixtures. The product IDs and expected ranges make omissions visible.
const expectedAirlineBonuses=new Map([
  [7008,['southwest',1000,1120]], [7009,['southwest',750,840]],
  [7010,['united',1080,1305]], [7011,['united',1080,1305]],
  [7301,['aadvantage',975,1088]], [7404,['atmos',1125,1350]],
  [8005,['southwest',625,700]], [8006,['southwest',688,770]],
  [8007,['southwest',750,840]], [8008,['united',840,1015]],
  [8009,['united',960,1160]], [8010,['united',1080,1305]],
  [8011,['united',480,580]], [8018,['aeroplan',600,750]],
  [8019,['avios',750,900]], [8020,['avios',750,900]], [8021,['avios',750,900]],
  [8206,['aadvantage',1040,1160]], [8207,['aadvantage',1040,1160]],
  [8208,['aadvantage',780,870]], [8406,['atmos',875,1050]], [8407,['atmos',1000,1200]],
  [8408,['flying blue',450,575]],
]);
const airlineBonuses=context.reviewedCatalog.filter(card=>card.tags.includes('airline')&&card.bonus>0);
for(const card of airlineBonuses){
  const expected=expectedAirlineBonuses.get(card.id);
  assert(expected,`Add an expected valuation for ${card.name}`);
  const [currency,low,high]=expected;
  const mid=(low+high)/2;
  context.reviewOffer=card;
  const actual=run('bonusValueRange(reviewOffer)');
  assert.deepEqual([actual?.currency,actual?.low,actual?.high],[currency,low,high],card.name);
  assert.equal(run('offerEstimatedSubValue(reviewOffer)'),mid,card.name);
  const roi=run('subReturnRange(reviewOffer)');
  assert.equal(roi.estimated,true,card.name);
  assert.deepEqual([roi.lowValue,roi.highValue],[low,high],card.name);
  assert.equal(roi.mid,mid/card.spend*100,card.name);
  assert.equal(run('offerCashValue(reviewOffer)'),0,card.name);
  assert.equal(run('cashWelcomeValue(reviewOffer)'),0,card.name);
  assert.equal(run('fixedCashWelcomeBonus(reviewOffer)'),0,card.name);
  assert.equal(run('pointsWelcomeBonus(reviewOffer)'),card.bonus,card.name);
  assert.match(run('bonusValueText(reviewOffer)'),/Estimated point value/);
  assert.match(run('subReturnText(reviewOffer)'),/Estimated bonus return on required spend/);
}
assert.equal(airlineBonuses.length,expectedAirlineBonuses.size);

context.atmosBusiness=context.reviewedCatalog.find(card=>card.id===7404);
assert.deepEqual([context.atmosBusiness.spend,context.atmosBusiness.spendPeriod,context.atmosBusiness.af],[6000,'90 days',195]);
assert.match(run('currentOfferLabel(atmosBusiness)'),/90,000 Atmos points/i);
assert.equal(run('offerTags(atmosBusiness).companion'),false);
assert.equal(run("benefitSignature(ownedOfferForCard({name:atmosBusiness.name,opened:'2026-11-17',af:95})).companion"),true);
assert.equal(run("benefitSignature(ownedOfferForCard({name:atmosBusiness.name,af:95})).companion"),true);
assert.equal(run("benefitSignature(ownedOfferForCard({name:atmosBusiness.name,opened:'2026-11-18',af:195})).companion"),false);

const splitUnited=context.reviewedCatalog.find(card=>card.id===7010);
context.reviewOffer={...splitUnited,unit:'United miles + PQP',bonus:100000,pointsEarnCurrency:'ur'};
assert.equal(run('bonusValueRange(reviewOffer).currency'),'united','Welcome and ongoing currencies are independent');
assert.equal(run('subReturnRange(reviewOffer).mid'),1192.5/5000*100,'Only value miles tied to required spend');
assert.equal(run('pointsWelcomeBonus(reviewOffer)'),100000,'Raw point counts use the catalog bonus field');

context.reviewOffer={...base,unit:'Future airline miles + cash credit',tags:['airline'],bonus:50000,
  pointsEarnCurrency:'ur',bonusCashExtra:50,spend:1000,offerNote:'Includes a cash credit'};
assert.equal(run('offerEstimatedSubValue(reviewOffer)'),null);
assert.equal(run('subReturnRange(reviewOffer)'),null);
assert.equal(run('cashWelcomeValue(reviewOffer)'),50);
assert.equal(run('offerCashValue(reviewOffer)'),50);
assert.match(run('bonusValueText(reviewOffer)'),/Estimated point value:<\/b> Unavailable/);
assert.match(run('bonusValueText(reviewOffer)'),/Additional fixed cash:<\/b> \$50/);
assert.doesNotMatch(run('bonusValueText(reviewOffer)'),/\$50,000|\$0\b/);
assert.equal(run('pointsWelcomeBonus(reviewOffer)'),50000);
context.unknownAirline=context.reviewOffer;
context.noBonus={...base,bonus:0,spend:0};
assert.equal(run('offerEstimatedSubValue(noBonus)'),0);
assert.equal(run('subReturnRange(noBonus)'),null);
assert.equal(run(`primaryBonusCandidates([
  {offer:unknownAirline,fit:{score:0}},
  {offer:noBonus,fit:{score:0}}
],'estimatedBonus')[0].offer`),context.noBonus,'An unknown value sorts after a known zero');
context.reviewOffer={...base,spend:1000,pointsEarnCurrency:undefined};
assert.equal(run('offerEstimatedSubValue(reviewOffer)'),200);
assert.equal(run('subReturnRange(reviewOffer).mid'),20);
assert.match(run('subReturnText(reviewOffer)'),/Cash bonus return on required spend/);
for(const spend of [0,null,-1,Infinity]){
  context.reviewOffer={...splitUnited,spend};
  assert.equal(run('subReturnRange(reviewOffer)'),null);
}

run(`data.profile={cardPath:'either',interests:['hist'],subInterests:{},relationships:{},feePref:'any',
  subSpendPref:'10000plus',ownedCardMode:'include',simpleGoal:'bonus',refineRank:'overall'}`);
assert.equal(run(`refinementCandidates().filter(({offer})=>offer.tags.includes('airline')).length`),23);
assert.equal(run('bonusEstimateBasis()'),'low','Use the conservative endpoint by default');
assert.equal(run(`refinementCandidates().find(({offer})=>offer.tags.includes('airline')).offer.id`),7404);
fields.simpleBonusRank.value='estimatedBonus';
run('data.profile.reduceMotion=true;finishSimpleSearch()');
assert.equal(run('primaryBonusRank()'),'estimatedBonus');
assert.match(run('apply()'),/Low estimate \(conservative\)/);
assert.match(run('apply()'),/value="low" selected/);
const getCandidateIds=()=>Array.from(run('refinementCandidates()'),({offer})=>offer.id);
const southwestPriority=8007, unitedBusiness=7010;
const lowValueRanks=getCandidateIds();
assert(lowValueRanks.indexOf(southwestPriority)>lowValueRanks.indexOf(unitedBusiness),'The reduced Southwest offer must rank below the higher-value United bonus');
const previousQuerySelector=context.document.querySelector;
let estimateBasisFocused=false;
context.document.querySelector=selector=>selector==='#bonusEstimateBasis'
  ?{focus(){estimateBasisFocused=true;}}:previousQuerySelector(selector);
run("setBonusEstimateBasis('high')");
assert.equal(estimateBasisFocused,true,'Keep focus on the estimate selector after re-ranking');
context.document.querySelector=previousQuerySelector;
assert.equal(run("JSON.parse(localStorage.getItem('cardpilotData')).profile.bonusEstimateBasis"),'high');
assert.match(run('apply()'),/value="high" selected/);
const highValueRanks=getCandidateIds();
assert(highValueRanks.indexOf(unitedBusiness)<highValueRanks.indexOf(southwestPriority));
for(const basis of ['low','high']){
  run(`data.profile.bonusEstimateBasis='${basis}';data.profile.refineRank='overall'`);
  const values=run(`refinementCandidates().map(({offer})=>offerEstimatedSubValue(offer,'${basis}')??-1)`);
  assert(values.every((value,i)=>i===0||values[i-1]>=value),`Dollar order uses the ${basis} estimate`);
  run("data.profile.refineRank='efficiency'");
  const returns=run(`refinementCandidates().map(({offer})=>subReturnRange(offer)?.${basis}??-1)`);
  assert(returns.every((value,i)=>i===0||returns[i-1]>=value),`Efficiency order uses the ${basis} estimate`);
}
run("data.profile.bonusEstimateBasis='low';data.profile.refineRank='efficiency'");
assert.equal(run('refinementCandidates()[0].offer.id'),8005);
assert.equal(run(`refinementCandidates().filter(({offer})=>offer.tags.includes('airline')).length`),23);
run('simpleStep=0');
assert.match(run('apply()'),/Best welcome bonus value per dollar spent/);
assert.match(run('apply()'),/Estimated bonus value:<\/b> \$625–\$700/);
assert.match(run('apply()'),/Estimated bonus return:<\/b> 62\.5%–70\.0%/);
run("data.profile.refineRank='overall';data.profile.simpleBonusRank='cashBonus'");
assert.equal(run(`refinementCandidates().some(({offer})=>offer.tags.includes('airline'))`),false);
run("data.profile.simpleBonusRank='pointsBonus'");
assert.equal(run(`refinementCandidates().filter(({offer})=>offer.tags.includes('airline')).length`),23);
for(const bonusRank of ['cashBonus','pointsBonus']){
  run(`data.profile.simpleBonusRank='${bonusRank}';data.profile.bonusEstimateBasis='low'`);
  const lowIds=getCandidateIds();
  assert.doesNotMatch(run('apply()'),/id="bonusEstimateBasis"/);
  run("data.profile.bonusEstimateBasis='high'");
  assert.deepEqual(getCandidateIds(),lowIds,`Selected estimate does not change the ${bonusRank} ranking`);
}
console.log('Airline valuation and low/high welcome-bonus ranking checks passed for all 23 cards.');

// Issuer-specific redemptions and point multipliers for non-airline programs.
const expectedNonAirline = new Map([
  [7504, [562.5, 750, 562.5, 3.75, 5, 'Estimated point value']],
  [8602, [150, 200, 150, 3, 4, 'Estimated point value']],
  [8603, [160, 200, 160, 4, 5, 'Estimated point value']],
  [8809, [500, 500, 500, 4, 4, 'Cash-equivalent value']],
  [8901, [300, 300, 0, 3, 3, 'Eligible cruise redemption value']],
  [8902, [600, 600, 0, 4, 4, 'Eligible cruise redemption value']],
  [8903, [200, 200, 0, 3, 3, 'Eligible cruise redemption value']],
]);
for (const [id, [low, high, cash, rateLow, rateHigh, label]] of expectedNonAirline) {
  const card = context.reviewedCatalog.find(offer => offer.id === id);
  context.reviewOffer = card;
  const value = run('welcomeBonusValues(reviewOffer)');
  assert.deepEqual([value.low, value.high], [low, high], card.name);
  assert.equal(run('offerEstimatedSubValue(reviewOffer, "low")'), low, card.name);
  assert.equal(run('offerEstimatedSubValue(reviewOffer, "high")'), high, card.name);
  const roi = run('subReturnRange(reviewOffer)');
  assert.deepEqual([roi.low, roi.high], [low / card.spend * 100, high / card.spend * 100], card.name);
  const category = run('bestPointCategory(reviewOffer)');
  assert.deepEqual([category.estimatedLow, category.estimatedHigh], [rateLow, rateHigh], card.name);
  assert.equal(run('pointCatchAllMid(reviewOffer)'), run('pointCatchAllInfo(reviewOffer).estimatedMid'));
  assert.equal(run('cashWelcomeValue(reviewOffer)'), cash, card.name);
  assert.equal(run('fixedCashWelcomeBonus(reviewOffer)'), 0, card.name);
  assert.equal(run('pointsWelcomeBonus(reviewOffer)'), card.bonus, card.name);
  assert.match(run('bonusValueText(reviewOffer)'), new RegExp(label), card.name);
  assert.equal(run('welcomeBonusValues(reviewOffer).cruiseValue'), label.includes('cruise'), card.name);
  assert.equal(run('cashRedemptionInfo(reviewOffer).kind'),
    id === 8903 ? 'unknown' : id === 8809 ? 'equivalent' : id >= 8900 ? 'none' : 'discounted');
  if (id === 8903) assert.equal(run('cashRedemptionInfo(reviewOffer).cpp'), null);
}

context.unknownNonAirline = {...base, id: 9910, name: 'Unpriced points', tags: ['points'],
  bonus: 10000, unit: 'Unpriced points + cash credit', bonusCashExtra: 50, spend: 3000,
  pointsCatchAllRate: 5, pointsCategories: [{rate: 9, category: 'eligible travel'}]};
context.pricedNonAirline = context.reviewedCatalog.find(offer => offer.id === 7504);
assert.equal(run('offerEstimatedSubValue(unknownNonAirline)'), null);
assert.equal(run('subReturnRange(unknownNonAirline)'), null);
assert.equal(run('offerCashValue(unknownNonAirline)'), 50);
assert.equal(run('pointsWelcomeBonus(unknownNonAirline)'), 10000);
assert.equal(run('pointCatchAllMid(unknownNonAirline)'), null);
assert.equal(run('pointCategoryMid(unknownNonAirline)'), null);
assert.equal(run('bestPointCategory(unknownNonAirline).rate'), 9);
assert.match(run('pointEarningText(unknownNonAirline)'), /9X.*Dollar-equivalent reward rate unavailable/);
run(`data.offers=[unknownNonAirline,pricedNonAirline];data.cards=[];
  data.profile={cardPath:'business',interests:['points'],subInterests:{points:['category']},
    feePref:'any',subSpendPref:'10000plus',ownedCardMode:'include', simpleGoal:'bonus',
    simpleBonusRank:'estimatedBonus',refineRank:'categoryRewards'}`);
assert.equal(run('pointsRateScore(unknownNonAirline).score'), 0);
assert.equal(run('rankedOffers()[0].offer.id'), 7504);
assert.equal(run('refinementCandidates()[0].offer.id'), 7504);

const compare = `p=>primaryBonusCandidates(
  [pricedNonAirline,{...fixtures[0],bonus:650,spend:6000}].map(offer=>({offer,fit:{score:0}})),p
)[0].offer.id`;
run("data.profile.bonusEstimateBasis='low'");
assert.equal(run(`(${compare})('estimatedBonus')`), 1);
run("data.profile.bonusEstimateBasis='high'");
assert.equal(run(`(${compare})('estimatedBonus')`), 7504);
assert.equal(run(`(${compare})('pointsBonus')`), 7504);
console.log('Non-airline bonus, redemption, ongoing rewards and ranking checks passed for all seven cards.');

const spotlight={
  cardId:1,reviewedDate:'2026-12-06',showThrough:'2026-12-20',
  reason:'Recent coverage',sourceUrl:'https://example.org/review'
};
const spotlightCatalog={popularCard:spotlight,cards:[{...context.fixtures[0],status:'open',verifiedDate:spotlight.reviewedDate}]};
let spotlightDate=new Date(`${spotlight.reviewedDate}T12:00:00`);
context.Date=class extends Date {
  constructor(...args){super(...(args.length?args:[spotlightDate]));}
  static now(){return spotlightDate.getTime();}
};
context.fetch=async()=>({ok:true,json:async()=>spotlightCatalog});
await run('loadCatalog()');
assert.equal(run('data.catalogLoadStatus'),'live');
assert.doesNotMatch(run('home()'), /Most Popular Right Now|Editorial pick|https:\/\/example\.org\/review/);
assert.match(run('home()'), /Earn more cash back/);
assert.match(run('home()'), /Browse cards/);
console.log('Homepage ignores legacy spotlight metadata and retains card discovery controls.');

context.wyndham=context.reviewedCatalog.find(c=>c.id===8704);
assert.equal(context.reviewedCatalog.filter(c=>c.id===8704).length,1);
assert.equal(context.wyndham.alternativeOffers[0].includeInDefaultRanking,false);
const comparison=run('wyndhamComparisonHTML(wyndham)');
for(const term of ['90,000','100,000','55,000','45,000','$500','180 days','tc49153','tc49154','0.95¢','full annual fee'])assert.ok(comparison.includes(term),term);
assert.equal(run('bonusNetForRanking(wyndham).high'),run('bonusValueRange(wyndham,45000).high'));
assert.equal(run('bonusNetForRanking({...wyndham,alternativeOffers:[]}).high'),run('bonusNetForRanking(wyndham).high'));

context.connect={...context.reviewedCatalog.find(o=>o.id===8603),bonus:20000,spend:1000};
run("data.profile.simpleGoal='travel';data.profile.refineRank='overall'");
const preview=run("calmOfferCard({offer:connect,fit:{reasons:[],cautions:[]}},1)").split('<details')[0];
assert.match(preview,/Potential value: <b>\$160–\$200<\/b>/);
assert.match(preview,/Return on spending: <b>16%–20%<\/b>/);
assert.doesNotMatch(run('travelBonusSummaryHTML({...connect,spend:0})'),/Return on spending/);
assert.equal(run('travelBonusSummaryHTML({...connect,bonus:0})'),'');

run("data.offers=reviewedCatalog;data.cards=[];data.profile={simpleGoal:'travel',interests:['points'],cardPath:'personal',subInterests:{},relationships:{},feePref:'0',subSpendPref:'1000',recentCardCount:'3',ownedCardMode:'include',refineRank:'overall'}");
context.ventureOne={...context.reviewedCatalog.find(o=>o.id===8303),bonus:20000,spend:500};
const venturePreview=run('travelBonusSummaryHTML(ventureOne)');
assert.match(venturePreview,/Potential value: <b>\$200–\$370/);
assert.match(venturePreview,/Return on spending: <b>40%–74%/);
assert.match(run('bonusValueText(ventureOne)'),/Standard travel redemption:.*\$200/);
assert.match(run('bonusValueText(ventureOne)'),/Estimated transfer partner value:.*\$310–\$370/);
assert.equal(run('travelMetrics(ventureOne).overall'),200);
assert.equal(run('travelMetrics(ventureOne).efficiency'),40);
const travelIds=()=>Array.from(run('refinementCandidates().map(x=>x.offer.id)'));
assert.match(run('apply()'),/id="travelSort"/);
assert(!travelIds().some(id=>[8003,8004,8602,8815].includes(id)));
assert(run('reviewedCatalog.filter(o=>[8501,8405,8011,8015,8303,8603].includes(o.id)).every(travelEligible)'));
assert(!run('reviewedCatalog.filter(o=>[7001,7002,7302,8003,8004,8602,8815].includes(o.id)).some(travelEligible)'));
// Freeze the comparison amounts independently of future offer changes.
context.travelFixtures=[[8011,40000,1000],[8303,20000,500],[8015,45000,1000],[8603,20000,1000]].map(([id,bonus,spend])=>({
  offer:{...context.reviewedCatalog.find(o=>o.id===id),bonus,spend,af:0,firstYearAnnualFee:0},fit:{score:0}
}));
assert.deepEqual(Array.from(run("rankTravel(travelFixtures,'overall').map(x=>x.offer.id)")),[8011,8015,8303,8603]);
assert.equal(run("rankTravel(travelFixtures,'efficiency')[0].offer.id"),8011);
assert.equal(run("rankTravel(travelFixtures,'categoryRewards')[0].offer.id"),8603);
assert.equal(run("travelMetrics({...connect,firstYearAnnualFee:95}).overall"),65);
assert.equal(run("travelMetrics({...connect,spend:0}).efficiency"),null);
run("data.profile.simpleGoal='cash';data.profile.interests=['cash']");
assert(!run('apply()').includes('id="travelSort"'));
