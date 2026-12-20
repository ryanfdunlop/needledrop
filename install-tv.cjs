const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const adb='C:/Users/ryanf/AppData/Local/Android/Sdk/platform-tools/adb.exe';
const apk=path.join(__dirname,'android','NeedleDrop-TV-debug.apk');
const target='192.168.2.165:5555',pkg='com.wambam.needledrop.tv';
const sleep=ms=>new Promise(done=>setTimeout(done,ms));
function run(args,timeout=15000){
 const r=spawnSync(adb,args,{encoding:'utf8',timeout,windowsHide:true});
 if(r.error)throw r.error;
 return [r.stdout,r.stderr].join('\n').trim();
}
function device(...args){return run(['-s',target,...args],90000)}
async function main(){
 fs.accessSync(adb);
 if(crypto.createHash('sha256').update(fs.readFileSync(apk)).digest('hex')!=='6342635f780272fc47c5df08dfbc80c362779734df8d9f46093c8d60d7e485a9')throw Error('Unexpected APK. Please check the build.');
 if(!Object.values(require('node:os').networkInterfaces()).flat().some(n=>n.address==='192.168.2.30'))throw Error('Laptop address changed. Check Wi-Fi.');
 if(process.argv.includes('--check'))return console.log('Preflight passed. No connection attempted.');
 const retry=process.argv.includes('--retry');
 if(!retry)require('./serve.cjs');
 else console.log('Keeping the existing server running. Leave the original window open.');
 console.log('Go to the TV now. Watch for Allow USB debugging? and press OK. Keep this window open.');
 for(let i=retry?60:90;i>0;i-=10){console.log(i+' seconds...');await sleep(10000)}
 if(process.exitCode)throw Error('Server could not start. Check the message above.');
 const until=Date.now()+240000;
 let last='',next=0;
 while(true){
   const row=run(['devices']).split(/\r?\n/).map(l=>l.trim().split(/\s+/)).find(parts=>parts[0]===target);
   const status=row?.[1]||'disconnected';
   if(status==='device')break;
   if(Date.now()>until)throw Error('Stick not authorized. Check the IP, Wi-Fi and ADB debugging. No APK installed.');
   if(last!==status){console.log('Fire TV:',status);last=status}
   if(Date.now()>=next){
     if(row)run(['disconnect',target]);
     console.log(run(['connect',target],45000));
     console.log('Waiting for TV approval. If no prompt appears, switch ADB debugging off and on.');
     next=Date.now()+45000;
   }
   await sleep(2000);
 }
 const brand=device('shell','getprop','ro.product.manufacturer'),model=device('shell','getprop','ro.product.model');
 console.log('Connected:',brand,model);
 if(!/^amazon$/i.test(brand)||!/^AFT/i.test(model))throw Error('Could not confirm Amazon Fire TV. Stopping.');
 const installed=device('shell','pm','path',pkg);
 if(!installed.startsWith('package:')){
   const result=device('install',apk);
   console.log(result);
   if(!/\bSuccess\b/.test(result)||!device('shell','pm','path',pkg).startsWith('package:'))throw Error('Installation not confirmed.');
 }else console.log('NeedleDrop already installed. Keeping existing version.');
 const launch=device('shell','am','start','-W','-n',pkg+'/.MainActivity');
 console.log(launch);
 if(!/Status:\s*ok/i.test(launch))throw Error('Installed but launch unconfirmed. Open NeedleDrop from Apps on Fire TV.');
 console.log('On the TV choose Start, then Enable audio. Leave this window open for play.');
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
