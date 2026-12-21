'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {dayView,axis,hhmm,valid}=require('../Web/room-times');
const day='2026-12-21';
const t=h=>Date.parse(day+'T'+h+':00+08:00');
const r={from:'08:00',end:'22:00',min:60,max:180,busy:[]};
const slot=(a,b)=>({start:t(a),end:t(b)});
test('bar clips, sorts and merges overlapping/adjacent reservations',()=>{
  const v=dayView(day,{...r,busy:[slot('20:00','23:00'),slot('09:00','11:00'),slot('07:00','09:10'),slot('11:00','12:00'),slot('01:00','02:00')]},t('06:00'));
  assert.deepEqual(v.busy,[slot('08:00','12:00'),slot('20:00','22:00')]);
  assert.equal(v.next,t('12:00'));
  assert.deepEqual(v.segments.map(s=>s.type),['busy','free','busy']);
});
test('past, occupied, and too-short gaps offer no times',()=>{
  const v=dayView(day,{...r,busy:[slot('09:30','15:00'),slot('15:45','22:00')]},t('09:00'));
  assert.equal(v.next,undefined);
  assert.equal(dayView(day,r,t('22:01')).next,undefined);
  assert.equal(dayView(day,{...r,busy:[slot('07:00','22:30')]},t('07:00')).next,undefined);
});
test('suggest a quarter hour or the actual minute when only a narrow slot fits',()=>{
  assert.equal(hhmm(dayView(day,r,t('09:11')).next),'09:15');
  const v=dayView(day,{...r,busy:[slot('08:00','12:05'),slot('13:05','22:00')]},t('07:00'));
  assert.equal(v.next,t('12:05'));
});
test('one scale for all rooms, no scaling by room count or usage',()=>{
  const views=[r,{...r,from:'09:30',end:'19:30'}].map(x=>dayView(day,x,t('09:00')));
  const a=axis(views);
  assert.equal(a.ticks.length,8);
  assert.equal(a.percent(t('15:00')),50);
  assert.equal(a.percent(t('04:00')),0);
  assert.equal(a.percent(t('22:00')),100);
  assert.equal(a.end-a.start,14*3600000);
});
test('preview and review enforce half-open intervals, open hours and duration in Beijing time',()=>{
  const room={...r,busy:[slot('10:00','11:00')]};
  for(const [from,end,ok] of [['09:00','10:00',true],['09:01','10:01',false],['11:00','12:00',true],
    ['10:45','11:50',false],['11:00','11:59',false],['08:30','09:40',false],['12:00','15:01',false],['21:30','22:30',false]]){
    assert.equal(valid(day,room,from,end,t('08:30')),ok);
  }
});
