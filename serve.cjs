const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const addresses = Object.values(os.networkInterfaces()).flat().filter(i=>i.family==='IPv4'&&!i.internal).map(i=>i.address);
const host = process.argv[2] || (addresses.includes('192.168.2.30') ? '192.168.2.30' : '127.0.0.1');
if(host!=='127.0.0.1' && (!addresses.includes(host)||!/^192\.168\./.test(host))) throw Error('Choose a local home Wi-Fi address');
const pin=String(require('node:crypto').randomInt(100000,1000000));
const game=require('./party.cjs').party(pin);
let tls=null;try{tls={key:fs.readFileSync(path.join(__dirname,'cert','needledrop.key')),cert:fs.readFileSync(path.join(__dirname,'cert','needledrop.crt'))}}catch{}
const okHost=h=>h===host+':8787'||(!!tls&&h===host+':8788');
const okOrigin=o=>o==='http://'+host+':8787'||(!!tls&&o==='https://'+host+':8788');
const handler=(req,res)=>{
  const route=req.url.split('?')[0];
  if(route==='/game'&&req.method==='POST'&&okHost(req.headers.host)&&okOrigin(req.headers.origin)&&req.headers['content-type']==='application/json'){
    let body='';
    req.on('data',chunk=>{body+=chunk;if(body.length>2048)req.destroy()}).setEncoding('utf8');
    req.on('end',()=>{
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
      try{res.end(JSON.stringify({...game(JSON.parse(body)),secure:!!tls}))}catch(e){res.end(JSON.stringify({error:e.message}))}
    });return;
  }
  if(route.startsWith('/media/')){
    if(!okHost(req.headers.host)||!['GET','HEAD'].includes(req.method))return res.writeHead(404).end();
    const dir=path.join(__dirname,'web','media');
    if(route==='/media/list.json')return fs.readdir(dir,(e,f)=>{res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(e?[]:f.filter(n=>/^[a-z0-9-]+\.mp4$/.test(n)).map(n=>n.slice(0,-4))))});
    const m=/^\/media\/([a-z0-9-]+\.mp4)$/.exec(route);if(!m)return res.writeHead(404).end();
    const file=path.join(dir,m[1]);
    return fs.stat(file,(err,st)=>{
      if(err||!st.isFile())return res.writeHead(404).end();
      let start=0,end=st.size-1,code=200;const r=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range||'');
      if(r&&(r[1]!==''||r[2]!=='')){
        if(r[1]==='')start=Math.max(0,st.size-Number(r[2]));else{start=Number(r[1]);if(r[2]!=='')end=Math.min(end,Number(r[2]))}
        if(start>end||start>=st.size){res.writeHead(416,{'Content-Range':'bytes */'+st.size});return res.end()}
        code=206;
      }
      const h={'Content-Type':'video/mp4','Accept-Ranges':'bytes','Content-Length':end-start+1,'Cache-Control':'private, max-age=3600','X-Content-Type-Options':'nosniff'};
      if(code===206)h['Content-Range']='bytes '+start+'-'+end+'/'+st.size;
      res.writeHead(code,h);if(req.method==='HEAD')return res.end();
      fs.createReadStream(file,{start,end}).on('error',()=>res.destroy()).pipe(res);
    });
  }
  const page=['/','/tv','/index.html'].includes(route)?'party.html':(['/sound-engine.js','/sound-test.html','/cast.png','/stage.css','/scenes.css'].includes(route)?route.slice(1):null);
  if(!okHost(req.headers.host)||!['GET','HEAD'].includes(req.method)||!page)return res.writeHead(404).end();
  fs.readFile(path.join(__dirname,'web',page),(err,html)=>{
    if(err)return res.writeHead(503).end('Game file unavailable');
    const mime={'.png':'image/png','.css':'text/css','.js':'text/javascript','.html':'text/html'};
    res.writeHead(200,{'Content-Type':mime[path.extname(page)],'Cache-Control':page==='cast.png'?'private, max-age=86400':'no-store','X-Content-Type-Options':'nosniff'});
    res.end(html);
  });
};
const server=http.createServer(handler);
server.on('error',e=>{console.error(e.message);process.exitCode=1});
server.listen(8787,host,()=>console.log('NeedleDrop  http://'+host+':8787/tv   Keep this window open. Ctrl+C stops the server.\nPrivate host PIN (enter on your phone only): '+pin));
if(tls){
  const secure=https.createServer(tls,handler);
  secure.on('error',e=>console.error('Secure (microphone) server not started: '+e.message));
  secure.listen(8788,host,()=>console.log('Phones with microphone answers: https://'+host+':8788/  (first time on each phone: Advanced, then Proceed)'));
}
