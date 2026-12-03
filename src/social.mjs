// Authenticated usernames only. All relationship changes are atomic in one DO.
const MAX=50, TTL=10*60*1000, ONLINE=130000;
const valid=u=>typeof u==='string'&&/^[a-z0-9_]{3,24}$/.test(u);
const fresh=()=>({friends:[],incoming:[],outgoing:[],invites:[],seen:0,name:'',wins:0,losses:0});
export async function socialAction(tx,b){
 const u=b.username, now=Date.now();if(!valid(u))throw Error('Cần tài khoản hợp lệ');
 const load=async id=>({...fresh(),...await tx.get('social:'+id)});
 const save=(id,p)=>tx.put('social:'+id,p);
 const p=await load(u);p.invites=p.invites.filter(x=>x.expires>now);
 p.seen=now;p.name=b.name;p.wins=b.wins;p.losses=b.losses;
 const t=b.target;
 const remove=(a,k)=>a.filter(x=>x!==k);
 if(['request','accept','decline','cancel','remove','invite'].includes(b.op)){
  if(!valid(t)||t===u)throw Error('Tên tài khoản không hợp lệ');
  const q=await load(t);q.invites=q.invites.filter(x=>x.expires>now);
  if(b.op==='request'){
   if(p.friends.includes(t)||p.outgoing.includes(t))throw Error('Đã kết bạn hoặc đã gửi lời mời');
   if(p.incoming.includes(t))throw Error('Người này đã gửi lời mời cho bạn. Hãy chấp nhận.');
   if(p.outgoing.length>=MAX||q.incoming.length>=MAX||p.friends.length>=MAX||q.friends.length>=MAX)throw Error('Danh sách đã đầy');
   p.outgoing.push(t);q.incoming.push(u);
  }else if(b.op==='accept'){
   if(!p.incoming.includes(t)||!q.outgoing.includes(u))throw Error('Không có lời mời kết bạn');
   if(p.friends.length>=MAX||q.friends.length>=MAX)throw Error('Danh sách bạn bè đã đầy');
   p.incoming=remove(p.incoming,t);q.outgoing=remove(q.outgoing,u);p.friends.push(t);q.friends.push(u);
  }else if(b.op==='decline'){
   p.incoming=remove(p.incoming,t);q.outgoing=remove(q.outgoing,u);
  }else if(b.op==='cancel'){
   p.outgoing=remove(p.outgoing,t);q.incoming=remove(q.incoming,u);
  }else if(b.op==='remove'){
   p.friends=remove(p.friends,t);q.friends=remove(q.friends,u);p.invites=p.invites.filter(x=>x.from!==t);q.invites=q.invites.filter(x=>x.from!==u);
  }else{
   if(!p.friends.includes(t)||!q.friends.includes(u))throw Error('Chỉ mời bạn bè');
   if(!/^[A-Z0-9]{8}$/.test(b.code))throw Error('Mã phòng không hợp lệ');
   const old=q.invites.find(x=>x.from===u&&x.code===b.code);if(old&&old.expires-now>TTL-30000)throw Error('Đã gửi lời mời. Vui lòng chờ.');
   q.invites=q.invites.filter(x=>x.from!==u);if(q.invites.length>=MAX)throw Error('Hộp lời mời đã đầy');
   q.invites.push({from:u,code:b.code,expires:now+TTL});
  }
  await save(t,q);
 }else if(b.op==='dismiss'){
  p.invites=p.invites.filter(x=>!(x.from===t&&x.code===b.code));
 }else if(!['list','heartbeat'].includes(b.op))throw Error('Thao tác không hợp lệ');
 await save(u,p);
 const count=p.incoming.length+p.invites.length;
 if(b.op==='heartbeat')return {count};
 const friends=await Promise.all(p.friends.map(async username=>{const f=await load(username);return {username,name:f.name||username,online:now-f.seen<ONLINE,wins:f.wins,losses:f.losses};}));
 return {count,username:u,friends,incoming:p.incoming,outgoing:p.outgoing,invites:p.invites,ranking:[{username:u,name:p.name||u,wins:p.wins,losses:p.losses},...friends.map(({online,...x})=>x)].sort((a,b)=>b.wins-a.wins||a.losses-b.losses||a.username.localeCompare(b.username))};
}
