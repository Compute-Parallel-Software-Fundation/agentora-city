export const maxResidents=100;
export const concurrency=10;
const modelBudget=10;

// Social rounds have no model decisions. Do not skip their cohort in the rotation.
export function modelRound(count:number,round:number,rulesOnly:boolean) {
  const turn=round-Math.floor(round/3)-1;
  const start=(turn*modelBudget)%count;
  const calls=new Set<number>();
  return {
    claim(index:number) {
      if (rulesOnly || round%3===0 || calls.has(index) || (index-start+count)%count>=modelBudget) return false;
      calls.add(index);
      return true;
    },
    get used() { return calls.size; },
  };
}

export async function pool<T,R>(items:T[],limit:number,run:(item:T,index:number)=>Promise<R>) {
  const results:PromiseSettledResult<R>[]=[];
  let next=0;
  async function worker() {
    while (next<items.length) {
      const i=next++;
      try {
        results[i]={status:'fulfilled',value:await run(items[i],i)};
      } catch (reason) {
        results[i]={status:'rejected',reason};
      }
    }
  }
  await Promise.all(Array.from({length:Math.min(limit,items.length)},worker));
  return results;
}
