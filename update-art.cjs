const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const adb='C:/Users/ryanf/AppData/Local/Android/Sdk/platform-tools/adb.exe';
const apk=path.join(__dirname,'android','NeedleDrop-TV-Color.apk');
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
 if(crypto.createHash('sha256').update(fs.readFileSync(apk)).digest('hex')!=='9176d24597571a834ec2781508118fa77b9cb3d39c4bb74d024df2e7f134ac3a')throw Error('Unexpected APK. Please check the build.');
 if(!Object.values(require('node:os').networkInterfaces()).flat().some(n=>n.address==='192.168.2.30'))throw Error('Laptop address changed. Check Wi-Fi.');
 if(process.argv.includes('--check'))return console.log('Preflight passed. No connection attempted.');
 console.log('Updating NeedleDrop artwork. If asked on TV, allow debugging for this laptop.');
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
 if(!installed.startsWith('package:'))throw Error('Existing game not found. No changes made.');
 const result=device('install','-r',apk);
 console.log(result);
 if(!result.includes('Success')||!device('shell','dumpsys','package',pkg).includes('versionName=0.1.1-beta-debug'))throw Error('Update not confirmed.');
 console.log('Verified NeedleDrop 0.1.1. Open NeedleDrop in Fire TV Apps.');
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
