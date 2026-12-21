// Never infer the channel from a product slug alone. Preserve the entire query.
const origin = 'https://www.americanexpress.com';
const products = new Map([
  [7101, 'business-platinum-charge-card'],
  [7102, 'businessgold-card'],
  [7104, 'bluebusinesscash-credit-card'],
  [7105, 'bluebusinessplus-credit-card'],
  [7106, 'business-green-rewards-charge-card']
]);

function parseTerms(card, raw) {
  const text = raw.replace(/&reg;|&#174;|®|™/gi,' ').replace(/\s+/g,' ').trim();
  const title = text.split(/terms,? conditions/i)[0].slice(0,250);
  if (!title.toLowerCase().includes(card.name.toLowerCase()))
    return {reason:'Disclosure product identity is missing or different.'};
  const maximum = text.match(/(?:as high as|up to)\s*\$?([\d,]+)\s+(?:Membership Rewards points|statement credit)/i);
  if (maximum || /(?:personalized|targeted) welcome offer/i.test(text))
    return {reason:'Personalized or maximum offer requires review.',observedMaximum:maximum?.[1]};
  const offers = [...text.matchAll(/you can earn (?:a )?(?:\$([\d,]+) statement credit|([\d,]+) Membership Rewards points) after you (?:make|spend) \$([\d,]+) ([^.]{1,190}?)first (\d+) months of card membership/gi)];
  if (offers.length !== 1 || (text.match(/you can earn (?:a )?(?:\$|[\d,]+ Membership Rewards points after)/gi) || []).length !== 1)
    return {reason:'Missing or ambiguous fixed welcome terms.'};
  const [,cash,points,spend,conditions,months] = offers[0];
  if (!/eligible purchases/i.test(conditions) || /additional|each month|per month|plus another/i.test(offers[0][0]))
    return {reason:'Unexpected purchase conditions.'};
  const number = s => Number(s.replaceAll(',',''));
  const fees = [...text.matchAll(/\bannual fee\s*:?\s*\$([\d,]+)\s+transaction fees/gi)];
  const d = {bonus:number(cash || points), unit:cash?'cash':'Membership Rewards points',
    spend:number(spend),spendPeriod:months+' months',af:fees.length===1?number(fees[0][1]):null};
  d.changed = Object.keys(d).some(k=>d[k]!=null && d[k]!==card[k]);
  if (d.af==null || card.firstYearAnnualFee!=null || /first year.{0,24}then/i.test(text))
    return {...d,reason:'Annual fee missing, ambiguous or introductory.'};
  return {...d,confidence:'high'};
}

async function get(url, referer) {
  const res = await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(20000),
    headers:{'user-agent':'Mozilla/5.0 CardPilotOfferMonitor/2.1',...(referer?{referer}:{})}});
  return {status:res.status,url:res.url,html:await res.text()};
}

export async function monitorDisclosure(card, issues, plain, read=get, render) {
  const url = card.offerSourceUrl;
  const attempts = [];
  const row = {id:card.id,issuer:card.issuer,name:card.name,url,source:'fixed-disclosure',
    checkedAt:new Date().toISOString(),attempts,issues:[...issues],status:'needs_review'};
  function fail(reason,status='needs_review') {
    row.issues.push(reason);
    return {...row,status};
  }
  const slug = products.get(card.id);
  const product = card.issuerUrl;
  if (!slug || card.issuer!=='American Express' || card.offerType!=='public-channel-specific' ||
      !URL.canParse(product) || new URL(product).origin!==origin ||
      !url?.startsWith(origin+'/en-us/credit-cards/apply/terms/business/prospect/'+slug+'/') ||
      !URL.canParse(url) || new URL(url).href!==url || !new URL(url).search)
    return fail('Invalid Amex monitoring configuration.','broken');

  async function attempt(target, method, referer) {
    let res;
    try { res = await read(target,referer); }
    catch { res = {status:0,url:target}; }
    attempts.push({method,status:res.status});
    row.httpStatus=res.status;
    row.finalUrl=res.url;
    if (res.url!==target || (res.status>=300 && res.status<400))
      throw new Error('Unexpected redirect or channel change.');
    return res;
  }
  try {
    let res = await attempt(url,'direct');
    if (res.status!==200 || !plain(res.html).trim()) {
      const page = await attempt(product,'product');
      if (page.status===200) {
        const links = [...page.html.matchAll(/<a\b[^>]*?\shref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
          .filter(m=>/offer\s*&\s*benefit terms/i.test(plain(m[2])))
          .map(m=>new URL(m[1].replaceAll('&amp;','&'),product).href);
        if (links.some(link=>link!==url)) return fail('Product links to a different disclosure channel.');
        if (links.length) res = await attempt(url,'linked',product);
      }
    }
    let d = res.status===200 ? parseTerms(card,plain(res.html)) : {};
    if (render && (res.status!==200 || !plain(res.html).trim() || !/you can earn|as high as|up to|personalized|targeted/i.test(plain(res.html)))) {
      const rendered = await render(product,url);
      attempts.push({method:'rendered',status:rendered.status});
      if (rendered.url!==url) return fail('Rendered disclosure channel changed.');
      res=rendered;
      d=res.status===200 ? parseTerms(card,plain(res.html)) : {};
    }
    row.httpStatus=res.status;
    row.finalUrl=res.url;
    row.extractionMethod=attempts.at(-1).method;
    if (res.status!==200) return fail('Amex disclosure unavailable, HTTP '+res.status,
      [401,403,406,429].includes(res.status)?'blocked_by_issuer':'broken');
    row.detectedOffer=d;
    row.missingTerms=(card.monitorExpected||[]).filter(t=>!plain(res.html).includes(t));
    if (d.changed) row.issues.push('Fixed disclosure differs from catalog. Review manually.');
    if (d.reason) row.issues.push(d.reason);
    if (row.missingTerms.length || !card.issuerUrlVerified || card.reviewReason || card.reviewOpenedDate)
      return fail('Outstanding verification requirements.');
    if (d.confidence==='high' && !d.changed && !row.issues.length) row.status='verified';
    return row;
  } catch (error) {
    return fail('Amex source check failed. '+error.message,'broken');
  }
}
