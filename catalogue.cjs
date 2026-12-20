const fs=require('node:fs'),path=require('node:path');
const PACK_DIR=process.env.NEEDLEDROP_PACKS||path.join(__dirname,'music','packs');
let packs={},groups={},packStamp='';
function loadPacks(){
 let files=[];try{files=fs.readdirSync(PACK_DIR).filter(f=>f.toLowerCase().endsWith('.json')).sort()}catch{}
 const stamp=files.map(f=>{try{return f+fs.statSync(path.join(PACK_DIR,f)).mtimeMs}catch{return f}}).join('|');
 if(stamp===packStamp&&Object.keys(packs).length)return;
 const next={},nextGroups={};
 const add=(name,group,songs)=>{
   if(typeof name!=='string'||!name.trim()||!Array.isArray(songs))return;
   const seen=new Set(),list=[];
   for(const x of songs){
     const title=String(x?.title||'').trim(),artist=String(x?.artist||'').trim();
     const k=norm(title)+'|'+norm(artist);
     if(!title||!artist||seen.has(k))continue;seen.add(k);
     list.push({title,artist,aliases:Array.isArray(x.aliases)?x.aliases.filter(a=>typeof a==='string'):[]});
   }
   if(list.length>=5){next[name.trim()]=list;nextGroups[name.trim()]=String(group||'Themes').trim()}
 };
 try{const base=JSON.parse(fs.readFileSync(path.join(__dirname,'music','packs.json'),'utf8'));for(const k in base)add(k,/\d0s/i.test(k)?'Decades':'Themes',base[k])}catch{}
 for(const f of files){
   try{
     const j=JSON.parse(fs.readFileSync(path.join(PACK_DIR,f),'utf8'));
     const list=Array.isArray(j)?[{name:f.replace(/\.json$/i,''),songs:j}]:Array.isArray(j.categories)?j.categories:[j];
     for(const c of list)add(c.name||f.replace(/\.json$/i,''),c.group,c.songs);
   }catch(e){console.error('Skipped music pack '+f+': '+e.message)}
 }
 packs=next;groups=nextGroups;packStamp=stamp;
}
const CHARTS={'Top hits right now':0,'Pop right now':14,'Country right now':6,'Hip-hop right now':18,'Rock right now':21,'Dance right now':17,'K-pop right now':51,'Latin right now':12,'Holiday hits right now':8};
function categories(){
 loadPacks();
 return [...Object.keys(packs).map(name=>({name,group:groups[name],count:packs[name].length})),...Object.keys(CHARTS).map(name=>({name,group:'Charts',count:0}))];
}
function findPack(term){loadPacks();const k=Object.keys(packs).find(n=>n.toLowerCase()===String(term).trim().toLowerCase());return k?packs[k]:null}
const norm=s=>s.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]/gu,'');
function period(term){
 const m=term.match(/\b((?:19|20)?\d0)['’]?s\b/i);
 if(!m)return null;
 return m[1].length===4?+m[1]:(+m[1]<40?2000:1900)+Number(m[1]);
}
function backup(term){
 const pack=findPack(term);if(pack)return pack;
 if(/^(christmas|christmas classics|christmas hits)$/i.test(term))return findPack('Christmas classics')||[];
 if(/^(?:19)?90['’]?s(?: hits| music)?$/i.test(term))return findPack('90s hits')||[];
 return [];
}
function filter(term,rows){
 const decade=period(term), found=new Map();
 for(const r of rows){
   if(!r.trackName||!r.artistName||r.trackExplicitness==='explicit'||r.collectionExplicitness==='explicit')continue;
   if(decade&&!(+r.releaseDate?.slice(0,4)>=decade&&+r.releaseDate.slice(0,4)<decade+10))continue;
   const title=r.trackName.replace(/\s*[(\[](?:(?:\d{4} )?remaster(?:ed)?(?: \d{4})?|radio edit|album version)[)\]]$/i,'').trim();
   const artist=r.artistName.trim(),key=norm(title);
   if(!key||!artist||found.has(key)||/\b(?:karaoke|tribute|megamix|medley|soundalike|made famous by|workout mix|party mix|greatest hits|best of the|(?:19|20)?\d0['’]?s)\b/i.test(title+' '+artist))continue;
   if(/^(christmas classics|christmas hits|halloween songs|disney songs|classic rock|dance hits)$/i.test(title))continue;
   if(/lullab|rockabye|bedtime|music ?box|sleep(?:y| music| baby)|baby (?:sleep|music|einstein)|twinkle twinkle little rock|kidz ?bop|instrumental|piano (?:version|cover|tribute|rendition)|(?:string|cello) (?:quartet|tribute|version)|vitamin string|8[ -]?bit|chiptune|in the style of|originally performed|as made famous|cover version|\(.*\bcover\b.*\)|\bcovers?\b.*(?:band|players|crew|collective)|(?:relaxing|meditation|spa|yoga|study|calm) music|white noise|orchestral version|acapella version|ukulele version|music for babies|for kids\b/i.test(r.trackName+' '+artist+' '+(r.collectionName||'')+' '+(r.collectionArtistName||'')))continue;
   const bare=r.trackName.replace(/[(\[]\s*(?:feat\.?|ft\.?|featuring|with|from)\b[^)\]]*[)\]]/gi,'');
   if(/[(\[][^)\]]*\b(?:piano|acoustic|choir|lullab\w*|instrumental|orchestral|orchestra|string|strings|live|remix|remixed|slowed|sped[ -]?up|reverb|stripped|karaoke|cover|demo|rendition|alternate|ambient|music box|8[ -]?bit)\b[^)\]]*[)\]]/i.test(bare)&&!/[(\[](?:taylor[’']s version|radio edit|single version|album version|original version|from [^)\]]*)[)\]]/i.test(r.trackName))continue;
   if(/\b(?:tribute|players|academy|all[- ]stars|cover band|the hit crew|lullabeats|piano project|music box)\b/i.test(artist))continue;
   {const words=t=>t.toLowerCase().replace(/[(\[].*?[)\]]/g,' ').match(/[\p{L}\p{N}']+/gu)||[];
    const termWords=new Set(words(term).flatMap(w=>[w,w.replace(/'?s$/,''),w.replace(/^(\d0)'?s$/,'19$1')]));
    const generic=new Set(['hits','hit','songs','song','music','mix','playlist','party','dance','dancing','pop','rock','top','best','greatest','classics','classic','anthems','new','the','a','of','and','s','vol','volume','edition']);
    const tw=words(title);
    const fromTerm=w=>termWords.has(w)||termWords.has(w.replace(/'?s$/,''))||/^(?:19|20)?\d\d'?s?$/.test(w);
    if(tw.length&&tw.some(fromTerm)&&tw.every(w=>generic.has(w)||termWords.has(w)||termWords.has(w.replace(/'?s$/,''))||/^(?:19|20)?\d\d'?s?$/.test(w)))continue;}
   const known=backup(term).find(t=>norm(t.title)===key&&norm(t.artist)===norm(artist));
   found.set(key,{title,artist,aliases:known?.aliases||[],store:r.trackViewUrl,preview:r.previewUrl?.startsWith('https://')?r.previewUrl:undefined});
 }
 return [...found.values()];
}
const cache=new Map();
async function chart(name){
 const id=CHARTS[name],key='chart:'+name,old=cache.get(key);
 if(old&&Date.now()-old.time<6*3600000)return old.rows;
 const raw=[];
 for(const cc of ['ca','us']){
   try{
     const res=await fetch('https://itunes.apple.com/'+cc+'/rss/topsongs/limit=200'+(id?'/genre='+id:'')+'/json',{signal:AbortSignal.timeout(8000)});
     if(!res.ok)continue;
     for(const e of [].concat((await res.json()).feed?.entry||[])){
       const link=[].concat(e.link||[]).find(l=>l.attributes?.type?.startsWith('audio'));
       raw.push({trackName:e['im:name']?.label,artistName:e['im:artist']?.label,collectionName:e['im:collection']?.['im:name']?.label,previewUrl:link?.attributes?.href,releaseDate:e['im:releaseDate']?.label});
     }
   }catch{}
 }
 const rows=filter(name,raw);
 if(rows.length)cache.set(key,{time:Date.now(),rows});
 return rows;
}
async function search(term){
 const pack=findPack(term);if(pack)return pack;
 if(Object.hasOwn(CHARTS,term))return chart(term);
 const key=term.toLowerCase(),old=cache.get(key);
 if(old&&Date.now()-old.time<600000)return old.rows;
 const params=new URLSearchParams({country:'CA',media:'music',entity:'song',explicit:'No',limit:'200',term});
 const res=await fetch('https://itunes.apple.com/search?'+params,{signal:AbortSignal.timeout(8000)});
 if(!res.ok)throw Error('Apple returned '+res.status);
 const rows=filter(term,(await res.json()).results);
 if(cache.size>=50)cache.delete(cache.keys().next().value);
 if(rows.length)cache.set(key,{time:Date.now(),rows});
 return rows;
}
module.exports={search,backup,filter,norm,categories};
