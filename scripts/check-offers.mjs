import {checkBenefits} from './welcome-benefits.mjs';
import {monitorWyndham} from './wyndham-offers.mjs';
import {monitorDisclosure} from './amex-disclosure.mjs';
import {offerDataQuality} from './offer-quality.mjs';
import fs from 'fs';
import {pathToFileURL} from 'node:url';
import {addFieldDiagnostics,summarizeFieldDiagnostics} from './offer-field-report.mjs';
import {isHiltonComparison,sharedOfferSources,sourceKey} from './offer-source.mjs';

export {fetchCard};
const now = new Date();
let sharedSources=sharedOfferSources([]);
let renderedSource;

function ageDays(dateStr){
  if(!dateStr) return Infinity;
  const d = new Date(dateStr + 'T00:00:00Z');
  if(Number.isNaN(d.getTime())) return Infinity;
  return Math.floor((now - d) / 86400000);
}
function htmlToText(s){
  return String(s||'')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,' ')
    .replace(/<[^>]+>/g,' ')
    .replace(/&nbsp;/gi,' ')
    .replace(/&amp;/gi,'&')
    .replace(/&#39;/g,"'")
    .replace(/&quot;/gi,'"')
    .replace(/\s+/g,' ')
    .trim();
}
// Use Hilton's product breakdown, outside the page-wide banner and comparison tables.
function hiltonProductText(html,c){
  const markup=html.replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi,'');
  const headings=[...markup.matchAll(/<h([23])\b[^>]*>([^]*?)<\/h\1\s*>/gi)];
  const breakdowns=headings.filter(h=>h[1]==='2' && htmlToText(h[2])==='Card Breakdown');
  if(breakdowns.length!==1) return null;
  const start=headings.indexOf(breakdowns[0]);
  const end=headings.findIndex((h,i)=>i>start && h[1]==='2');
  if(end<0 || htmlToText(headings[end][2])!=='Compare Credit Cards') return null;

  const title=s=>htmlToText(s).replace(/®|&reg;|&#174;/gi,'')
    .replace(/ - Our Best Points Offer Yet$/i,'').replace(/ Card$/i,'').toLowerCase();
  const products=headings.slice(start+1,end);
  const matches=products.filter(h=>title(h[2])===title(c.name));
  if(matches.length!==1) return null;
  const heading=matches[0];
  const next=headings[headings.indexOf(heading)+1];
  const section=markup.slice(heading.index+heading[0].length,next.index);
  const paragraphs=[...section.matchAll(/<p\b[^>]*>([^]*?)<\/p\s*>/gi)];
  return [htmlToText(heading[2]),...paragraphs.map(p=>htmlToText(p[1]))].join('. ');
}
export function normalize(s){
  return String(s||'')
    .toLowerCase()
    .replace(/\$\s*/g,'')
    .replace(/[,®™]/g,'')
    .replace(/\bthousand\b/g,'000')
    .replace(/\b3\s*months?\b/g,'90 days')
    .replace(/\bfirst\s+3\s+months?\b/g,'first 90 days')
    .replace(/\bno\s+annual\s+fee\b/g,'0 annual fee')
    .replace(/\$?0\s+annual\s+fee/g,'0 annual fee')
    .replace(/\b([0-9]+)k\b/g,(_,n)=>String(Number(n)*1000))
    .replace(/\s+/g,' ')
    .trim();
}
function termFound(body,term){
  const b=normalize(body), t=normalize(term);
  if(b.includes(t)) return true;
  if(t.includes('90 days') && b.includes(t.replace('90 days','3 months'))) return true;
  return false;
}
function localQuality(c){
  const issues=[...offerDataQuality(c).issues];
  if(c.verified && /verify current offer/i.test(String(c.offerNote||''))) issues.push('Catalog contradiction: verified=true while offer note says Verify current offer.');
  if(c.verified && !c.verifiedDate) issues.push('Verified offer is missing verifiedDate.');
  if(Number(c.bonus||0)>0 && c.spend==null && !['qualifying-activities','personalized','up-to','research-pending'].includes(c.offerRequirementType)) issues.push('Bonus is present but spend requirement is missing.');
  if(Number(c.bonus||0)===0 && !['no-standard-public-sub','invitation-waitlist','personalized','historical-only','research-pending','first-year-cashback-match'].includes(c.offerState)) issues.push('No current bonus is stored and no explicit no-offer state is set.');
  const age=ageDays(c.verifiedDate);
  if(age>14 && age!==Infinity) issues.push(`Verification is ${age} days old.`);
  return issues;
}
function unitKind(c){
  const u=String(c.unit||'').toLowerCase();
  return u.includes('cash') || u.includes('$') ? 'cash' : 'points';
}
function parseNum(x){ return Number(String(x).replace(/[$,\s]/g,'')); }
function productNameText(value){
  return String(value||'').toLowerCase().replace(/™|®|℠|&(?:trade|reg|copy);/g,'')
    .replace(/[^a-z0-9]+/g,' ').trim();
}
function extractFees(text){
  const introPattern=/\$([0-9,]+)\s+(?:intro(?:ductory)?\s+)?annual fee\s+for\s+(?:the\s+)?first year[,;]?\s+then\s+\$([0-9,]+)(?![0-9,])/ig;
  const introPairs=[...text.matchAll(introPattern)];
  const remaining=text.replace(introPattern,' ');
  if(/\b(?:intro(?:ductory)?\s+annual fee|(?:first|1st) year[^.!?]{0,45}(?:annual fee|waived)|annual fee[^.!?]{0,45}(?:first|1st) year|annual fee[^.!?]{0,30}waived)\b/i.test(remaining)){
    return {af:null,firstYearAnnualFee:null};
  }
  const regularFees=[...remaining.matchAll(/(?:annual fee(?:\s+is|:)?\s*\$([0-9,]+)|\$([0-9,]+)\s+annual fee)/ig)]
    .map(m=>parseNum(m[1]||m[2]));
  if(/\bno annual fee\b/i.test(remaining)) regularFees.push(0);
  const ongoing=[...new Set([...regularFees,...introPairs.map(m=>parseNum(m[2]))])];
  const firstYear=[...new Set(introPairs.map(m=>parseNum(m[1])))];
  const valid=ongoing.length===1 && firstYear.length<=1 && [...ongoing,...firstYear].every(n=>n>=0&&n<=1500);
  return valid ? {af:ongoing[0],firstYearAnnualFee:firstYear[0]??null} : {af:null,firstYearAnnualFee:null};
}
function extractOffer(text,c,hilton=false){
  const t=String(text||'').replace(/\b([0-9]+)k\b/ig,(_,n)=>String(Number(n)*1000)).replace(/\s+/g,' ');
  const candidates=[];
  const kind=unitKind(c);
  const patterns = hilton ? [
    /(?:earn|get|receive)\s+(?:up to\s+)?(?:a free night reward\s*\+\s*)?([0-9][0-9,]{3,7})\s+(?:Hilton Honors\s+)?(?:bonus\s+)?(?:points|miles)[^.!?]{0,220}?(?:after|when)\s+(?:you\s+)?(?:spend(?:ing)?|make)\s+\$?([0-9][0-9,]{2,7})/ig
  ] : kind==='cash' ? [
    /(?:earn|get|receive)\s+(?:a\s+)?\$?([0-9][0-9,]{1,6})\s+(?:cash back|statement credit|bonus)[^.!?]{0,180}?(?:after|when)\s+(?:you\s+)?(?:spend(?:ing)?|make)\s+\$?([0-9][0-9,]{2,7})/ig,
    /\$?([0-9][0-9,]{1,6})\s+(?:cash back|statement credit|bonus)[^.!?]{0,180}?\$?([0-9][0-9,]{2,7})\s+(?:in purchases|on purchases|spend)/ig
  ] : [
    /(?:earn|get|receive)\s+(?:up to\s+)?([0-9][0-9,]{3,7})\s+(?:bonus\s+)?(?:points|miles)[^.!?]{0,220}?(?:after|when)\s+(?:you\s+)?(?:spend(?:ing)?|make)\s+\$?([0-9][0-9,]{2,7})/ig,
    /([0-9][0-9,]{3,7})\s+(?:bonus\s+)?(?:points|miles)[^.!?]{0,220}?\$?([0-9][0-9,]{2,7})\s+(?:in purchases|on purchases|spend)/ig
  ];
  for(const re of patterns){
    for(const m of t.matchAll(re)){
      const bonus=parseNum(m[1]), spend=parseNum(m[2]);
      const preceding=t.slice(Math.max(0,m.index-100),m.index);
      if(/as high as|up to|targeted|personalized|preselected|invitation only|additional|plus another/i.test(preceding))continue;
      const snippet=t.slice(m.index,m.index+m[0].length+220).split(/[.!?](?:\s|$)/)[0].slice(0,600);
      const periodMatch=snippet.match(/(?:first|within)\s+(?:the\s+(?:first\s+)?)?(\d+)\s*(months?|days?)/i);
      const spendPeriod=periodMatch?`${periodMatch[1]} ${periodMatch[2].toLowerCase()}`:null;
      if(!Number.isFinite(bonus)||!Number.isFinite(spend)||bonus<=0||spend<=0) continue;
      if(/\b(up to|additional|plus another|and also earn|and earn|each year|anniversary)\b/i.test(snippet)) continue;
      if(kind==='cash' && bonus>5000) continue;
      if(kind==='points' && bonus<5000) continue;
      candidates.push({bonus,spend,spendPeriod,snippet});
    }
  }
  const uniq=[];
  const seen=new Set();
  for(const x of candidates){ const k=`${x.bonus}:${x.spend}`+(hilton?`:${normalize(x.spendPeriod)}`:''); if(!seen.has(k)){seen.add(k);uniq.push(x);} }
  if(uniq.length!==1) return {confidence:'review',reason:`Detected ${uniq.length} unique offer candidates`,candidates:uniq.slice(0,6)};
  const x=uniq[0];
  const {af,firstYearAnnualFee}=extractFees(t);
  const name=productNameText(c.name);
  const nameSignal=!!name && ` ${productNameText(t.slice(0,30000))} `.includes(` ${name} `);
  // Missing fee evidence cannot establish a change. If the catalog records a
  // first-year fee, require evidence of that fee before reconfirming the offer.
  const introChanged=firstYearAnnualFee!=null && firstYearAnnualFee!==(c.firstYearAnnualFee??null);
  const introUnconfirmed=firstYearAnnualFee==null && c.firstYearAnnualFee!=null;
  const changed=x.bonus!==Number(c.bonus||0) || x.spend!==Number(c.spend||0) || (af!=null && af!==c.af) || introChanged || (x.spendPeriod && normalize(x.spendPeriod)!==normalize(c.spendPeriod||''));
  const safe = nameSignal && !!x.spendPeriod && af!==null && !introUnconfirmed && !/\b(up to|targeted|preselected|pre-selected|mail offer|invitation only)\b/i.test(x.snippet);
  return {confidence:safe?'high':'review',changed,bonus:x.bonus,spend:x.spend,spendPeriod:x.spendPeriod,af,firstYearAnnualFee,snippet:x.snippet,reason:safe?'Unique direct offer pattern detected':'Offer pattern requires review'};
}

async function fetchCard(c){
  const localIssues=localQuality(c);
  if(c.id===8704)return monitorWyndham(c,localIssues.filter(x=>!/^Verification is /.test(x) && x!=='The recorded offer needs a fresh check.'),htmlToText);
  if(c.offerMonitoring?.strategy==='fixed-disclosure'){
    const render=process.env.CARDPILOT_RENDERED_FALLBACK==='1' ? async (product,url)=>{
      renderedSource||=await import('./read-rendered-offer.mjs');
      return renderedSource.readLinkedDisclosure(product,url);
    } : undefined;
    return monitorDisclosure(c,localIssues.filter(x=>!/^Verification is /.test(x)),htmlToText,undefined,render);
  }
  if(!c.issuerUrl){
    return {id:c.id,issuer:c.issuer,name:c.name,status:localIssues.length?'needs_review':'unmonitored',source:'catalog-only',issues:localIssues,checkedAt:now.toISOString()};
  }
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),20000);
  try{
    const res=await fetch(c.issuerUrl,{redirect:'follow',signal:controller.signal,headers:{'user-agent':'Mozilla/5.0 CardPilotOfferMonitor/2.1'}});
    const body=await res.text();
    if([401,403,406,429].includes(res.status)) return {id:c.id,issuer:c.issuer,name:c.name,status:'blocked_by_issuer',httpStatus:res.status,url:c.issuerUrl,issues:localIssues,checkedAt:now.toISOString()};
    if(res.status>=500 && res.status<=599) return {id:c.id,issuer:c.issuer,name:c.name,status:'needs_review',httpStatus:res.status,url:c.issuerUrl,issues:[...localIssues,`Issuer server returned HTTP ${res.status}; treated as temporary issuer error, not a CardPilot workflow failure.`],checkedAt:now.toISOString()};
    if(res.status<200||res.status>=400) return {id:c.id,issuer:c.issuer,name:c.name,status:'broken',httpStatus:res.status,url:c.issuerUrl,issues:[...localIssues,`HTTP ${res.status}`],checkedAt:now.toISOString()};
    const expected=Array.isArray(c.monitorExpected)?c.monitorExpected:[];
    const shared=[c.issuerUrl,res.url].some(url=>sharedSources.has(sourceKey(url)));
    let text=shared?(isHiltonComparison(res.url)?hiltonProductText(body,c):null):htmlToText(body);
    let detectedOffer=text===null
      ? {confidence:'review',reason:'Could not isolate a unique product section on the shared issuer page.'}
      : extractOffer(text,c,shared);
    if(shared && detectedOffer.confidence==='high'){
      detectedOffer.confidence='review';
      detectedOffer.reason='Product section matched on a shared issuer page; manual review required.';
    }
    let finalUrl=res.url;
    let extractionMethod='static-public-page';
    let renderIssue;
    const day = now.toISOString().slice(0,10);
    let benefitVerification = checkBenefits(c,text,finalUrl,day);
    if(!shared && (detectedOffer.confidence!=='high' || benefitVerification.fields.some(f=>f.status==='missing')) && process.env.CARDPILOT_RENDERED_FALLBACK==='1'){
      try{
        renderedSource||=await import('./read-rendered-offer.mjs');
        const rendered=await renderedSource.readRenderedOfferPage(c.issuerUrl);
        if(rendered.httpStatus===200 && rendered.text && rendered.finalUrl===res.url){
          finalUrl=rendered.finalUrl;
          text=rendered.text;
          detectedOffer=extractOffer(text,c);
          extractionMethod=rendered.method;
          const retry = checkBenefits(c,text,finalUrl,day);
          // Never discard a conflicting observation when switching extraction methods.
          if (!benefitVerification.fields.some(f=>['differs','new_candidate','date_review'].includes(f.status)))
            benefitVerification = retry;
        }else renderIssue='Rendered issuer page did not supply terms from the same source.';
      }catch{renderIssue='Rendered issuer page could not be read.';}
    }
    const missing=expected.filter(t=>!termFound(text,t));
    const issues=[...localIssues,...benefitVerification.issues,...(renderIssue?[renderIssue]:[]),...missing.map(t=>`Issuer page loaded, but expected offer wording was not fully extracted: ${t}`)];
    // Reconfirmation uses the current page, independent of the age of stored verification.
    const substantiveIssues=localIssues.filter(x=>!/^Verification is/.test(x) && x!=='The recorded offer needs a fresh check.');
    const reconfirmed=!benefitVerification.issues.length && c.issuerUrlVerified && detectedOffer.confidence==='high' && !detectedOffer.changed && !substantiveIssues.filter(x=>x!=='Offer has not been verified yet.').length && !missing.length;
    const status=reconfirmed?'verified':'needs_review';
    if(!reconfirmed && !issues.length)issues.push(shared?detectedOffer.reason:'Offer terms could not be independently extracted with high confidence.');
    return {id:c.id,issuer:c.issuer,name:c.name,status,httpStatus:res.status,url:c.issuerUrl,finalUrl,extractionMethod,source:shared?'shared-issuer-page':c.issuerUrlVerified?'direct-product-page':'issuer-page',expectedTerms:expected,missingTerms:missing,benefitVerification,issues,detectedOffer,checkedAt:now.toISOString()};
  }catch(error){
    const msg=String(error);
    const blocked=/abort|timeout/i.test(msg);
    return {id:c.id,issuer:c.issuer,name:c.name,status:blocked?'blocked_by_issuer':'broken',url:c.issuerUrl,issues:[...localIssues,msg],checkedAt:now.toISOString()};
  }finally{clearTimeout(timer)}
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
const catalogPath = process.argv[2] || 'cards.json';
const reportPath = process.argv[3] || 'offer-report.json';
const payload = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
const cards = Array.isArray(payload.cards) ? payload.cards : [];
sharedSources=sharedOfferSources(cards);
const activeCards=cards.filter(c=>c.status!=='closed-new');
const monitored=activeCards.filter(c=>c.issuerUrl);
const unmonitored=activeCards.filter(c=>!c.issuerUrl).map(c=>({id:c.id,issuer:c.issuer,name:c.name,status:'needs_review',source:'catalog-only',issues:[...localQuality(c),'No issuer monitoring source is configured.'],checkedAt:now.toISOString()}));
const results=[];
for(let i=0;i<monitored.length;i+=5) results.push(...await Promise.all(monitored.slice(i,i+5).map(fetchCard)));
results.push(...unmonitored);
if(renderedSource)await renderedSource.closeRenderedBrowser();
const counts={verified:0,needs_review:0,blocked_by_issuer:0,broken:0,unmonitored:0};
for(const r of results) counts[r.status]=(counts[r.status]||0)+1;
const changeCandidates=results.filter(r=>r.detectedOffer?.changed).map(r=>({id:r.id,issuer:r.issuer,name:r.name,status:r.status,url:r.url,detectedOffer:r.detectedOffer}));
counts.unmonitored=unmonitored.length;
const coverage={activeCards:activeCards.length,sourceConfigured:monitored.length,missingSource:unmonitored.length,archivedCards:cards.length-activeCards.length};
const cardsById=new Map(activeCards.map(card=>[card.id,card]));
const reportedResults=results.map(result=>addFieldDiagnostics(result,cardsById.get(result.id),normalize));
const fieldSummary=summarizeFieldDiagnostics(reportedResults);
const report={coverage,catalogVersion:payload.catalogVersion||null,checkedAt:now.toISOString(),counts,monitoredCards:monitored.length,totalCards:cards.length,changeCandidates,results:reportedResults,fieldSummary};
fs.writeFileSync(reportPath,JSON.stringify(report,null,2));
const lines=['# CardPilot offer monitoring','',`Catalog: ${report.catalogVersion||'unknown'}`,`Monitored issuer pages: ${monitored.length}/${cards.length}`,`Verified: ${counts.verified}`,`Needs review: ${counts.needs_review}`,`Blocked by issuer: ${counts.blocked_by_issuer}`,`Broken: ${counts.broken}`,`Unmonitored: ${counts.unmonitored}`,`Possible offer changes: ${changeCandidates.length}`,''];
lines.push(`Review rows with matching bonus terms and missing fee evidence: ${fieldSummary.countsByQueue.fee_evidence_missing??0}`,
  `Rows with matching ongoing annual-fee evidence: ${fieldSummary.ongoingFeeEvidenceByStatus.match??0}`,'');
for(const r of reportedResults.filter(x=>['needs_review','blocked_by_issuer','broken'].includes(x.status))) lines.push(`- ${r.status==='needs_review'?'🔎':r.status==='blocked_by_issuer'?'⚠️':'❌'} **${r.issuer} — ${r.name}**: ${r.status}${r.fieldVerification.summary?` — ${r.fieldVerification.summary}`:''}${r.issues?.length?` — ${r.issues.join('; ')}`:''}`);
if(changeCandidates.length){ lines.push('','## Possible offer changes'); for(const c of changeCandidates) lines.push(`- ${c.detectedOffer.confidence==='high'?'✅':'🔎'} **${c.issuer} — ${c.name}**: ${c.detectedOffer.bonus} / spend ${c.detectedOffer.spend}${c.detectedOffer.af!=null?` / AF ${c.detectedOffer.af}`:''} (${c.detectedOffer.confidence})`); }
if(process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join('\n')+'\n');
console.log(lines.join('\n'));
if(counts.broken) process.exitCode=1;
}
