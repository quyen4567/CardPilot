import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const script=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8')
  .split('<script>')[1].split('</script>')[0].replace(/bootstrap\(\);\s*$/,'');
const NativeDate=Date;
let now=new NativeDate(2026,10,26,0,5).getTime();
class TestDate extends NativeDate {
  constructor(...args){super(...(args.length?args:[now]));}
  static now(){return now;}
}

const legacy={
  id:10,name:'Atmos fare & "guest"',kind:'companion',program:'Atmos',
  value:'Keep this <note>',expires:'2027-04-30',extra:'Retained'
};
const expired={...legacy,id:20,name:'Expired fare',expires:'2026-11-25',companionType:'single'};
const fixture={
  id:1,issuer:'Fixture',name:'Atmos companion card',type:'Personal',tags:['airline'],
  bonus:20000,unit:'miles',af:95,spend:1000,spendPeriod:'3 months',verified:true,
  verifiedDate:'2026-11-26',issuerUrl:'https://issuer.example/card',issuerUrlVerified:true,offerState:'verified-current'
};

let persisted=JSON.stringify({
  profile:{interests:['airline'],subInterests:{airline:['companion']},onboardingVersion:'10.8'},
  benefits:[legacy,expired],cards:[],expenses:[],offers:[],savedCardIds:['20']
});
let confirmRemoval=false;
let failStorage=false;
let alerts=0;
function boot(){
  const fields=new Map();
  const element={classList:{add(){},remove(){},toggle(){}},style:{},addEventListener(){}};
  const field=key=>{
    if(!fields.has(key))fields.set(key,{value:'',innerHTML:'',focus(){}});
    return fields.get(key);
  };
  const context=vm.createContext({
    console,Date:TestDate,URL,fixture,window:{},navigator:{},setTimeout,clearTimeout,
    document:{documentElement:element,querySelector:field,querySelectorAll:()=>[],getElementById:()=>element},
    localStorage:{
      getItem:()=>persisted,
      setItem(key,value){assert.equal(key,'cardpilotData');if(failStorage)throw Error('Storage denied');persisted=value;}
    },
    confirm:()=>confirmRemoval,alert:()=>{alerts++;}
  });
  vm.runInContext(script,context);
  const run=expression=>vm.runInContext(expression,context);
  run('render=()=>{}');
  return {run,field};
}
const saved=()=>JSON.parse(persisted);
let app=boot();
const run=expression=>app.run(expression);
const score=()=>run('offerFit(fixture).score');

assert.deepEqual(saved().benefits,[legacy,expired],'Loading must preserve both legacy rows');
assert.equal(run('daysTo("2026-11-25")'),-1,'Yesterday is expired just after local midnight');
assert.equal(run('daysTo("2026-11-26")'),0,'Today has zero calendar days remaining');
assert.equal(run('daysTo("2027-04-30")'),155);
assert(Number.isNaN(run('daysTo("2027-02-30")')));
assert.equal(run('benefitIsActive({expires:""})'),false);
assert.equal(run('activeCompanionBenefits().map(b=>b.id).join()'),'10');
assert.match(run('benefits()'),/type unspecified/);
assert.match(run('benefits()'),/Keep this &lt;note&gt;/);
run('showBenefitForm(0)');
assert.match(app.field('#addBenefitBox').innerHTML,/Atmos fare &amp; &quot;guest&quot;/);

const withLegacy=score();
assert.match(run('offerFit(fixture).cautions.join()'),/155 more days/);
const saveForm=(index,{name,type,program='',note='',expires=''})=>{
  for(const [id,value] of Object.entries({bn:name,bk:type,bp:program,bv:note,be:expires}))app.field('#'+id).value=value;
  run(`saveBenefit(${index})`);
};
saveForm(0,{name:'  Atmos updated  ',type:'single',program:legacy.program,note:legacy.value,expires:legacy.expires});
assert.deepEqual(saved().benefits[0],{...legacy,name:'Atmos updated',companionType:'single'});
assert.equal(score(),withLegacy);
assert.match(run('benefits()'),/Mark redeemed/);

run('toggleBenefitRedemption(0)');
assert.equal(saved().benefits[0].redeemed,true);
assert.equal(run('activeCompanionBenefits().length'),0);
assert.match(run('benefits()'),/Redeemed/);
const withoutOverlap=score();
assert.equal(withoutOverlap-withLegacy,28,'Removing the -16 overlap penalty restores the +12 preference boost');
assert.doesNotMatch(run('offerFit(fixture).cautions.join()'),/155 more days/);
app=boot();
assert.equal(score(),withoutOverlap,'Redemption persists after reload');
assert.deepEqual(saved().savedCardIds,['20']);

saveForm(0,{name:'Atmos updated',type:'single',program:legacy.program,note:'Updated note',expires:'2026-11-26'});
assert.equal(saved().benefits[0].redeemed,true,'Editing a redeemed fare keeps it redeemed');
assert.equal(score(),withoutOverlap);
run('toggleBenefitRedemption(0)');
assert.equal(run('activeCompanionBenefits()[0].id'),10);
assert.equal(score(),withoutOverlap-6,'A fare expiring today gets the existing replacement score');
now=new NativeDate(2026,10,26,23,59).getTime();
assert.equal(run('activeCompanionBenefits().length'),1,'Expiration includes the full local day');
now=new NativeDate(2026,10,27,0,0).getTime();
assert.equal(run('activeCompanionBenefits().length'),0);
assert.equal(score(),withoutOverlap,'An expired fare scores the same as no tracked benefit');

saveForm(null,{name:'Southwest Companion Pass',type:'reusable',program:'Southwest',expires:'2027-12-31'});
assert.equal(run('activeCompanionBenefits()[0].name'),'Southwest Companion Pass');
assert.doesNotMatch(run('benefitRow(data.benefits[2],2)'),/Mark redeemed|Undo redemption/);
run('toggleBenefitRedemption(2)');
assert.equal(run('activeCompanionBenefits().length'),1,'A reusable pass remains active after use');

run('removeBenefit(2)');
assert.equal(saved().benefits.length,3,'Canceling removal preserves the pass');
confirmRemoval=true;
failStorage=true;
run('removeBenefit(2)');
assert.equal(run('activeCompanionBenefits().length'),1,'A storage failure leaves the pass active');
assert.equal(saved().benefits.length,3);
assert.equal(alerts,1);
failStorage=false;
run('removeBenefit(2)');
assert.deepEqual(saved().benefits.map(b=>b.id),[10,20],'Removing a row preserves the other entries');
assert.equal(score(),withoutOverlap);
console.log('Benefit regression checks passed: legacy data, edits, redemption and undo, expiration, reusable passes, removal, storage failure, and scoring.');

// Recurring credits and older general benefits share the real app persistence layer.
now=new NativeDate(2026,11,6,12).getTime();
assert.doesNotMatch(run('benefits()'),/Balance unconfirmed/,'Templates do not create trackers');

saveForm(null,{name:'Older general credit',type:'general',expires:'2026-12-31'});
assert.match(run('benefitRow(data.benefits[2],2)'),/Mark redeemed/);
run('toggleBenefitRedemption(2)');
saveForm(2,{name:'Older general credit edited',type:'general',expires:'2027-01-01'});
assert.equal(saved().benefits[2].redeemed,true);
run('toggleBenefitRedemption(2)');
assert.equal(saved().benefits[2].redeemed,false);

function assertPeriod(cadence,date,expected){
  const result=run(`creditPeriod({cadence:${JSON.stringify(cadence)}},${JSON.stringify(date)})`);
  assert.equal([result.start,result.deadline].join(),expected);
}
assertPeriod('monthly','2028-02-29','2028-02-01,2028-02-29');
assertPeriod('quarterly','2027-01-01','2027-01-01,2027-03-31');
assertPeriod('semiannual','2027-06-30','2027-01-01,2027-06-30');
assertPeriod('annual','2027-12-31','2027-01-01,2027-12-31');
assert.equal(run('creditOpenPeriods({cadence:"annual",end:"2026-12-05"},"2026-12-06").length'),0);
assert.equal(run(`creditOpenPeriods({cadence:'semiannual',extraDays:15},'2027-01-15')
  .map(period=>period.deadline).join()`),'2027-01-15,2027-07-15','TravelBank windows can overlap');
assert.equal(run(`creditOpenPeriods({cadence:'semiannual',extraDays:15},'2027-01-16')
  .map(period=>period.start).join()`),'2027-01-01');

const creditFields=values=>{
  for(const [id,value] of Object.entries(values))app.field('#'+id).value=value;
};
creditFields({creditName:'Hilton credit',creditProgram:'Amex',creditUnit:'usd',creditCap:'50',
  creditCadence:'quarterly',creditExtraDays:'0',creditEnd:'',creditNote:'<private>'});
run('saveCredit(null,null)');
assert.match(run('benefits()'),/Balance unconfirmed/);
assert.match(run('benefits()'),/&lt;private&gt;/);
assert.equal(saved().benefits[3].cap,5000);
assert.equal(run('activeCompanionBenefits().length'),0);

const logCredit=(mode,amount,date='2026-12-06',period='2026-10-01')=>{
  run(`saveCreditLog(3,${JSON.stringify(period)},{elements:${JSON.stringify({
    mode:{value:mode},amount:{value:amount},date:{value:date},note:{value:'Test entry'}
  })}})`);
};
logCredit('use','5.43','2026-12-04');
assert.match(run('benefits()'),/Balance unconfirmed/,'Partial logging does not establish an unknown baseline');
logCredit('balance','44.57','2026-12-05');
logCredit('use','10.02');
assert.match(run('benefits()'),/\$34\.55 left/);
logCredit('use','34.56');
logCredit('use','0.001');
logCredit('use','5','2026-12-07');
logCredit('balance','40','2026-12-04');
assert.equal(saved().benefits[3].entries.length,3,'Reject overdraw, fractions of cents, future and out-of-order entries');
assert.equal(run('creditReadAmount("1.5","uses")'),null);
assert.equal(run('creditReadAmount("2","uses")'),2);
const beforeFailure=structuredClone(saved().benefits[3]);
failStorage=true;
logCredit('use','1');
assert.deepEqual(saved().benefits[3],beforeFailure);
assert.match(run('benefits()'),/\$34\.55 left/);
failStorage=false;

creditFields({creditName:'Hilton December',creditProgram:'Amex Business Platinum',creditUnit:'uses',
  creditCap:'60',creditCadence:'monthly',creditExtraDays:'5',creditEnd:'2026-12-06',creditNote:'Revised'});
run('saveCredit(3,null)');
assert.deepEqual(saved().benefits[3],{...beforeFailure,name:'Hilton December',program:'Amex Business Platinum',value:'Revised'});
logCredit('full','');
assert.match(run('benefits()'),/\$0 left/);
assert.match(run('benefits()'),/Marked fully used/);
run('setCreditArchived(3,true)');
assert.match(run('benefits()'),/Ended and archived/);
app=boot();
assert.equal(saved().benefits[3].entries.length,4);
run('setCreditArchived(3,false)');
assert.match(run('benefits()'),/\$0 left/);

now=new NativeDate(2027,0,1,0,1).getTime();
assert.match(run('benefits()'),/Balance unconfirmed/,'A new quarter starts with an unchecked balance');
assert.doesNotMatch(run('creditPeriodRow(data.benefits[3],3,creditOpenPeriods(data.benefits[3],creditToday())[0])'),/\$0 left/);
assert.match(run('creditHistory(data.benefits[3],3)'),/\$0 left/,'Past history still shows its own final balance');
assert.match(run('benefits()'),/History \(4\)/);
logCredit('balance','50','2027-01-01','2027-01-01');
assert.match(run('benefits()'),/\$50 left/);
assert.equal(saved().benefits[3].entries.length,5,'A new quarter preserves prior activity');
console.log('Recurring credit checks passed: optional tracking, all cadences, overlap, expiration, partial and full use, validation, persistence, archive, and rollover.');
const otherTab=saved();
otherTab.benefits[3].entries.push({period:'2027-01-01',mode:'use',amount:500,date:'2027-01-01'});
persisted=JSON.stringify(otherTab);
logCredit('use','6','2027-01-01','2027-01-01');
assert.deepEqual(saved().benefits,otherTab.benefits,'A stale tab must preserve newer entries');
assert.match(run('benefits()'),/\$45 left/,'A stale tab shows current activity before retry');

const januaryEntries=saved().benefits[3].entries.slice(4);
run('focusCreditHistory=()=>{}');
const fullEntryPosition=3;
const beforeCancel=saved().benefits;
confirmRemoval=false;
run(`undoCreditEntry(3,${fullEntryPosition})`);
assert.deepEqual(saved().benefits,beforeCancel,'Cancel keeps every history entry');
confirmRemoval=true;
failStorage=true;
run(`undoCreditEntry(3,${fullEntryPosition})`);
assert.deepEqual(saved().benefits,beforeCancel,'A failed storage write keeps every history entry');
assert.match(run('creditHistory(data.benefits[3],3)'),/Marked fully used/);
failStorage=false;
run(`undoCreditEntry(3,${fullEntryPosition})`);
assert.match(run('creditHistory(data.benefits[3],3)'),/\$34\.55 left/);
assert.deepEqual(saved().benefits[3].entries.slice(3),januaryEntries,'Undo does not alter the January entries');
assert.deepEqual(saved().benefits.slice(0,3),beforeCancel.slice(0,3),'Other benefits remain intact');
app=boot();
assert.match(run('creditHistory(data.benefits[3],3)'),/\$34\.55 left/,'Undo persists across reload');
const edit=(position,{date,period,amount})=>{
  run(`saveCreditEntryEdit(3,${position},{elements:${JSON.stringify({
    mode:{value:'use'},amount:{value:amount},date:{value:date},note:{value:'Corrected'},period:{value:period}
  })}})`);
};
run('focusCreditHistory=()=>{}');
edit(2,{date:'2027-01-01',period:'2027-01-01',amount:'7.50'});
assert.match(run('creditHistory(data.benefits[3],3)'),/\$44\.57 left/);
assert.equal(saved().benefits[3].entries.at(-1).period,'2027-01-01');
assert.deepEqual(saved().benefits[3].entries.slice(2,4),januaryEntries);
assert.match(run('creditHistory(data.benefits[3],3)'),/\$37\.50 left/,'A moved entry follows existing activity on the destination date');
console.log('Recurring correction checks passed: canceled and failed undo, recovery of prior-period balance, date correction, persistence, and unrelated activity preservation.');
