import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const script=html.split('<script>')[1].split('</script>')[0].replace(/bootstrap\(\);\s*$/,'');
let saved,fail=false;
const el={classList:{add(){},remove(){},toggle(){}},addEventListener(){},style:{}};
const context=vm.createContext({console,Date,Intl,URL,Set,Map,JSON,Math,Number,String,Array,Object,
 document:{documentElement:el,querySelector:()=>el,querySelectorAll:()=>[],getElementById:()=>el},
 localStorage:{getItem:()=>null,setItem:(_,v)=>{if(fail)throw Error('full');saved=v;}},
 window:{},navigator:{},alert(){},setTimeout,clearTimeout});
vm.runInContext(script,context);
const run=code=>vm.runInContext(code,context);
// Review dates are calendar dates in the browser's local timezone.
const now=new Date();
const today=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
context.card={id:9991,issuer:'Fixture',name:'Fixture',type:'Personal',status:'open',bonus:500,unit:'cash',spend:3000,spendPeriod:'3 months',af:95,verified:true,verifiedDate:today,issuerUrlVerified:today,issuerUrl:'https://issuer.example/card'};
context.date=today;
run('data.profile={};data.offers=[card]');
assert.equal(run('keeperValue(card).usable'),0);
assert.equal(run('keeperValue(card).net'),-95);
assert.equal(run('saveKeeperCredit(card.id,60)'),true);
assert.equal(JSON.parse(saved).profile.keeperCredits['9991'],60);
assert.equal(run('keeperValue(card).net'),-35);
assert.match(run('keeperDetailsHTML(card)'),/Annual fee still to justify: \$35/);
assert.equal(run('saveKeeperCredit(card.id,-1)'),false);
assert.equal(run('saveKeeperCredit(card.id,Infinity)'),false);
fail=true;assert.equal(run('saveKeeperCredit(card.id,90)'),false);fail=false;
assert.equal(run('keeperValue(card).usable'),60,'Failed saves do not change the estimate');
const netBefore=run('bonusNetForRanking(card).low');
run('saveKeeperCredit(card.id,300)');
assert.equal(run('bonusNetForRanking(card).low'),netBefore,'Coupons do not enter welcome-bonus economics');
assert.match(run('keeperExplanation(card)'),/cover the annual fee/);
run(`card.hotTips=[{text:'Rakuten may offer an extra',url:'https://rakuten.com/',reviewedDate:date}];`);
assert.match(run('cardHotTipsHTML(card)'),/Hot tip/);
const rendered=run('calmOfferCard({offer:card,fit:{reasons:[],cautions:[]}},1)');
assert.doesNotMatch(rendered.split('<details class="calm-details">')[0],/Rakuten|Hot tip|keeper-credit/);
assert.match(rendered.split('<details class="calm-details">')[1],/Rakuten|Hot tip/);
assert.equal(run('cardHotTipsHTML({...card,hotTips:[{text:"bad",url:"javascript:alert(1)",reviewedDate:date}]})'),'');
assert.equal(run('cardHotTipsHTML({...card,hotTips:[{text:"stale",url:"https://rakuten.com/",reviewedDate:"2020-01-01"}]})'),'');
run(`card.partnerOffer={type:'affiliate',url:'https://partner.example/apply',verifiedDate:date,eligibilityEquivalent:true,terms:{bonus:card.bonus,unit:card.unit,spend:card.spend,spendPeriod:card.spendPeriod,af:card.af}}`);
assert.match(run('issuerLinkHTML(card)'),/sponsored noopener noreferrer/);
assert.match(run('issuerLinkHTML(card)'),/may receive compensation/);
assert.match(run('issuerLinkHTML(card)'),/View issuer offer directly/);
for(const change of ["type:'other'","url:'javascript:alert(1)'","url:'https://name:secret@partner.example/'","verifiedDate:'2020-01-01'","verifiedDate:'2099-01-01'","eligibilityEquivalent:false","terms:{...card.partnerOffer.terms,bonus:400}","terms:{...card.partnerOffer.terms,spend:5000}","terms:{...card.partnerOffer.terms,af:195}"]){
 assert.doesNotMatch(run(`issuerLinkHTML({...card,partnerOffer:{...card.partnerOffer,${change}}})`),/partner.example|Apply — partner/);
}
assert.equal(run('bonusNetForRanking(card).low'),netBefore,'Paid links and tips never affect bonus value');
run("data.profile.refineRank='keeper';confirmedMatchingOffers=()=>[{offer:card},{offer:{...card,id:9992,af:0}}]");
assert.deepEqual(Array.from(run('refinementCandidates()'),x=>x.offer.id),[9991,9992]);
run('data.profile.keeperCredits={}');
assert.deepEqual(Array.from(run('refinementCandidates()'),x=>x.offer.id),[9992,9991]);
console.log('Consumer details, keeper credits, safe paid destinations and ranking isolation checks passed.');

// Universal consumer disclosures are independent of card type and monetization.
assert.match(html.replace(/<[^>]+>/g,''),/Let your next credit card do something useful\./);
assert.match(html,/class="consumer-policies"/);
for(const policy of ['Terms of Use','Privacy Policy','Affiliate Disclosure','Editorial Policy','Responsible Credit Use']) assert.ok(html.includes(policy));
assert.match(run('issuerLinkHTML(card)'),/Offers may change or be personalized/);
assert.match(run('issuerLinkHTML(card)'),/pay your full statement balance on time/);
assert.match(run('issuerLinkHTML({...card,partnerOffer:null})'),/Verify terms with the issuer before applying/);
assert.doesNotMatch(run('issuerLinkHTML({...card,verified:false})'),/Last verified:/);
