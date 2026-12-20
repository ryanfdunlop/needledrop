const assert=require('node:assert/strict');
const {party}=require('./party.cjs');
async function run(){
 let now=Date.now();Date.now=()=>now;
 const songs=Array.from({length:24},(_,i)=>({title:'Believe '+i,artist:'Cher',aliases:[]}));
 let song;
 const game=party('000000',async t=>{song=t;return 'clip'},async()=>songs);
 const a=game({action:'join',name:'Red',avatar:4}).key;
 const b=game({action:'join',name:'Blue',avatar:2}).key;
 const call=(key,action,data={})=>{const {serial,clip}=game({});return game({key,serial,clip,action,...data})};
 assert(!call(a,'ready',{ready:true}).countdown);
 assert(call(b,'ready',{ready:true}).countdown);
 const wait=async ms=>{now+=ms;game({tv:true});await new Promise(r=>setImmediate(r));return game({tv:true})};
 for(let n=1;n<=18;n++){
   let s=await wait(9000);
   if([6,11,16].includes(n)){assert.equal(s.phase,'break');s=await wait(5100)}
   assert.equal(s.phase,'playing');assert(!s.hasHost);assert.equal(s.number,n);
   if(n===1){
     assert(call(a,'buzz').mine);
     assert.equal(call(a,'guess',{text:'wrong'}).phase,'steal');
     await wait(5100);
     assert(!call(a,'buzz').mine);
     assert(call(b,'buzz').mine);
     const hit=call(b,'guess',{text:song.title.replace('Believe','Belive')+' Cher'});
     assert.equal(hit.award,'song-and-artist-jackpot');
     assert.equal(hit.delta,18);
     assert(call(b,'leave').away);
     assert.equal(call(b,'resumeSeat').players.find(p=>p.name==='Blue').score,18);
   }else assert.equal((await wait(31000)).phase,'reveal');
 }
 assert.equal((await wait(9000)).phase,'final');
 assert(call(a,'again').players.every(p=>p.score===0&&!p.ready));
 call(a,'ready',{ready:true});now+=61000;
 assert(game({key:a}).countdown);
 assert(game({key:b}).away);
 console.log('No host: ready, steal, typo, jackpot, rejoin, 18 songs, breaks, final, rematch and idle lobby passed');
}
run().catch(err=>{console.error(err);process.exitCode=1});
