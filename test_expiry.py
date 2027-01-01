import os
from playwright.sync_api import sync_playwright
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo
import json
root=Path(__file__).resolve().parent
catalog=json.loads((root/'cards.json').read_text())
cases=[c for c in catalog['cards'] if c.get('offerExpires')=='2027-01-13']
assert len(cases)==5
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('CHROME'),args=['--no-sandbox'])
 for tz,width in [('America/Los_Angeles',390),('Asia/Tokyo',1280)]:
  p=b.new_page(timezone_id=tz,viewport={'width':width,'height':844})
  errors=[]
  p.on('pageerror',lambda e:errors.append(str(e)))
  p.on('console',lambda m:errors.append(m.text) if 'render error' in m.text else None)
  def route(r):
   name=r.request.url.split('?')[0].split('/')[-1]
   if name in ('index.html','cards.json','redesign.css','motion.css'):r.fulfill(path=root/name)
   else:r.abort()
  p.route('**/*',route)
  p.clock.install(time=datetime(2027,1,5,12,0,0,tzinfo=ZoneInfo(tz)))
  p.goto('https://test.invalid/index.html')
  ev=p.evaluate
  assert not errors,errors
  ev("""ids=>{data.savedCardIds=ids; data.profile.cardPath='either';data.profile.simpleGoal='bonus'; save();render();showView('savedCardsView')}""",[str(c['id']) for c in cases])
  for day,message in [(5,'Offer ends Jan'),(6,'Ends within 7 days'),(11,'Ends soon')]:
   p.clock.set_system_time(datetime(2027,1,day,12,0,0,tzinfo=ZoneInfo(tz)))
   assert ev("msg=>data.offers.filter(o=>o.offerExpires==='2027-01-13').every(o=>promotionNotice(o).includes(msg))",message)
  p.clock.set_system_time(datetime(2027,1,13,23,59,40,tzinfo=ZoneInfo(tz)))
  ev("document.dispatchEvent(new Event('visibilitychange'))")
  assert ev("document.querySelectorAll('#savedCardsView tbody tr').length")==5
  assert ev("document.querySelector('#savedCardsView').innerText.match(/Offer ends today/g)?.length")==10
  assert ev("blockedPromotion(data.offers.find(o=>o.id===8809))")
  p.clock.fast_forward(21000)
  assert ev("document.querySelector('#savedCardsView').innerText.match(/Welcome offer expired/g)?.length")==10,errors
  p.reload()
  p.wait_for_selector("#savedCardsView article",state="attached")
  ev("showView('savedCardsView')")
  if width==390:
   p.locator('#savedCardsView article').nth(4).screenshot(path='Bevy.png',animations='disabled')
  for i,c in enumerate(cases):
   art=p.locator('#savedCardsView article').nth(i)
   row=p.locator('#savedCardsView tbody tr').nth(i)
   for el in (art,row):
    el.wait_for(state="visible",timeout=1500)
    visible=el.inner_text().split('Verified public high')[0]
    assert 'expired' in visible and f"{c['bonus']:,}" not in visible and f"${c['spend']:,}" not in visible,visible
   assert f"{c['hist']:,}" in art.inner_text()
   art.locator('summary').first.click()
   detail=art.inner_text()
   assert f"{c['bonus']:,}" in detail and f"${c['spend']:,}" in detail,detail
   if c.get('welcomeFreeNights'):assert 'free night' in detail
   if c.get('bonusCashExtra'):assert '$250 statement credit' in detail
   assert ev("""id=>{
    const o=data.offers.find(o=>o.id===id);
    if(!marketCard(o).includes('Welcome offer expired')||!offerDataQuality(o).needsReview||welcomeBonusValues(o)||subReturnRange(o)||bonusNetForRanking(o))return false;
    if([rankedOffers(),confirmedMatchingOffers(),recommendationPool()].some(pool=>pool.some(x=>x.offer.id===id)))return false;
    const today=localOfferDay();
    const r={...o,offerExpires:'2027-02-01',verifiedDate:today,offerSourceCheckedDate:today,replacementVerified:true,bonus:90000,bonusCashExtra:0,welcomeFreeNights:null,offerRequirementType:'standard-spend',offerNote:'Test'};
    if(!blockedPromotion({...o,verifiedDate:today})||!blockedPromotion({...o,offerExpires:null}))return false;
    for(const patch of [{replacementVerified:false},{verified:false},{offerSourceUrl:'https://example.org'},{spend:null},{spendPeriod:null},{bonusCashExtra:null},{offerExpires:'invalid'},{verifiedDate:'2027-01-15'}])if(!blockedPromotion({...r,...patch}))return false;
    if(blockedPromotion(r)||offerDataQuality(r).needsReview||!marketCard(r).includes('90,000'))return false;
    const copy={...o};Object.assign(o,r);
    const restored=rankedOffers().some(x=>x.offer.id===id);
    Object.assign(o,copy);delete o.replacementVerified;
    return restored;
   }""",c['id']),c['name']
  assert not errors,errors
  print(tz,width,'PASS',len(cases),'hotel cases, saved reload, midnight, offer history, ranking, replacements and Flagship')
  p.close()
 b.close()
