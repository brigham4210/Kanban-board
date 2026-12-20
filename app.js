(function(){
'use strict';

/* ---------- constants ---------- */
var STORE_KEY='kanban-board.v1';
var COLLAPSE_KEY='kanban-board.collapsed';
var THEME_KEY='kanban-board.theme';
var AUTHOR_KEY='kanban-board.author';
var STATUSES=[{key:'to-do',label:'To-do',c:'var(--s-todo)'},{key:'in-progress',label:'In-Progress',c:'var(--s-progress)'},{key:'in-test',label:'In-test',c:'var(--s-test)'},{key:'done',label:'Done',c:'var(--s-done)'}];
var TYPES=['epic','story','task','defect'];
var TYPE_LABEL={epic:'Epic',story:'Story',task:'Task',defect:'Defect'};
/* Who a ticket is assigned to: one of the engineering roles, or '' for unassigned. */
var ROLES=[
  {key:'software-engineer',label:'Software engineer'},
  {key:'platform-engineer',label:'Platform engineer'},
  {key:'security-engineer',label:'Security engineer'},
  {key:'data-engineer',label:'Data engineer'},
  {key:'quality-assurance-engineer',label:'Quality assurance engineer'}
];
var ROLE_LABEL={};ROLES.forEach(function(r){ROLE_LABEL[r.key]=r.label});
var TEAM_COLORS=['#1D7FDB','#7A4BD8','#2E9A63','#CC8400','#D6453A','#0E98A6','#C2477F','#6B7A90'];
/* Sample teams created by earlier versions; see removeSampleTeams. */
var SAMPLE_TEAM_IDS=['team-product','team-platform'];
/* One team per product. Added on first run, and once to an existing store that does not have them yet.
   key is the team's ticket prefix: HobbyCards tickets are HOB-001, HOB-002 and so on. */
var PRODUCT_TEAMS=[
  {id:'team-hobbycards',name:'HobbyCards',color:5,key:'HOB'},
  {id:'team-probation',name:'Probation',color:3,key:'PRO'}
];
var ICONS={
  epic:'<path d="M9.2 1.5 3.2 9h4.2l-.6 5.5 6-7.5H8.6z" fill="currentColor"/>',
  story:'<path d="M4.5 2h7a.5.5 0 0 1 .5.5V14l-4-2.8L4 14V2.5a.5.5 0 0 1 .5-.5z" fill="currentColor"/>',
  task:'<path d="m4 8.4 2.8 2.8L12 5.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
  defect:'<circle cx="8" cy="8" r="4.2" fill="currentColor"/>'
};
var PROPS={value:1,checked:1,disabled:1,draggable:1,selected:1,readOnly:1,hidden:1};

/* ---------- data model ----------
   store (saved in localStorage under STORE_KEY):
     {version:1, activeTeamId, teams:[{id,name,key,color,createdAt}], boards:{<teamId>:{tickets:[...], lanes:{<status>:[ids]}}}}
   Each team has exactly one board. The active team's board is loaded into state.tickets (ticket content by ID)
   and state.lanes (per column, the ordered list of ticket IDs). A ticket's column is the lane that lists it. */
var storageOk=testStorage();
var store=loadStore();
var state={tickets:new Map(),lanes:emptyLanes(),type:'all',who:'all',q:'',lastFocus:null,dragId:null,dragRow:null,collapsedAll:loadCollapsed()};
var toastTimer=null;
var dropline=null;

function testStorage(){try{var k='__kanban_test';localStorage.setItem(k,'1');localStorage.removeItem(k);return true}catch(e){return false}}
function uid(){return 'team-'+Date.now().toString(36)+Math.random().toString(36).slice(2,7)}
function emptyLanes(){var l={};STATUSES.forEach(function(s){l[s.key]=[]});return l}
function cloneLanes(){var l={};STATUSES.forEach(function(s){l[s.key]=state.lanes[s.key].slice()});return l}
function laneOf(id){for(var i=0;i<STATUSES.length;i++){if(state.lanes[STATUSES[i].key].indexOf(id)>=0)return STATUSES[i].key}return null}
function laneKeyFrom(s){
  var k=String(s||'').toLowerCase().replace(/[^a-z]/g,'');
  var m={todo:'to-do',inprogress:'in-progress',intest:'in-test',done:'done'};
  return m[k]||null;
}
function reconcile(raw){
  var seen=new Set(),lanes=emptyLanes();
  STATUSES.forEach(function(s){
    var list=raw&&Array.isArray(raw[s.key])?raw[s.key]:[];
    list.forEach(function(id){if(state.tickets.has(id)&&!seen.has(id)){seen.add(id);lanes[s.key].push(id)}});
  });
  Array.from(state.tickets.values()).sort(byId).forEach(function(t){if(!seen.has(t.id))lanes['to-do'].push(t.id)});
  state.lanes=lanes;
}

/* ---------- teams store ---------- */
function loadStore(){
  var s=null;
  if(storageOk){try{s=JSON.parse(localStorage.getItem(STORE_KEY)||'null')}catch(e){s=null}}
  if(!s||typeof s!=='object'||!Array.isArray(s.teams))return seedStore();
  s.version=1;
  s.boards=s.boards&&typeof s.boards==='object'?s.boards:{};
  if(!s.productTeamsAdded){addProductTeams(s);s.productTeamsAdded=true}
  if(!s.sampleTeamsRemoved){removeSampleTeams(s);s.sampleTeamsRemoved=true}
  s.teams=s.teams.filter(function(t){return t&&t.id&&typeof t.name==='string'});
  s.teams.forEach(function(t,i){
    if(!s.boards[t.id])s.boards[t.id]={tickets:[],lanes:emptyLanes()};
    if(typeof t.color!=='number'||!TEAM_COLORS[t.color])t.color=i%TEAM_COLORS.length;
  });
  s.teams.forEach(function(t){if(!validKey(t.key)||keyTaken(s,t.key,t.id))t.key=suggestKey(s,t.name,t.id)});
  if(!s.teams.some(function(t){return t.id===s.activeTeamId}))s.activeTeamId=s.teams.length?s.teams[0].id:null;
  return s;
}
function saveStore(){
  if(!storageOk)return;
  try{localStorage.setItem(STORE_KEY,JSON.stringify(store))}
  catch(e){toast('Could not save. Browser storage may be full: export your teams from the JSON menu.')}
}
function team(id){for(var i=0;i<store.teams.length;i++)if(store.teams[i].id===id)return store.teams[i];return null}
function activeTeam(){return team(store.activeTeamId)}
function teamColor(t){return TEAM_COLORS[t&&t.color||0]||TEAM_COLORS[0]}
function loadBoard(){
  var b=store.boards[store.activeTeamId]||{tickets:[],lanes:null};
  var m=new Map();
  (Array.isArray(b.tickets)?b.tickets:[]).forEach(function(d){var t=normalize(d);if(t.id)m.set(t.id,t)});
  state.tickets=m;reconcile(b.lanes);
}
/* Write the active board back into the store and save it. */
function commit(){
  if(!store.activeTeamId)return;
  store.boards[store.activeTeamId]={tickets:Array.from(state.tickets.values()),lanes:cloneLanes()};
  saveStore();
}
function nameTaken(name,exceptId){
  var n=name.trim().toLowerCase();
  return store.teams.some(function(t){return t.id!==exceptId&&t.name.trim().toLowerCase()===n});
}
/* Ticket prefixes: 2 to 6 capital letters or digits, starting with a letter, one per team. */
function validKey(k){return typeof k==='string'&&/^[A-Z][A-Z0-9]{1,5}$/.test(k)}
function keyTaken(s,k,exceptId){return s.teams.some(function(t){return t&&t.id!==exceptId&&t.key===k})}
/* The first three letters of the name (HobbyCards -> HOB), with a number added if another team has it. */
function suggestKey(s,name,exceptId){
  var base=String(name||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  if(!/^[A-Z]/.test(base))base='T'+base;
  base=base.length<2?(base+'XX').slice(0,2):base.slice(0,3);
  var k=base,n=2;
  while(keyTaken(s,k,exceptId))k=base+(n++);
  return k;
}
function nextColor(){
  var used=TEAM_COLORS.map(function(){return 0});
  store.teams.forEach(function(t){used[t.color]=(used[t.color]||0)+1});
  var best=0;used.forEach(function(n,i){if(n<used[best])best=i});
  return best;
}
function resetView(){
  state.type='all';state.who='all';state.q='';
  var s=$('search');if(s)s.value='';
  var w=$('assigneeFilter');if(w)w.value='all';
}
function switchTeam(id){
  if(id===store.activeTeamId||!team(id))return;
  store.activeTeamId=id;saveStore();resetView();loadBoard();render();
}
function createTeam(name,color,key){
  var t={id:uid(),name:name,color:typeof color==='number'?color:nextColor(),createdAt:new Date().toISOString()};
  t.key=validKey(key)&&!keyTaken(store,key,t.id)?key:suggestKey(store,name,t.id);
  store.teams.push(t);
  store.boards[t.id]={tickets:[],lanes:emptyLanes()};
  return t;
}
function deleteTeam(id){
  var i=store.teams.findIndex(function(t){return t.id===id});
  if(i<0)return;
  var name=store.teams[i].name;
  store.teams.splice(i,1);
  delete store.boards[id];
  delete state.collapsedAll[id];saveCollapsed();
  if(store.activeTeamId===id){
    var next=store.teams[i]||store.teams[i-1]||null;
    store.activeTeamId=next?next.id:null;
    resetView();
  }
  saveStore();loadBoard();render();
  toast('Deleted '+name+' and its board.');
}
/* Put the product teams first, skipping any whose name is already taken. Their boards start empty. */
function addProductTeams(s){
  s.boards=s.boards&&typeof s.boards==='object'?s.boards:{};
  var add=PRODUCT_TEAMS.filter(function(p){
    return !s.teams.some(function(t){return t&&(t.id===p.id||String(t.name).trim().toLowerCase()===p.name.toLowerCase())});
  }).map(function(p){
    s.boards[p.id]={tickets:[],lanes:emptyLanes()};
    return {id:p.id,name:p.name,key:keyTaken(s,p.key,p.id)?suggestKey(s,p.name,p.id):p.key,color:p.color,product:true,createdAt:new Date().toISOString()};
  });
  s.teams=add.concat(s.teams);
}
/* The sample teams earlier versions created. Removed from a browser that still has them untouched
   (only example tickets on their boards); a sample team someone added real tickets to is kept. */
function removeSampleTeams(s){
  s.teams=s.teams.filter(function(t){
    if(!t||SAMPLE_TEAM_IDS.indexOf(t.id)<0)return true;
    var b=s.boards[t.id],tickets=b&&Array.isArray(b.tickets)?b.tickets:[];
    if(tickets.some(function(x){return !(x&&x.example)}))return true;
    delete s.boards[t.id];
    return false;
  });
}
/* First run: just the product teams, with empty boards. */
function seedStore(){
  var s={version:1,activeTeamId:null,teams:[],boards:{},productTeamsAdded:true,sampleTeamsRemoved:true};
  addProductTeams(s);
  s.activeTeamId=PRODUCT_TEAMS[0].id;
  return s;
}

/* ---------- helpers ---------- */
function h(tag,props){
  var el=document.createElement(tag);
  props=props||{};
  for(var k in props){
    var v=props[k];
    if(v===undefined||v===null||v===false)continue;
    if(k==='class')el.className=v;
    else if(k==='text')el.textContent=v;
    else if(k==='dataset')Object.assign(el.dataset,v);
    else if(k.slice(0,2)==='on'&&typeof v==='function')el.addEventListener(k.slice(2),v);
    else if(PROPS[k])el[k]=v;
    else el.setAttribute(k,v===true?'':v);
  }
  for(var i=2;i<arguments.length;i++){
    var kids=[].concat(arguments[i]);
    for(var j=0;j<kids.length;j++){
      var c=kids[j];
      if(c===null||c===undefined||c===false)continue;
      el.append(c.nodeType?c:document.createTextNode(String(c)));
    }
  }
  return el;
}
function $(id){return document.getElementById(id)}
function personIcon(){
  var s=h('span',{class:'picon','aria-hidden':'true'});
  s.innerHTML='<svg viewBox="0 0 16 16" width="12" height="12"><circle cx="8" cy="5.2" r="2.8" fill="currentColor"/><path d="M2.6 14c.4-3 2.6-4.8 5.4-4.8s5 1.8 5.4 4.8z" fill="currentColor"/></svg>';
  return s;
}
function typeIcon(type){
  var s=h('span',{class:'ticon t-'+type,title:TYPE_LABEL[type]});
  s.innerHTML='<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">'+ICONS[type]+'</svg>';
  return s;
}
var usd=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
function fmtUsd(n){return usd.format(n||0)}
function fmtTok(n){
  n=n||0;
  if(n>=1e6)return (n/1e6).toFixed(n>=1e7?0:1).replace(/\.0$/,'')+'M';
  if(n>=1e3)return (n/1e3).toFixed(n>=1e4?0:1).replace(/\.0$/,'')+'k';
  return String(Math.round(n));
}
function fmtTokFull(n){return Math.round(n||0).toLocaleString('en-US')}
function fmtWhen(iso){
  var d=new Date(iso);if(isNaN(d.getTime()))return '';
  var s=(Date.now()-d.getTime())/1000;
  if(s<60)return 'just now';
  if(s<3600)return Math.floor(s/60)+'m ago';
  if(s<86400)return Math.floor(s/3600)+'h ago';
  if(s<86400*7)return Math.floor(s/86400)+'d ago';
  return d.toLocaleDateString([], {month:'short',day:'numeric'});
}
function fullWhen(iso){var d=new Date(iso);return isNaN(d.getTime())?'':d.toLocaleString([], {month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})}
function num(v){var n=Number(v);return isFinite(n)&&n>=0?n:0}
function idNum(id){return parseInt(String(id).replace(/\D/g,''),10)||0}
function byId(a,b){return idNum(a.id)-idNum(b.id)}
function statusIndex(k){for(var i=0;i<STATUSES.length;i++)if(STATUSES[i].key===k)return i;return 0}
function plural(n,word,many){return n+' '+(n===1?word:(many||word+'s'))}
function slug(s){return String(s||'board').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'')||'board'}
function toast(msg){
  var t=$('toast');t.textContent=msg;t.hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(function(){t.hidden=true},4500);
}
function armedButton(label,confirmLabel,cls,onConfirm){
  var armed=false,timer=null;
  var b=h('button',{class:cls,type:'button',onclick:function(){
    if(!armed){armed=true;b.textContent=confirmLabel;timer=setTimeout(function(){armed=false;b.textContent=label},4000);return}
    clearTimeout(timer);armed=false;b.textContent=label;onConfirm();
  }},label);
  return b;
}
function normalize(d,fallbackId){
  d=d||{};
  var ac=(Array.isArray(d.acceptanceCriteria)?d.acceptanceCriteria:[]).map(function(x){
    return typeof x==='string'?{text:x,done:false}:{text:String((x&&x.text)||''),done:!!(x&&x.done)};
  }).filter(function(x){return x.text.trim()});
  var comments=(Array.isArray(d.comments)?d.comments:[]).map(function(c){return typeof c==='string'?{text:c}:c})
    .filter(function(c){return c&&String(c.text||'').trim()})
    .map(function(c){
      var o={author:String(c.author||''),text:String(c.text),at:c.at||''};
      if(c.editedAt)o.editedAt=String(c.editedAt);
      return o;
    });
  var t={
    id:String(d.id||fallbackId||''),
    type:TYPES.indexOf(d.type)>=0?d.type:'task',
    title:String(d.title||''),
    description:String(d.description||''),
    acceptanceCriteria:ac,
    comments:comments,
    cost:{usd:num(d.cost&&d.cost.usd),tokens:num(d.cost&&d.cost.tokens)},
    parent:d.parent?String(d.parent):'',
    assignee:roleKeyFrom(d.assignee),
    updatedAt:typeof d.updatedAt==='string'?d.updatedAt:''
  };
  if(d.example)t.example=true;
  return t;
}
/* Ticket numbers are the team's prefix and a count of at least three digits: HOB-001, HOB-002 … HOB-1000. */
function ticketPrefix(){var t=activeTeam();return t&&validKey(t.key)?t.key:'KAN'}
function ticketId(n){return ticketPrefix()+'-'+(n<1000?('00'+n).slice(-3):String(n))}
function maxNum(){
  var re=new RegExp('^'+ticketPrefix()+'-(\\d+)$'),max=0;
  state.tickets.forEach(function(t){var n=re.exec(t.id);if(n)max=Math.max(max,parseInt(n[1],10))});
  return max;
}
function nextId(){return ticketId(maxNum()+1)}
function canParent(child,parent){
  if(child==='epic')return false;
  if(child==='story')return parent==='epic';
  return parent==='epic'||parent==='story';
}
function childrenMap(){
  var m=new Map();
  state.tickets.forEach(function(t){if(t.parent){if(!m.has(t.parent))m.set(t.parent,[]);m.get(t.parent).push(t)}});
  return m;
}
function rollup(t,kids,seen){
  seen=seen||new Set();
  if(seen.has(t.id))return {usd:0,tokens:0};
  seen.add(t.id);
  var r={usd:t.cost.usd,tokens:t.cost.tokens};
  (kids.get(t.id)||[]).forEach(function(c){var x=rollup(c,kids,seen);r.usd+=x.usd;r.tokens+=x.tokens});
  return r;
}

/* ---------- board changes ---------- */
function saveTicket(t,lane){
  t=Object.assign({},t,{updatedAt:new Date().toISOString()});
  state.tickets.set(t.id,t);
  var cur=laneOf(t.id),l=cloneLanes();
  if(cur!==lane){if(cur)l[cur]=l[cur].filter(function(x){return x!==t.id});l[lane].push(t.id)}
  state.lanes=l;commit();render();
}
function moveTo(id,key,beforeId){
  var from=laneOf(id);if(!from)return;
  var before=JSON.stringify(state.lanes);
  var l=cloneLanes();
  l[from]=l[from].filter(function(x){return x!==id});
  var arr=l[key],i=beforeId&&beforeId!==id?arr.indexOf(beforeId):-1;
  if(i<0)arr.push(id);else arr.splice(i,0,id);
  if(JSON.stringify(l)===before)return;
  var tk=state.tickets.get(id);
  if(from!==key&&tk)state.tickets.set(id,Object.assign({},tk,{updatedAt:new Date().toISOString()}));
  state.lanes=l;commit();render();
}
function deleteTickets(ids){
  var kids=childrenMap();
  ids.forEach(function(id){(kids.get(id)||[]).forEach(function(c){
    if(ids.indexOf(c.id)<0)state.tickets.set(c.id,Object.assign({},c,{parent:'',updatedAt:new Date().toISOString()}));
  })});
  var l=cloneLanes();
  ids.forEach(function(id){state.tickets.delete(id);STATUSES.forEach(function(s){l[s.key]=l[s.key].filter(function(x){return x!==id})})});
  state.lanes=l;commit();render();
}

/* ---------- collapsed epic rows, per team (a viewer convenience) ---------- */
function loadCollapsed(){
  var m={};
  try{
    var v=JSON.parse(localStorage.getItem(COLLAPSE_KEY)||'{}');
    if(v&&typeof v==='object'&&!Array.isArray(v))Object.keys(v).forEach(function(teamId){
      var inner=v[teamId];m[teamId]={};
      if(inner&&typeof inner==='object')Object.keys(inner).forEach(function(k){if(inner[k])m[teamId][k]=true});
    });
  }catch(e){}
  return m;
}
function saveCollapsed(){try{localStorage.setItem(COLLAPSE_KEY,JSON.stringify(state.collapsedAll))}catch(e){}}
function collapsed(){
  var id=store.activeTeamId||'';
  if(!state.collapsedAll[id])state.collapsedAll[id]={};
  return state.collapsedAll[id];
}
function toggleRow(ck){
  var c=collapsed();
  if(c[ck])delete c[ck];else c[ck]=true;
  saveCollapsed();render();
  var b=document.querySelector('[data-toggle="'+ck+'"]');
  if(b)b.focus();
}

/* ---------- teams sidebar ---------- */
function renderTeams(){
  var list=$('teamList');list.replaceChildren();
  $('teamCount').textContent=String(store.teams.length);
  if(!store.teams.length)list.append(h('div',{class:'teams-none',text:'No teams yet.'}));
  store.teams.forEach(function(t){
    var isActive=t.id===store.activeTeamId;
    var n=isActive?state.tickets.size:((store.boards[t.id]&&store.boards[t.id].tickets)||[]).length;
    list.append(h('button',{class:'team',type:'button','aria-current':String(isActive),title:t.name,
      onclick:function(){switchTeam(t.id)}},
      h('span',{class:'tdot',style:'--tc:'+teamColor(t)}),
      h('span',{class:'tname',text:t.name}),
      h('span',{class:'count',title:plural(n,'ticket'),text:String(n)})));
  });
}

/* ---------- board ---------- */
function visible(t){
  return passes(t)&&matchQ(t);
}
/* Type and assignee filters (search is separate, so an epic that matches the search shows all its tickets). */
function passes(t){
  if(state.type!=='all'&&t.type!==state.type)return false;
  if(state.who!=='all'&&(t.assignee||'none')!==state.who)return false;
  return true;
}
/* Accept a role key or its label ("Quality assurance engineer"); anything else means unassigned. */
function roleKeyFrom(v){
  var k=String(v||'').trim().toLowerCase().replace(/[^a-z]+/g,'-').replace(/^-+|-+$/g,'');
  return ROLE_LABEL[k]?k:'';
}
function matchQ(t){
  var q=state.q.trim().toLowerCase();
  if(!q)return true;
  return (t.id+' '+t.title+' '+t.description+' '+(ROLE_LABEL[t.assignee]||'')).toLowerCase().indexOf(q)>=0;
}
function renderChips(all){
  var counts={all:all.length};
  TYPES.forEach(function(k){counts[k]=0});
  all.forEach(function(t){counts[t.type]++});
  var box=$('chips');box.replaceChildren();
  [['all','All']].concat(TYPES.map(function(k){return [k,k==='story'?'Stories':TYPE_LABEL[k]+'s']})).forEach(function(p){
    var k=p[0];
    box.append(h('button',{class:'chip',type:'button','aria-pressed':String(state.type===k),onclick:function(){state.type=k;render()}},
      k!=='all'?typeIcon(k):null,p[1]+' ',h('span',{class:'count',text:String(counts[k])})));
  });
}
function renderNote(){
  $('note').textContent=storageOk?'':'Browser storage is not available here, so changes last only until you close this tab. Use JSON to export your teams.';
}
function card(t,laneKey,kids){
  var idx=statusIndex(laneKey);
  var el=h('article',{class:'card',tabindex:'0',draggable:true,dataset:{id:t.id},'aria-label':t.id+': '+t.title});
  var parent=t.parent?state.tickets.get(t.parent):null;
  el.append(h('div',{class:'row'},
    typeIcon(t.type),h('span',{class:'tid',text:t.id}),
    t.example?h('span',{class:'ex',text:'example'}):null,
    parent&&parent.type!=='epic'?h('span',{class:'pchip',title:'Parent: '+parent.title,text:'↑ '+parent.id}):null));
  el.append(h('p',{class:'ctitle',text:t.title||'Untitled'}));
  if(t.assignee)el.append(h('div',{class:'asg',title:'Assignee'},personIcon(),ROLE_LABEL[t.assignee]));
  var meta=h('div',{class:'meta'});
  if(t.acceptanceCriteria.length){
    var done=t.acceptanceCriteria.filter(function(a){return a.done}).length;
    meta.append(h('span',{title:'Acceptance criteria done',text:'✓ '+done+'/'+t.acceptanceCriteria.length}));
  }
  if(t.comments.length)meta.append(h('span',{title:'Comments',text:'✎ '+t.comments.length}));
  var own=t.cost,hasKids=kids.has(t.id),r=hasKids?rollup(t,kids):own;
  if(r.usd||r.tokens||own.usd||own.tokens){
    meta.append(h('span',{class:'cost',title:(hasKids?'Including children: ':'')+fmtTokFull(r.tokens)+' tokens',
      text:fmtUsd(r.usd)+' · '+fmtTok(r.tokens)+' tok'+(hasKids?' Σ':'')}));
  }
  if(t.updatedAt&&fmtWhen(t.updatedAt))meta.append(h('span',{title:'Updated '+fullWhen(t.updatedAt),text:'Updated '+fmtWhen(t.updatedAt)}));
  meta.append(h('span',{class:'mv'},
    h('button',{type:'button','aria-label':'Move '+t.id+' to the previous column',title:'Move to previous column',disabled:idx===0,
      onclick:function(e){e.stopPropagation();moveTo(t.id,STATUSES[idx-1].key,null)}},'‹'),
    h('button',{type:'button','aria-label':'Move '+t.id+' to the next column',title:'Move to next column',disabled:idx===STATUSES.length-1,
      onclick:function(e){e.stopPropagation();moveTo(t.id,STATUSES[idx+1].key,null)}},'›')));
  el.append(meta);
  el.addEventListener('click',function(){openEditor(t.id)});
  el.addEventListener('keydown',function(e){if((e.key==='Enter'||e.key===' ')&&e.target===el){e.preventDefault();openEditor(t.id)}});
  el.addEventListener('dragstart',function(e){
    state.dragId=t.id;state.dragRow=epicOf(t);e.dataTransfer.setData('text/plain',t.id);e.dataTransfer.effectAllowed='move';el.classList.add('dragging');
  });
  el.addEventListener('dragend',function(){state.dragId=null;state.dragRow=null;el.classList.remove('dragging');clearDrop()});
  return el;
}
function dropTarget(stack,y,dragId){
  var cards=stack.querySelectorAll('.card');
  for(var i=0;i<cards.length;i++){
    if(cards[i].dataset.id===dragId)continue;
    var r=cards[i].getBoundingClientRect();
    if(y<r.top+r.height/2)return cards[i];
  }
  return null;
}
function showDropline(stack,target){
  if(!dropline)dropline=h('div',{class:'dropline'});
  if(target)stack.insertBefore(dropline,target);else stack.append(dropline);
}
function clearDrop(){
  if(dropline&&dropline.parentNode)dropline.remove();
  var ls=document.querySelectorAll('.lane.over');for(var i=0;i<ls.length;i++)ls[i].classList.remove('over');
}
/* Epic of a ticket: the epic's id, or '' when the ticket is not under an epic. */
function epicOf(t){
  var seen=new Set();
  while(t&&!seen.has(t.id)){
    if(t.type==='epic')return t.id;
    seen.add(t.id);
    t=t.parent?state.tickets.get(t.parent):null;
  }
  return '';
}
function laneEl(row,s,list,kids){
  var sum=0;list.forEach(function(t){sum+=t.cost.usd});
  var stack=h('div',{class:'stack'});
  if(!list.length)stack.append(h('div',{class:'none',text:'Nothing here.'}));
  list.forEach(function(t){stack.append(card(t,s.key,kids))});
  var lane=h('section',{class:'lane','aria-label':(row.epic?(row.epic.title||row.epic.id):'No epic')+', '+s.label,dataset:{status:s.key}},
    h('div',{class:'lane-h',style:'--sc:'+s.c},h('span',{class:'dot'}),h('h2',{text:s.label}),h('span',{class:'count',text:String(list.length)}),
      h('span',{class:'lane-cost',text:fmtUsd(sum)})),stack);
  lane.addEventListener('dragover',function(e){
    if(!state.dragId||state.dragRow!==row.key)return;
    e.preventDefault();lane.classList.add('over');
    showDropline(stack,dropTarget(stack,e.clientY,state.dragId));
  });
  lane.addEventListener('dragleave',function(e){
    if(!lane.contains(e.relatedTarget)){lane.classList.remove('over');if(dropline&&dropline.parentNode===stack)dropline.remove()}
  });
  lane.addEventListener('drop',function(e){
    if(!state.dragId||state.dragRow!==row.key)return;
    e.preventDefault();
    var id=state.dragId;
    var target=dropTarget(stack,e.clientY,id);
    clearDrop();
    moveTo(id,s.key,target?target.dataset.id:null);
  });
  return lane;
}
function rowHeader(row,ck,isCollapsed,cells,kids){
  var e=row.epic;
  var name=e?(e.title||e.id):'tickets without an epic';
  var total=row.items.length,done=0;
  row.items.forEach(function(t){if(laneOf(t.id)==='done')done++});
  var head=h('div',{class:'ehead'});
  head.append(h('button',{class:'btn chev',type:'button','aria-expanded':String(!isCollapsed),
    'aria-label':(isCollapsed?'Expand ':'Collapse ')+name,title:isCollapsed?'Expand':'Collapse',dataset:{toggle:ck},
    onclick:function(){toggleRow(ck)}},isCollapsed?'▸':'▾'));
  if(e){
    var st=STATUSES[statusIndex(laneOf(e.id)||'to-do')];
    head.append(typeIcon('epic'),h('span',{class:'tid',text:e.id}),
      h('button',{class:'etitle',type:'button',onclick:function(){openEditor(e.id)}},e.title||'Untitled'),
      e.example?h('span',{class:'ex',text:'example'}):'',
      h('span',{class:'spill',style:'--sc:'+st.c,title:'Epic status'},h('span',{class:'dot'}),st.label));
  }else{
    head.append(h('span',{class:'etitle',text:'No epic'}));
  }
  var meta=h('div',{class:'ehmeta'});
  var chips=h('div',{class:'cchips'});
  STATUSES.forEach(function(s){
    var n=cells[s.key].length;
    if(n)chips.append(h('span',{style:'--sc:'+s.c,title:s.label+': '+n},h('span',{class:'dot'}),String(n)));
  });
  if(chips.childNodes.length)meta.append(chips);
  if(total){
    meta.append(h('div',{class:'prog',title:done+' of '+total+' done'},h('i',{style:'width:'+Math.round(done/total*100)+'%'})),
      h('span',{class:'tid',text:done+'/'+total+' done'}));
  }else meta.append(h('span',{class:'tid',text:'No tickets'}));
  var usdSum=0,tokSum=0;
  if(e){var r=rollup(e,kids);usdSum=r.usd;tokSum=r.tokens}
  else row.items.forEach(function(t){usdSum+=t.cost.usd;tokSum+=t.cost.tokens});
  if(usdSum||tokSum)meta.append(h('span',{class:'tid',style:'color:var(--ink)',title:fmtTokFull(tokSum)+' tokens',
    text:fmtUsd(usdSum)+' · '+fmtTok(tokSum)+' tok'+(e?' Σ':'')}));
  if(e)meta.append(h('button',{class:'btn cbtn',type:'button',onclick:function(){openEditor(null,'story',e.id)}},'+ Story'));
  head.append(meta);
  return head;
}

function render(){
  renderTeams();renderNote();
  var tm=activeTeam();
  var hasTeam=!!tm;
  $('teamName').textContent=hasTeam?tm.name:'Kanban board';
  $('teamDot').style.setProperty('--tc',hasTeam?teamColor(tm):'var(--muted)');
  $('teamKey').textContent=hasTeam?'Team board · '+tm.key:'Team board';
  $('eyebrow').hidden=!hasTeam;
  document.title=hasTeam?tm.name+' · Kanban board':'Kanban board';
  $('tools').hidden=!hasTeam;
  $('newBtn').hidden=!hasTeam;
  $('teamSettingsBtn').hidden=!hasTeam;

  var all=hasTeam?Array.from(state.tickets.values()):[];
  renderChips(all);
  var kids=childrenMap();
  var totUsd=0,totTok=0;all.forEach(function(t){totUsd+=t.cost.usd;totTok+=t.cost.tokens});
  $('summary').textContent=hasTeam
    ?plural(all.length,'ticket')+' · '+fmtUsd(totUsd)+' · '+fmtTok(totTok)+' tokens'
    :plural(store.teams.length,'team');
  $('clearEx').hidden=!all.some(function(t){return t.example});

  var eb=$('emptyBox');eb.replaceChildren();
  var board=$('board');board.replaceChildren();
  if(!hasTeam){
    eb.append(h('div',{class:'empty'},h('div',{},h('h2',{text:'No teams yet'}),
      h('p',{text:'Create a team to get its board, or import a teams file from the JSON menu.'})),
      h('button',{class:'btn primary',type:'button',onclick:function(){openTeamSheet(null)}},'New team')));
    $('collapseBtn').hidden=true;
    return;
  }
  if(!all.length){
    eb.append(h('div',{class:'empty'},h('div',{},h('h2',{text:tm.name+' has no tickets yet'}),
      h('p',{text:'Create the first ticket, or import a board from the JSON menu.'})),
      h('button',{class:'btn primary',type:'button',onclick:function(){openEditor(null,'story')}},'New ticket')));
  }

  var epics=all.filter(function(t){return t.type==='epic'}).sort(byId);
  var byRow=new Map();
  all.forEach(function(t){
    if(t.type==='epic')return;
    var k=epicOf(t);
    if(!byRow.has(k))byRow.set(k,[]);
    byRow.get(k).push(t);
  });
  var rows=epics.map(function(e){return {key:e.id,epic:e,items:byRow.get(e.id)||[]}});
  if(byRow.has(''))rows.push({key:'',epic:null,items:byRow.get('')});
  var headerless=!epics.length;
  var filterActive=state.type!=='all'||state.who!=='all'||state.q.trim()!=='';
  var col=collapsed();

  rows.forEach(function(row){
    var ids=new Set(row.items.map(function(t){return t.id}));
    var epicQ=!!(row.epic&&state.q.trim()&&matchQ(row.epic));
    var cells={},vis=0;
    STATUSES.forEach(function(s){
      cells[s.key]=[];
      state.lanes[s.key].forEach(function(id){
        if(!ids.has(id))return;
        var t=state.tickets.get(id);
        if(t&&passes(t)&&(epicQ||matchQ(t))){cells[s.key].push(t);vis++}
      });
    });
    if(filterActive&&!vis&&!(row.epic&&visible(row.epic)))return;
    var ck=row.key||'__none';
    var isCollapsed=!headerless&&(!!col[ck]||state.type==='epic');
    var lanes=null;
    if(!isCollapsed){
      lanes=h('div',{class:'lanes'});
      STATUSES.forEach(function(s){lanes.append(laneEl(row,s,cells[s.key],kids))});
    }
    if(headerless){board.append(lanes);return}
    board.append(h('section',{class:'erow',dataset:{row:ck}},rowHeader(row,ck,isCollapsed,cells,kids),lanes));
  });

  var cb=$('collapseBtn');
  cb.hidden=!epics.length||state.type==='epic';
  var anyOpen=epics.some(function(e){return !col[e.id]});
  cb.textContent=anyOpen?'Collapse all':'Expand all';
}

/* ---------- overlay helpers ---------- */
function closeLayer(){
  var layer=$('layer');
  if(!layer.firstChild)return;
  layer.replaceChildren();
  if(state.lastFocus&&state.lastFocus.focus&&document.contains(state.lastFocus)){try{state.lastFocus.focus()}catch(e){}}
}
function showLayer(sheet,focusEl){
  closeLayer();
  state.lastFocus=document.activeElement;
  var ov=h('div',{class:'overlay'},sheet);
  ov.addEventListener('mousedown',function(e){if(e.target===ov)closeLayer()});
  $('layer').append(ov);
  if(focusEl)focusEl.focus();
}
document.addEventListener('keydown',function(e){if(e.key==='Escape')closeLayer()});
function sheetHead(title,extra){
  return h('div',{class:'sheet-h'},extra,h('h2',{text:title}),
    h('button',{class:'btn ghost x',type:'button','aria-label':'Close',onclick:closeLayer},'×'));
}
function field(label,forId,control,extra){return h('div',{class:'field'},h('label',{for:forId},label),control,extra)}

/* ---------- team sheet: create (t is null) or settings (rename, colour, delete) ---------- */
function openTeamSheet(t){
  var isNew=!t;
  var color=isNew?nextColor():t.color;
  var err=h('div',{class:'err',role:'alert'});
  var nameIn=h('input',{id:'team-name',type:'text',maxlength:'60',value:isNew?'':t.name,placeholder:'For example: Design team',
    onkeydown:function(e){if(e.key==='Enter'){e.preventDefault();save()}}});
  var keyEdited=!isNew;
  var keyIn=h('input',{id:'team-key',class:'key-in',type:'text',maxlength:'6',value:isNew?'':t.key,placeholder:'HOB',autocapitalize:'characters',spellcheck:'false',
    oninput:function(e){keyEdited=true;var v=e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,'');if(v!==e.target.value)e.target.value=v;renderKeyHint()},
    onkeydown:function(e){if(e.key==='Enter'){e.preventDefault();save()}}});
  var keyHint=h('div',{class:'roll',style:'margin:0'});
  function renderKeyHint(){
    var k=keyIn.value||'HOB';
    keyHint.textContent='New tickets are numbered '+k+'-001, '+k+'-002 and so on.'+(isNew?'':' Changing it does not renumber tickets that already exist.');
  }
  nameIn.addEventListener('input',function(){if(!keyEdited){keyIn.value=nameIn.value.trim()?suggestKey(store,nameIn.value,null):'';renderKeyHint()}});
  renderKeyHint();
  var sw=h('div',{class:'swatches',role:'group','aria-label':'Team colour'});
  function renderSwatches(){
    sw.replaceChildren();
    TEAM_COLORS.forEach(function(c,i){
      sw.append(h('button',{class:'swatch',type:'button',style:'--tc:'+c,'aria-label':'Colour '+(i+1),'aria-pressed':String(i===color),
        onclick:function(){color=i;renderSwatches()}}));
    });
  }
  renderSwatches();
  function save(){
    var name=nameIn.value.trim();
    if(!name){err.textContent='Give the team a name.';nameIn.focus();return}
    if(nameTaken(name,isNew?null:t.id)){err.textContent='Another team already has that name.';nameIn.focus();return}
    var key=keyIn.value.trim()||suggestKey(store,name,isNew?null:t.id);
    if(!validKey(key)){err.textContent='The ticket prefix needs 2 to 6 capital letters or digits, starting with a letter.';keyIn.focus();return}
    if(keyTaken(store,key,isNew?null:t.id)){err.textContent='Another team already uses the prefix '+key+'.';keyIn.focus();return}
    if(isNew){
      var nt=createTeam(name,color,key);
      store.activeTeamId=nt.id;resetView();saveStore();loadBoard();
      closeLayer();render();toast('Created '+name+'. Its board is empty and ready.');
    }else{
      t.name=name;t.key=key;t.color=color;saveStore();closeLayer();render();
    }
  }
  var body=h('div',{class:'col'},field('Team name','team-name',nameIn),field('Ticket prefix','team-key',keyIn,keyHint),h('div',{class:'field'},h('span',{class:'lbl',text:'Colour'}),sw));
  if(!isNew){
    var b=store.boards[t.id]||{tickets:[]};
    var n=t.id===store.activeTeamId?state.tickets.size:(b.tickets||[]).length;
    body.append(h('div',{class:'field'},h('span',{class:'lbl',text:'Board'}),
      h('div',{class:'roll',style:'margin:0',text:plural(n,'ticket')+(t.createdAt?' · team created '+fullWhen(t.createdAt):'')})));
    body.append(h('div',{class:'danger-zone'},
      h('p',{text:'Deleting the team also deletes its board and all '+plural(n,'ticket')+'. Export it from the JSON menu first if you want a copy.'}),
      armedButton('Delete team','Confirm delete','btn danger',function(){closeLayer();deleteTeam(t.id)})));
  }
  var sheet=h('div',{class:'sheet narrow',role:'dialog','aria-modal':'true','aria-label':isNew?'New team':'Team settings'},
    sheetHead(isNew?'New team':'Team settings',isNew?null:h('span',{class:'tdot',style:'--tc:'+teamColor(t)})),
    h('div',{class:'sheet-b'},body),
    h('div',{class:'sheet-f'},
      h('button',{class:'btn primary',type:'button',onclick:save},isNew?'Create team':'Save changes'),
      h('button',{class:'btn',type:'button',onclick:closeLayer},'Cancel'),err));
  showLayer(sheet,nameIn);
}

/* ---------- ticket editor ---------- */
function openEditor(id,presetType,presetParent){
  if(!activeTeam())return;
  var existing=id?state.tickets.get(id):null;
  var draft=existing?JSON.parse(JSON.stringify(existing)):{id:nextId(),type:presetType||'story',title:'',description:'',acceptanceCriteria:[],comments:[],cost:{usd:0,tokens:0},parent:presetParent||''};
  var lane=existing?(laneOf(existing.id)||'to-do'):'to-do';
  var iconSlot=h('span');
  function refreshIcon(){iconSlot.replaceChildren(typeIcon(draft.type))}
  refreshIcon();

  var err=h('div',{class:'err',role:'alert'});
  var titleIn=h('input',{id:'f-title',type:'text',maxlength:'200',value:draft.title,placeholder:'Short summary of the work',
    oninput:function(e){draft.title=e.target.value}});
  var descIn=h('textarea',{id:'f-desc',rows:'4',value:draft.description,placeholder:'What needs to happen and why',
    oninput:function(e){draft.description=e.target.value}});

  var acBox=h('div',{class:'col',style:'gap:8px'});
  function renderAC(){
    acBox.replaceChildren();
    draft.acceptanceCriteria.forEach(function(a,i){
      acBox.append(h('div',{class:'acrow'},
        h('input',{type:'checkbox',checked:a.done,'aria-label':'Criterion '+(i+1)+' done',onchange:function(e){a.done=e.target.checked}}),
        h('input',{type:'text',value:a.text,'aria-label':'Criterion '+(i+1),placeholder:'Given, when, then…',
          oninput:function(e){a.text=e.target.value},
          onkeydown:function(e){if(e.key==='Enter'){e.preventDefault();draft.acceptanceCriteria.splice(i+1,0,{text:'',done:false});renderAC();var ins=acBox.querySelectorAll('input[type=text]');if(ins[i+1])ins[i+1].focus()}}}),
        h('button',{class:'btn ghost x',type:'button','aria-label':'Remove criterion '+(i+1),onclick:function(){draft.acceptanceCriteria.splice(i,1);renderAC()}},'×')));
    });
    if(!draft.acceptanceCriteria.length)acBox.append(h('div',{class:'none',style:'padding:0',text:'No criteria yet.'}));
    acBox.append(h('div',{},h('button',{class:'btn',type:'button',onclick:function(){
      draft.acceptanceCriteria.push({text:'',done:false});renderAC();
      var ins=acBox.querySelectorAll('input[type=text]');ins[ins.length-1].focus();
    }},'Add criterion')));
  }
  renderAC();

  var commentsBox=h('div',{class:'col',style:'gap:8px'});
  function renderComments(){
    commentsBox.replaceChildren();
    draft.comments.forEach(function(c,i){
      var when=c.at?new Date(c.at).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'';
      var head=h('div',{class:'chead'},h('span',{class:'who',text:c.author||'Someone'}),h('span',{class:'when',text:when+(c.editedAt?' · edited':'')}));
      var body=h('p',{text:c.text});
      var acts=h('span',{class:'cacts'});
      var editBtn=h('button',{class:'btn ghost cbtn',type:'button','aria-label':'Edit comment',onclick:function(){
        var ta=h('textarea',{rows:'3','aria-label':'Edit comment',value:c.text});
        var wrap=h('div',{class:'col',style:'gap:8px;margin-top:6px'},ta,h('div',{class:'row'},
          h('button',{class:'btn primary cbtn',type:'button',onclick:function(){
            var v=ta.value.trim();if(!v)return;
            if(v!==c.text){c.text=v;c.editedAt=new Date().toISOString();persistComments()}
            renderComments();
          }},'Save'),
          h('button',{class:'btn cbtn',type:'button',onclick:renderComments},'Cancel')));
        body.replaceWith(wrap);acts.hidden=true;ta.focus();
      }},'Edit');
      var delBtn=armedButton('Delete','Confirm delete','btn ghost cbtn',function(){draft.comments.splice(i,1);persistComments();renderComments()});
      delBtn.setAttribute('aria-label','Delete comment');
      acts.append(editBtn,delBtn);head.append(acts);
      commentsBox.append(h('div',{class:'comment'},head,body));
    });
    if(!draft.comments.length)commentsBox.append(h('div',{class:'none',style:'padding:0',text:'No comments yet.'}));
  }
  renderComments();
  var savedAuthor='';try{savedAuthor=localStorage.getItem(AUTHOR_KEY)||''}catch(e){}
  var authorIn=h('input',{id:'f-author',class:'composer-name',type:'text',maxlength:'60',value:savedAuthor,placeholder:'Your name','aria-label':'Your name'});
  var newComment=h('textarea',{id:'f-newcomment',rows:'2',placeholder:'Write a comment','aria-label':'New comment'});
  function addComment(){
    var text=newComment.value.trim();if(!text)return;
    var author=authorIn.value.trim();
    try{localStorage.setItem(AUTHOR_KEY,author)}catch(e){}
    draft.comments.push({author:author,text:text,at:new Date().toISOString()});
    newComment.value='';renderComments();persistComments();
  }
  /* Comments save at once on a ticket that already exists; on a new ticket they save with it. */
  function persistComments(){
    var stored=state.tickets.get(draft.id);
    if(stored&&existing)saveTicket(Object.assign({},stored,{comments:draft.comments.slice()}),laneOf(stored.id)||'to-do');
  }

  var typeSel=h('select',{id:'f-type',onchange:function(e){draft.type=e.target.value;refreshIcon();renderParent()}},
    TYPES.map(function(k){return h('option',{value:k,selected:k===draft.type},TYPE_LABEL[k])}));
  var statusSel=h('select',{id:'f-status',onchange:function(e){lane=e.target.value}},
    STATUSES.map(function(s){return h('option',{value:s.key,selected:s.key===lane},s.label)}));
  var assigneeSel=h('select',{id:'f-assignee',onchange:function(e){draft.assignee=e.target.value}},
    h('option',{value:'',selected:!draft.assignee},'Unassigned'),
    ROLES.map(function(r){return h('option',{value:r.key,selected:r.key===draft.assignee},r.label)}));
  var parentSel=h('select',{id:'f-parent',onchange:function(e){draft.parent=e.target.value}});
  function renderParent(){
    var cands=Array.from(state.tickets.values()).filter(function(x){return x.id!==draft.id&&canParent(draft.type,x.type)}).sort(byId);
    if(!cands.some(function(x){return x.id===draft.parent}))draft.parent='';
    parentSel.replaceChildren(h('option',{value:''},draft.type==='epic'?'None (top level)':'No parent'));
    cands.forEach(function(x){parentSel.append(h('option',{value:x.id,selected:x.id===draft.parent},x.id+' · '+x.title))});
    parentSel.disabled=draft.type==='epic';
  }
  renderParent();
  var usdIn=h('input',{id:'f-usd',type:'number',min:'0',step:'any',value:draft.cost.usd,oninput:function(e){draft.cost.usd=num(e.target.value)}});
  var tokIn=h('input',{id:'f-tok',type:'number',min:'0',step:'any',value:draft.cost.tokens,oninput:function(e){draft.cost.tokens=num(e.target.value)}});
  var roll=null;
  if(existing){
    var kids=childrenMap();
    if(kids.has(existing.id)){var r=rollup(existing,kids);roll=h('div',{class:'roll',text:'With children: '+fmtUsd(r.usd)+' · '+fmtTokFull(r.tokens)+' tokens'})}
  }
  var updatedEl=existing&&existing.updatedAt&&fmtWhen(existing.updatedAt)
    ?h('div',{class:'field'},h('span',{class:'lbl',text:'Updated'}),h('div',{class:'roll',style:'margin:0',text:fullWhen(existing.updatedAt)+' ('+fmtWhen(existing.updatedAt)+')'}))
    :null;

  function doSave(){
    if(!draft.title.trim()){err.textContent='Add a title before saving.';titleIn.focus();return}
    draft.title=draft.title.trim();
    draft.acceptanceCriteria=draft.acceptanceCriteria.filter(function(a){return a.text.trim()});
    var t=normalize(draft);
    if(!existing)delete t.example;
    closeLayer();saveTicket(t,lane);
  }
  var delBtn=existing?armedButton('Delete','Confirm delete','btn danger',function(){closeLayer();deleteTickets([existing.id])}):null;

  var sheet=h('div',{class:'sheet',role:'dialog','aria-modal':'true','aria-label':'Ticket '+draft.id},
    h('div',{class:'sheet-h'},iconSlot,h('span',{class:'tid',text:draft.id}),
      h('h2',{text:existing?'Ticket':'New ticket'}),
      h('button',{class:'btn ghost x',type:'button','aria-label':'Close',onclick:closeLayer},'×')),
    h('div',{class:'sheet-b two'},
      h('div',{class:'col'},
        field('Title','f-title',titleIn),
        field('Description','f-desc',descIn),
        h('div',{class:'field'},h('span',{class:'lbl',text:'Acceptance criteria'}),acBox),
        h('div',{class:'field'},h('span',{class:'lbl',text:'Comments'}),commentsBox,
          h('div',{class:'col',style:'gap:8px'},authorIn,newComment,h('div',{},h('button',{class:'btn',type:'button',onclick:addComment},'Add comment'))))),
      h('aside',{class:'side'},h('div',{class:'col',style:'gap:14px'},
        h('div',{class:'field'},h('span',{class:'lbl',text:'Team'}),h('div',{class:'row',style:'font-weight:600'},
          h('span',{class:'tdot',style:'--tc:'+teamColor(activeTeam())}),activeTeam().name)),
        field('Column','f-status',statusSel),
        field('Assignee','f-assignee',assigneeSel),
        field('Type','f-type',typeSel),
        field('Parent','f-parent',parentSel),
        h('div',{class:'field'},h('span',{class:'lbl',text:'Cost'}),
          h('div',{class:'pair'},
            h('div',{class:'field'},h('label',{for:'f-usd',style:'text-transform:none;letter-spacing:0;font-weight:500'},'Money (USD)'),usdIn),
            h('div',{class:'field'},h('label',{for:'f-tok',style:'text-transform:none;letter-spacing:0;font-weight:500'},'Tokens'),tokIn)),
          roll),
        updatedEl))),
    h('div',{class:'sheet-f'},
      h('button',{class:'btn primary',type:'button',onclick:doSave},existing?'Save changes':'Create ticket'),
      h('button',{class:'btn',type:'button',onclick:closeLayer},'Cancel'),
      err,h('span',{class:'sp'}),delBtn));
  showLayer(sheet,titleIn);
}

/* ---------- JSON: export and import ----------
   One team's board: {"team":"Name","to-do":[...],"in-progress":[...],"in-test":[...],"done":[...]} (the same shape the
   original single-board artifact used, so its exports import here).
   All teams: {"app":"kanban-board","version":1,"teams":[{"name":"...","color":0,"board":{<one board>}}]} */
function boardExport(){
  var out={};
  STATUSES.forEach(function(s){
    out[s.key]=state.lanes[s.key].map(function(id){return state.tickets.get(id)}).filter(Boolean);
  });
  return out;
}
function teamExport(){return Object.assign({team:activeTeam().name,key:activeTeam().key},boardExport())}
function allExport(){
  var keep=store.activeTeamId;
  var teams=store.teams.map(function(t){
    store.activeTeamId=t.id;loadBoard();
    return {name:t.name,key:t.key,color:t.color,createdAt:t.createdAt,board:boardExport()};
  });
  store.activeTeamId=keep;loadBoard();
  return {app:'kanban-board',version:1,exportedAt:new Date().toISOString(),teams:teams};
}
/* Turn one board's JSON into entries: [{lane, t (ticket)}] or [{lane, ref (existing id)}]. Returns a string on error. */
function parseBoard(data){
  var entries=[];
  function pushList(list,laneKey){
    list.forEach(function(d){
      if(typeof d==='string'){entries.push({lane:laneKey||'to-do',ref:d});return}
      if(!d||typeof d!=='object'||!String(d.title||'').trim())return;
      entries.push({lane:laneKey||laneKeyFrom(d.status)||'to-do',t:normalize(d)});
    });
  }
  if(Array.isArray(data))pushList(data,null);
  else if(data&&typeof data==='object'){
    var found=false;
    Object.keys(data).forEach(function(k){var lk=laneKeyFrom(k);if(lk&&Array.isArray(data[k])){found=true;pushList(data[k],lk)}});
    if(!found&&Array.isArray(data.tickets))pushList(data.tickets,null);
    else if(!found)return 'Expected a board with "to-do", "in-progress", "in-test" and "done" lists, or a teams file.';
  }else return 'Expected a board with "to-do", "in-progress", "in-test" and "done" lists, or a teams file.';
  return entries;
}
/* Add parsed entries to the active board, replacing tickets with the same ID. Returns how many were placed. */
function applyEntries(entries){
  var used=new Set();
  entries.forEach(function(e){
    if(!e.t)return;
    var id=e.t.id;
    if(!id||!/^[A-Za-z0-9_.:@+~-]+$/.test(id)||id==='.'||id==='..')e.t.id='';
    if(e.t.id)used.add(e.t.id);
  });
  var n=maxNum();
  entries.forEach(function(e){
    if(e.t&&!e.t.id){do{n++}while(used.has(ticketId(n))||state.tickets.has(ticketId(n)));e.t.id=ticketId(n);used.add(e.t.id)}
  });
  var l=cloneLanes(),count=0;
  entries.forEach(function(e){
    var id=e.t?e.t.id:e.ref;
    if(!e.t&&!state.tickets.has(id))return;
    STATUSES.forEach(function(s){l[s.key]=l[s.key].filter(function(x){return x!==id})});
    l[e.lane].push(id);count++;
    if(e.t){if(!e.t.updatedAt)e.t.updatedAt=new Date().toISOString();state.tickets.set(id,e.t)}
  });
  state.lanes=l;
  return count;
}
function findOrCreateTeam(name,color,key){
  var n=String(name||'').trim()||'Imported team';
  for(var i=0;i<store.teams.length;i++)if(store.teams[i].name.trim().toLowerCase()===n.toLowerCase())return {team:store.teams[i],created:false};
  return {team:createTeam(n,typeof color==='number'&&TEAM_COLORS[color]?color:undefined,key),created:true};
}
/* Empty the active board before an import that replaces it. */
function clearBoard(){state.tickets=new Map();state.lanes=emptyLanes()}
/* replace: the imported boards take the place of the tickets already there, instead of adding to them. */
function importText(text,msg,replace){
  var data;
  try{data=JSON.parse(text)}catch(e){msg.textContent='That is not valid JSON: '+e.message;return}
  if(data&&typeof data==='object'&&!Array.isArray(data)&&Array.isArray(data.teams)){
    var parsed=[];
    for(var i=0;i<data.teams.length;i++){
      var te=data.teams[i];
      if(!te||typeof te!=='object')continue;
      var entries=parseBoard(te.board||{});
      if(typeof entries==='string'){msg.textContent='Team "'+(te.name||i+1)+'": '+entries;return}
      parsed.push({name:te.name,color:te.color,key:te.key,entries:entries});
    }
    if(!parsed.length){msg.textContent='The teams list is empty.';return}
    var keep=store.activeTeamId,tickets=0,newTeams=0;
    parsed.forEach(function(p){
      var r=findOrCreateTeam(p.name,p.color,p.key);
      if(r.created)newTeams++;
      store.activeTeamId=r.team.id;loadBoard();
      if(replace)clearBoard();
      tickets+=applyEntries(p.entries);commit();
    });
    store.activeTeamId=keep&&team(keep)?keep:store.teams[0].id;
    saveStore();loadBoard();closeLayer();render();
    toast((replace?'Replaced the boards of ':'Imported ')+plural(parsed.length,'team')+' ('+newTeams+' new) with '+plural(tickets,'ticket')+'.');
    return;
  }
  var list=parseBoard(data);
  if(typeof list==='string'){msg.textContent=list;return}
  if(!list.some(function(e){return e.t||state.tickets.has(e.ref)})){msg.textContent='No tickets with a title were found.';return}
  if(!activeTeam()){
    var r=findOrCreateTeam(data&&data.team,undefined,data&&data.key);
    store.activeTeamId=r.team.id;loadBoard();
  }
  if(replace)clearBoard();
  var count=applyEntries(list);
  commit();closeLayer();render();
  toast((replace?'Replaced '+activeTeam().name+"'s board with ":'Imported ')+plural(count,'ticket')+(replace?'.':' into '+activeTeam().name+'.'));
}
function download(filename,text){
  var url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
  var a=h('a',{href:url,download:filename});
  document.body.append(a);a.click();
  setTimeout(function(){URL.revokeObjectURL(url);a.remove()},0);
}
function openJson(){
  var scope=activeTeam()?'team':'all';
  var ta=h('textarea',{id:'json-text',class:'json-ta',rows:'14',spellcheck:'false','aria-label':'Board as JSON'});
  var msg=h('div',{class:'err',role:'alert'});
  var desc=h('p',{class:'note',style:'margin:0'});
  var scopeBox=h('div',{class:'chips',role:'group','aria-label':'What to export'});
  function fill(){
    scopeBox.replaceChildren();
    [['team','This team'],['all','All teams']].forEach(function(p){
      scopeBox.append(h('button',{class:'chip',type:'button','aria-pressed':String(scope===p[0]),disabled:p[0]==='team'&&!activeTeam(),
        onclick:function(){scope=p[0];fill()}},p[1]));
    });
    var data=scope==='team'?teamExport():allExport();
    ta.value=JSON.stringify(data,null,2);
    desc.textContent=scope==='team'
      ?'This team\'s board, each column a list of tickets in board order. Importing a board adds its tickets to the team you are viewing and replaces any with the same ID.'
      :'Every team and its board. Importing a teams file adds each team to the matching team by name (or creates it) and replaces tickets with the same ID.';
  }
  var replaceBox=h('input',{id:'json-replace',type:'checkbox'});
  var replaceRow=h('label',{class:'acrow',for:'json-replace',style:'font-size:13px'},replaceBox,
    'Replace the boards I import into, instead of adding to them (tickets not in the file are removed)');
  var file=h('input',{id:'json-file',type:'file',accept:'.json,application/json',hidden:true,onchange:function(e){
    var f=e.target.files&&e.target.files[0];if(!f)return;
    var r=new FileReader();r.onload=function(){msg.textContent='';importText(String(r.result),msg,replaceBox.checked)};r.onerror=function(){msg.textContent='Could not read that file.'};r.readAsText(f);
    e.target.value='';
  }});
  var sheet=h('div',{class:'sheet',role:'dialog','aria-modal':'true','aria-label':'Export and import JSON'},
    sheetHead('Export and import JSON'),
    h('div',{class:'sheet-b'},h('div',{class:'col'},scopeBox,desc,ta,replaceRow)),
    h('div',{class:'sheet-f'},
      h('button',{class:'btn',type:'button',onclick:function(){
        var p=navigator.clipboard&&navigator.clipboard.writeText?navigator.clipboard.writeText(ta.value):Promise.reject();
        p.then(function(){toast('Copied to clipboard.')},function(){ta.focus();ta.select();toast('Select the text and copy it.')});
      }},'Copy'),
      h('button',{class:'btn',type:'button',onclick:function(){
        download(scope==='team'?slug(activeTeam().name)+'-board.json':'kanban-teams.json',ta.value);
      }},'Download .json'),
      h('button',{class:'btn',type:'button',onclick:function(){file.click()}},'Import file…'),
      h('button',{class:'btn primary',type:'button',onclick:function(){msg.textContent='';importText(ta.value,msg,replaceBox.checked)}},'Import from text'),
      file,msg));
  fill();
  showLayer(sheet,ta);
}

/* ---------- theme ---------- */
function applyTheme(){
  var t='system';try{t=localStorage.getItem(THEME_KEY)||'system'}catch(e){}
  if(t==='light'||t==='dark')document.documentElement.dataset.theme=t;else delete document.documentElement.dataset.theme;
  $('themeBtn').textContent='Theme: '+(t==='light'?'Light':t==='dark'?'Dark':'System');
}
$('themeBtn').addEventListener('click',function(){
  var t='system';try{t=localStorage.getItem(THEME_KEY)||'system'}catch(e){}
  var next=t==='system'?'light':t==='light'?'dark':'system';
  try{localStorage.setItem(THEME_KEY,next)}catch(e){}
  applyTheme();
});

/* ---------- wiring ---------- */
$('newBtn').addEventListener('click',function(){openEditor(null,'story')});
$('jsonBtn').addEventListener('click',openJson);
$('newTeamBtn').addEventListener('click',function(){openTeamSheet(null)});
$('teamSettingsBtn').addEventListener('click',function(){var t=activeTeam();if(t)openTeamSheet(t)});
$('collapseBtn').addEventListener('click',function(){
  var col=collapsed();
  var epics=Array.from(state.tickets.values()).filter(function(t){return t.type==='epic'});
  var anyOpen=epics.some(function(e){return !col[e.id]});
  epics.forEach(function(e){if(anyOpen)col[e.id]=true;else delete col[e.id]});
  saveCollapsed();render();
});
$('search').addEventListener('input',function(e){state.q=e.target.value;render()});
(function(){
  var sel=$('assigneeFilter');
  if(!sel)return;
  sel.append(h('option',{value:'all'},'All assignees'),h('option',{value:'none'},'Unassigned'));
  ROLES.forEach(function(r){sel.append(h('option',{value:r.key},r.label))});
  sel.addEventListener('change',function(e){state.who=e.target.value;render()});
})();
(function(){
  var b=$('clearEx'),armed=false,timer=null;
  b.addEventListener('click',function(){
    if(!armed){armed=true;b.textContent='Confirm remove';timer=setTimeout(function(){armed=false;b.textContent='Remove examples'},4000);return}
    clearTimeout(timer);armed=false;b.textContent='Remove examples';
    var ids=[];state.tickets.forEach(function(t){if(t.example)ids.push(t.id)});
    deleteTickets(ids);toast('Removed '+plural(ids.length,'example ticket')+' from '+activeTeam().name+'.');
  });
})();
/* Keep several open tabs in step: another tab saved the store. */
window.addEventListener('storage',function(e){
  if(e.key!==STORE_KEY||e.newValue===null)return;
  store=loadStore();loadBoard();render();
});

/* ---------- tickets file next to the app ----------
   A copy served with a tickets.json beside it (the local desktop launcher does this; the public site has none)
   loads that teams file: the first time on its own, and later, when the file has changed, once the user says so,
   because loading it replaces the boards it covers. Its revision (or exportedAt) tells versions apart. */
var SEED_FILE='tickets.json';
function seedRevision(d){return String(d.revision||d.exportedAt||'')}
function loadSeed(data,text){
  var msg={textContent:''};
  importText(text,msg,true);
  if(msg.textContent){toast('Could not load '+SEED_FILE+': '+msg.textContent);return}
  store.seedRevision=seedRevision(data);saveStore();
  $('seedNote').hidden=true;
}
function checkSeedFile(){
  if(location.protocol!=='http:'&&location.protocol!=='https:')return;
  fetch(SEED_FILE,{cache:'no-store'}).then(function(r){return r.ok?r.text():null}).then(function(text){
    if(!text)return;
    var data;try{data=JSON.parse(text)}catch(e){return}
    if(!data||typeof data!=='object'||!Array.isArray(data.teams))return;
    var rev=seedRevision(data);
    if(!rev||rev===store.seedRevision)return;
    if(!store.seedRevision){loadSeed(data,text);return}
    var box=$('seedNote');
    box.replaceChildren(
      h('div',{},h('h2',{text:'Newer tickets are available'}),
        h('p',{text:'The tickets file has changed since you last loaded it. Loading it replaces the boards it covers, so changes you made to those boards here are lost.'})),
      h('div',{class:'actions'},
        h('button',{class:'btn',type:'button',onclick:function(){store.seedRevision=rev;saveStore();box.hidden=true}},'Not now'),
        h('button',{class:'btn primary',type:'button',onclick:function(){loadSeed(data,text)}},'Load newer tickets')));
    box.hidden=false;
  }).catch(function(){});
}

applyTheme();
saveStore();
loadBoard();
render();
checkSeedFile();
})();
