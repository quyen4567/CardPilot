import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {fetchCard} from './check-offers.mjs';
import {ownerQueue} from './offer-owner-review.mjs';
import {monitorDisclosure} from './amex-disclosure.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../cards.json',import.meta.url)));
const cards=catalog.cards.filter(c=>c.offerMonitoring?.strategy==='fixed-disclosure');
assert.deepEqual(cards.map(c=>c.id),[7101,7102,7104,7105,7106]);
const original=globalThis.fetch;
const flag=process.env.CARDPILOT_RENDERED_FALLBACK;
delete process.env.CARDPILOT_RENDERED_FALLBACK;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'amex-test-'));
const matches=[],changes=[];
try {
  for(const card of cards){
    const url=card.offerSourceUrl;
    const reward=card.unit==='cash'?'a $'+card.bonus+' statement credit':card.bonus+' Membership Rewards&reg; points';
    const html='<title>'+card.name+' - Terms, Conditions</title> Annual Fee $'+card.af+
      ' Transaction Fees <p>You can earn '+reward+' after you make $'+card.spend+
      ' in eligible purchases during the first '+card.spendPeriod+' of Card Membership.</p>';
    const response=(body,status=200,target=url)=>({url:target,status,text:async()=>body});
    const check=async (body,status,target)=>{
      globalThis.fetch=async (input,options)=>{
        assert.equal(options.redirect,'manual');
        return response(body,status,target);
      };
      return fetchCard(card);
    };
    const match=await check(html);
    assert.equal(match.status,'verified');
    matches.push(match);
    assert.equal(ownerQueue(card,match,match.checkedAt),'automatically_verified');
    const changed=await check(html.replace(String(card.bonus),String(card.bonus+1)));
    assert.equal(ownerQueue(card,changed,changed.checkedAt),'material_discrepancy');
    changes.push(changed);
    for(const row of [await check('',403), await check('',302), await check(html,200,url+'&other=1'),
        await check(html.replace('Annual Fee','Missing')),await check(html+html),
        await check(html.replace(card.name,'Other product')),await check(html.replace('earn ','earn up to '))]){
      assert.ok(['source_failure','evidence_review','verification_due'].includes(ownerQueue(card,row,row.checkedAt)));
      assert.notEqual(row.status,'verified');
    }
    let link=url;
    globalThis.fetch=async (input,opts)=>input===card.issuerUrl
      ? response('<a href="'+link+'">Offer &amp; Benefit Terms</a>',200,input)
      : opts.headers.referer===card.issuerUrl?response(html):response('',503);
    assert.equal((await fetchCard(card)).extractionMethod,'linked');
    link=url.replace('true','false');
    assert.equal((await fetchCard(card)).status,'needs_review');
    const unavailable=async target=>({status:503,url:target});
    const rendered=await monitorDisclosure(card,[],s=>s.replace(/<[^>]+>/g,''),unavailable,async()=>({status:200,url,html}));
    assert.equal(rendered.status,'verified');
    globalThis.fetch=async()=>{throw Error('timeout');};
    assert.equal((await fetchCard(card)).status,'broken');
  }
  const input=JSON.stringify({cards,catalogVersion:'test'});
  fs.writeFileSync(path.join(dir,'cards.json'),input);
  for(const results of [matches,changes]){
    fs.writeFileSync(path.join(dir,'offers.json'),JSON.stringify({results,checkedAt:new Date(),catalogVersion:'test'}));
    const report=JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('./auto-update-offers.mjs',import.meta.url)),'cards.json','offers.json'],{cwd:dir}));
    assert.equal(report.needsHumanReview,results===matches?0:5);
    assert.equal(report.autoUpdated,0);
    assert.equal(fs.readFileSync(path.join(dir,'cards.json'),'utf8'),input);
  }
  console.log('Amex disclosure, fallback, owner review and updater tests passed.');
} finally {
  globalThis.fetch=original;
  if(flag!==undefined) process.env.CARDPILOT_RENDERED_FALLBACK=flag;
  fs.rmSync(dir,{recursive:true,force:true});
}
