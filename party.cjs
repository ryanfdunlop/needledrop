const crypto=require('node:crypto');
const packs=require('./music/packs.json');
const catalogue=require('./catalogue.cjs');
const CAST=27; // characters in web/cast.png (6x5 grid)
const token=()=>crypto.randomBytes(16).toString('hex');
const clean=s=>s.normalize('NFD').toLowerCase().replace(/[\u0300-\u036f'’]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
function similar(a,b){
  if(a===b)return true;
  if(a.length<4||b.length<4)return false;
  let row=Array.from({length:b.length+1},(_,i)=>i);
  for(const x of a){
    const next=[row[0]+1];
    for(let j=0;j<b.length;j++)next.push(Math.min(row[j]+(x!==b[j]),row[j+1]+1,next[j]+1));
    row=next;
  }
  return row[b.length]<=Math.max(1,Math.floor(b.length*.16));
}
function match(answer,title){
  const norm=s=>clean(s.replace(/[’']/g,'').replace(/&/g,' and ')).replace(/\b(the|a|an)\b/g,' ').replace(/\s+/g,' ').trim();
  if(!norm(title)||!norm(answer))return clean(title)!==''&&clean(title)===clean(answer);
  const words=norm(answer).split(' '),target=norm(title).split(' ');
  const phonetic=w=>w.replace(/ph/g,'f').replace(/ck/g,'k').replace(/(.)\1+/g,'$1').replace(/[aeiouy]/g,'');
  return words.some((_,i)=>target.every((t,j)=>{
    const w=words[i+j]||'';
    if(similar(w,t))return true;
    return w.length>=4&&t.length>=4&&phonetic(t).length>=3&&phonetic(w)===phonetic(t);
  }))||target.join('').length>=5&&words.join('')===target.join('');
}
async function lookup(t){
 const url='https://itunes.apple.com/search?country=CA&media=music&entity=song&explicit=No&limit=15&term='+encodeURIComponent(t.artist+' '+t.title);
 const res=await fetch(url,{signal:AbortSignal.timeout(6500)});
 if(!res.ok)throw Error('Apple search '+res.status);
 const base=n=>clean(String(n).replace(/\s*[\[(][^\])]*[\])]/g,''));
 const sameArtist=a=>{const x=clean(a),y=clean(t.artist);return x===y||x.startsWith(y+' ')||y.startsWith(x+' ')||x.includes(' '+y)||x.split(/ (?:and|x|with) /).includes(y)};
 const row=(await res.json()).results.find(r=>r.previewUrl?.startsWith('https://')&&r.trackExplicitness!=='explicit'&&
   !/[(\[][^)\]]*\b(?:live|acoustic|remix|instrumental|karaoke|piano|demo|lullab|cover|slowed|sped up)\b/i.test(r.trackName)&&
   sameArtist(r.artistName)&&[t.title,...t.aliases].some(n=>base(n)===base(r.trackName)));
 return row?.previewUrl;
}
function shuffle(items){
 const a=items.slice();for(let i=a.length-1;i;i--){let j=crypto.randomInt(i+1);[a[i],a[j]]=[a[j],a[i]]}return a;
}
function party(pin,resolve=lookup,search=resolve===lookup?catalogue.search:catalogue.backup){
 let themes=[],cycle=false,pools=new Map(),played=new Set(),pool=[],limit=8;
 let players=[],phase='lobby',theme=Object.keys(packs)[0],number=0,serial=0,turn=null,options=[],track,url='',result='',deadline=0,locked=[],remaining=0,deck=[],choices=8,sound=true,volume=70,allowed=Array.from({length:30},(_,i)=>(i+10)%30),host='',failures=0,blocked=0,clip=0;
 let fx=65,award='',lastGuess='',delta=0,playerId=0,picked=false;
 let settings={songs:18,seconds:30,steals:true,max:10,mc:true,choices:4,picks:true,floor:true};
 const allowedSettings={songs:[10,18,25],seconds:[15,20,30],steals:[true,false],max:[2,4,6,8,10],mc:[true,false],choices:[2,4,6,8],picks:[true,false],floor:[true,false]};
 const active=()=>players.filter(p=>!p.away);
 function readyClock(){
   if(phase!=='lobby')return;
   deadline=active().length&&active().every(q=>q.ready)?deadline||Date.now()+6500:0;
 }
 function startAuto(){
   const votes=Array.from({length:12},(_,i)=>active().map(q=>q.votes?.[i])).flat().filter(Boolean);
   const own=(active()[0]?.votes||[]).filter(Boolean);
   const picked=settings.picks?votes:own;
   themes=[...new Set(picked.length?picked:['Top hits right now','90s hits','Christmas classics'])].slice(0,30);
   cycle=true;
   reset();number=1;load();
 }
 function advance(){
   deadline=0;
   if(number>=settings.songs){phase='final';serial++;result='';turn=null;award='';return}
   if([5,10,15,20].filter(b=>b<settings.songs).includes(number)){phase='break';turn=null;result='';deadline=Date.now()+5000;return}
   number++;load();
 }
 let reaction=null,sequence=0;
 function chooseAvatar(id,owner){
   const available=n=>Number.isInteger(n)&&n>=0&&n<CAST&&!players.some(q=>q!==owner&&q.avatar===n);
   if(available(id))return id;
   if(id!==undefined)throw Error('That character just joined. Choose another one.');
   return Array.from({length:CAST},(_,i)=>i).find(available)??0;
 }
 const points=()=>[10,20,30,50,75][Math.min(4,Math.floor((number-1)/5))];
 function reset(){
   serial++;phase='lobby';track=null;url='';turn=null;result='';number=0;deadline=0;
   players=active();players.forEach(p=>{p.score=0;p.ready=false;p.seen=Date.now()});lastGuess='';award='';pools.clear();played.clear();deck=[];pool=[];
 }
 function play(){phase='playing';deadline=Date.now()+remaining;turn=null;clip++}
 async function load(){
   const id=++serial;
   phase='loading';turn=null;locked=[];url='';deadline=0;result='';
   const available=themes.filter(t=>!pools.has(t)||pools.get(t).deck.length);
   if(!available.length){phase='error';result='No new songs left. Pick another mix.';return}
   theme=cycle?themes.slice((number-1)%themes.length).concat(themes).find(t=>available.includes(t)):shuffle(available)[0];
   const term=theme;
   if(!pools.has(term)){
     let rows=[];
     try{rows=await search(term)}catch{}
     if(id!==serial)return;
     if(!rows.length)rows=catalogue.backup(term);
     if(!rows.length){if(available.length>1){pools.set(term,{pool:[],deck:[]});return load()}phase='error';result='No matches for '+term+'. Check internet or change your search.';return}
     pools.set(term,{pool:rows,deck:shuffle(rows)});
   }
   ({deck,pool}=pools.get(term));
   choices=settings.mc?[8,6,4,2].find(n=>n<=settings.choices&&n<=pool.length)||0:0;
   for(let i=0;i<10;i++){
     while(deck.length&&played.has(catalogue.norm(deck.at(-1).title)))deck.pop();
     if(!deck.length)break;
     const t=deck.pop();
     try{
       const src=t.preview||await resolve(t);
       if(serial!==id)return;
       if(!src)continue;
       played.add(catalogue.norm(t.title));track=t;url=src;remaining=settings.seconds*1000;play();return;
     }catch{if(id!==serial)return;break}
   }
   phase='error';result='No verified preview. Check laptop internet or retry.';
 }
 function verdict(ok,artist=false,pick=false){
   picked=pick;
   award=!ok?'incorrect-answer':artist?'song-and-artist-jackpot':pick?'correct-answer':'unassisted-correct-bonus';
   const base=points(),earned=pick?Math.max(1,Math.round(base*options.length/8)):base+3;
   delta=ok?earned+(artist?base/2:0):-base;
   if(settings.floor&&delta<0)delta=-Math.min(base,Math.max(0,turn.score));
   turn.score+=delta;
   result=turn.name+'  '+(ok?(artist?'DOUBLE HIT! +':'Correct! +'):'Missed ')+delta;
   locked.push(turn.id);
   phase=!ok&&settings.steals&&active().some(p=>!locked.includes(p.id))?'steal':'reveal';
   deadline=Date.now()+(phase==='steal'?5000:artist?8000:6500);
 }
 function tick(){
   if(deadline&&Date.now()>=deadline){
     if(phase==='lobby')startAuto();
     else if(phase==='answer')verdict(false);
     else if(phase==='playing'){phase='reveal';deadline=Date.now()+6000;result='Time’s up'}
     else if(phase==='steal'){remaining=Math.max(8000,remaining);play()}
     else if(phase==='reveal')advance();
     else if(phase==='break'){number++;load()}
   }
 }
 function request(m){
   const now=Date.now();
   let p=players.find(p=>p.key===m.key);
   if(p)p.seen=now;
   if(phase==='lobby'){
     for(const guest of active())if(now-guest.seen>60000){guest.away=true;guest.ready=false}
     readyClock();
   }
   tick();
   if(p&&m.action==='leave'&&!p.away){
     p.away=true;
     if(p===turn&&phase==='answer'){remaining=Math.max(7000,remaining);play()}
     p.ready=false;readyClock();
   }
   if(p?.away&&m.action==='resumeSeat'){
     if(active().length>=settings.max)throw Error('Room full');
     p.away=false;readyClock();
   }
   if(p?.away)return {away:true,name:p.name,score:p.score};
   if(m.action==='join'&&!p){
     const name=String(m.name||'').trim().slice(0,18);
     if(active().length>=settings.max)throw Error('Room full: maximum '+settings.max+' players.');
     if(!name||players.some(q=>q.name.toLowerCase()===name.toLowerCase()))throw Error('Enter a unique name.');
     p={id:++playerId,key:token(),name,seen:now,avatar:chooseAvatar(m.avatar),score:0,buzz:allowed.includes(m.buzz)?m.buzz:allowed[0]};players.push(p);readyClock();
   }
   if(m.action==='host'&&p){
     if(now<blocked)throw Error('Wait a minute before retrying');
     if(m.pin!==pin){if(++failures>=5){blocked=now+60000;failures=0}throw Error('Check the PIN on the laptop')}
     host=p.key;failures=0;
   }
   const admin=!!p&&p.key===host;
   if(p&&m.action==='react'&&['CHEER','DANCE','WOW'].includes(m.value)&&now-(p.lastReact||0)>2400){
      p.lastReact=now;reaction={n:++sequence,avatar:p.avatar,value:m.value,at:now};
   }
   const canSet=!!p&&(p===active()[0]||admin);
   if(canSet&&phase==='lobby'&&m.action==='settings'&&m.value&&typeof m.value==='object'){
     for(const [k,v] of Object.entries(m.value))if(allowedSettings[k]?.includes(v))settings[k]=v;
   }
   if(p&&m.action==='avatar'&&['lobby','reveal','final'].includes(phase))p.avatar=chooseAvatar(m.value,p);
   if(m.serial===serial){
     if(p&&phase==='lobby'&&m.action==='ready'){
       const tags=Array.isArray(m.themes)?m.themes:[];
       if(tags.length>3||tags.some(t=>typeof t!=='string'||t.length>80))throw Error('Pick up to 3 music categories.');
       p.votes=tags.map(t=>t.trim()).filter(Boolean);p.limit=[4,6,8].includes(m.count)?m.count:8;
       p.ready=!!m.ready;readyClock();
     }
     if(p&&m.action==='again'&&['error','final'].includes(phase))reset();
     if(p&&m.action==='retry'&&phase==='error'&&!admin)load();
     if(p&&m.action==='resume'&&phase==='paused'&&!admin)play();
     if(admin){
       if(m.action==='credit'&&lastGuess&&turn&&award==='incorrect-answer'&&['steal','reveal'].includes(phase)){
         turn.score-=delta;verdict(true,m.artist===true);lastGuess='';
       }
       if(m.action==='start'&&phase==='lobby'){
         const tags=Array.isArray(m.themes)?m.themes:[m.theme];
         if(!tags.length||tags.length>12||tags.some(t=>typeof t!=='string'||!t.trim()||t.length>80))throw Error('Add 1–12 search terms.');
         themes=tags.map(t=>t.trim()).filter((t,i,a)=>a.findIndex(x=>x.toLowerCase()===t.toLowerCase())===i);
         cycle=m.order==='cycle';if([2,4,6,8].includes(m.count))settings.choices=m.count;reset();number=1;load()
       }
       else if(m.action==='retry'&&phase==='error')load();
       else if(m.action==='next'&&phase==='reveal')advance();
       else if(m.action==='reset')reset();
       else if(m.action==='pause'&&phase==='playing'){remaining=deadline-now;deadline=0;phase='paused'}
       else if(m.action==='resume'&&phase==='paused')play();
       else if(m.action==='steal'&&phase==='steal'){remaining=Math.max(7000,remaining);play()}
       else if(m.action==='reveal'&&['playing','paused','steal'].includes(phase)){phase='reveal';deadline=now+6500}
       else if(m.action==='replay'&&['playing','paused'].includes(phase)){remaining=settings.seconds*1000;play()}
       else if(m.action==='sound')sound=!sound;
       else if(m.action==='volume'&&[25,50,70,100].includes(m.value))volume=m.value;
       else if(m.action==='fx'&&[0,25,50,75,100].includes(m.value))fx=m.value;
       else if(m.action==='allow'&&Number.isInteger(m.value)&&m.value>=0&&m.value<30){
         if(!allowed.includes(m.value))allowed.push(m.value);
         else if(allowed.length>1)allowed=allowed.filter(v=>v!==m.value);
         players.forEach(q=>{if(!allowed.includes(q.buzz))q.buzz=allowed[0]});
       }
     }
     if(p&&m.action==='voice'&&allowed.includes(m.value))p.buzz=m.value;
     if(p&&phase==='playing'&&m.action==='buzz'&&m.clip===clip&&!locked.includes(p.id)){
       remaining=deadline-now;turn=p;lastGuess='';award='';result='';phase='answer';deadline=now+30000;
       options=[];
     }else if(p&&p===turn&&phase==='answer'){
       if(m.action==='choices'&&choices&&!options.length)options=shuffle([track,...shuffle(pool.filter(t=>t.title!==track.title)).slice(0,choices-1)]);
       if(m.action==='reduce'&&options.length>2)options=shuffle([track,...shuffle(options.filter(t=>t!==track)).slice(0,options.length-3)]);
       if(m.action==='pick'&&options.length&&options.some(t=>t.title===m.title))verdict(m.title===track.title,false,true);
       if(m.action==='guess'&&typeof m.text==='string'&&m.text.trim()){
         const text=m.text.slice(0,120);lastGuess=text;
         const title=track.title.replace(/\s*[(\[].*$/,'').trim();
         const variants=[track.title,...track.aliases];
         if(title.length>=4&&!/^(christmas|love|baby|rock|song)$/i.test(title))variants.push(title);
         if(clean(title)==='smells like teen spirit')variants.push('teen spirit');
         const artist=track.artist.split(/\s+(?:feat\.?|ft\.?|featuring)\s+/i)[0];
         verdict(variants.some(t=>match(text,t)),match(text,artist),options.length>0);
       }
     }
   }
   const mine=!!p&&turn===p&&phase==='answer';
   return {serial,clip,phase,number,theme,result,choices,volume,allowed,sound,admin,fx,hasHost:!!host,settings,canSet,categories:phase==='lobby'?catalogue.categories():undefined,award:result&&['reveal','steal'].includes(phase)&&turn?award:'',id:p?.id,key:p?.key,
    seconds:Math.ceil(Math.max(0,deadline-Date.now())/1000),mine,canBuzz:!!p&&phase==='playing'&&!locked.includes(p.id),
    review:admin&&award==='incorrect-answer'&&['steal','reveal'].includes(phase)?lastGuess:'',delta,base:number?points():10,
    taken:players.filter(q=>q!==p).map(q=>q.avatar),reaction:m.tv&&reaction&&now-reaction.at<2200?reaction:null,
    countdown:phase==='lobby'&&!!deadline, votes:p?.votes||[],
    players:active().map(({id,name,score,buzz,avatar,ready})=>({id,name,score,buzz,avatar,ready:!!ready})),turn:turn?.name,buzzer:turn?.buzz,
    options:mine?options.map(({title,artist})=>({title,artist})):[],answer:phase==='reveal'?track:null,
    url:m.tv&&phase==='playing'?url:undefined};
 }
 return request;
}
module.exports={party,match};
