import {handle} from './engine.mjs';
import {fresh,shopAction,publicProfile} from './shop.mjs';
const headers={'Cache-Control':'no-store'};
const ok=x=>Response.json(x,{headers});
const bad=e=>Response.json({error:e.message},{status:400,headers});
const keyValid=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const roomValid=x=>typeof x==='string'&&/^[A-Z0-9]{8}$/.test(x);
async function invoke(stub,body){const r=await stub.fetch('https://internal/action',{method:'POST',body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw Error(d.error||'Không kết nối được');return d;}
export class Room {
 constructor(ctx){this.ctx=ctx}
 async fetch(req){try{const b=await req.json();return await this.ctx.storage.transaction(async tx=>{
 if(b.internal==='account'){
 const existing=await tx.get('profile');
 if(b.op==='login'){
 if(!existing?.account)throw Error('Mã đăng nhập không hợp lệ hoặc chưa liên kết');
 return ok({profile:publicProfile(existing)});
 }
 if(b.op==='register'){
 let p=existing||fresh();
 if(!p.account){const name=typeof b.name==='string'?b.name.trim():'';if(!name||name.length>24)throw Error('Tên hồ sơ phải từ 1–24 ký tự');p=shopAction(p,{op:'get'});p.account={name,createdAt:Date.now()};await tx.put('profile',p);}
 return ok({profile:publicProfile(p)});
 }
 throw Error('Thao tác tài khoản không hợp lệ');
 }
 if(b.internal==='profile'){let p=await tx.get('profile')||fresh();p=shopAction(p,b);await tx.put('profile',p);return ok({profile:publicProfile(p)});}
 const s=await tx.get('room');
 if(b.internal==='claim'){const i=s?.players.findIndex(p=>!p.bot&&p.token===b.roomToken&&p.profileKey===b.profileKey);if(i==null||i<0||s.phase!=='done'||!Number.isInteger(s.winner))throw Error('Chưa có trận hoàn thành hợp lệ');const versus=s.players.some((p,j)=>j!==i&&!p.bot);return ok({versus,won:s.winner===i,amount:versus?(s.winner===i?100:30):(s.winner===i?30:10)});}
 const r=handle(s,b);if(b.op!=='state')await tx.put('room',r.s);return ok(r.out);
 });}catch(e){return bad(e)}}
}
export default {async fetch(req,env){const u=new URL(req.url);if(req.method==='POST'&&['/api/room','/api/shop','/api/account'].includes(u.pathname)){try{const b=await req.json();const room=code=>env.ROOMS.get(env.ROOMS.idFromName(code));const profile=()=>{if(!keyValid(b.profileToken))throw Error('Hồ sơ không hợp lệ');return room('profile:'+b.profileToken);};
 if(u.pathname==='/api/account'){if(!['register','login'].includes(b.op))throw Error('Thao tác tài khoản không hợp lệ');return ok(await invoke(profile(),{internal:'account',op:b.op,name:b.name}));}
 if(u.pathname==='/api/shop'){const stub=profile();if(b.op==='claim'){if(!roomValid(b.code))throw Error('Mã phòng không hợp lệ');const result=await invoke(room(b.code),{internal:'claim',roomToken:b.roomToken,profileKey:b.profileToken});return ok(await invoke(stub,{internal:'profile',op:'reward',room:b.code,amount:result.amount,won:result.won,versus:result.versus}));}if(!['get','buy','equip'].includes(b.op))throw Error('Thao tác không hợp lệ');return ok(await invoke(stub,{internal:'profile',op:b.op,id:b.id,kind:b.kind}));}
 if(!roomValid(b.code))throw Error('Mã phòng không hợp lệ');delete b.internal;delete b.profileKey;delete b.cosmetics;if(['create','join','setCosmetics'].includes(b.op)&&keyValid(b.profileToken)){const p=await invoke(profile(),{internal:'profile',op:'get'});b.profileKey=b.profileToken;b.cosmetics=p.profile.equipped;}delete b.profileToken;return ok(await invoke(room(b.code),b));
 }catch(e){return bad(e)}}return env.ASSETS.fetch(req)}};
