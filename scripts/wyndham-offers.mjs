// One product, two distinct public offers. Keep the price and both tiers together.
export function channelErrors(card){
  if(card.id!==8704)return [];
  const alt=card.alternativeOffers?.[0];
  if(card.alternativeOffers?.length!==1 || !alt || alt.includeInDefaultRanking!==false ||
     alt.issuerUrl===card.issuerUrl || alt.pricingTermsUrl===card.pricingTermsUrl ||
     alt.bonus!==card.bonus || alt.spend!==card.spend || alt.spendPeriod!==card.spendPeriod ||
     alt.additionalSpend!==card.additionalSpend || alt.additionalSpendPeriod!==card.additionalSpendPeriod ||
     alt.annualFeePaymentRequiredWithinDays!==90 || card.offerRequirementType!=='split')
    return ['Invalid Wyndham alternative or ranking policy'];
  for(const c of [card,alt]){
    if(!/^https:\/\/www\.wyndhamrewardscreditcard\.com\/earner-plus(?:-card)?\/(?:\?referrerid=BrandDeals)?$/.test(c.issuerUrl) ||
       !/^https:\/\/www\.barclaycardus\.com\/applycontent\/TnCs\.jsp\?tc\d+$/.test(c.pricingTermsUrl) ||
       ![c.bonus,c.additionalBonus,c.spend,c.additionalSpend,c.af,c.firstYearAnnualFee].every(n=>Number.isInteger(n)&&n>=0) ||
       c.maximumCombinedBonus!==c.bonus+c.additionalBonus || !c.additionalRequirement ||
       !/^\d+ days$/.test(c.spendPeriod)|| !/^\d+ days$/.test(c.additionalSpendPeriod))
      return ['Invalid Wyndham channel source, terms or combined bonus'];
  }
  return [];
}

async function read(url){
  const res=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000)});
  if(res.status!==200 || res.url!==url)throw Error('Unexpected source or HTTP '+res.status);
  return res.text();
}

async function checkChannel(c,toText){
  const result={url:c.issuerUrl,pricingTermsUrl:c.pricingTermsUrl,issues:[]};
  const missing=field=>result.issues.push('Missing or ambiguous '+field);
  const compare=(field,value,expected)=>{
    if(value==null)missing(field);
    else if(value!==expected){
      result.changed=true;
      result.issues.push(field+' differs (observed '+value+', expected '+expected+')');
    }
  };
  try{
    const raw=await read(c.issuerUrl);
    result.httpStatus=200;
    const page=toText(raw).replace(/[®,]/g,'');
    if(!/Wyndham Rewards Earner Plus Card/i.test(page))missing('product');
    const links=[...raw.matchAll(/href\s*=\s*["'](https:\/\/www\.barclaycardus\.com\/applycontent\/TnCs\.jsp\?tc\d+)=?["']/gi)];
    if(!links.length||links.some(m=>m[1]!==c.pricingTermsUrl))missing('matching Barclays pricing link');
    const headline=page.match(/Earn up to (\d+) bonus points/i);
    compare('headline',headline?.[1],String(c.maximumCombinedBonus));
    const fee=page.match(/\$(\d+) (?:introductory )?annual fee(?: for the first year then \$(\d+))?/i);
    compare('advertised first-year fee',fee?.[1],String(c.firstYearAnnualFee));
    compare('advertised ongoing fee',fee?.[2]??fee?.[1],String(c.af));
    const ad=page.match(/Earn (\d+) bonus points after spending \$(\d+) on purchases in the first (\d+) days and also earn (\d+) bonus points after spending \$(\d+) at Hotels by Wyndham in the first (\d+) days/i);
    const keys=['bonus','spend','spendPeriod','additionalBonus','additionalSpend','additionalSpendPeriod'];
    keys.forEach((key,i)=>compare('advertised '+key,ad?.[i+1],String(parseInt(c[key],10))));

    const html=await read(c.pricingTermsUrl);
    const rows=[...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(m=>toText(m[1])).filter(t=>/^Annual Fee\b/i.test(t));
    const price=rows.length===1 && rows[0].match(/^Annual Fee \$(\d+)(?: introductory annual fee the first year, \$(\d+) after that)?$/i);
    const terms=toText(html).replace(/[®,]/g,'');
    const detected=result.detectedOffer={};
    if(!/Wyndham Rewards Earner Plus/i.test(terms))missing('disclosure product');
    if(price){
      detected.firstYearAnnualFee=Number(price[1]);
      detected.af=Number(price[2]??price[1]);
    }
    const tiers=[...terms.matchAll(/Earn (\d+) bonus points after spending \$(\d+) on (Hotels by Wyndham )?purchases((?:(?!Earn \d+ bonus points).){0,500}?)within the first (\d+) days after Card Account open date/gi)];
    for(const hotel of [false,true]){
      const matches=tiers.filter(m=>Boolean(m[3])===hotel);
      if(matches.length!==1)continue;
      const [,amount,spend,,conditions,days]=matches[0];
      const [a,b,d]=keys.slice(hotel?3:0);
      detected[a]=Number(amount);
      detected[b]=Number(spend);
      detected[d]=days+' days';
      if(!hotel)compare('fee payment deadline',/and paying the annual fee in full both\s*$/i.test(conditions)?Number(days):0,c.annualFeePaymentRequiredWithinDays??0);
    }
    for(const key of [...keys,'af','firstYearAnnualFee'])compare('Barclays '+key,detected[key],c[key]);
  }catch(e){result.issues.push('Could not verify channel: '+e.message);}
  return result;
}

export async function monitorWyndham(card,issues,toText){
  const invalid=channelErrors(card);
  const channels=invalid.length?[]:await Promise.all([card,...card.alternativeOffers].map(c=>checkChannel(c,toText)));
  const problems=[...issues,...invalid,...channels.flatMap((c,i)=>c.issues.map(s=>(i?'BrandDeals':'Primary')+' — '+s))];
  const ok=!problems.length;
  return {id:card.id,name:card.name,issuer:card.issuer,url:card.issuerUrl,source:'wyndham-channels',
    checkedAt:new Date().toISOString(),status:ok?'verified':'needs_review',issues:problems,channels,
    httpStatus:channels[0]?.httpStatus,detectedOffer:{...channels[0]?.detectedOffer,
      confidence:ok?'high':'review',changed:channels.some(c=>c.changed)}};
}
