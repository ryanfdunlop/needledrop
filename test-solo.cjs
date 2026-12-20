const assert=require('node:assert/strict');
const {party}=require('./party.cjs');
async function run(){
 let now=Date.now();Date.now=()=>now;
 const songs=Array.from({length:30},(_,i)=>({title:'Believe '+i,artist:'Cher',aliases:[]}));
 let song;const game=party('000000',async t=>{song=t;return 'clip'},async()=>songs);
 const a=game({action:'join',name:'Solo',avatar:0}).key;
 const call=(key,action,data={})=>{const {serial,clip}=game({});return game({key,serial,clip,action,...data})};
 call(a,'settings',{value:{songs:10}});
 assert(call(a,'ready',{ready:true}).countdown,'solo player can start');
 const wait=async ms=>{now+=ms;game({tv:true});await new Promise(r=>setImmediate(r));return game({tv:true})};
 for(let n=1;n<=10;n++){
   let s=await wait(9000);if(n===6)s=await wait(5100);
   assert.equal(s.phase,'playing');
   call(a,'buzz');
   const r=n%2?call(a,'guess',{text:song.title}):call(a,'guess',{text:'wrong answer'});
   assert.equal(r.phase,'reveal',n%2?'correct goes to reveal':'solo wrong answer: no steal, straight to reveal');
 }
 const f=await wait(9000);assert.equal(f.phase,'final');
 assert.equal(f.players[0].score,6,'solo scoring with no-negative floor: 13,3,16,6,19,0,23,3,26,6');
 const two=party('000000',async()=> 'clip',async()=>songs);
 const x=two({action:'join',name:'A'}).key;two({action:'join',name:'B'});
 const c2=(key,action,data={})=>{const {serial,clip}=two({});return two({key,serial,clip,action,...data})};
 c2(x,'settings',{value:{max:2}});
 assert.throws(()=>two({action:'join',name:'C'}),/maximum 2/);
 console.log('Solo: start alone, 10-song game, no steal on wrong answers, scoring; 2-player room cap, score floor passed');
}
run().catch(e=>{console.error(e);process.exitCode=1});
