import {handle} from './engine.mjs';
import {fresh,shopAction,publicProfile} from './shop.mjs';
const headers={'Cache-Control':'no-store'};
const ok=x=>Response.json(x,{headers});
const bad=e=>Response.json({error:e.message},{status:400,headers});
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const revoked='Phiên đăng nhập không hợp lệ. Hãy đăng nhập lại.';
const userValid=x=>typeof x==='string'&&/^[a-z0-9_]{3,24}$/.test(x);
const randomHex=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
const invalidLogin='Tên tài khoản hoặc mật khẩu không đúng.';
const roomValid=x=>typeof x==='string'&&/^[A-Z0-9]{8}$/.test(x);
async function hash(s){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');}
async function credential(token){if(typeof token!=='string'||! /^(?:[a-f0-9]{64})(?:\.[a-f0-9]{64})?$/.test(token))throw Error('Hồ sơ không hợp lệ');const [root,secret]=token.split('.');return {root,proof:secret?await hash(secret):null};}
function authorize(p,proof){if(p?.account?.username){if(!proof||!p.sessions?.some(x=>x.hash===proof&&x.expires>Date.now()))throw Error(revoked);}else if(p?.loginHash){if(proof!==p.loginHash)throw Error(revoked);}else if(proof!==null)throw Error(revoked);}
function issueSession(p,h){const now=Date.now();p.sessions=(p.sessions||[]).filter(x=>x.expires>now).slice(-19);p.sessions.push({hash:h,expires:now+90*86400000});}
async function invoke(stub,body){const r=await stub.fetch('https://internal/action',{method:'POST',body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw Error(d.error||'Không kết nối được');return d;}
export class Room {
 constructor(ctx){this.ctx=ctx}
 async fetch(req){try{const b=await req.json();return await this.ctx.storage.transaction(async tx=>{
 if(b.internal==='username'){
 const entry=await tx.get('username');
 if(b.op==='info')return ok({salt:entry?.salt||null});
 if(b.op==='reserve'){
  if(entry&&(entry.root!==b.root||entry.salt!==b.salt))throw Error('Tên tài khoản đã được sử dụng. Hãy chọn tên khác.');
  if(!entry)await tx.put('username',{root:b.root,salt:b.salt});return ok({reserved:true});
 }
 if(b.op==='attempt'){
  if(!entry)throw Error(invalidLogin);
  const now=Date.now(),old=await tx.get('attempts'),a=old&&now-old.start<60000?old:{start:now,count:0};
  if(a.count>=8)throw Error('Quá nhiều lần đăng nhập. Hãy thử lại sau 1 phút.');
  a.count++;await tx.put('attempts',a);return ok({root:entry.root});
 }
 throw Error('Thao tác không hợp lệ');
 }
 if(b.internal==='account'||b.internal==='profile'){
 const existing=await tx.get('profile');
 if(b.internal==='account'&&b.op==='passwordLogin'){
  if(existing?.account?.username!==b.username||existing.passwordHash!==b.proof)throw Error(invalidLogin);
  issueSession(existing,b.sessionHash);await tx.put('profile',existing);return ok({profile:publicProfile(existing)});
 }
 authorize(existing,b.proof);
 if(b.internal==='account'){
 if(b.op==='passwordCheck'){if(existing?.account?.username)throw Error('Hồ sơ đã có tên tài khoản. Hãy đăng nhập.');return ok({allowed:true});}
 if(b.op==='passwordRegister'){
  if(existing?.account?.username)throw Error('Hồ sơ đã có tên tài khoản. Hãy đăng nhập.');
  let p=shopAction(existing||fresh(),{op:'get'});p.account={name:p.account?.name||b.name,createdAt:p.account?.createdAt||Date.now(),username:b.username};p.passwordHash=b.nextHash;p.loginHash='disabled-password-account';p.sessions=[];issueSession(p,b.sessionHash);await tx.put('profile',p);return ok({profile:publicProfile(p)});
 }
 if(b.op==='passwordLogout'){if(!existing?.account?.username)throw Error('Chưa dùng mật khẩu');existing.sessions=existing.sessions.filter(x=>x.hash!==b.proof);await tx.put('profile',existing);return ok({profile:publicProfile(existing)});}
 if(b.op==='login'){if(!existing?.account)throw Error('Mã đăng nhập không hợp lệ hoặc chưa liên kết');return ok({profile:publicProfile(existing)});}
 if(b.op==='register'){let p=existing||fresh();if(!p.account){const name=typeof b.name==='string'?b.name.trim():'';if(!name||name.length>24)throw Error('Tên hồ sơ phải từ 1–24 ký tự');p=shopAction(p,{op:'get'});p.account={name,createdAt:Date.now()};await tx.put('profile',p);}return ok({profile:publicProfile(p)});}
 if(b.op==='rotate'){if(existing?.account?.username)throw Error('Tài khoản đã dùng mật khẩu.');if(!existing?.account||!hex(b.nextHash)||b.nextHash===existing.loginHash)throw Error('Không thể đổi mã đăng nhập');existing.loginHash=b.nextHash;await tx.put('profile',existing);return ok({profile:publicProfile(existing)});}
 throw Error('Thao tác tài khoản không hợp lệ');
 }
 let p=shopAction(existing||fresh(),b);await tx.put('profile',p);return ok({profile:publicProfile(p)});
 }
 const s=await tx.get('room');
 if(b.internal==='claim'){const i=s?.players.findIndex(p=>!p.bot&&p.token===b.roomToken&&p.profileKey===b.profileKey);if(i==null||i<0||s.phase!=='done'||!Number.isInteger(s.winner))throw Error('Chưa có trận hoàn thành hợp lệ');const versus=s.players.some((p,j)=>j!==i&&!p.bot);return ok({versus,won:s.winner===i,amount:versus?(s.winner===i?100:30):(s.winner===i?30:10)});}
 const r=handle(s,b);if(b.op!=='state')await tx.put('room',r.s);return ok(r.out);
 });}catch(e){return bad(e)}}
}
export default {async fetch(req,env){const u=new URL(req.url);if(req.method==='POST'&&['/api/room','/api/shop','/api/account'].includes(u.pathname)){try{const b=await req.json();const room=code=>env.ROOMS.get(env.ROOMS.idFromName(code));const auth=async()=>{const c=await credential(b.profileToken);return {...c,stub:room('profile:'+c.root)};};
 if(u.pathname==='/api/account'){
  if(['passwordInfo','passwordRegister','passwordLogin'].includes(b.op)){
   const username=typeof b.username==='string'?b.username.trim().toLowerCase():'';if(!userValid(username))throw Error('Tên tài khoản từ 3–24 ký tự: a–z, 0–9 hoặc _.');
   const index=room('username:'+username);
   if(b.op==='passwordInfo'){const info=await invoke(index,{internal:'username',op:'info'});return ok({salt:info.salt||randomHex()});}
   if(!hex(b.passwordKey))throw Error('Thông tin đăng nhập không hợp lệ');
   const proof=await hash(b.passwordKey);
   if(b.op==='passwordLogin'){
    const {root}=await invoke(index,{internal:'username',op:'attempt'});const secret=randomHex(),sessionHash=await hash(secret);
    let result;try{result=await invoke(room('profile:'+root),{internal:'account',op:'passwordLogin',username,proof,sessionHash});}catch(e){if(e.message===revoked||e.message===invalidLogin)throw Error(invalidLogin);throw e;}
    return ok({...result,token:root+'.'+secret});
   }
   const a=await auth();const name=typeof b.name==='string'?b.name.trim():'';if(!name||name.length>24||!hex(b.salt)||b.passwordKey===a.root)throw Error('Thông tin đăng ký không hợp lệ');
   await invoke(a.stub,{internal:'account',op:'passwordCheck',proof:a.proof});
   await invoke(index,{internal:'username',op:'reserve',root:a.root,salt:b.salt});
   const secret=randomHex(),sessionHash=await hash(secret);const result=await invoke(a.stub,{internal:'account',op:'passwordRegister',proof:a.proof,nextHash:proof,name,username,sessionHash});return ok({...result,token:a.root+'.'+secret});
  }
  if(!['register','login','rotate','passwordLogout'].includes(b.op))throw Error('Thao tác tài khoản không hợp lệ');const a=await auth();let nextHash;if(b.op==='rotate'){if(!hex(b.nextSecret)||b.nextSecret===a.root)throw Error('Mã mới không hợp lệ');nextHash=await hash(b.nextSecret);}return ok(await invoke(a.stub,{internal:'account',op:b.op,name:b.name,proof:a.proof,nextHash}));
 }
 if(u.pathname==='/api/shop'){const a=await auth();if(b.op==='claim'){if(!roomValid(b.code))throw Error('Mã phòng không hợp lệ');const result=await invoke(room(b.code),{internal:'claim',roomToken:b.roomToken,profileKey:a.root});return ok(await invoke(a.stub,{internal:'profile',proof:a.proof,op:'reward',room:b.code,amount:result.amount,won:result.won,versus:result.versus}));}if(!['get','buy','equip'].includes(b.op))throw Error('Thao tác không hợp lệ');return ok(await invoke(a.stub,{internal:'profile',proof:a.proof,op:b.op,id:b.id,kind:b.kind}));}
 if(!roomValid(b.code))throw Error('Mã phòng không hợp lệ');delete b.internal;delete b.profileKey;delete b.cosmetics;if(['create','join','setCosmetics'].includes(b.op)&&b.profileToken!=null){const a=await auth();const p=await invoke(a.stub,{internal:'profile',proof:a.proof,op:'get'});b.profileKey=a.root;b.cosmetics=p.profile.equipped;}delete b.profileToken;return ok(await invoke(room(b.code),b));
 }catch(e){return bad(e)}}return env.ASSETS.fetch(req)}};
