import test from 'node:test';
import assert from 'node:assert/strict';
import {validatePayPalSupportUrl,resolvePayPalSupportUrl,openPayPalSupport,VERIFIED_CITRUS_PAYPAL_URL} from '../lib/support.ts';
import {localizedCopy,languages} from '../lib/preferences.ts';

// The exact verified public destination is passed only to injected test doubles.
// No actual browser, network or payment is opened by any test.
const fixture = 'https://www.paypal.com/donate/?business=VXSC7RRYQUWL8&no_recurring=1&item_name=Support+Citrus%2C+a+free+budgeting+app+for+everyone.+Your+voluntary+contribution+helps+maintain+and+improve+it.+Thank+you%21&currency_code=CAD';
test('Accept exact verified support destination with donor-set amount and no recurring payments',()=>{
  assert.equal(VERIFIED_CITRUS_PAYPAL_URL,fixture);
  assert.equal(validatePayPalSupportUrl(fixture),fixture);
  const u=new URL(fixture);
  assert.equal(u.origin,'https://www.paypal.com');
  assert.equal(u.pathname,'/donate/');
  assert.deepEqual([...u.searchParams.keys()],['business','no_recurring','item_name','currency_code']);
  assert.equal(u.searchParams.get('business'),'VXSC7RRYQUWL8');
  assert.equal(u.searchParams.get('no_recurring'),'1');
  assert.equal(u.searchParams.get('currency_code'),'CAD');
  assert.match(u.searchParams.get('item_name'),/voluntary contribution/);
});
test('No missing-env blocker; explicit empty, altered or wrong-type config disables support',()=>{
  assert.equal(resolvePayPalSupportUrl(undefined),fixture);
  assert.equal(resolvePayPalSupportUrl(fixture),fixture);
  for(const value of ['',null,42,'https://paypal.me/other']) assert.equal(resolvePayPalSupportUrl(value),null);
});
test('Reject any wrong recipient, host, tampered parameters, recurring payment or forced amount',()=>{
  for(const value of [undefined,null,'',0,' '+fixture,fixture+'\n',fixture.replace('https:','http:'),fixture.replace('www.paypal.com','paypal.com.evil.example'),fixture.replace('www.paypal.com','paypal.com@evil.example'),fixture.replace('www.paypal.com','www.paypal.com:443'),fixture.replace('VXSC7RRYQUWL8','OTHER'),fixture.replace('no_recurring=1','no_recurring=0'),fixture.replace('currency_code=CAD','currency_code=USD'),fixture.replace('Support+Citrus','Support+Other'),fixture.replace('&no_recurring=1',''),fixture+'&amount=5',fixture+'&business=OTHER',fixture+'&no_recurring=0',fixture+'&return=https://evil.example',fixture+'#x','https://paypal.me/other','https://www.paypal.com/ncp/payment/OTHER','https://www.paypal.com/donate/?hosted_button_id=OTHER']) assert.equal(validatePayPalSupportUrl(value),null,String(value));
});
test('Button boundary: exact hosted destination is passed unchanged, without private budget data',async()=>{
  const opens=[];
  const result=await openPayPalSupport(fixture,async url=>{opens.push(url);});
  assert.equal(result,'opened');assert.deepEqual(opens,[fixture]);
});
test('Button boundary: unconfigured/malformed destinations do not open anything',async()=>{
  let attempts=0;
  for(const invalid of [undefined,null,'','https://evil.example']) assert.equal(await openPayPalSupport(invalid,async()=>{attempts++;}),'unavailable');
  assert.equal(attempts,0);
});
test('Button boundary: device launch failure is recoverable without modifying app access',async()=>{
  const failed=await openPayPalSupport(fixture,async()=>{throw Error('No external handler');});
  assert.equal(failed,'failed');
  assert.equal(await openPayPalSupport(fixture,async()=>{}),'opened');
});
test('All app languages include voluntary and unavailable copy, with a PayPal button',()=>{
  for(const lang of languages){
    const copy=localizedCopy[lang];
    for(const key of ['supportTitle','supportDescription','supportButton','supportHint','supportOpening','supportUnavailable','supportError']) assert.ok(copy[key].length>0,key);
    assert.match(copy.supportButton,/PayPal/);
  }
});
