import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const script=html.split('<script>')[1].split('</script>')[0].replace(/bootstrap\(\);\s*$/,'');
const NativeDate=Date;
let now='2026-12-21T12:00:00';
class Clock extends NativeDate {
  constructor(...args){super(...(args.length?args:[now]));}
  static now(){return new NativeDate(now).getTime();}
}
const el={classList:{add(){},remove(){},toggle(){}},addEventListener(){},style:{}};
const context=vm.createContext({console,Date:Clock,Intl,URL,Set,Map,JSON,Math,Number,String,Array,Object,
 document:{documentElement:el,querySelector:()=>el,querySelectorAll:()=>[],getElementById:()=>el},
 localStorage:{getItem:()=>null,setItem(){}},window:{},navigator:{},alert(){},setTimeout,clearTimeout});
vm.runInContext(script,context);
const run=code=>vm.runInContext(code,context);
const catalog=JSON.parse(fs.readFileSync(new URL('../cards.json',import.meta.url),'utf8')).cards;
context.hyatt=catalog.find(c=>c.id===8012);
context.flex=catalog.find(c=>c.id===8004);
run('data.profile={};data.cards=[]');
for(const [id,bonus,spend,af] of [[8005,50000,1000,99],[8006,55000,1500,149],[8007,60000,2000,229]]){
 const c=catalog.find(c=>c.id===id);
 assert.deepEqual([c.bonus,c.spend,c.spendPeriod,c.af],[bonus,spend,'3 months',af]);
 assert(c.previousOfferSnapshot.bonus>c.bonus);
}
assert.equal(run('pointsWelcomeBonus(hyatt)'),30000);
assert.equal(context.hyatt.promotionalEarning.incrementalBonusPointsAtCap,15000);
assert.equal(run('welcomeBonusValues(hyatt).low'),450,'Fixed bonus excludes ordinary and conditional spending earnings');
assert.equal(run('bonusEligibilityInfo(hyatt).likely'),false);
run("data.cards=[{name:hyatt.name,holdingStatus:'current'}]");
assert.equal(run('bonusEligibilityInfo(hyatt).likely'),true);
for(const [received,likely,review] of [['2024-12-22',true,false],['2024-12-21',true,false],['2024-12-20',false,false],['',false,true],['2027-01-01',false,true],['2026-02-30',false,true]]){
 context.received=received;
 run("data.cards=[{name:hyatt.name,holdingStatus:'previous',bonusReceived:'yes',bonusReceivedDate:received}]");
 assert.equal(run('bonusEligibilityInfo(hyatt).likely'),likely,received);
 assert.equal(run('bonusEligibilityInfo(hyatt).needsReview'),review,received);
}
run("data.cards=[{name:hyatt.name,holdingStatus:'previous',bonusReceived:'no'}]");
assert.equal(run('bonusEligibilityInfo(hyatt).likely'),false,'Prior ownership alone does not disqualify');
assert.match(run('categoryCashBackRate(flex).category'),/dining/);
assert.doesNotMatch(run('categoryCashBackRate(flex).category'),/streaming|gas stations/);
assert.match(run('rotatingCalendarHTML(flex)'),/Upcoming: 2027-01-01/);
assert.match(run('rotatingCalendarHTML(flex)'),/Activation closed/);
for(const [date,match] of [['2027-01-01',/streaming/],['2027-03-31',/streaming/],['2027-04-01',/gas stations/],['2027-06-30',/gas stations/]]){
 now=date+'T00:01:00';
 assert.match(run('categoryCashBackRate(flex).category'),match,date);
 assert.equal(run('categoryCashBackRate(flex).effective'),5,'5% is the total, not 5% plus base');
}
now='2027-03-15T12:00:00';
assert.match(run('rotatingCalendarHTML(flex)'),/Activation closed; the rate applies only if you already activated/);
assert.match(run('rotatingCalendarHTML(flex)'),/Upcoming: 2027-04-01/);
now='2027-07-01T00:01:00';
assert.equal(run('categoryCashBackRate(flex)'),null,'Expired calendars cannot imply current category rewards');
assert.match(run('rotatingCalendarHTML(flex)'),/fresh issuer check/);
assert.equal(run('catchAllCashRate(flex).effective'),1,'Base earning survives an expired calendar');
console.log('December offer, Hyatt eligibility and quarterly rollover tests passed.');
