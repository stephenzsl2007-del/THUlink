'use strict';
// The library has two page layouts: some have a leading row number.
// Prefer the table's headings; in older layouts anchor at the first time.
function seatRecordCells(row,table){
  const clean=s=>String(s||'').replace(/\s+/g,' ').trim();
  const cells=Array.from(row?.cells||[],c=>clean(c.innerText));
  const headers=Array.from(table?.tHead?.rows?.[0]?.cells||table?.rows?.[0]?.cells||[],c=>clean(c.innerText).replace(/\s/g,''));
  const position=re=>headers.findIndex(h=>re.test(h));
  const dateText=/^\d{4}[-/]\d{1,2}[-/]\d{1,2}[ T]\d{1,2}[:：]\d{2}/;
  const i=cells.findIndex(c=>dateText.test(c));
  if(i<2)return null;
  const byHeader=headers.length===cells.length&&i===position(/开始时间/);
  const col=(pattern,offset)=>byHeader&&position(pattern)>=0?position(pattern):i+offset;
  const order=cells[col(/^预约(编号|号)$/, -2)];
  const location=cells[col(/预约空间|座位|预约地点|位置/,-1)];
  const statusIndex=col(/当前状态|预约状态|^状态$/,2);
  const status=cells[statusIndex],end=cells[col(/结束时间/,1)];
  if(!order||!location||!status||order.length>100||location.length>180||status.length>60)return null;
  return {order,location,start:cells[i].replaceAll('/','-').replace('：',':'),end:dateText.test(end||'')?end:null,status,statusIndex};
}
if(typeof module!=='undefined')module.exports=seatRecordCells;
