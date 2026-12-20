const assert=require('node:assert/strict');
const {party}=require('./party.cjs');
async function run(){
 let now=Date.now();Date.now=()=>now;
 const songs=Array.from({length:30},(_,i)=>({title:'Believe '+i,artist:'Cher',aliases:[]}));
 let song;
 const game=party('000000',async t=>{song=t;return 'clip'},async()=>songs);
 const a=game({action:'join',name:'Red',avatar:4}).key;
 const b=game({action:'join',name:'Blue',avatar:2}).key;
 const call=(key,action,data={})=>{const {serial,clip}=game({});return game({key,serial,clip,action,...data})};
 // only the first player can change settings; bad values ignored
 call(b,'settings',{value:{songs:10}});
 assert.equal(game({key:a}).settings.songs,18,'non-owner cannot change');
 assert.equal(game({key:a}).canSet,true);assert.equal(game({key:b}).canSet,false);
 call(a,'settings',{value:{songs:10,seconds:20,steals:false,max:4,choices:2,picks:false,songsX:5,seconds2:99}});
 call(a,'settings',{value:{seconds:45}});
 const g=game({key:a}).settings;
 assert.deepEqual([g.songs,g.seconds,g.steals,g.max,g.choices,g.picks,g.floor],[10,20,false,4,2,false,true]);
 const c=game({action:'join',name:'Green'}).key,d=game({action:'join',name:'Pink'}).key;
 assert.throws(()=>game({action:'join',name:'Gold'}),/Room full: maximum 4/);
 call(c,'leave');call(d,'leave');
 assert.throws(()=>call(b,'ready',{ready:true,themes:['a','b','c','d']}),/up to 3/);
 call(a,'ready',{ready:true,themes:['80s music']});call(b,'ready',{ready:true,themes:['Disney songs']});
 const wait=async ms=>{now+=ms;game({tv:true});await new Promise(r=>setImmediate(r));return game({tv:true})};
 for(let n=1;n<=10;n++){
   let s=await wait(9000);
   if(n===6){assert.equal(s.phase,'break');s=await wait(5100)}
   assert.equal(s.phase,'playing');assert.equal(s.number,n);assert.equal(s.theme,'80s music');
   if(n===1){
     assert(s.seconds<=20&&s.seconds>=19,'20s song time');
     const turn=call(a,'buzz');
     assert.equal(turn.options.length,0,'no choices until asked');
     assert.equal(call(a,'choices').options.length,2,'2 choices when asked');
     const wrong=call(a,'guess',{text:'nope nope'});
     assert.equal(wrong.phase,'reveal','steals off: wrong answer goes to reveal');
   }else if(n===2){
     const turn=call(b,'buzz');call(b,'choices');
     const pick=call(b,'pick',{title:song.title});
     assert.equal(pick.award,'correct-answer');assert.equal(pick.delta,Math.round(10*2/8)||1);
   }else assert.equal((await wait(21000)).phase,'reveal');
 }
 assert.equal((await wait(9000)).phase,'final','final after 10 songs');
 // voice/type only: no options
 call(a,'again');call(a,'settings',{value:{mc:false,songs:25,steals:true}});
 call(a,'ready',{ready:true});call(b,'ready',{ready:true});
 let s=await wait(9000);assert.equal(s.phase,'playing');
 call(a,'buzz');assert.equal(call(a,'choices').options.length,0,'mc off: no options even when asked');
 assert.equal(call(a,'guess',{text:'wrong'}).phase,'steal','steals back on');
 console.log('Settings: owner-only, validation, max players, 10-song game, break, 20s timer, 2 choices, steals off/on, mc off, setter-only music picks, 3-pick limit passed');
}
run().catch(err=>{console.error(err);process.exitCode=1});
