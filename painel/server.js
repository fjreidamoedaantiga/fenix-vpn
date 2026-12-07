'use strict';
// Painel Fenix VPN - SSH/VPN. Sem dependencias externas (Node 18+).
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto'),cp=require('child_process');
const DIR=process.env.FENIX_DIR||__dirname, DATA=path.join(DIR,'data'), UP=path.join(DATA,'uploads');
const PORT=+process.env.PORT||8088, DRY=process.env.FENIX_DRY==='1';
fs.mkdirSync(UP,{recursive:true,mode:0o700});
const DBF=path.join(DATA,'db.json');
const DEF={settings:{brand:'Fênix',title:'Fênix VPN',logo:'',bg:'',whatsapp:'',telegram:'',msg_connect:'Conectando...',msg_success:'Conectado com sucesso!',msg_fail:'Falha ao conectar.',theme:'default',vps_host:'',vps_port:22,vps_user:'',test_hours:2,master_hash:'',master_salt:'',default_server:'',domain:'',app_version:'1.0',app_notes:'',app_size:0,app_date:''},
 users:[],resellers:[],payloads:[],tokens:[],logs:[],admins:[]};
let db; try{db=JSON.parse(fs.readFileSync(DBF,'utf8'))}catch(e){db=JSON.parse(JSON.stringify(DEF))}
for(const k in DEF) if(db[k]===undefined) db[k]=JSON.parse(JSON.stringify(DEF[k]));
for(const k in DEF.settings) if(db.settings[k]===undefined) db.settings[k]=DEF.settings[k];
function save(){const t=DBF+'.tmp';fs.writeFileSync(t,JSON.stringify(db),{mode:0o600});fs.renameSync(t,DBF)}
const rid=(n=8)=>crypto.randomBytes(n).toString('hex');
function hash(p,s){return crypto.scryptSync(p,s,32).toString('hex')}
function mkpass(p){const s=rid(8);return {salt:s,hash:hash(p,s)}}
function chkpass(p,o){if(!o||!o.salt)return false;const a=Buffer.from(hash(String(p||''),o.salt),'hex'),b=Buffer.from(o.hash,'hex');return a.length===b.length&&crypto.timingSafeEqual(a,b)}
// admin inicial a partir de arquivo 0600 (usuario na 1a linha, senha na 2a); apagado apos uso
const INIT=path.join(DATA,'admin.init');
if(fs.existsSync(INIT)){const [u,...r]=fs.readFileSync(INIT,'utf8').split('\n');const p=r.join('\n').replace(/\n+$/,'');
 if(u&&p&&!db.admins.find(a=>a.user===u)){db.admins.push(Object.assign({user:u,role:'admin'},{pw:mkpass(p)}));save()}
 fs.unlinkSync(INIT)}
const log=(who,msg)=>{db.logs.unshift({t:Date.now(),who,msg});db.logs=db.logs.slice(0,500);save()};
// ---------- SSH (VPS) ----------
const NAME=/^[a-z][a-z0-9_]{2,15}$/;
function sh(args,input){ if(DRY){return {ok:true,out:'dry'}}
 const r=cp.spawnSync(args[0],args.slice(1),{input,encoding:'utf8',timeout:15000}); return {ok:r.status===0,out:(r.stdout||'')+(r.stderr||'')}}
const dateStr=d=>new Date(d).toISOString().slice(0,10);
function sshCreate(u,pass,exp){let r=sh(['useradd','-M','-N','-g','fenixssh','-s','/usr/sbin/nologin','-e',dateStr(exp),u]);if(!r.ok)return r;
 r=sh(['chpasswd'],u+':'+pass+'\n');return r}
const sshExpire=(u,exp)=>sh(['chage','-E',dateStr(exp),u]);
const sshLock=u=>sh(['usermod','-L',u]);const sshUnlock=u=>sh(['usermod','-U',u]);
const sshDel=u=>{sh(['pkill','-KILL','-u',u]);return sh(['userdel','-f',u])};
// ---------- sessoes ----------
const sess=new Map();
function cookies(req){const o={};(req.headers.cookie||'').split(';').forEach(c=>{const i=c.indexOf('=');if(i>0)o[c.slice(0,i).trim()]=decodeURIComponent(c.slice(i+1))});return o}
function who(req){const s=sess.get(cookies(req).fx);if(!s||s.exp<Date.now())return null;s.exp=Date.now()+8*3600e3;return s}
const fails=new Map();
function throttled(ip){const f=fails.get(ip);return f&&f.n>=8&&Date.now()-f.t<10*60e3}
function failed(ip){const f=fails.get(ip)||{n:0,t:0};f.n++;f.t=Date.now();fails.set(ip,f)}
// ---------- util http ----------
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function body(req,max=60e6){return new Promise((res,rej)=>{const a=[];let n=0;req.on('data',d=>{n+=d.length;if(n>max){rej(new Error('grande'));req.destroy()}else a.push(d)});req.on('end',()=>res(Buffer.concat(a)))})}
async function form(req){const b=(await body(req,2e6)).toString();const ct=req.headers['content-type']||'';if(ct.includes('json')){try{return JSON.parse(b)}catch(e){return{}}}const o={};new URLSearchParams(b).forEach((v,k)=>o[k]=v);return o}
const send=(res,code,html,h={})=>{res.writeHead(code,Object.assign({'Content-Type':'text/html; charset=utf-8','X-Frame-Options':'DENY','Referrer-Policy':'same-origin','Cache-Control':'no-store'},h));res.end(html)};
const json=(res,o,code=200)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Access-Control-Allow-Origin':'*','Cache-Control':'no-store'});res.end(JSON.stringify(o))};
const redir=(res,to,h={})=>{res.writeHead(302,Object.assign({Location:to},h));res.end()};
// ---------- tema/paginas ----------
const S=()=>db.settings;
const CSS=()=>`*{box-sizing:border-box}body{margin:0;font-family:system-ui,Arial,sans-serif;background:${S().bg?`#0b1020 url(/f/${esc(S().bg)}) center/cover fixed`:'radial-gradient(circle at 20% 15%,#3a2a6b 0,transparent 45%),radial-gradient(circle at 85% 85%,#7a3a0a 0,transparent 45%),#0b1020'};background-attachment:fixed;color:#e8ecf5}a{color:#ffb347}
.box{max-width:380px;margin:10vh auto;position:relative;background:rgba(20,27,51,.45);-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);border:1px solid rgba(255,255,255,.14);border-radius:22px;padding:30px 26px;text-align:center;box-shadow:0 18px 40px -14px rgba(0,0,0,.6),0 0 22px rgba(255,122,0,.18)}
.box::before{content:"";position:absolute;inset:0;border-radius:22px;padding:1px;background:linear-gradient(135deg,rgba(255,170,70,.9),rgba(255,255,255,.05) 40%,rgba(255,122,0,.6));-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude;pointer-events:none}
.box input{background:rgba(8,12,30,.5);border:1px solid rgba(255,255,255,.14);border-radius:12px;padding:12px 14px}.box input:focus{outline:0;border-color:#ff9a3c;box-shadow:0 0 0 3px rgba(255,122,0,.22)}
.box button{background:linear-gradient(180deg,#ff9a2e,#ff6a00);border-radius:12px;padding:12px 16px;box-shadow:0 6px 14px -4px rgba(255,106,0,.5)}
.box .clock{display:inline-block;margin:6px 0 18px;padding:4px 12px;border-radius:999px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.12);color:#cfd8f3;font-size:13px}
.box img.logo{filter:drop-shadow(0 4px 8px rgba(0,0,0,.45))}
.box img.logo{max-width:120px;max-height:90px;margin-bottom:8px}.box h1{margin:4px 0;font-size:22px;color:#ffb347}.clock{color:#9fb0d8;font-size:14px;margin-bottom:16px}
input,select,textarea{width:100%;padding:10px;margin:5px 0;border-radius:8px;border:1px solid #2f3b6b;background:#0b1226;color:#fff}
button,.btn{background:#ff7a00;border:0;color:#fff;padding:10px 16px;border-radius:8px;cursor:pointer;font-weight:600;text-decoration:none;display:inline-block}
button.s{background:#2a3560}button.d{background:#c0392b}
.nav{display:flex;gap:6px;flex-wrap:wrap;padding:10px 16px;background:#10162b;border-bottom:1px solid #2a3560;align-items:center}.nav a{padding:6px 10px;border-radius:8px;text-decoration:none;color:#e8ecf5}.nav a.on{background:#ff7a00}
.nav .brand{font-weight:700;color:#ffb347;margin-right:12px}.wrap{padding:16px;max-width:1100px;margin:auto}
table{width:100%;border-collapse:collapse;background:#141b33;border-radius:10px;overflow:hidden}th,td{padding:8px;border-bottom:1px solid #2a3560;font-size:14px;text-align:left}
.card{background:#141b33;border:1px solid #2a3560;border-radius:12px;padding:14px;margin:12px 0}.row{display:flex;gap:8px;flex-wrap:wrap}.row>*{flex:1;min-width:140px}
.msg{padding:8px 12px;border-radius:8px;background:#1c3d2a;margin:8px 0}.err{background:#4a1d1d}small{color:#9fb0d8}
html{-webkit-text-size-adjust:100%}img,video{max-width:100%;height:auto}.wrap,.card{max-width:100%}
@media(max-width:760px){table{display:block;overflow-x:auto;white-space:nowrap;-webkit-overflow-scrolling:touch}.nav{padding:8px 10px;gap:4px;overflow-x:auto;flex-wrap:nowrap;white-space:nowrap}.nav a{padding:8px 10px;font-size:14px}.nav form{margin-left:auto}.wrap{padding:10px}.row>*{min-width:100%}th,td{padding:7px 6px;font-size:13px}.card{padding:12px}button,.btn{padding:11px 14px}input,select,textarea{font-size:16px}h3{font-size:17px}}
@media(max-width:420px){.box{margin:5vh 12px;padding:24px 18px;max-width:none}.box h1{font-size:20px}}
@media(min-width:1600px){body{font-size:18px}.wrap{max-width:1400px}th,td{font-size:16px}.box{max-width:460px}}`;
const head=t=>`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(t)}</title><style>${CSS()}</style></head><body>`;
const CLOCK=`<div class="clock" id="ck"></div><script>function t(){var d=new Date();document.getElementById('ck').textContent=d.toLocaleDateString('pt-BR')+' '+d.toLocaleTimeString('pt-BR')}t();setInterval(t,1000)</script>`;
function loginPage(err){return head(S().title)+`<div class="box">${S().logo?`<img class="logo" src="/f/${esc(S().logo)}" alt="">`:''}<h1>${esc(S().brand)}</h1>${CLOCK}${err?`<div class="msg err">${esc(err)}</div>`:''}<form method="post" action="/login"><input name="user" placeholder="Usuário" autocomplete="username" required><input name="pass" type="password" placeholder="Senha" autocomplete="current-password" required><button style="width:100%;margin-top:8px">Entrar</button></form></div></body></html>`}
const TABS=[['/','Início'],['/usuarios','Usuários SSH'],['/revendedores','Revendedores'],['/mod','Fenix Mod'],['/temas','Temas'],['/payloads','Payloads'],['/config','Configurações'],['/logs','Registros']];
function page(s,cur,inner,note){const tabs=TABS.filter(t=>s.role==='admin'||['/','/usuarios','/mod','/logs'].includes(t[0]));
 return head(S().title)+`<div class="nav"><span class="brand">${S().logo?`<img src="/f/${esc(S().logo)}" style="height:24px;vertical-align:middle"> `:''}${esc(S().brand)}</span>${tabs.map(t=>`<a href="${t[0]}" class="${t[0]===cur?'on':''}">${t[1]}</a>`).join('')}<span style="flex:1"></span><small>${esc(s.user)}${s.role==='reseller'?' · créditos: '+esc((db.resellers.find(r=>r.user===s.user)||{}).credits):''}</small><form method="post" action="/logout" style="margin:0"><button class="s">Sair</button></form></div><div class="wrap">${note?`<div class="msg">${esc(note)}</div>`:''}${inner}<p><small>${esc(S().brand)} · ${esc(S().title)}</small></p></div></body></html>`}
const fmt=t=>t?new Date(t).toLocaleDateString('pt-BR'):'-';
const statusOf=u=>u.blocked?'Bloqueado':(u.exp<Date.now()?'Vencido':'Ativo');
function myUsers(s){return s.role==='admin'?db.users:db.users.filter(u=>u.owner===s.user)}
const pwd=()=>rid(4);
module.exports={};
const routes={};
// ----- paginas -----
routes['GET /']=(s)=>{const us=myUsers(s);const a=us.filter(u=>statusOf(u)==='Ativo').length;
 return page(s,'/',`<div class="row"><div class="card"><h2>${us.length}</h2>Usuários SSH</div><div class="card"><h2>${a}</h2>Ativos</div><div class="card"><h2>${db.resellers.length}</h2>Revendedores</div><div class="card"><h2>${db.payloads.length}</h2>Payloads</div></div>`)};
routes['GET /usuarios']=(s,q,n)=>{const rows=myUsers(s).sort((a,b)=>b.created-a.created).map(u=>`<tr><td>${esc(u.name)}</td><td>${esc(u.pass)}</td><td>${statusOf(u)}${u.test?' (teste)':''}</td><td>${fmt(u.exp)}</td><td>${s.role==='admin'?esc(u.owner||'admin'):''}</td><td><form method="post" action="/usuarios/acao" style="display:flex;gap:4px"><input type="hidden" name="name" value="${esc(u.name)}"><input name="days" value="30" style="width:60px"><button name="a" value="renew">Renovar</button><button class="s" name="a" value="${u.blocked?'unblock':'block'}">${u.blocked?'Desbloquear':'Bloquear'}</button><button class="d" name="a" value="del" onclick="return confirm('Excluir?')">Excluir</button></form></td></tr>`).join('');
 return page(s,'/usuarios',`<div class="card"><form method="post" action="/usuarios/novo" class="row"><input name="name" placeholder="usuário (a-z, 0-9)" required><input name="pass" placeholder="senha (vazio = automática)"><input name="days" value="30" placeholder="dias"><button>Criar usuário (1 crédito)</button></form><form method="post" action="/usuarios/teste" style="margin-top:8px"><button class="s">Teste rápido (${esc(S().test_hours)}h, automático)</button></form></div><table><tr><th>Usuário</th><th>Senha</th><th>Status</th><th>Vence</th><th>Dono</th><th>Ações</th></tr>${rows}</table>`,n)};
routes['GET /revendedores']=(s,q,n)=>{if(s.role!=='admin')return null;const rows=db.resellers.map(r=>`<tr><td>${esc(r.user)}</td><td>${esc(r.credits)}</td><td>${r.blocked?'Bloqueado':'Ativo'}</td><td><code>${esc(r.token)}</code></td><td><form method="post" action="/revendedores/acao" style="display:flex;gap:4px"><input type="hidden" name="user" value="${esc(r.user)}"><input name="v" value="10" style="width:60px"><button name="a" value="credit">+Crédito</button><button class="s" name="a" value="newtoken">Novo token</button><button class="s" name="a" value="block">${r.blocked?'Desbloquear':'Bloquear'}</button><button class="d" name="a" value="del" onclick="return confirm('Excluir?')">Excluir</button></form></td></tr>`).join('');
 return page(s,'/revendedores',`<div class="card"><form method="post" action="/revendedores/novo" class="row"><input name="user" placeholder="login" required><input name="pass" type="password" placeholder="senha" required><input name="credits" value="10" placeholder="créditos"><button>Criar revendedor</button></form></div><table><tr><th>Login</th><th>Créditos</th><th>Status</th><th>Token do app</th><th>Ações</th></tr>${rows}</table>`,n)};
routes['GET /mod']=(s,q,n)=>{const own=s.role==='admin'?{token:(db.tokens.find(t=>t.owner==='admin')||{}).token,user:'admin'}:db.resellers.find(r=>r.user===s.user);const o=db.tokens.find(t=>t.owner===s.user)||{};
 return page(s,'/mod',`<div class="card"><h3>Token do app</h3><p>Use este token no app Fênix. Ele recebe sua marca, tema e payloads.</p><form method="post" action="/mod/token" class="row"><input name="token" value="${esc(o.token||'')}" placeholder="seu token (8 a 32 letras/números)"><button>Salvar/criar token</button></form><h3>Sua marca no app e no painel</h3><form method="post" action="/mod/brand" enctype="multipart/form-data" onsubmit="return up(this)"><div class="row"><input name="brand" value="${esc(o.brand||'')}" placeholder="Nome da marca"><input name="whatsapp" value="${esc(o.whatsapp||'')}" placeholder="WhatsApp"><input name="telegram" value="${esc(o.telegram||'')}" placeholder="Telegram"></div><p>Logo (png/jpg): <input type="file" id="lg" accept="image/*"></p><button>Salvar</button></form></div>${UPJS('/mod/brand')}`,n)};
const UPJS=(u)=>`<script>function up(f){var d={};new FormData(f).forEach(function(v,k){if(typeof v==='string')d[k]=v});var fi=f.querySelector('input[type=file]');function go(){fetch('${u}',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)}).then(function(){location.href=location.pathname+'?ok=1'})}
if(fi&&fi.files[0]){var r=new FileReader();r.onload=function(){d.file=r.result;d.fname=fi.files[0].name;go()};r.readAsDataURL(fi.files[0])}else go();return false}</script>`;
routes['GET /temas']=(s,q,n)=>{if(s.role!=='admin')return null;
 return page(s,'/temas',`<div class="card"><h3>Tema atual: ${esc(S().theme)}</h3><p>Envie um .zip de tema (imagens png/jpg/webp/svg e theme.json). O painel descompacta, valida e aplica. Todos os apps com seu token recebem o tema novo.</p><form onsubmit="return upz(this)"><input type="file" id="z" accept=".zip" required><button>Enviar tema</button></form></div><script>function upz(f){var i=document.getElementById('z').files[0];var r=new FileReader();r.onload=function(){fetch('/temas/zip',{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Name':i.name},body:r.result}).then(function(x){return x.text()}).then(function(t){alert(t);location.reload()})};r.readAsArrayBuffer(i);return false}</script>`,n)};
routes['GET /payloads']=(s,q,n)=>{if(s.role!=='admin')return null;const rows=db.payloads.map(p=>`<tr><td>${esc(p.name)}</td><td>${esc(p.host)}:${esc(p.port)}</td><td><code>${esc(p.payload)}</code></td><td><form method="post" action="/payloads/del"><input type="hidden" name="id" value="${esc(p.id)}"><button class="d">Excluir</button></form></td></tr>`).join('');
 return page(s,'/payloads',`<div class="card"><p>Gerenciador de payloads. Nenhum payload de operadora de terceiros vem de fábrica.</p><form method="post" action="/payloads/novo"><div class="row"><input name="name" placeholder="nome" required><input name="host" placeholder="host/IP" required><input name="port" value="443"></div><textarea name="payload" rows="3" placeholder="payload"></textarea><input name="sni" placeholder="SNI (opcional)"><button>Inserir</button> <a class="btn s" href="/payloads/export">Baixar (JSON)</a></form><p>Importar JSON: <input type="file" id="pj" accept=".json"> <button class="s" onclick="imp()">Enviar</button></p></div><table><tr><th>Nome</th><th>Destino</th><th>Payload</th><th></th></tr>${rows}</table><script>function imp(){var f=document.getElementById('pj').files[0];if(!f)return;f.text().then(function(t){fetch('/payloads/import',{method:'POST',headers:{'Content-Type':'application/json'},body:t}).then(function(){location.reload()})})}</script>`,n)};
routes['GET /payloads/export']=(s,q,n,res)=>{if(s.role!=='admin')return null;res.writeHead(200,{'Content-Type':'application/json','Content-Disposition':'attachment; filename=payloads.json'});res.end(JSON.stringify(db.payloads,null,2));return 'done'};
routes['GET /config']=(s,q,n)=>{if(s.role!=='admin')return null;const c=S();const f=(k,l,t='text')=>`<label><small>${l}</small><input name="${k}" type="${t}" value="${esc(c[k])}"></label>`;
 return page(s,'/config',`<form method="post" action="/config" class="card"><h3>Marca</h3><div class="row">${f('brand','Nome na tela de login e no painel')}${f('title','Título da página')}</div><h3>Contatos e mensagens do app</h3><div class="row">${f('whatsapp','WhatsApp')}${f('telegram','Telegram')}</div><div class="row">${f('msg_connect','Mensagem ao conectar')}${f('msg_success','Mensagem de sucesso')}${f('msg_fail','Mensagem de falha')}</div><h3>Servidor VPS</h3><div class="row">${f('vps_host','IP ou host da VPS')}${f('vps_port','Porta SSH')}${f('vps_user','Usuário SSH')}</div><small>Credenciais do servidor ficam só no servidor (arquivo restrito) e nunca aparecem na tela.</small><div class="row">${f('domain','Domínio do painel')}${f('default_server','Servidor padrão do app')}${f('test_hours','Duração do teste rápido (horas)','number')}</div><h3>Download do app (APK)</h3><div class="row">${f('app_version','Versão do app')}${f('app_notes','Novidades da versão')}</div><button>Salvar</button></form>
<form class="card" onsubmit="return upa(this)"><h3>APK do app</h3><p>${fs.existsSync(path.join(DATA,'apk','fenix.apk'))?'APK atual: versão '+esc(S().app_version)+' ('+Math.round((S().app_size||0)/1048576*10)/10+' MB). Link de download: <b>/app</b> (página) e <b>/app.apk</b> (direto)':'Nenhum APK enviado ainda.'}</p><p><input type="file" id="apkf" accept=".apk"></p><button>Enviar APK</button><small id="apkm"></small></form><script>function upa(){var f=document.getElementById('apkf').files[0];if(!f)return false;document.getElementById('apkm').textContent=' enviando...';fetch('/config/apk',{method:'POST',headers:{'x-name':f.name},body:f}).then(function(r){return r.json()}).then(function(j){document.getElementById('apkm').textContent=j.ok?' enviado':' erro: '+(j.error||'');if(j.ok)setTimeout(function(){location.reload()},800)});return false}</script><form class="card" onsubmit="return up(this)"><h3>Logo e fundo</h3><p>Logo: <input type="file" id="lg" name="lg" accept="image/*"></p><button>Enviar logo</button></form>
<form class="card" onsubmit="return upb(this)"><p>Fundo: <input type="file" id="bg" accept="image/*"></p><button>Enviar fundo</button></form>
<form method="post" action="/config/master" class="card"><h3>Senha master (instalar servidor próprio no app)</h3><input name="master" type="password" placeholder="nova senha master"><button>Salvar senha master</button><small>${S().master_hash?'definida':'não definida'}</small></form>
<form method="post" action="/config/senha" class="card"><h3>Trocar senha do admin</h3><input name="p" type="password" placeholder="nova senha"><button>Trocar</button></form>
<script>function rd(id,cb){var i=document.getElementById(id).files[0];if(!i)return;var r=new FileReader();r.onload=function(){cb(r.result,i.name)};r.readAsDataURL(i)}
function up(){rd('lg',function(d,n){fetch('/config/img',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'logo',file:d,fname:n})}).then(function(){location.reload()})});return false}
function upb(){rd('bg',function(d,n){fetch('/config/img',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'bg',file:d,fname:n})}).then(function(){location.reload()})});return false}</script>`,n)};
routes['GET /logs']=(s)=>page(s,'/logs',`<table><tr><th>Quando</th><th>Quem</th><th>O quê</th></tr>${db.logs.filter(l=>s.role==='admin'||l.who===s.user).slice(0,200).map(l=>`<tr><td>${new Date(l.t).toLocaleString('pt-BR')}</td><td>${esc(l.who)}</td><td>${esc(l.msg)}</td></tr>`).join('')}</table>`);
// ----- acoes -----
const post={};
function useCredit(s){if(s.role==='admin')return true;const r=db.resellers.find(x=>x.user===s.user);if(!r||r.blocked||r.credits<1)return false;r.credits--;return true}
post['/usuarios/novo']=async(s,b)=>{const name=String(b.name||'').toLowerCase();if(!NAME.test(name))return'Usuário inválido (3-16, a-z 0-9 _, começa com letra)';if(db.users.find(u=>u.name===name))return'Usuário já existe';
 const days=Math.min(Math.max(parseInt(b.days)||30,1),365);if(!useCredit(s))return'Sem créditos';const p=(b.pass&&String(b.pass).length>=4)?String(b.pass).slice(0,32):pwd();const exp=Date.now()+days*864e5;
 const r=sshCreate(name,p,exp);if(!r.ok){if(s.role!=='admin'){const x=db.resellers.find(x=>x.user===s.user);if(x)x.credits++}save();return'Falha no servidor: '+r.out.slice(0,120)}
 db.users.push({name,pass:p,exp,created:Date.now(),owner:s.role==='admin'?'admin':s.user,blocked:false,test:false});log(s.user,'criou usuário '+name);save();return'Usuário '+name+' criado. Senha: '+p};
post['/usuarios/teste']=async(s)=>{const h=+S().test_hours||2;const name='t'+rid(3);const p=pwd();const exp=Date.now()+h*3600e3;
 const r=sshCreate(name,p,exp+864e5);if(!r.ok)return'Falha no servidor: '+r.out.slice(0,120);db.users.push({name,pass:p,exp,created:Date.now(),owner:s.role==='admin'?'admin':s.user,blocked:false,test:true});log(s.user,'teste '+name);save();return'Teste criado: '+name+' / '+p+' ('+h+'h)'};
post['/usuarios/acao']=async(s,b)=>{const u=db.users.find(x=>x.name===b.name);if(!u||(s.role!=='admin'&&u.owner!==s.user))return'Não encontrado';
 if(b.a==='renew'){const d=Math.min(Math.max(parseInt(b.days)||30,1),365);if(!useCredit(s))return'Sem créditos';u.exp=Math.max(u.exp,Date.now())+d*864e5;u.test=false;sshExpire(u.name,u.exp+864e5);if(!u.blocked)sshUnlock(u.name);log(s.user,'renovou '+u.name)}
 else if(b.a==='block'){u.blocked=true;sshLock(u.name);sh(['pkill','-KILL','-u',u.name]);log(s.user,'bloqueou '+u.name)}
 else if(b.a==='unblock'){u.blocked=false;sshUnlock(u.name);log(s.user,'desbloqueou '+u.name)}
 else if(b.a==='del'){sshDel(u.name);db.users=db.users.filter(x=>x!==u);log(s.user,'excluiu '+u.name)}
 save();return'Feito'};
post['/revendedores/novo']=async(s,b)=>{if(s.role!=='admin')return'Sem permissão';const u=String(b.user||'').toLowerCase();if(!/^[a-z0-9_]{3,20}$/.test(u)||db.resellers.find(r=>r.user===u)||db.admins.find(a=>a.user.toLowerCase()===u))return'Login inválido ou já existe';if(String(b.pass||'').length<6)return'Senha curta (mín. 6)';
 db.resellers.push({user:u,pw:mkpass(b.pass),credits:Math.max(0,parseInt(b.credits)||0),blocked:false,token:rid(6),created:Date.now()});log(s.user,'criou revendedor '+u);save();return'Revendedor criado'};
post['/revendedores/acao']=async(s,b)=>{if(s.role!=='admin')return'Sem permissão';const r=db.resellers.find(x=>x.user===b.user);if(!r)return'Não encontrado';
 if(b.a==='credit'){r.credits+=parseInt(b.v)||0;log(s.user,'crédito '+b.v+' para '+r.user)}else if(b.a==='newtoken')r.token=rid(6);else if(b.a==='block')r.blocked=!r.blocked;
 else if(b.a==='del'){db.resellers=db.resellers.filter(x=>x!==r);db.tokens=db.tokens.filter(t=>t.owner!==r.user);log(s.user,'excluiu revendedor '+r.user)}save();return'Feito'};
function putImg(b){const m=/^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/.exec(b.file||'');if(!m)return null;const buf=Buffer.from(m[2],'base64');if(buf.length>3e6)return null;const n=rid(8)+'.'+(m[1]==='jpeg'?'jpg':m[1]);fs.writeFileSync(path.join(UP,n),buf,{mode:0o600});return n}
post['/mod/token']=async(s,b)=>{const t=String(b.token||'').replace(/[^A-Za-z0-9]/g,'');if(t.length<8||t.length>32)return'Token: 8 a 32 letras/números';if(db.tokens.find(x=>x.token===t&&x.owner!==s.user)||db.resellers.find(r=>r.token===t&&r.user!==s.user))return'Token já usado';
 let o=db.tokens.find(x=>x.owner===s.user);if(!o){o={owner:s.user};db.tokens.push(o)}o.token=t;if(s.role!=='admin'){const r=db.resellers.find(x=>x.user===s.user);if(r)r.token=t}log(s.user,'token do app atualizado');save();return'Token salvo'};
post['/mod/brand']=async(s,b)=>{let o=db.tokens.find(x=>x.owner===s.user);if(!o){o={owner:s.user,token:rid(8)};db.tokens.push(o)}
 for(const k of['brand','whatsapp','telegram'])if(b[k]!==undefined)o[k]=String(b[k]).slice(0,80);if(b.file){const n=putImg(b);if(n)o.logo=n}save();return'Salvo'};
post['/config']=async(s,b)=>{if(s.role!=='admin')return'Sem permissão';for(const k of['brand','title','whatsapp','telegram','msg_connect','msg_success','msg_fail','vps_host','vps_user','domain','default_server','app_version','app_notes'])if(b[k]!==undefined)S()[k]=String(b[k]).slice(0,200);
 if(b.vps_port)S().vps_port=Math.min(65535,Math.max(1,parseInt(b.vps_port)||22));if(b.test_hours)S().test_hours=Math.min(72,Math.max(1,parseInt(b.test_hours)||2));log(s.user,'configurações salvas');save();return'Configurações salvas'};
post['/config/master']=async(s,b)=>{if(s.role!=='admin')return'Sem permissão';if(String(b.master||'').length<6)return'Mínimo 6 caracteres';const m=mkpass(b.master);S().master_hash=m.hash;S().master_salt=m.salt;log(s.user,'senha master alterada');save();return'Senha master salva'};
post['/config/senha']=async(s,b)=>{if(s.role!=='admin')return'Sem permissão';if(String(b.p||'').length<6)return'Mínimo 6 caracteres';const a=db.admins.find(x=>x.user===s.user);if(a){a.pw=mkpass(b.p);log(s.user,'senha alterada');save();return'Senha alterada'}return'Admin não encontrado'};
post['/payloads/novo']=async(s,b)=>{if(s.role!=='admin')return'Sem permissão';db.payloads.push({id:rid(4),name:String(b.name).slice(0,60),host:String(b.host).slice(0,120),port:parseInt(b.port)||443,payload:String(b.payload||'').slice(0,2000),sni:String(b.sni||'').slice(0,120)});save();return'Payload inserido'};
post['/payloads/del']=async(s,b)=>{if(s.role!=='admin')return'Sem permissão';db.payloads=db.payloads.filter(p=>p.id!==b.id);save();return'Removido'};
// ----- expiracao automatica -----
setInterval(()=>{const now=Date.now();let ch=false;for(const u of db.users)if(u.exp<now&&!u.blocked){u.blocked=true;sshLock(u.name);sh(['pkill','-KILL','-u',u.name]);ch=true;if(u.test){sshDel(u.name)}}
 db.users=db.users.filter(u=>!(u.test&&u.exp<now-3600e3));if(ch)save()},60e3);
// ----- API do app (por token) -----
function tokOwner(t){t=String(t||'');let o=db.tokens.find(x=>x.token===t);if(o)return{owner:o.owner,brand:o};const r=db.resellers.find(x=>x.token===t&&!x.blocked);if(r)return{owner:r.user,brand:db.tokens.find(x=>x.owner===r.user)||{}};return null}
function appCfg(o){const c=S(),b=o.brand||{};return{app_version:c.app_version,app_url:c.domain?'https://'+c.domain+'/app.apk':'',brand:b.brand||c.brand,logo:b.logo?'/f/'+b.logo:(c.logo?'/f/'+c.logo:''),bg:c.bg?'/f/'+c.bg:'',whatsapp:b.whatsapp||c.whatsapp,telegram:b.telegram||c.telegram,msg_connect:c.msg_connect,msg_success:c.msg_success,msg_fail:c.msg_fail,theme:c.theme,server:c.default_server||c.vps_host,payloads:db.payloads}}
const api={};
api['/api/app/config']=(b)=>{const o=tokOwner(b.access_token||b.token);if(!o)return{status:0,error:'token inválido'};return{status:1,data:appCfg(o)}};
api['/api/app/login']=(b)=>{const o=tokOwner(b.access_token||b.token);if(!o)return{status:0,error:'token inválido'};return{status:1,data:{access_token:String(b.access_token||b.token),id:1,config:appCfg(o)}}};
api['/api/app/master']=(b)=>{ if(!S().master_hash)return{status:0,error:'não configurada'};return chkpass(b.password,{salt:S().master_salt,hash:S().master_hash})?{status:1,data:{server:S().default_server||S().domain||S().vps_host}}:{status:0,error:'senha inválida'}};
api['/api/app/user']=(b)=>{const u=db.users.find(x=>x.name===String(b.user||'').toLowerCase()&&x.pass===String(b.pass||''));if(!u||u.blocked||u.exp<Date.now())return{status:0,error:'usuário inválido ou vencido'};return{status:1,data:{user:u.name,exp:u.exp,host:S().vps_host,port:S().vps_port}}};
// ----- servidor -----
http.createServer(async(req,res)=>{try{
 const url=new URL(req.url,'http://x'),p=url.pathname,m=req.method,ip=(req.headers['x-forwarded-for']||req.socket.remoteAddress||'').split(',')[0].trim();
 if(m==='OPTIONS'){res.writeHead(204,{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type'});return res.end()}
 if(p.startsWith('/f/')){const n=path.basename(p);const f=path.join(UP,n);if(!/^[a-f0-9]+\.(png|jpg|webp|gif)$/.test(n)||!fs.existsSync(f)){res.writeHead(404);return res.end()}res.writeHead(200,{'Content-Type':'image/'+(n.endsWith('jpg')?'jpeg':n.split('.')[1]),'Cache-Control':'max-age=300'});return res.end(fs.readFileSync(f))}

 if(m==='GET'&&(p==='/app'||p==='/baixar')){const c=S(),f=path.join(DATA,'apk','fenix.apk'),ok=fs.existsSync(f);return send(res,200,head(c.title)+`<div class="box">${c.logo?`<img class="logo" src="/f/${esc(c.logo)}" alt="">`:''}<h1>${esc(c.brand)}</h1><p>Aplicativo oficial</p>${ok?`<p>Versão ${esc(c.app_version)}${c.app_date?' · '+esc(c.app_date):''}${c.app_size?' · '+Math.round(c.app_size/1048576*10)/10+' MB':''}</p>${c.app_notes?`<p>${esc(c.app_notes)}</p>`:''}<a href="/app.apk" style="display:block;background:#ff7a00;color:#fff;padding:12px;border-radius:8px;text-decoration:none;font-weight:bold">Baixar APK</a><p><small>Android: permita a instalação de fontes desconhecidas.</small></p>`:'<p>Download indisponível no momento.</p>'}${c.whatsapp?`<p><small>Suporte: ${esc(c.whatsapp)}</small></p>`:''}</div>`)}
 if(m==='GET'&&p==='/app.apk'){const f=path.join(DATA,'apk','fenix.apk');if(!fs.existsSync(f)){res.writeHead(404);return res.end('APK indisponível')}const st=fs.statSync(f);res.writeHead(200,{'Content-Type':'application/vnd.android.package-archive','Content-Length':st.size,'Content-Disposition':'attachment; filename="Fenix-VPN-'+String(S().app_version).replace(/[^\w.-]/g,'')+'.apk"'});return fs.createReadStream(f).pipe(res)}
 if(m==='POST'&&api[p]){if(throttled(ip)){return json(res,{status:0,error:'muitas tentativas'},429)}const b=await form(req);const r=api[p](b);if(!r.status&&(p.endsWith('master')||p.endsWith('login')||p.endsWith('config')))failed(ip);return json(res,r)}
 if(m==='GET'&&p==='/api/app/ping')return json(res,{status:1,name:S().brand});
 if(m==='POST'&&p==='/login'){if(throttled(ip))return send(res,429,loginPage('Muitas tentativas. Aguarde alguns minutos.'));const b=await form(req);const u=String(b.user||'');
  let acc=db.admins.find(a=>a.user===u&&chkpass(b.pass,a.pw)), role='admin';if(!acc){acc=db.resellers.find(r=>r.user===u.toLowerCase()&&!r.blocked&&chkpass(b.pass,r.pw));role='reseller'}
  if(!acc){failed(ip);return send(res,401,loginPage('Usuário ou senha inválidos'))}fails.delete(ip);const id=rid(24);sess.set(id,{user:acc.user,role,exp:Date.now()+8*3600e3});log(acc.user,'login');return redir(res,'/',{'Set-Cookie':'fx='+id+'; HttpOnly; SameSite=Strict; Path=/'+(req.headers['x-forwarded-proto']==='https'?'; Secure':'')})}
 const s=who(req);
 if(p==='/login'||!s){if(p!=='/login'&&p!=='/'&&m==='GET')return redir(res,'/login');return send(res,200,loginPage())}
 if(m==='POST'&&p==='/logout'){sess.delete(cookies(req).fx);return redir(res,'/login',{'Set-Cookie':'fx=; Max-Age=0; Path=/'})}
 if(m==='POST'){if((req.headers.origin&&!req.headers.origin.includes(req.headers.host))){res.writeHead(403);return res.end()}
  if(p==='/config/apk'){if(s.role!=='admin'){res.writeHead(403);return res.end()}try{const z=await body(req,150e6);if(z.length<1000||z[0]!==0x50||z[1]!==0x4b)return json(res,{ok:false,error:'arquivo não é APK'});const d=path.join(DATA,'apk');fs.mkdirSync(d,{recursive:true});fs.writeFileSync(path.join(d,'fenix.apk.tmp'),z);fs.renameSync(path.join(d,'fenix.apk.tmp'),path.join(d,'fenix.apk'));S().app_size=z.length;S().app_date=new Date().toLocaleDateString('pt-BR');save();log(s.user,'apk enviado');return json(res,{ok:true})}catch(e){return json(res,{ok:false,error:'muito grande'})}}
  if(p==='/config/img'){if(s.role!=='admin'){res.writeHead(403);return res.end()}const b=await form(req);const n=putImg(b);if(n){S()[b.kind==='bg'?'bg':'logo']=n;save()}return json(res,{ok:!!n})}
  if(p==='/payloads/import'){if(s.role!=='admin'){res.writeHead(403);return res.end()}const b=await body(req,1e6);try{const a=JSON.parse(b);for(const x of a)if(x&&x.host)db.payloads.push({id:rid(4),name:String(x.name||'sem nome').slice(0,60),host:String(x.host).slice(0,120),port:parseInt(x.port)||443,payload:String(x.payload||'').slice(0,2000),sni:String(x.sni||'').slice(0,120)});save()}catch(e){}return json(res,{ok:1})}
  if(p==='/temas/zip'){if(s.role!=='admin'){res.writeHead(403);return res.end()}const z=await body(req,30e6);return send(res,200,applyTheme(z,req.headers['x-name']||'tema.zip'),{'Content-Type':'text/plain; charset=utf-8'})}
  if(post[p]){const b=await form(req);const r=await post[p](s,b);const back=(p.split('/')[1]==='usuarios'?'/usuarios':'/'+p.split('/')[1]);return redir(res,back+'?m='+encodeURIComponent(r))}
 }
 if(m==='GET'){const h=routes['GET '+p];if(h){const r=h(s,url.searchParams,url.searchParams.get('m'),res);if(r==='done')return;if(r===null){res.writeHead(403);return res.end('Sem permissão')}return send(res,200,r)}}
 res.writeHead(404);res.end('Não encontrado')}catch(e){console.error(e.message);try{res.writeHead(500);res.end('Erro')}catch(_){}}}).listen(PORT,'127.0.0.1',()=>console.log('painel fenix na porta',PORT,DRY?'(simulado)':''));
// ----- tema zip: descompacta sem biblioteca (ZIP stored/deflate), so imagens e theme.json -----
function applyTheme(buf,name){const zlib=require('zlib');const dir=path.join(DATA,'themes',rid(4));fs.mkdirSync(dir,{recursive:true});let n=0,sk=0;
 let e=buf.length-22;while(e>=0&&buf.readUInt32LE(e)!==0x06054b50)e--;if(e<0)return'ZIP inválido';let off=buf.readUInt32LE(e+16),cnt=buf.readUInt16LE(e+10);
 for(let i=0;i<cnt&&n<60;i++){if(buf.readUInt32LE(off)!==0x02014b50)break;const meth=buf.readUInt16LE(off+10),csz=buf.readUInt32LE(off+20),usz=buf.readUInt32LE(off+24),fl=buf.readUInt16LE(off+28),el=buf.readUInt16LE(off+30),cl=buf.readUInt16LE(off+32),lo=buf.readUInt32LE(off+42);
  const fn=buf.slice(off+46,off+46+fl).toString();off+=46+fl+el+cl;const base=path.basename(fn);
  if(fn.endsWith('/')||!/^[\w.\- ]+\.(png|jpe?g|webp|svg|gif|json)$/i.test(base)||usz>5e6){sk++;continue}
  const ll=buf.readUInt16LE(lo+26),le=buf.readUInt16LE(lo+28),ds=lo+30+ll+le;let d=buf.slice(ds,ds+csz);try{d=meth===8?zlib.inflateRawSync(d):d}catch(x){sk++;continue}
  if(/\.svg$/i.test(base)&&/<script|onload|javascript:/i.test(d.toString())){sk++;continue}
  if(/\.json$/i.test(base)){try{JSON.parse(d.toString())}catch(x){sk++;continue}}
  fs.writeFileSync(path.join(dir,base),d,{mode:0o600});n++}
 if(!n)return'Nenhum arquivo válido no zip';const tj=path.join(dir,'theme.json');
 // unifica: logo/fundo do tema viram os do painel
 for(const f of fs.readdirSync(dir)){const k=/^(logo|icon)\./i.test(f)?'logo':/^(bg|background|fundo)\./i.test(f)?'bg':null;if(k&&/\.(png|jpe?g|webp|gif)$/i.test(f)){const nn=rid(8)+path.extname(f).toLowerCase().replace('jpeg','jpg');fs.copyFileSync(path.join(dir,f),path.join(UP,nn));S()[k]=nn}}
 if(fs.existsSync(tj)){try{const t=JSON.parse(fs.readFileSync(tj,'utf8'));for(const k of['brand','whatsapp','telegram','msg_connect','msg_success','msg_fail'])if(typeof t[k]==='string')S()[k]=t[k].slice(0,200)}catch(x){}}
 S().theme=name.replace(/[^\w.\- ]/g,'').slice(0,40);log('admin','tema aplicado '+S().theme);save();return'Tema aplicado ('+n+' arquivos, '+sk+' ignorados)'}

// ----- ponte WebSocket -> SSH local (Caddy encaminha pedidos com Upgrade para 127.0.0.1:8089) -----
if(!DRY){const net=require('net');http.createServer((q,r)=>{r.writeHead(426,{'Content-Type':'text/plain'});r.end('Upgrade Required')}).on('upgrade',(q,sock)=>{const up=net.connect(22,'127.0.0.1');sock.on('error',()=>up.destroy());up.on('error',()=>sock.destroy());up.on('connect',()=>{sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n');sock.pipe(up);up.pipe(sock)})}).listen(8089,'127.0.0.1')}
