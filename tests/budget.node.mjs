import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBudget, parseFrenchAmount, parseSavingsPercent, getDaysInLocalMonth,
  getLocalMonthElapsedFraction, formatDuration, SAVINGS_PERCENT, MAX_MONEY_AMOUNT,
} from '../lib/budget.ts';
const local=(y,m,d,h=0,min=0,s=0,ms=0)=>new Date(y,m-1,d,h,min,s,ms);
const date=local(2026,6,16,12);
const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-9,`${actual} != ${expected}`);
test('Original exact 21/144 savings preserved, not rounded to 14.58% in calculations',()=>{
  const b=calculateBudget(1000,100,date);
  assert.equal(b.estimatedSavings,145.83);
  assert.equal(b.grossFunds,900);
  assert.equal(b.netFunds,754.17);
  assert.equal(b.pacedAvailability,341.32);
  assert.equal(b.savingsPercent,SAVINGS_PERCENT);
});
test('0% savings, gross and net agree; accurate pace independent of rounding',()=>{
  const b=calculateBudget(1000,100,date,0);
  assert.equal(b.estimatedSavings,0);
  assert.equal(b.netFunds,900);
  assert.equal(b.dailyPace,33.33);
  assert.equal(b.hourlyPace,1.39);
});
test('Custom 15.25% rate and month-paced amount',()=>{
  const b=calculateBudget(1000,100,date,15.25);
  assert.equal(b.estimatedSavings,152.5);
  assert.equal(b.netFunds,747.5);
  assert.equal(b.pacedAvailability,337.88);
  assert.equal(b.dailyPace,28.25);
});
test('100% reserve: no spendable positive balance',()=>{
  const b=calculateBudget(1000,100,date,100);
  assert.equal(b.estimatedSavings,1000);
  assert.equal(b.netFunds,-100);
  assert.equal(b.pacedAvailability,-100);
  assert.equal(b.dailyPace,0);
  assert.equal(b.timeToEquilibriumSeconds,null);
});
test('Negative balance does not create negative savings',()=>{
  const b=calculateBudget(-100,20,date,25);
  assert.equal(b.estimatedSavings,0);
  assert.equal(b.grossFunds,-120);
  assert.equal(b.netFunds,-120);
  assert.equal(b.timeToEquilibriumSeconds,null);
});
test('Zero balance and no credit stays zero',()=>{
  const r=calculateBudget(0,0,date,15);
  for (const k of ['grossFunds','estimatedSavings','netFunds','netPerRemainingDay','pacedAvailability','hourlyPace','dailyPace']) assert.equal(r[k],0);
  assert.equal(r.timeToEquilibriumSeconds,null);
});
test('Rounding savings at the exact half cent, including max values',()=>{
  assert.equal(calculateBudget(0.05,0,date,10).estimatedSavings,0.01);
  assert.equal(calculateBudget(MAX_MONEY_AMOUNT,0,date,100).estimatedSavings,MAX_MONEY_AMOUNT);
  assert.equal(calculateBudget(MAX_MONEY_AMOUNT,0,date,50).estimatedSavings,50000000000);
});
test('Daily pace derives from original base, correct when hourly pace rounds to zero',()=>{
  const r=calculateBudget(1,0,local(2026,1,1),0);
  assert.equal(r.hourlyPace,0);
  assert.equal(r.dailyPace,0.03);
});
test('Remaining daily net uses inclusive days, handles month-end and leap February',()=>{
  assert.equal(getDaysInLocalMonth(local(2024,2,1)),29);
  assert.equal(getDaysInLocalMonth(local(2026,2,1)),28);
  assert.equal(calculateBudget(100,0,local(2024,2,29),0).netPerRemainingDay,100);
  assert.equal(calculateBudget(144,12,local(2026,1,1)).netPerRemainingDay,3.58);
  assert.equal(calculateBudget(310,0,local(2026,12,1),0).netPerRemainingDay,10);
});
test('Exact calendar fraction at beginning and halfway',()=>{
  assert.equal(getLocalMonthElapsedFraction(local(2026,6,1)),0);
  close(getLocalMonthElapsedFraction(local(2026,6,16)),0.5);
  assert.equal(calculateBudget(100,0,local(2026,6,16),0).pacedAvailability,50);
  assert.ok(getLocalMonthElapsedFraction(local(2026,6,30,23,59,59))<1);
});
test('Remaining time to zero: exactly six hours at 1 dollar/hour, decreases per second',()=>{
  const t=local(2026,6,1,0);
  // 720 dollars over 720 hours: 6 dollars used -> 6 hours.
  assert.equal(calculateBudget(720,6,t,0).timeToEquilibriumSeconds,21600);
  assert.equal(calculateBudget(720,6,local(2026,6,1,0,0,1),0).timeToEquilibriumSeconds,21599);
  assert.equal(calculateBudget(720,6,local(2026,6,1,6),0).timeToEquilibriumSeconds,null);
});
test('No countdown when the deficit cannot recover before month resets',()=>{
  assert.equal(calculateBudget(100,101,local(2026,6,1),0).timeToEquilibriumSeconds,null);
  assert.equal(calculateBudget(100,100,local(2026,6,1),0).timeToEquilibriumSeconds,null);
  assert.equal(calculateBudget(100,1,local(2026,6,1),100).timeToEquilibriumSeconds,null);
});
test('Exact cent math for negative rounding symmetric away from zero',()=>{
  assert.equal(calculateBudget(-1,0,local(2026,6,1,12),0).pacedAvailability,-0.02);
  assert.equal(calculateBudget(1,0,local(2026,6,1,12),0).pacedAvailability,0.02);
});
test('French decimals, grouping, positive and negative',()=>{
  assert.deepEqual(parseFrenchAmount('1 234,56'),{ok:true,value:1234.56});
  assert.deepEqual(parseFrenchAmount('-.5'),{ok:true,value:-0.5});
  assert.deepEqual(parseFrenchAmount('2450,50'),{ok:true,value:2450.5});
  assert.deepEqual(parseFrenchAmount('99 999 999 999,99'),{ok:true,value:MAX_MONEY_AMOUNT});
});
test('Invalid amounts and invalid percentages rejected',()=>{
  for(const x of ['','bonjour','1,234','1,2.3','100000000000,00','1 23,00','-0,004'])assert.equal(parseFrenchAmount(x).ok,false,x);
  for(const x of ['','-1','100,01','15,001','Infinity','abc']) assert.equal(parseSavingsPercent(x).ok,false,x);
  for(const x of ['0','100','15,25','14.58']) assert.equal(parseSavingsPercent(x).ok,true,x);
  for(const x of [NaN,Infinity,-1,101,15.001])assert.equal(calculateBudget(100,0,date,x),null);
  assert.equal(calculateBudget(NaN,0,date),null);
  assert.equal(calculateBudget(100,-1,date),null);
  assert.equal(calculateBudget(100,0,new Date(NaN)),null);
});
test('Duration formatting',()=>{
  assert.equal(formatDuration(90061),'1 j 1 h 1 min 1 s');
  assert.equal(formatDuration(0),'0 j 0 h 0 min 0 s');
  assert.equal(formatDuration(-1),null);
});
test('Stress: 5000 deterministic combinations preserve identities and no nonfinite values',()=>{
  let state=271828;
  function rng(){state=(state*1664525+1013904223)>>>0;return state/2**32;}
  for(let i=0;i<5000;i++){
    const amount=Math.round((rng()*200000-50000)*100)/100;
    const credit=Math.round(rng()*10000000)/100;
    const rate=Math.round(rng()*10000)/100;
    const now=local(2024+Math.floor(rng()*4),1+Math.floor(rng()*12),1+Math.floor(rng()*28),Math.floor(rng()*24),0,0);
    const r=calculateBudget(amount,credit,now,rate);
    assert.ok(r);
    for(const value of Object.values(r)) if(typeof value==='number') assert.ok(Number.isFinite(value));
    close(r.grossFunds,Math.round((amount-credit)*100)/100);
    close(r.netFunds,Math.round((r.grossFunds-r.estimatedSavings)*100)/100);
    assert.ok(r.estimatedSavings>=0);
    assert.ok(r.estimatedSavings<=Math.max(amount,0)+0.01);
    if(r.timeToEquilibriumSeconds!==null) assert.ok(r.timeToEquilibriumSeconds>0 && r.timeToEquilibriumSeconds<=31*86400);
  }
});
