import fs from 'fs';
import {benefitReviewRequired} from './welcome-benefits.mjs';
import {normalize} from './check-offers.mjs';
import {sharedOfferSources,sourceKey} from './offer-source.mjs';

const catalogPath=process.argv[2]||'cards.json';
const reportPath=process.argv[3]||'offer-report.json';
const catalog=JSON.parse(fs.readFileSync(catalogPath,'utf8'));
const report=JSON.parse(fs.readFileSync(reportPath,'utf8'));
const today=new Date().toISOString().slice(0,10);
const byId=new Map((report.results||[]).map(r=>[String(r.id),r]));
const updates=[];
const reviews=[];
const catalogBefore=JSON.stringify(catalog);
const sharedSources=sharedOfferSources(catalog.cards||[]);
if(!Number.isFinite(Date.parse(report.checkedAt)) || Date.parse(report.checkedAt)>Date.now()+5*60*1000 || Date.now()-Date.parse(report.checkedAt)>24*60*60*1000 || report.catalogVersion!==catalog.catalogVersion) throw new Error('Offer report is stale or belongs to another catalog.');

function money(n){return Number(n).toLocaleString('en-US');}
function preservedMonitoringTerms(card){
  const base=[String(card.bonus),String(card.spend),String(card.af),card.spendPeriod||'',
    `${card.af} annual fee`,`annual fee ${card.af}`];
  if(Number(card.af)===0)base.push('no annual fee','0 annual fee');
  for(const label of ['cash back','cash rewards','points','miles','bonus points','bonus miles'])base.push(`${card.bonus} ${label}`);
  const old=new Set(base.map(normalize));
  return (card.monitorExpected||[]).filter(t=>!old.has(normalize(t)));
}
function expectedTerms(card,extra=[]){
  const terms=[];
  if(Number(card.bonus||0)>0) terms.push(money(card.bonus));
  if(Number(card.spend||0)>0) terms.push(money(card.spend));
  if(card.spendPeriod) terms.push(card.spendPeriod);
  if(Number(card.af||0)===0) terms.push('no annual fee'); else if(card.af!=null) terms.push(String(card.af));
  return [...new Set([...terms,...extra])];
}

for(const card of catalog.cards||[]){
  if(card.status==='closed-new')continue;
  const r=byId.get(String(card.id));
  if(!r||!card.issuerUrl){reviews.push({id:card.id,issuer:card.issuer,name:card.name,reason:'Issuer monitoring source is missing; offer needs source review.'});continue;}
  const d=r.detectedOffer;
  if(card.id===8704){
    const variants=[card,...(card.alternativeOffers||[])];
    if(r.source!=='wyndham-channels' || r.status!=='verified' || d?.confidence!=='high' || d.changed!==false ||
       variants.length!==2 || r.channels?.length!==2 || !variants.every((v,i)=>{
         const channel=r.channels[i];
         return channel?.url===v.issuerUrl && channel.pricingTermsUrl===v.pricingTermsUrl &&
           channel.issues?.length===0 && ['bonus','spend','spendPeriod','additionalBonus','additionalSpend','additionalSpendPeriod','af','firstYearAnnualFee']
             .every(k=>channel.detectedOffer?.[k]===v[k]);
       })){
      reviews.push({id:card.id,issuer:card.issuer,name:card.name,reason:r.issues?.join('; ')||'Check both Wyndham channels.'});
      continue;
    }
    for(const v of variants)v.verifiedDate=v.pricingTermsVerifiedDate=today;
  } else if(benefitReviewRequired(card,r)){
    // Protect both date renewal and replacement, including older report formats.
    reviews.push({id:card.id,issuer:card.issuer,name:card.name,
      reason:r.issues?.join('; ') || 'Supplementary welcome terms require owner review.',detectedOffer:d});
    continue;
  }
  if(card.offerMonitoring?.strategy==='fixed-disclosure' || card.offerMonitoring?.allowAutomaticUpdate===false){
    if(r.status!=='verified' || r.url!==card.offerSourceUrl || r.finalUrl!==r.url ||
       r.source!=='fixed-disclosure' || d?.confidence!=='high' || d.changed!==false ||
       ['bonus','unit','spend','spendPeriod','af'].some(k=>d[k]!==card[k]))
      reviews.push({id:card.id,issuer:card.issuer,name:card.name,reason:r.issues?.join('; ')||'Fixed disclosure requires review.',detectedOffer:d});
    continue;
  }
  if([card.issuerUrl,r.finalUrl].some(url=>sharedSources.has(sourceKey(url)))){
    reviews.push({id:card.id,issuer:card.issuer,name:card.name,
      reason:'Shared issuer page requires manual offer review.',detectedOffer:d});
    continue;
  }
  if(d?.confidence==='high' && (d.af!==card.af || (d.firstYearAnnualFee??null)!==(card.firstYearAnnualFee??null))){
    reviews.push({id:card.id,issuer:card.issuer,name:card.name,
      reason:'Ongoing and first-year annual fees require manual review when they differ from the catalog.',detectedOffer:d});
    continue;
  }
  if(r.status==='verified' && r.url===card.issuerUrl && d?.confidence==='high' && !d.changed){
    card.verified=true;
    card.verifiedDate=today;
    card.lastSuccessfulCheck=report.checkedAt;
    delete card.reviewReason;
    delete card.reviewOpenedDate;
    continue;
  }
  if(!d?.changed){if(r.status!=='verified')reviews.push({id:card.id,issuer:card.issuer,name:card.name,reason:(r.issues||[]).join('; ')||'Issuer offer could not be reconfirmed.'});continue;}
  const direct=!!card.issuerUrlVerified;
  const safe=d.confidence==='high' && d.spendPeriod && Number.isFinite(d.bonus) && Number.isFinite(d.spend) && d.bonus>0 && d.spend>0 && Number.isFinite(d.af) && direct && r.url===card.issuerUrl && r.httpStatus===200 && !/up to|targeted|personalized/i.test(String(card.offerType||'')+' '+String(card.offerState||''));
  if(!safe){ reviews.push({id:card.id,issuer:card.issuer,name:card.name,reason:'Detected change did not meet strict auto-update rules',detectedOffer:d}); continue; }
  // Do not auto-update tiered/multi-part or zero-offer structures.
  if(['up-to','qualifying-activities','personalized','split'].includes(card.offerRequirementType) || /statement credit|certificate|free night|\+ credit/i.test(card.unit||'') || (card.offerExpires && card.offerExpires<today) || Number(card.bonus||0)===0){ reviews.push({id:card.id,issuer:card.issuer,name:card.name,reason:'Complex offer structure requires review',detectedOffer:d}); continue; }
  const extraMonitoringTerms=preservedMonitoringTerms(card);
  if((r.missingTerms||[]).some(t=>extraMonitoringTerms.includes(t))){
    reviews.push({id:card.id,issuer:card.issuer,name:card.name,reason:'Additional monitored benefit or eligibility terms need review.',detectedOffer:d});continue;
  }
  const before={bonus:card.bonus,spend:card.spend,spendPeriod:card.spendPeriod,af:card.af};
  card.lastKnownOffer={...before,verifiedDate:card.verifiedDate,source:card.issuerUrl};
  card.bonus=d.bonus;
  card.spend=d.spend;
  card.spendPeriod=d.spendPeriod;
  delete card.reviewReason;
  delete card.reviewOpenedDate;
  card.verified=true;
  card.verifiedDate=today;
  card.offerState='verified-current';
  card.confidence='high';
  card.offerSourceUrl=card.issuerUrl;
  card.offerSourceCheckedDate=today;
  card.lastSuccessfulCheck=report.checkedAt;
  card.monitorExpected=expectedTerms(card,extraMonitoringTerms);
  card.offerNote=`Automatically verified on the issuer product page ${today}. Current public offer: ${money(card.bonus)} ${card.unit||'reward'} after ${money(card.spend)} in qualifying spend within ${card.spendPeriod}.${card.firstYearAnnualFee!=null && card.firstYearAnnualFee!==card.af?` Annual fee: $${money(card.firstYearAnnualFee)} the first year, then $${money(card.af)}.`:card.af===0?' No annual fee.':` Annual fee: $${money(card.af)}.`} Offers can vary by channel and change over time.`;
  updates.push({id:card.id,issuer:card.issuer,name:card.name,before,after:{bonus:card.bonus,spend:card.spend,af:card.af}});
}

if(JSON.stringify(catalog)!==catalogBefore){
  const stamp=new Date().toISOString();
  catalog.generatedAt=stamp;
  const base=today.replaceAll('-','');
  const old=String(catalog.catalogVersion||'');
  const suffix=(old.startsWith(today)?Number(old.split('.').pop()||0)+1:1);
  catalog.catalogVersion=`${today}.${suffix}`;
  fs.writeFileSync(catalogPath,JSON.stringify(catalog,null,2)+'\n');
}
const out={checkedAt:report.checkedAt,autoUpdated:updates.length,needsHumanReview:reviews.length,updates,reviews};
fs.writeFileSync('auto-update-report.json',JSON.stringify(out,null,2)+'\n');
console.log(JSON.stringify(out,null,2));
