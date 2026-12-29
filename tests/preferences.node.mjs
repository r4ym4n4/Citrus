import test from 'node:test';
import assert from 'node:assert/strict';
import {localizedCopy,languages,currencies,makeMoneyFormatter,isLanguage,isCurrency,substitute} from '../lib/preferences.ts';
test('All three languages cover every text key and interpolation parameter',()=>{
  const keys=Object.keys(localizedCopy.fr).sort();
  for(const language of languages){
    assert.deepEqual(Object.keys(localizedCopy[language]).sort(),keys);
    for(const key of keys) {
      assert.ok(localizedCopy[language][key].length>0, key);
      const params = s => [...s.matchAll(/\{([a-z]+)\}/g)].map(m=>m[1]).sort();
      assert.deepEqual(params(localizedCopy[language][key]),params(localizedCopy.fr[key]),key);
    }
  }
});
test('Language and currencies validate saved preference values',()=>{
  for(const x of ['fr','en','es']) assert.ok(isLanguage(x));
  for(const x of ['CAD','EUR','USD','GBP','MXN','AUD','CHF']) assert.ok(isCurrency(x));
  for(const x of [null,'','xyz',undefined]) {assert.ok(!isLanguage(x));assert.ok(!isCurrency(x));}
});
test('All language/currency combinations format monetary values without converting',()=>{
  for(const lang of languages)for(const currency of currencies){
    const fmt=makeMoneyFormatter(lang,currency);
    for(const n of [123.45,-123.45,0]){
      const val=fmt(n);assert.ok(typeof val==='string'&&!val.includes('NaN')&&val!=='—');
      assert.ok(val.replace(/\D/g,'').includes(n===0?'000':'12345'),val);
    }
    assert.equal(fmt(NaN),'—');
  }
});
test('Named substitutions',()=>assert.equal(substitute(localizedCopy.en.remainingMany,{n:10}),'10 days left'));

test('Currency filtering and common currencies',async()=>{
  const {filterCurrencies}=await import('../lib/preferences.ts');
  assert.equal(filterCurrencies('').length,34);
  assert.deepEqual(filterCurrencies('jpy'),['JPY']);
  assert.deepEqual(filterCurrencies('notacurrency'),[]);
  assert.ok(filterCurrencies('€').includes('EUR'));
});
