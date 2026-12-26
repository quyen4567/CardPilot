// Monitoring only. Reuse the catalog's numeric fields wherever possible.
// A missing observation never changes what the owner last approved.
export function welcomeBenefits(c) {
  const items = [];
  const add = (id, type, amount, unit, terms = {}) =>
    items.push({id, type, amount, unit, ...terms});
  if (c.bonusCashExtra > 0) add('statement', 'statement_credit', c.bonusCashExtra, 'USD',
    {qualification:'base',spend:c.spend,period:c.spendPeriod,through:c.offerExpires});
  if (c.additionalBiltCash > 0) add('bilt', 'restricted_currency', c.additionalBiltCash, 'Bilt Cash',
    {qualification:'approval'});
  if (c.welcomeFreeNights) add('nights', 'free_night', c.welcomeFreeNights.count, 'nights',
    {award:c.welcomeFreeNights.type, primary:!!c.bonusIsCertificate, through:c.offerExpires});
  if (c.additionalBonus > 0) {
    const hotelSpend = c.id===8704 ? c.additionalSpend : c.id===8705 ? 750 : null;
    if (hotelSpend) add('wyndham','additional_points',c.additionalBonus,'points',
      {spend:hotelSpend, merchant:'Hotels by Wyndham', period:c.additionalSpendPeriod ?? '180 days'});
    else add('user','additional_points',c.additionalBonus,/miles/i.test(c.unit)?'miles':'points',
      {action:c.type==='Business'?'employee card':'authorized user', period:'3 months'});
  }
  switch (c.id) {
    case 8302:
      // The archived offer encoded the credit in the unit. Ignore previousOfferSnapshot
      // and historical language in the current note.
      if (/\+ travel credit/i.test(c.unit)) add('stays','travel_credit',300,'USD',
        {restriction:'stays',period:'first year'});
      break;
    case 7201: {
      const tier = c.bonusTiers?.[1];
      const terms = {spend:tier?.requiredCumulativeSpend,period:tier?.spendPeriod};
      add('tier','additional_points',tier?.additionalBonus,'miles',terms);
      add('business','travel_credit',1000,'USD',{...terms,restriction:'Capital One Business Travel'});
      break;
    }
    case 8016: add('airline','statement_credit',100,'USD',
      {spend:500,merchant:'airline',semiannual:50,through:'2027-06-30'}); break;
    case 7010: case 7011: add('pqp','status_credit',2000,'PQP',{qualification:'base'}); break;
    case 8009: add('pqp','status_credit',500,'PQP',{qualification:'first purchase'}); break;
    case 8406: add('fare','companion_award',99,'USD cost',{minimumTaxes:23}); break;
    case 8407: add('companion','companion_award',25000,'restricted points'); break;
    case 8408: add('xp','status_credit',100,'XP'); break;
    case 8817: add('gold','status',1,'Gold Status'); break;
    case 8802: case 8803: add('match','rewards_match',1,c.id===8802?'cash back':'miles',
      {period:'first year'}); break;
    case 8012: add('hyatt','promotional_rate',2,'points per dollar',{cap:15000,period:'6 months'}); break;
    case 8403: add('choice','promotional_rate',c.promoCashBackRate,'percent',{period:'first year'}); break;
  }
  return items;
}

// Capture value and conditions together, not unrelated numbers elsewhere on the page.
// Patterns run on normalized issuer text, never on offer notes or prior snapshots.
const rules = {
  statement: /(?:bonus points|bonus miles|welcome offer)\s*(?:plus|and|\+)\s*(?:a |an )?\$(\d+) statement credits?\b[^.!?]{0,150}/i,
  stays: /(?:plus|and|\+|welcome offer)\s*(?:a )?\$(\d+) (?:first.year )?(?:restricted )?(?:travel |stays? |hotel )?credit\b[^.!?]{0,110}/i,
  business: /(?:limited.time|plus|additional) (?:a )?\$(\d+) travel credit\b[^.!?]{0,160}/i,
  airline: /special offer[^.!?]{0,65}?\$(\d+) (?:in )?statement credits?[^.!?]{0,95}airline purchases[^.!?]{0,25}\.\s*[^.!?]{0,80}/i,
  bilt: /(?:upon approval |first, |welcome bonus:? )\$(\d+) (?:(?:of|in) )?bilt cash[^.!?]{0,80}/i,
  user: /(\d+) bonus (?:points|miles) after you add an? (?:authorized user|employee card)[^.!?]{0,85}/i,
  wyndham: /(?:also earn|additional|plus|another) (\d+) (?:bonus )?points after spending \$\d+ at [^.!?]{1,90}/i,
  tier: /(?:first \d+ months[^.!?]{0,100})?plus another (\d+) (?:bonus )?miles when you spend \$\d+[^.!?]{0,55}/i,
  nights: /(?:earn|get|plus|\+) (a|one|two|three|\d+) free night (?:rewards?|awards?)\b[^.!?]{0,160}/i,
  pqp: /(\d+) (?:premier qualifying points \()?pqp\)? after (?!qualifying activities)[^.!?]{0,105}/i,
  fare: /bonus points and a \$(\d+) companion fare[^.!?]{0,130}/i,
  companion: /bonus points and a (\d+).point global companion award[^.!?]{0,130}/i,
  xp: /(?:plus|and|\+) (\d+) (?:xp|experience points)\b/i,
  gold: /\d+ (?:bilt )?points (?:and|\+) (gold) status/i,
  match: /(match) (?:of )?all the (?:cash back|miles)[^.!?]{0,100}/i,
  hyatt: /earning (\d+) bonus points total per \$1[^.!?]{0,155}/i,
  choice: /(\d+)% cash back in the category of your choice[^.!?]{0,45}/i
};

function observe(item, text, card) {
  const hits = [...text.matchAll(new RegExp(rules[item.id], 'ig'))];
  const values = hits.map(m => ({a:1,one:1,two:2,three:3,gold:1,match:1}[m[1].toLowerCase()] ?? Number(m[1])));
  const differing = values.findIndex(n => n !== item.amount);
  const index = differing < 0 ? 0 : differing;
  const evidence = hits[index]?.[0];
  const row = {expected:item,observed:values[index] ?? null,evidence,status:'missing'};
  if (!evidence) return row;
  const preceding = text.slice(Math.max(0,hits[index].index-45),hits[index].index);
  if (/expired|no longer|previously|former offer/i.test(preceding)) return row;
  if (differing >= 0) return {...row,status:'differs'};
  const has = token => evidence.toLowerCase().includes(String(token).toLowerCase());
  const term = (number, suffix) => new RegExp('(?:^|[^0-9])'+number+' '+suffix+'\\b','i').test(evidence);
  const spend = n => new RegExp('\\$'+n+'\\b').test(evidence);
  const period = evidence.match(/\b(\d+ (?:months?|days?))\b/i)?.[1];
  const trigger = evidence.split(/plus another/i).at(-1).match(/spend(?:ing)? \$(\d+)\b/i)?.[1];
  if (trigger && item.spend && Number(trigger)!==item.spend) return {...row,status:'differs'};
  if (period && item.period && period.toLowerCase() !== item.period) return {...row,status:'differs'};
  if ((item.period && !has(item.period) && !(item.period==='first year' && /first.year/i.test(evidence))) || (item.spend && !spend(item.spend)) ||
      (item.action && (!has(item.action) || !has(item.unit))) || (item.merchant && !has(item.merchant)) ||
      (item.restriction && !has(item.restriction)) || (item.id==='match' && !has(item.unit)) ||
      (item.id==='nights' && item.award==='marriott50k' && !/each free night award[^.!?]{0,40}50000 points/i.test(text)) ||
      (item.id==='airline' && !(has('6/30/2027') && spend(item.semiannual) && /semi.annually/i.test(evidence))) ||
      (item.id==='fare' && !spend(item.minimumTaxes)) || (item.id==='hyatt' && !spend(item.cap)) ||
      (item.id==='gold' && !term(card.bonus,'(?:bilt )?points')) ||
      (item.id==='pqp' && !(item.qualification==='base' ? spend(card.spend) && has(card.spendPeriod) : /first purchase/i.test(evidence))) ||
      (item.id==='bilt' && !/upon approval/i.test(evidence)) ||
      /(?:anniversary|each year|annually|no longer|expired)/i.test(evidence.replace(/semi.annually/i,''))) return row;
  return {...row,status:'match'};
}

export function checkBenefits(card, raw, finalUrl, day) {
  const expected = welcomeBenefits(card);
  const text = (raw ?? '').replace(/(\d),(?=\d{3}\b)/g,'$1').replace(/\b(\d+)k\b/ig,(_,n)=>String(Number(n)*1000))
    .replace(/\s+/g,' ');
  const same = finalUrl === card.issuerUrl && (!card.offerSourceUrl || finalUrl === card.offerSourceUrl);
  const fields = expected.map(item => {
    if (!same || !text) return {expected:item,observed:null,status:same?'missing':'source_review'};
    if (item.through && day > item.through) return {expected:item,observed:null,status:'date_review'};
    const result = observe(item,text,card);
    if (item.through && result.status==='match') {
      const date = text.match(/offer ends (\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/i);
      if (date && [date[3].padStart(4,'20'),date[1].padStart(2,'0'),date[2].padStart(2,'0')].join('-')!==item.through)
        return {...result,status:'date_review'};
    }
    return result;
  });
  // Require a promotional link. A standalone primary cash bonus, annual perk or
  // relationship credit is not evidence of a new supplementary promotion.
  const credits = /(?:plus|and|\+|welcome offer:?)\s*(?:earn |get |receive )?(?:a |an |up to |additional |limited.time )*\$(\d+) (?:in )?(?:(?:first.year|restricted|hotel|stays?|travel|airline|statement) ){1,3}credits?\b/ig;
  for (const m of text.matchAll(credits)) {
    const context = text.slice(Math.max(0,m.index-55),m.index+m[0].length+45);
    if (/citigold|relationship|no longer|expired/i.test(context) ||
        /^.{0,12}(?:each year|every year|annually|anniversary)/i.test(text.slice(m.index+m[0].length))) continue;
    const type = /statement|airline/i.test(m[0])?'statement_credit':'travel_credit';
    if (fields.some(f=>f.expected.type===type && [f.expected.amount,f.observed].includes(Number(m[1])))) continue;
    fields.push({expected:{id:'unlisted',type},observed:Number(m[1]),evidence:m[0],status:'new_candidate'});
  }
  const labels = {
    missing:'incomplete evidence', source_review:'check application channel',
    date_review:'review promotion dates', differs:'amount or terms differ',
    new_candidate:'possible new promotion'
  };
  const issues = [...new Set(fields.filter(f=>f.status!=='match').map(f=>{
    const {type,amount,unit}=f.expected;
    const value=amount==null ? f.observed : amount+' '+unit;
    const change=amount!=null && f.observed!=null && amount!==f.observed ? ', observed '+f.observed : '';
    return type.replaceAll('_',' ')+' ('+value+change+') — '+labels[f.status];
  }))];
  return {fields,issues};
}

export function benefitReviewRequired(card, row) {
  const expected = welcomeBenefits(card);
  const check = row.benefitVerification;
  if (!expected.length && !check) return false;
  if (!Array.isArray(check?.fields) || check.fields.length!==expected.length || check.issues?.length) return true;
  if (!expected.length) return false;
  if (card.offerSourceUrl && row.finalUrl!==card.offerSourceUrl) return true;
  return row.status!=='verified' || row.httpStatus!==200 || row.finalUrl!==card.issuerUrl ||
    row.url!==card.issuerUrl || row.detectedOffer?.changed!==false ||
    expected.some((item,i)=>{
      const f=check.fields[i];
      return (item.through && new Date().toISOString().slice(0,10)>item.through) ||
        f?.status!=='match' || !f.evidence || f.observed!==item.amount ||
        JSON.stringify(f.expected)!==JSON.stringify(item);
    });
}
