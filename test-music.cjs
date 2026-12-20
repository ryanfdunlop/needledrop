const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const os=require('node:os');const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ndpacks-'));process.env.NEEDLEDROP_PACKS=dir;
const file=path.join(dir,'zz-test-pack.json');
const songs=Array.from({length:40},(_,i)=>({title:'Song '+i,artist:'Artist '+i}));
fs.writeFileSync(file,JSON.stringify({categories:[{name:'Test Decade',group:'Decades',songs},{name:'Too Small',group:'Genres',songs:songs.slice(0,3)}]}));
try{
 delete require.cache[require.resolve('./catalogue.cjs')];
 const c=require('./catalogue.cjs');
 const cats=c.categories();
 const t=cats.find(x=>x.name==='Test Decade');
 assert(t&&t.group==='Decades'&&t.count===40,'pack file loaded with group and count');
 assert(!cats.some(x=>x.name==='Too Small'),'packs under 5 songs ignored');
 assert(cats.some(x=>x.group==='Charts'),'live charts listed');
 assert(cats.some(x=>x.name==='Christmas classics'),'original packs.json still loaded');
 c.search('test decade').then(rows=>{
   assert.equal(rows.length,40,'search returns the curated pack');
   fs.writeFileSync(file,'{ this is not json');
   assert(!c.categories().some(x=>x.name==='Test Decade'),'broken file skipped, game keeps working');
   fs.unlinkSync(file);
   console.log('Music packs: drop-in files, groups, counts, small/broken packs skipped, charts listed passed');
 }).catch(e=>{try{fs.unlinkSync(file)}catch{};console.error(e);process.exitCode=1});
}catch(e){try{fs.unlinkSync(file)}catch{};throw e}
