import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {fetchCard,normalize} from './check-offers.mjs';
import {checkBenefits,welcomeBenefits,benefitReviewRequired} from './welcome-benefits.mjs';
import {addFieldDiagnostics} from './offer-field-report.mjs';
import {ownerQueue} from './offer-owner-review.mjs';

const cards=JSON.parse(fs.readFileSync(new URL('../cards.json',import.meta.url))).cards;
const card=id=>cards.find(c=>c.id===id);
const date='2026-12-25';
const check=(id,text,day=date)=>checkBenefits(card(id),text,card(id).issuerUrl,day);
const status=(id,text)=>check(id,text).fields[0]?.status;
for(const c of cards){
  const items=welcomeBenefits(c);
  assert.equal(new Set(items.map(i=>i.id)).size,items.length);
  for(const item of items) assert(item.amount>0 && item.unit,c.name);
  if(c.additionalBonus || c.bonusCashExtra || c.welcomeFreeNights || c.additionalBiltCash)
    assert(items.length,c.name);
}

const current=card(8302);
const old={...current,...current.previousOfferSnapshot,firstYearAnnualFee:undefined};
const base='Venture Rewards Earn 75,000 bonus miles once you spend $4,000 on purchases within the first 3 months from account opening. $95 annual fee.';
const promo=' Plus a $300 restricted stays credit in the first year.';
const oldCheck=text=>checkBenefits(old,text,old.issuerUrl,date);
assert.equal(oldCheck(base).fields[0].status,'missing');
assert.equal(oldCheck(base+promo).fields[0].status,'match');
assert.equal(oldCheck(base+promo.replace('300','200')).fields[0].status,'differs');
assert.equal(oldCheck(base+' $300 annual travel credit.').fields[0].status,'missing');
assert.equal(oldCheck(base+' Previous offer expired.'+promo).fields[0].status,'missing');
assert.equal(welcomeBenefits(current).length,0);
assert.equal(check(8302,base+promo).fields[0].status,'new_candidate');
assert.equal(check(8302,base+' Plus a $200 statement credit.').fields[0].status,'new_candidate');
assert.equal(check(8302,base+' Plus a $300 annual travel credit.').fields.length,0);
assert.equal(check(8302,base+' Plus a $300 travel credit each year.').fields.length,0);
assert.equal(check(8202,'Citigold relationship plus a $145 statement credit').fields.length,0);
assert.equal(check(8802,'Earn a $200 bonus statement credit').fields.length,1);
assert.equal(status(8802,'Earn a $200 bonus statement credit'),'missing');
assert.equal(status(8802,'Dollar-for-dollar match of all the cash back at the end of your first year.'),'match');
assert.equal(status(8817,'50,000 points and Gold status after $4,000 in your first 90 days.'),'missing');
assert.equal(status(8817,'Upon approval $300 of Bilt Cash.'),'match');
assert.equal(card(8817).bonusCashExtra,0);
assert.equal(status(8011,'Earn 40,000 miles after spending $1,000.'),'missing');
assert.equal(status(8011,'10,000 bonus miles after you add an authorized user in the first 3 months.'),'match');
assert.equal(status(8011,'10,000 bonus miles after you add an authorized user in the first 6 months.'),'differs');
assert.equal(status(8704,'Also earn 45,000 bonus points after spending $750 at Hotels by Wyndham in 180 days.'),'differs');
assert.equal(status(8704,'Also earn 55,000 bonus points after spending $500 at Hotels by Wyndham in 180 days.'),'differs');
const bevy='150K Bonus Points plus a $250 statement credit after you spend $5K within the first 6 months.';
assert.equal(status(8112,bevy.replace('$5K','$6K')),'differs');
assert.equal(status(8112,'150K bonus points plus a $250 statement credit.'),'missing');
assert.equal(status(8817,'First, $300 in Bilt Cash is deposited upon approval.'),'match');
assert.equal(status(8112,bevy),'match');
assert.equal(status(8112,'150,000 Bonus Points. $250 annual fee.'),'missing');
assert.equal(check(8112,bevy,'2027-01-14').fields[0].status,'date_review');
assert.equal(status(8112,bevy+' Offer ends 1/10/27.'),'date_review');
assert.equal(status(8109,'Earn 70,000 bonus points.'),'missing');
assert.equal(status(8109,'Earn a Free Night Reward + 70,000 bonus points.'),'match');
assert.equal(status(8109,'Earn 2 free night rewards.'),'differs');
const vx='First 4 months: earn 150K miles when you spend $40K, plus another 150K miles when you spend $120K. $300 annual travel credit, plus earn a limited-time $1,000 travel credit for bookings through Capital One Business Travel when you spend $120K in your first 4 months.';
assert.deepEqual(check(7201,vx).issues,[]);
assert.equal(check(7201,vx.replace('$1,000','$1,300')).fields[1].status,'differs');
assert.equal(checkBenefits(card(7201),vx,card(7201).issuerUrl+'?alt',date).fields[0].status,'source_review');
assert.equal(check(8016,'Earn 3 Free Night Awards. Each Free Night Award valued up to 50,000 points. Special offer through 6/30/2027: Get up to $100 in statement credits after spending $500 on eligible airline purchases. $50 in statement credits semi-annually.').issues.length,0);

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'cardimize-benefits-'));
const originalFetch=globalThis.fetch;
const render=process.env.CARDPILOT_RENDERED_FALLBACK;
delete process.env.CARDPILOT_RENDERED_FALLBACK;
try {
  const run=async(text,http=200)=>{
    globalThis.fetch=async url=>({url,status:http,text:async()=>text});
    return fetchCard(old);
  };
  const missing=await run(base);
  assert.equal(missing.detectedOffer.confidence,'high');
  assert.equal(missing.status,'needs_review');
  assert.equal(addFieldDiagnostics(missing,old,normalize).fieldVerification.queue,'additional_terms_review');
  const changed=addFieldDiagnostics(await run(base+promo.replace('300','200')),old,normalize);
  assert.equal(ownerQueue(old,changed,changed.checkedAt),'material_discrepancy');
  const ok=await run(base+promo);
  assert.equal(ok.status,'verified');
  assert.equal(benefitReviewRequired(old,ok),false);
  const blocked=await run('',403);
  assert.equal(blocked.status,'blocked_by_issuer');
  for(const row of [blocked,changed,missing,{...missing,status:'verified'},
    {...ok,benefitVerification:undefined},{...ok,benefitVerification:{fields:[]}},
    {...ok,detectedOffer:{...ok.detectedOffer,changed:true,bonus:90000}}]){
    const catalog={cards:[old],catalogVersion:'fixture'};
    fs.writeFileSync(path.join(dir,'cards.json'),JSON.stringify(catalog));
    fs.writeFileSync(path.join(dir,'offer-report.json'),JSON.stringify({
      catalogVersion:'fixture',checkedAt:new Date().toISOString(),results:[row]}));
    execFileSync(process.execPath,[fileURLToPath(new URL('./auto-update-offers.mjs',import.meta.url))],{cwd:dir});
    assert.equal(fs.readFileSync(path.join(dir,'cards.json'),'utf8'),JSON.stringify(catalog));
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'auto-update-report.json'))).needsHumanReview,1);
  }
} finally {
  globalThis.fetch=originalFetch;
  if(render!==undefined) process.env.CARDPILOT_RENDERED_FALLBACK=render;
  fs.rmSync(dir,{recursive:true,force:true});
}
console.log('Supplementary welcome benefit checks passed.');
