'use strict';
// Only normalized classroom grids are eligible. In particular, there are
// no provider links, login material or individual reports in this cache.
class ClassroomWeeks {
  #entries=new Map();
  #scope='';
  #current=0;
  clear(scope=''){
    this.#entries.clear();
    this.#scope=scope;
    this.#current=0;
  }
  #prune(scope,now){
    if(scope!==this.#scope)this.clear(scope);
    for(const [week,{at}] of this.#entries){
      if(now<at||now-at>=30*60000)this.#entries.delete(week);
    }
  }
  put(scope,grid,isCurrent,at=Date.now()){
    if(!grid?.wholeWeek||!Number.isInteger(grid.week)||grid.week<1||grid.week>60||
      grid.dates?.length!==7||!grid.weeks?.includes(grid.week)||!grid.rows?.length||
      !grid.rows.every(row=>Array.isArray(row.states)&&row.states.length===42))return;
    this.#prune(scope,at);
    if(isCurrent)this.#current=grid.week;
    this.#entries.delete(grid.week);
    this.#entries.set(grid.week,{at,grid});
    while(this.#entries.size>3)this.#entries.delete(this.#entries.keys().next().value);
  }
  get(scope,week,now=Date.now()){
    this.#prune(scope,now);
    const hit=this.#entries.get(week||this.#current);
    return hit&&{...hit,fresh:now-hit.at<3*60000};
  }
}
if(typeof module!=='undefined')module.exports=ClassroomWeeks;
