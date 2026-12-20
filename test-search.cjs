const assert=require('node:assert/strict');
const {party}=require('./party.cjs');
const {filter}=require('./catalogue.cjs');
const tick=()=>new Promise(r=>setImmediate(r));
async function test(){
 let now=Date.now();Date.now=()=>now;
 const calls=[];
 const search=async term=>{
   calls.push(term);
   return filter(term,Array.from({length:45},(_,i)=>({trackName:'Track '+i,artistName:term.replace("90s house","Crystal Waters"),releaseDate:'1995-01-01'})));
 };
 const game=party('123456',async()=> 'mock',search);
 const {key}=game({action:'join',name:'Ryan'});
 function cmd(action,props={}){const {serial,clip}=game({});return game({key,serial,clip,action,...props})}
 cmd('host',{pin:'123456'});
 cmd('start',{themes:['Daft Punk','90s house','daft punk'],order:'cycle',count:8});
 const seen=new Set();
 for(let i=0;i<18;i++){
   await tick();
   const s=cmd('buzz');
   assert(s.mine);assert.equal(s.theme,i%2?'90s house':'Daft Punk');
   const opts=cmd('choices').options;
   assert.equal(opts.length,8);
   assert(opts.every(o=>o.artist===(i%2?"Crystal Waters":"Daft Punk")));
   const r=cmd('pick',{title:opts[0].title});
   assert(!seen.has(r.answer.title));seen.add(r.answer.title);
   now+=9000;
   if(game({}).phase==='break'){now+=5500;game({})}
 }
 assert.deepEqual(calls,['Daft Punk','90s house']);
 assert.equal(game({}).phase,'final');
 console.log('18-song custom mix, rotation, same-theme choices and no repeats passed');
}
test().catch(e=>{console.error(e);process.exitCode=1});

