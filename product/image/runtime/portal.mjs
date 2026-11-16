import "./keyboard.mjs";
import {mediaControls, discoveryView, pairingView, readPairValues, icon, paged, shiftPage} from "./devices.mjs";
import { copy } from "./copy.mjs";
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let draft = {language:"en",country:"US",time_zone:"America/New_York",home:""};
try { draft = {...draft,...JSON.parse(localStorage.getItem("nexus-draft") || "{}")}; } catch {}
if (!copy[draft.language]) draft.language = "en";
let page="boot", token="", regions={}, state={}, network={interfaces:[]}, snapshot=null, busy=false, flow="", room="", tab="dashboard", editing=false, online=true;
let discoverySection="found";
let discovered=null, discovering=false, pairStep=null, pairPoll=null;
let preparing=0, wifiPoints=[], wifiPage=0, sceneTimer=null, sceneIndex=0, scenesPaused=false;
const splashStarted=performance.now();
const t = key => copy[draft.language][key] || copy[draft.language].invalid;
const saveDraft = () => {try{localStorage.setItem("nexus-draft",JSON.stringify(draft))}catch{}};
const button = (action,key,kind="primary",extra="") => '<button type="button" data-action="'+action+'" class="'+kind+'" '+extra+'>'+t(key)+'</button>';
const field = (name,key,type="text",extra="") => '<label>'+t(key)+'<input name="'+name+'" type="'+type+'" required '+extra+'></label>';
const message = key => {$("message").textContent=key?t(key):""};
async function request(path, data) {
  const r=await fetch(path,{method:data?"POST":"GET",headers:data?{"Content-Type":"application/json","X-Nexus-Token":token}:{},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(45000)});
  const v=await r.json(); if(!r.ok) throw new Error(v.error || "invalid"); return v;
}
async function run(fn) {
  if(busy)return;
  busy=true;message("");
  const buttons=[...document.querySelectorAll("button, input[data-volume], select[data-source]")].map(b=>[b,b.disabled]);
  buttons.forEach(([b])=>b.disabled=true);
  try{await fn()}catch(e){message(e.message==="signIn"?"authFailed":e.message)}
  finally{busy=false;buttons.forEach(([b,disabled])=>{if(b.isConnected)b.disabled=disabled})}
}
function go(next){clearInterval(sceneTimer);sceneTimer=null;if(next!=="preparing")preparing++;document.body.dataset.page=next;page=next;message("");render();$("app").focus();if(next!=="preparing"&&!matchMedia("(prefers-reduced-motion: reduce)").matches)$("app").animate([{opacity:0,transform:"translateY(8px)"},{opacity:1,transform:"none"}],{duration:220});saveDraft()}
function showScene(index){
 sceneIndex=(index+2)%2;
 document.querySelectorAll(".setup-scene").forEach((image,i)=>image.classList.toggle("active",i===sceneIndex));
 if($("setup-tip"))$("setup-tip").textContent=t("setupTip"+(sceneIndex+1));
 if($("scene-count"))$("scene-count").textContent=(sceneIndex+1)+" / 2";
}
function startScenes(){
 sceneIndex=0;scenesPaused=matchMedia("(prefers-reduced-motion: reduce)").matches;
 showScene(0);updateScenePause();
 sceneTimer=setInterval(()=>{if(page==="preparing"&&!scenesPaused&&!document.hidden)showScene(sceneIndex+1)},7000);
}
function updateScenePause(){
 const control=document.querySelector('[data-action="scene-pause"]');
 if(control){control.textContent=t(scenesPaused?"resumeSlides":"pauseSlides");control.setAttribute("aria-pressed",String(scenesPaused))}
}
function regionFields(){
  const names=new Intl.DisplayNames([draft.language],{type:"region"});
  const countries=Object.keys(regions).sort((a,b)=>names.of(a).localeCompare(names.of(b),draft.language));
  if(!regions[draft.country])draft.country=countries.includes("US")?"US":countries[0];
  if(!regions[draft.country]?.includes(draft.time_zone))draft.time_zone=regions[draft.country]?.[0];
  return '<div class="grid"><label>'+t("country")+'<select name="country" id="country">'+countries.map(c=>'<option value="'+c+'" '+(draft.country===c?"selected":"")+'>'+esc(names.of(c))+'</option>').join("")+'</select></label><label>'+t("zone")+'<select name="time_zone">'+(regions[draft.country]||[]).map(z=>'<option '+(z===draft.time_zone?"selected":"")+'>'+esc(z)+'</option>').join("")+'</select></label></div>';
}
function footer(previous,next="next",key="next"){return '<div class="actions">'+(previous?button(previous,"back","secondary back"):"")+button(next,key)+'</div>'}
function render(){
 document.documentElement.lang=draft.language;

 $("app").className=page==="dashboard"?"dashboard":"";
 const steps=["language","region","network","account","home","done"];
 const index=steps.indexOf(page);
 $("step-label").textContent=index>=0&&!editing?t("step")+" "+(index+1)+" / 6":"";
 let html="";
 if(page==="boot")html='<section class="splash"><h1>NEXUS</h1><div class="loader"></div><p>'+t("starting")+'</p></section>';
 if(page==="preparing")html='<section class="preparing"><div class="setup-images" aria-hidden="true"><img class="setup-scene active" src="/setup-living.jpg" alt=""><img class="setup-scene" src="/setup-kitchen.jpg" alt=""></div><div class="setup-shade"></div><div class="setup-copy"><span class="eyebrow">NEXUS</span><h1>'+t("preparingTitle")+'</h1><p id="setup-tip">'+t("setupTip1")+'</p><div class="setup-progress"><div class="loader" aria-hidden="true"></div><p role="status">'+t("preparingHelp")+'</p></div><div class="scene-controls">'+button("scene-prev","back","secondary")+'<span id="scene-count">1 / 2</span>'+button("scene-next","next","secondary")+button("scene-pause","pauseSlides","secondary")+'</div></div><div class="actions">'+button("network","networkSettings","secondary")+'</div></section>';
 if(page==="language")html='<h1>'+t("language")+'</h1><p>'+t("languageHelp")+'</p><div class="choices">'+[["en","English"],["pt","Português"],["es","Español"]].map(([v,n])=>'<button class="choice" data-lang="'+v+'" aria-pressed="'+(v===draft.language)+'">'+n+'<span>'+(v===draft.language?"✓":"")+'</span></button>').join("")+'</div>'+footer(editing?"cancel":null);
 if(page==="region")html='<h1>'+t("region")+'</h1><p>'+t("regionHelp")+'</p><form id="region-form">'+regionFields()+'<div class="actions">'+button("language","back","secondary back")+'<button class="primary">'+t("next")+'</button></div></form>';
 if(page==="network"){
   const wireless=network.interfaces.filter(i=>i.type==="wireless");
   html='<h1>'+t("network")+'</h1><p>'+t("networkHelp")+'</p><p id="connection" class="status '+(network.interfaces.some(i=>i.connected)?"good":"")+'">'+t(network.interfaces.some(i=>i.connected)?"connected":"disconnected")+'</p>';
   if(wireless.length)html+='<form id="wifi-form"><input type="hidden" name="interface" value="'+esc(wireless[0].interface)+'"><div class="grid"><label>'+t("ssid")+'<input name="ssid" list="networks" required maxlength="32" autocomplete="off"></label><datalist id="networks"></datalist><label>'+t("security")+'<select name="auth"><option value="wpa-psk">WPA / WPA2 / WPA3</option><option value="open">'+t("open")+'</option></select></label></div><label>'+t("password")+'<input name="password" type="password" autocomplete="off" maxlength="64"></label><div class="actions">'+button("scan","scan","secondary")+'<button class="primary">'+t("join")+'</button></div></form>';
   else html+='<p>'+t("noWifi")+'</p>';
   if(wireless.length)html+='<div id="wifi-results"></div>';
   html+=footer(editing?"cancel":"region","network-next",editing?"save":network.interfaces.some(i=>i.connected)?"next":"offline");
 }
 if(page==="account"||page==="login"){
   const fresh=page==="account";
   html='<h1>'+t(fresh?"account":"login")+'</h1><p>'+t(fresh?"accountHelp":"languageHelp")+'</p><form id="account-form">';
   if(flow)html+=field("code","code","text",'inputmode="numeric" autocomplete="one-time-code"');
   else{
     if(fresh)html+=field("name","name","text",'maxlength="80" autocomplete="name"');
     html+=field("username","username","text",'maxlength="80" autocapitalize="none" autocomplete="username"');
     html+=field("password","password","password",'maxlength="128" '+(fresh?'minlength="4" autocomplete="new-password"':'autocomplete="current-password"'));
     if(fresh)html+='<p>'+t("passwordHelp")+'</p>'+field("confirmation","confirmPassword","password",'autocomplete="new-password"');
   }
   html+='<div class="actions">'+(fresh?button("network","back","secondary back"):"")+'<button class="primary">'+t(fresh?"next":"signIn")+'</button></div></form>';
 }
 if(page==="home")html='<h1>'+t("home")+'</h1><p>'+t("homeHelp")+'</p><form id="home-form">'+field("home","homeName","text",'maxlength="80" value="'+esc(draft.home)+'"')+'<div class="actions">'+button("region","back","secondary back")+'<button class="primary">'+t("finish")+'</button></div></form>';
 if(page==="done")html='<section class="splash"><h1 style="letter-spacing:-.04em">'+t("done")+'</h1><p>'+t("doneHelp")+'</p>'+button("enter","enter")+'</section>';
 if(page==="dashboard")html=dashboard();
 $("app").innerHTML='<section class="screen">'+html+'</section>';
 if(page==="network")renderWifi();
 if(page==="account"||page==="login"){const form=$("account-form"),grid=document.createElement("div");grid.className="grid";for(const label of [...form.children].filter(e=>e.tagName==="LABEL"))grid.append(label);form.prepend(grid)}
}
function dashboard(){
 if(!snapshot)return '<p>'+t("starting")+'</p>';
 const nav='<nav>'+["dashboard","devices","settings"].map(k=>button("tab-"+k,k,"secondary",'aria-pressed="'+(tab===k)+'"')).join("")+'</nav>';
 let body='<div class="dashboard-top"><h1>'+esc(snapshot.config.location_name)+'</h1>'+nav+'</div>';
 if(!online)body+='<p role="status">'+t("connectionLost")+'</p>';
 if(discovering&&snapshot.user.is_admin)return '<div class="actions">'+button("devices-back","back","secondary back")+'</div>'+discoveryView(discovered,t,discoverySection);
 if(tab==="devices"&&snapshot.user.is_admin)body+='<div class="section-heading"><h2>'+t("devices")+'</h2>'+button("discover","addDevice","primary")+'</div>';
 if(tab==="settings")return body+'<div class="cards"><section class="card"><h2>'+esc(snapshot.user.name)+'</h2><p>'+esc(snapshot.config.time_zone)+'</p>'+button("logout","logout","secondary")+'</section><section class="card"><h2>'+t("settings")+'</h2><div class="choices">'+button("edit-language","languageHelp","secondary")+(snapshot.user.is_admin?button("edit-region","homeSettings","secondary")+button("edit-network","networkSettings","secondary"):"")+'</div></section></div>';
 const favorites=snapshot.preferences.favorites||[];
 const hidden=new Set(snapshot.entities.filter(e=>e.hidden_by||e.disabled_by||e.entity_category||e.platform==="backup").map(e=>e.entity_id));
 const registry=new Map(snapshot.entities.map(e=>[e.entity_id,e]));
 const devices=new Map((snapshot.devices||[]).map(d=>[d.id,d]));
 const areaOf=id=>{const e=registry.get(id);return e?.area_id||devices.get(e?.device_id)?.area_id};
 let entities=snapshot.states.filter(e=>!hidden.has(e.entity_id)&&["light","switch","fan","climate","cover","sensor","binary_sensor","media_player","scene"].includes(e.entity_id.split(".")[0]));
 if(tab==="dashboard"&&favorites.length)entities=entities.filter(e=>favorites.includes(e.entity_id));
 if(tab==="dashboard"&&!favorites.length)entities=entities.filter(e=>e.attributes.device_class!=="timestamp");
 if(room)entities=entities.filter(e=>areaOf(e.entity_id)===room);
 body+='<label>'+t("all")+'<select id="room"><option value="">'+t("all")+'</option>'+snapshot.areas.map(a=>'<option value="'+esc(a.area_id)+'" '+(room===a.area_id?"selected":"")+'>'+esc(a.name)+'</option>').join("")+'</select></label>';
 if(!entities.length)return body+'<section class="card"><h2>'+t("empty")+'</h2><p>'+t("emptyHelp")+'</p>'+(tab==="dashboard"&&snapshot.user.is_admin?button("discover","addDevice"):"")+'</section>';
 const visible=paged(entities,"devices-"+tab+"-"+room,t,3);
 return body+'<div class="cards">'+visible.items.map(e=>{
 const domain=e.entity_id.split(".")[0], unavailable=["unavailable","unknown"].includes(e.state);
 let control=button("details","details","secondary",'data-entity="'+esc(e.entity_id)+'"');
 if(["light","switch","fan"].includes(domain))control=button("control",e.state==="on"?"powerOff":"powerOn","primary",'data-entity="'+esc(e.entity_id)+'" data-service="'+(e.state==="on"?"turn_off":"turn_on")+'" '+(!online||unavailable?"disabled":""));
 if(domain==="media_player")control=mediaControls(e,t,online);
 if(domain==="scene")control=button("control","activate","primary",'data-entity="'+esc(e.entity_id)+'" data-service="turn_on" '+(!online?"disabled":""));
 return '<article class="card '+(e.state==="on"?"on":"")+'"><div class="card-top"><small>'+t('type_'+domain)+'</small><button class="star" data-action="favorite" data-entity="'+esc(e.entity_id)+'" aria-label="'+t("favorite")+': '+esc(e.attributes.friendly_name||e.entity_id)+'" aria-pressed="'+favorites.includes(e.entity_id)+'">'+(favorites.includes(e.entity_id)?"★":"☆")+'</button></div><h2>'+esc(e.attributes.friendly_name||e.entity_id)+'</h2><p>'+esc(unavailable?t("unavailable"):["on","off"].includes(e.state)?t(e.state):["playing","paused","idle","buffering"].includes(e.state)?t("state_"+e.state):e.state)+' '+esc(e.attributes.unit_of_measurement||"")+'</p>'+control+'</article>';
 }).join("")+'</div>'+visible.footer;
}
function renderWifi(){
 const target=$("wifi-results");if(!target)return;
 const slice=wifiPoints.slice(wifiPage*2,wifiPage*2+2);
 target.innerHTML='<small>'+t("wifiChoose")+'</small><div class="wifi-options">'+slice.map(p=>'<button type="button" data-action="wifi-select" data-ssid="'+esc(p.ssid)+'">'+esc(p.ssid)+' <small>'+Number(p.signal)+'%</small></button>').join("")+'</div>'+ (wifiPoints.length>2?'<div class="wifi-pager">'+button("wifi-prev","back","secondary",wifiPage===0?"disabled":"")+'<span>'+(wifiPage+1)+' / '+Math.ceil(wifiPoints.length/2)+'</span>'+button("wifi-next","next","secondary",(wifiPage+1)*2>=wifiPoints.length?"disabled":"")+'</div>':"");
}
async function scanWifi(){
 const iface=network.interfaces.find(i=>i.type==="wireless")?.interface;if(!iface)return;
 const result=await request("/scan",{interface:iface});
 const unique=new Map();for(const point of result.accesspoints){if(!unique.has(point.ssid)||unique.get(point.ssid).signal<point.signal)unique.set(point.ssid,point)}
 wifiPoints=[...unique.values()].sort((a,b)=>b.signal-a.signal);wifiPage=0;
 if(page==="network"){$("networks")?.replaceChildren(...wifiPoints.map(p=>new Option(p.ssid,p.ssid)));renderWifi()}
}
async function prepare(){
 go("preparing");startScenes();const generation=++preparing;let attempt=0;
 while(page==="preparing"&&generation===preparing){
  try{const next=await request("/state");if(page!=="preparing"||generation!==preparing)return;
   if(next.ready){state=next;if(state.authenticated&&(state.preferences?.setup||!state.user?.is_admin)){await loadDashboard();if(generation===preparing)go("dashboard")}else go(state.authenticated?"home":state.new?"account":"login");return}
  }catch{}
  if(page!=="preparing"||generation!==preparing)return;
  if(attempt++===15)message("slow");
  await new Promise(resolve=>setTimeout(resolve,2000));
 }
}
async function refreshNetwork(){
 try{network=await request("/network");if(page==="network"){render();try{await scanWifi()}catch{message("networkFailed")}}}catch{network={interfaces:[]};if(page==="network")render();message("networkFailed")}
}
async function loadDashboard(){
 snapshot=await request("/app/snapshot",{});
 draft.language=snapshot.preferences.language||draft.language;
 draft.home=snapshot.config.location_name;
 draft.country=snapshot.config.country||draft.country;
 draft.time_zone=snapshot.config.time_zone||draft.time_zone;
 online=true;
}
function detail(id){
 const e=snapshot.states.find(s=>s.entity_id===id);if(!e)return;
 const domain=id.split(".")[0],disabled=!online||["unavailable","unknown"].includes(e.state);
 let html='<h2>'+esc(e.attributes.friendly_name||id)+'</h2><p>'+esc(e.state)+'</p>';
 if(domain==="cover")html+='<div class="actions">'+[["open_cover","openCover"],["stop_cover","stop"],["close_cover","close"]].map(([s,k])=>button("control",k,"secondary",'data-entity="'+esc(id)+'" data-service="'+s+'" '+(disabled?"disabled":""))).join("")+'</div>';
 if(domain==="climate"){
 html+='<form id="detail-form" data-entity="'+esc(id)+'" data-service="set_temperature">'+field("value","temperature","number",'step=".5" min="'+esc(e.attributes.min_temp??7)+'" max="'+esc(e.attributes.max_temp??35)+'" value="'+esc(e.attributes.temperature??20)+'"')+'<button class="primary" '+(disabled?"disabled":"")+'>'+t("save")+'</button></form>';
 }
 if(domain==="media_player")html+=mediaControls(e,t,online);
 html+='<div class="actions">'+button("close","close","secondary")+'</div>';
 $("details").innerHTML='<div class="dialog-content">'+html+'</div>';$("details").showModal();
}
async function refreshDiscovery(){
 discovered=await request("/app/discover",{});
 if(page==="dashboard"&&discovering)render();
}
function showPair(step){
 clearTimeout(pairPoll);pairStep=step;
 const dialog=$("details");dialog.innerHTML='<div class="dialog-content">'+pairingView(step,t)+'</div>';
 dialog.setAttribute("aria-labelledby","pair-title");if(!dialog.open)dialog.showModal();
 if(["progress","progress_done"].includes(step.type)){
  pairPoll=setTimeout(async()=>{
   try{const next=await request("/app/pair-status",{flow_id:step.flow_id});if(pairStep?.flow_id===step.flow_id&&dialog.open)showPair(next)}
   catch{if(dialog.open){dialog.querySelector(".dialog-content").insertAdjacentHTML("beforeend",'<p role="alert">'+t("pairExpired")+'</p>')}}
  },2000);
 }
}
async function closePair(){
 clearTimeout(pairPoll);const previous=pairStep;pairStep=null;
 $("details").close();$("details").removeAttribute("aria-labelledby");
 if(previous?.flow_id&&!["create_entry","abort"].includes(previous.type)){
  try{await request("/app/pair-cancel",{flow_id:previous.flow_id})}catch{}
 }
 await loadDashboard();if(discovering)await refreshDiscovery();else render();
}
$("details").addEventListener("cancel",event=>{
 if(pairStep){event.preventDefault();void run(closePair)}
});
document.addEventListener("input",e=>{
 if(e.target.matches("[data-volume]"))e.target.closest("label").querySelector("output").textContent=e.target.value+"%";
});
document.addEventListener("change",e=>{
 if(e.target.matches("[data-volume],[data-source]")){
  const input=e.target, volume=input.hasAttribute("data-volume");
  const id=input.dataset.entity,value=volume?Number(input.value)/100:input.value;
  void run(async()=>{
   await request("/app/control",{entity_id:id,service:volume?"volume_set":"select_source",value});
   await loadDashboard();
   if($("details").open){$("details").close();detail(id)}else render();
  });
 }

 if(e.target.id==="country"){draft.country=e.target.value;render()}
 if(e.target.id==="room"){room=e.target.value;render()}
});
document.addEventListener("click",e=>{
 const b=e.target.closest("button");if(!b||b.disabled)return;
 if(b.dataset.lang){draft.language=b.dataset.lang;saveDraft();render();return}
 const action=b.dataset.action;if(!action)return;
 if(action==="scene-prev"||action==="scene-next"){showScene(sceneIndex+(action==="scene-next"?1:-1));return}
 if(action==="scene-pause"){scenesPaused=!scenesPaused;updateScenePause();return}
 void run(async()=>{

 if(["language","region","network"].includes(action)){go(action);if(action==="network")await refreshNetwork()}
 if(action==="next"){
   if(editing&&page==="language"){await request("/app/preferences",{language:draft.language});await loadDashboard();go("dashboard");editing=false}
   else go("region");
 }
 if(action==="scan")await scanWifi();
 if(action==="list-prev"||action==="list-next"){shiftPage(b.dataset.list,action==="list-next"?1:-1);render()}
 if(action==="discovery-tab"){discoverySection=b.dataset.tab;render()}
 if(action==="wifi-select"){$("wifi-form").elements.ssid.value=b.dataset.ssid;$("wifi-form").elements.password.focus()}
 if(action==="wifi-prev"||action==="wifi-next"){wifiPage+=action==="wifi-next"?1:-1;renderWifi()}
 if(action==="network-next"){
  if(editing){editing=false;await loadDashboard();go("dashboard")}
  else void prepare();
 }
 if(action==="enter"||action==="cancel"){editing=false;await loadDashboard();go("dashboard")}
 if(action.startsWith("tab-")){tab=action.slice(4);discovering=false;render()}
 if(action==="discover"||action==="discover-refresh"){discovering=true;discovered=null;render();await refreshDiscovery()}
 if(action==="devices-back"){discovering=false;tab="devices";render()}
 if(action==="pair"){showPair(await request("/app/pair",b.dataset.candidate?{candidate_id:b.dataset.candidate}:b.dataset.flow?{flow_id:b.dataset.flow}:{handler:b.dataset.handler}))}
 if(action==="pair-menu"){showPair(await request("/app/pair-step",{flow_id:pairStep.flow_id,values:{next_step_id:b.dataset.step}}))}
 if(action==="pair-close")await closePair();
 if(action.startsWith("edit-")){editing=true;go(action.slice(5));if(page==="network")await refreshNetwork()}
 if(action==="logout"&&confirm(t("logoutConfirm"))){await request("/app/logout",{});snapshot=null;flow="";editing=false;go("login")}
 if(action==="favorite"){
   const id=b.dataset.entity, favorites=snapshot.preferences.favorites||[];
   await request("/app/preferences",{favorites:favorites.includes(id)?favorites.filter(x=>x!==id):[...favorites,id]});
   await loadDashboard();render();
 }
 if(action==="details")detail(b.dataset.entity);
 if(action==="close")$("details").close();
 if(action==="control"){
   if(b.dataset.entity.startsWith("scene.")&&!confirm(t("confirmScene")))return;
   await request("/app/control",{entity_id:b.dataset.entity,service:b.dataset.service,...(b.dataset.value!==undefined?{value:JSON.parse(b.dataset.value)}:{})});
   await loadDashboard();if($("details").open){$("details").close();detail(b.dataset.entity)}else render();
 }
 });
});
document.addEventListener("submit",e=>{
 e.preventDefault();const form=e.target,data=Object.fromEntries(new FormData(form));
 void run(async()=>{
  if(form.id==="pair-form"){
   const values=readPairValues(form,pairStep),id=pairStep.flow_id;
   if($("pair-feedback"))$("pair-feedback").textContent=t(pairStep.phase==="confirm"?"saving":pairStep.handler==="webostv"?"pairLgWaiting":"pairWaiting");
   form.querySelectorAll('input[type="password"]').forEach(input=>input.value="");
   showPair(await request("/app/pair-step",{flow_id:id,values}));return;
  }
  if(form.id==="region-form"){draft.country=data.country;draft.time_zone=data.time_zone;go(editing?"home":"network");if(!editing)await refreshNetwork()}
  if(form.id==="wifi-form"){
   form.querySelector('[name="password"]').value="";
   try{
    await request("/join",data);message("requested");
    let connected=false;
    for(let i=0;i<20;i++){
     await new Promise(r=>setTimeout(r,1500));
     network=await request("/network");
     if(network.interfaces.some(n=>n.interface===data.interface&&n.connected)){connected=true;break}
    }
    render();message(connected?"connected":"networkFailed");
   }finally{data.password=""}
  }
  if(form.id==="account-form"){
   const fresh=page==="account";
   if(fresh&&data.password!==data.confirmation)throw new Error("mismatch");
   form.querySelectorAll('input[type="password"]').forEach(n=>n.value="");
   let result;
   try{result=await request(fresh?"/app/owner":"/app/login",{...data,language:draft.language,flow})}finally{data.password="";data.confirmation=""}
   if(result.flow){flow=result.flow;render();if(result.invalid)message("authFailed");return}
   flow="";state=await request("/state");
   if(state.preferences?.setup||!state.user?.is_admin){await loadDashboard();go("dashboard")}else go("home");
  }
  if(form.id==="home-form"){draft.home=data.home;saveDraft();message("saving");await request("/app/finish",draft);editing=false;go("done")}
  if(form.id==="detail-form"){await request("/app/control",{entity_id:form.dataset.entity,service:form.dataset.service,value:Number(data.value)});$("details").close();await loadDashboard();render()}
 });
});
async function boot(){
 render();
 try{
  token=(await request("/session")).token;
  regions=await request("/regions");
  try{state=await request("/state")}catch{state={ready:false}}
  // Keep setup responsive while the core starts, including after a reload.
  if(!state.ready&&!localStorage.getItem("nexus-draft"))go("language");
  if(page==="boot"){
   if(!state.ready){void prepare();return}
   if(state.authenticated&&(state.preferences?.setup||!state.user?.is_admin)){await loadDashboard();go("dashboard")}
   else if(state.authenticated)go("language");
   else if(!state.ready)void prepare();else go(state.new?"language":"login");
  }
 }catch{message("starting");setTimeout(boot,3000)}
}
void boot().finally(()=>{
 const remaining=Math.max(0,2200-(performance.now()-splashStarted));
 setTimeout(()=>$("boot-splash")?.remove(),remaining);
});
setInterval(async()=>{
 if(page!=="dashboard"||busy||$("details").open)return;
 try{if(discovering){await refreshDiscovery();return}await loadDashboard();if(!document.activeElement?.matches("select,input,button[data-action=control]"))render()}
 catch(e){online=false;render();if(e.message==="signIn"){snapshot=null;go("login")}else message("connectionLost")}
},5000);
