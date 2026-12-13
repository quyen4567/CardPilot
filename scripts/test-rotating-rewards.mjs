import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const script=html.split('<script>')[1].split('</script>')[0].replace(/bootstrap\(\);\s*$/,'');
const catalog=JSON.parse(fs.readFileSync(new URL('../cards.json',import.meta.url),'utf8'));
const rotating=catalog.cards.filter(card=>[8004,8802].includes(card.id));

function harness(){
  const el={classList:{toggle(){}}};
  let now=new Date(2026,11,31,23,59,59,999);
  let timer, delay, visibilityChange;
  const context=vm.createContext({
    console,
    Date:class extends Date {
      constructor(...args){super(...(args.length?args:[+now]));}
    },
    document:{documentElement:el,querySelector:()=>el,querySelectorAll:()=>[],visibilityState:'visible',
      addEventListener(name,callback){if(name==='visibilitychange')visibilityChange=callback;}},
    localStorage:{getItem:()=>null,setItem(){}},
    setTimeout(callback,wait){timer=callback;delay=wait;return 1;},
    clearTimeout(){},
    card:{
      name:'Synthetic rotating card',issuer:'Fixture',categoryCashBackType:'rotating',
      categoryCashBackRate:5,catchAllCashBackRate:1,categoryCashBackCapNote:'Up to $1,500 combined.',
      rotatingCashBackQuarters:[
        {start:'2026-10-01',end:'2026-12-31',categories:'Holiday books'},
        {start:'2027-01-01',end:'2027-03-31',categories:'Winter clothes',activationNote:'Activate Dec 1.',exclusions:'Outlet stores excluded.'}
      ]
    },
  });
  vm.runInContext(script,context);
  return {context,run:code=>vm.runInContext(code,context),setDate(value){now=value;},
    timer:()=>timer(),delay:()=>delay,show:()=>visibilityChange()};
}

test('local Dec 31 and Jan 1 switch category descriptions in details and previews',()=>{
  const {run,setDate}=harness();
  run("data.profile.simpleGoal='cash'");
  assert.match(run('categoryCashBackText(card)'),/Holiday books/);
  assert.doesNotMatch(run('earningPreview(card)'),/Winter clothes/);
  setDate(new Date(2027,0,1));
  assert.doesNotMatch(run('categoryCashBackText(card)'),/Holiday books/);
  assert.match(run('earningPreview(card)'),/Winter clothes/);
  assert.match(run('categoryCashBackText(card)'),/Winter clothes.*Activate Dec 1.*\$1,500.*Outlet stores excluded/);
});

test('legacy cache and periods with no verified category use generic program terms',()=>{
  const {run,setDate}=harness();
  run(`delete card.rotatingCashBackQuarters;
    card.currentQuarterCategories='Q4 2026: Holiday books';
    card.currentQuarterEnd='2026-12-31';
    card.categoryCashBackCapNote='Up to $1,500 combined. Q4 2026: Holiday books.';
    card.categoryCashBackNote='5% on Holiday books';`);
  assert.match(run('categoryCashBackText(card)'),/Holiday books/);
  setDate(new Date(2027,0,1));
  assert.doesNotMatch(run('categoryCashBackText(card)'),/Holiday books|Q4/);
  assert.doesNotMatch(run('categoryCashBackRate(card).note'),/Holiday books/);
  assert.match(run('categoryCashBackText(card)'),/Check the issuer.*\$1,500/);
  assert.equal(run('categoryCashBackRate(card).effective'),5);
  assert.equal(run('catchAllCashRate(card).effective'),1);
});

test('Q1 remains visible through March 31 and expires before any Q2 data exists',()=>{
  const {run,setDate}=harness();
  setDate(new Date(2027,2,31,23,59,59,999));
  assert.match(run('categoryCashBackText(card)'),/Winter clothes/);
  setDate(new Date(2027,3,1));
  assert.doesNotMatch(run('categoryCashBackText(card)'),/Winter clothes|Outlet stores/);
  assert.match(run('categoryCashBackText(card)'),/Check the issuer/);
});

test('an open page refreshes at midnight and when returning to a suspended tab',()=>{
  const {context,run,setDate,timer,delay,show}=harness();
  const renders=[];
  context.record=html=>renders.push(html);
  run('data.offers=[card];render=()=>record(categoryCashBackText(card));watchRotatingCashBackQuarter()');
  assert.equal(delay(),1);
  assert.deepEqual(renders,[]);
  setDate(new Date(2027,0,1));
  timer();
  assert.match(renders[0],/Winter clothes/);
  show();
  assert.equal(renders.length,1);
  setDate(new Date(2027,3,1,12));
  show();
  assert.match(renders[1],/Check the issuer/);
});

test('both catalog cards switch terms and retain category and catch-all ranking inputs',()=>{
  const {context,run,setDate}=harness();
  run("data.profile.interests=['cash'];data.profile.subInterests={cash:['highrate']}");
  for(const card of rotating){
    context.card=card;
    const discover=card.issuer==='Discover';
    setDate(new Date(2026,11,31,23,59,59,999));
    const getRates=()=>run('JSON.stringify([categoryCashBackRate(card).effective,catchAllCashRate(card).effective,cashBackRateScore(card).score])');
    const before=getRates();
    assert.deepEqual(JSON.parse(before),discover?[10,2,24]:[5,1,21]);
    assert.match(run('categoryCashBackText(card)'),discover?/restaurants, entertainment and utilities/:/American Red Cross/);
    setDate(new Date(2027,0,1));
    assert.equal(getRates(),before);
    assert.equal(run('catchAllCashRate(card).base'),1);
    assert.equal(run('categoryCashBackRate(card).statedRate'),5);
    assert.match(run('categoryCashBackText(card)'),discover?/department stores/:/top streaming services/);
    assert.doesNotMatch(run('categoryCashBackText(card)'),/American Red Cross|restaurants, entertainment and utilities/);
    if(discover){
      assert.match(run('categoryCashBackText(card)'),/eligible new cardholders.*after the first year/);
      assert.match(run('catchAllCashRate(card).note'),/eligible new cardholders/);
      assert.match(run('catchAllCashText(card)'),/Cash back everywhere:<\/b> 1%.*2% effective first-year/);
    }
  }
});

test('fixed categories ignore the rotating calendar',()=>{
  const {run}=harness();
  run("card.categoryCashBackType='fixed';card.categoryCashBackCategory='Fuel';card.categoryCashBackNote='Custom fuel note';");
  assert.match(run('categoryCashBackText(card)'),/Fuel/);
  assert.equal(run('categoryCashBackRate(card).note'),'Custom fuel note');
});
