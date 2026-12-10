'use strict';

const page = document.body.dataset.page;
const params = new URLSearchParams(location.search);
const id = params.get('id') || '';
const app = document.querySelector('#app');
const categories = ['Books', 'Electronics', 'Lab supplies', 'Accessories', 'Stationery'];
const campuses = ['M9', 'Main', 'North'];
const courses = ['General', 'Computing', 'Mathematics', 'Engineering', 'Science'];
const pickups = ['Library entrance', 'Student centre', 'Main gate', 'Lab reception'];
const conditions = ['Good', 'Like new', 'New', 'Fair'];
const semesters = [1,2,3,4,5,6,7,8];
const reportReasons = ['Misleading listing', 'Inappropriate item', 'Duplicate listing'];
const photoPaths = ['assets/item-0.webp','assets/item-1.webp','assets/item-2.webp','assets/item-3.webp','assets/item-5.webp'];
let model = null;
let busy = false;
let readNumber = 0;
let filterTimer = 0;
const photoCache = new Map();
const escaped = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cash = x => 'Rs '+Number(x).toLocaleString('en-PK');
const href = (route, identifier='') => route+'.html'+(identifier?'?id='+encodeURIComponent(identifier):'');
const link = (route, label, key='') => '<a class="btn" href="'+href(route,key)+'">'+escaped(label)+'</a>';
const panel = body => '<section class="panel">'+body+'</section>';
const empty = (title,body='',action='') => '<section class="empty-panel"><h3>'+escaped(title)+'</h3><p>'+escaped(body)+'</p>'+action+'</section>';
const form = (type,body,submit,extra='') => '<form class="stack" data-form="'+type+'" '+extra+'>'+body+'<button type="submit">'+escaped(submit)+'</button></form>';
const input = (key,label,value='',attrs='required maxlength="100"') => '<label>'+escaped(label)+'<input name="'+key+'" value="'+escaped(value)+'" '+attrs+'></label>';
const select = (key,label,values,selected='') => '<label>'+escaped(label)+'<select name="'+key+'">'+values.map(v=>'<option'+(String(v)===String(selected)?' selected':'')+'>'+escaped(v)+'</option>').join('')+'</select></label>';
const button = (action,label,key='',extra='') => '<button type="button" data-action="'+action+'" data-id="'+escaped(key)+'" '+extra+'>'+escaped(label)+'</button>';
const itemById = key => model.items.find(x=>x.id===key);
const detailsAttrs = line => 'data-order="'+escaped(line.order)+'"';
const owned = () => model.items.filter(p=>p.mine);
const isOpen = line => ['Requested','Accepted'].includes(line.status);
const when = iso => new Intl.DateTimeFormat('en-GB',{dateStyle:'medium'}).format(new Date(iso));
const passwordRequirements = 'at least 8 characters with an uppercase letter, a lowercase letter, a number and a symbol (such as ! or #).';
const passwordGuide = 'Use '+passwordRequirements;

function passwordField(key, label, creating, hintId) {
  const hint = creating ? passwordGuide : 'Enter your existing password. New passwords need '+passwordRequirements;
  const purpose = creating ? 'new-password' : 'current-password';
  return '<div>'+input(key,label,'','required type="password" autocomplete="'+purpose+'" aria-describedby="'+hintId+'"')+
    '<small id="'+hintId+'">'+hint+'</small></div>';
}

function validateNewPassword(password) {
  if (Array.from(password).length < 8 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) ||
      !/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/.test(password) || !/[0-9]/.test(password)) throw Error(passwordGuide);
  if (new TextEncoder().encode(password).length > 72) throw Error('This password exceeds the 72-byte limit. Choose a shorter password.');
}

function humanError(error) {
  const msg = String(error?.message || error || '');
  if (/fetch|network|load failed|timeout/i.test(msg)) return 'Could not reach CampusCart. Check your connection and try again.';
  if (/invalid login credentials/i.test(msg)) return 'The username or password does not match.';
  if (/check constraint|violates not-null|invalid input syntax/i.test(msg)) return 'One of the values is outside the allowed range. Check the form and try again.';
  if (/jwt expired|invalid jwt|session.*expired/i.test(msg)) return 'Your session has expired. Log in again.';
  if (/email address.*not authorized|error sending (?:confirmation|magic link) email/i.test(msg)) return 'CampusCart cannot deliver verification emails yet. Please try again after the email sender is connected.';
  if (/rate limit/i.test(msg)) return 'Too many attempts. Wait a moment and try again.';
  return msg || 'Something interrupted this action. Please try again.';
}
async function rpc(name, args={}) {
  const {data,error}=await cloud.rpc(name,args);
  if(error) throw new Error(humanError(error));
  return data;
}
const change = (op,p={}) => rpc('cc_act',{op,p});

function returnPath() {
  const raw=params.get('next') || 'account.html';
  if (!/^(?:index|listing|sell|wanted|wishlist|cart|checkout|account|products|settings|messages|profile)\.html(?:\?[^#]*)?$/.test(raw)) return 'account.html';
  const u=new URL(raw,location.href);
  return u.origin===location.origin ? u.pathname.split('/').pop()+u.search : 'account.html';
}
function loginURL() {
  const next=location.pathname.split('/').pop()+location.search;
  return 'login.html?next='+encodeURIComponent(next || 'index.html');
}
function gate() {
  if (model?.user) return true;
  Feedback.go(loginURL(),'Log in to continue.','info');
  return false;
}

function photoTag(p,key='') {
  const preset=/^assets\/item-[0-5]\.webp$/.test(p.image);
  const fallback=photoPaths[Math.max(0,categories.indexOf(p.category))];
  const tag=p.image==='photo'?' data-photo="'+escaped(p.id)+'" data-rev="'+p.revision+'"':'';
  return '<img '+(key?'class="'+key+'" ':'')+'src="'+(preset?p.image:fallback)+'" alt="'+escaped(p.name)+'" loading="lazy"'+tag+'>';
}
async function loadPhoto(img) {
  const key=img.dataset.photo+'@'+img.dataset.rev;
  try {
    if (!photoCache.has(key)) photoCache.set(key,rpc('cc_photo',{p_id:img.dataset.photo}));
    const data=await photoCache.get(key);
    if (img.isConnected && typeof data==='string' && data.startsWith('data:image/jpeg;base64,/9j/')) img.src=data;
  } catch { photoCache.delete(key); }
}
const photoObserver = 'IntersectionObserver' in window ? new IntersectionObserver(entries=>{
  for (const e of entries) if(e.isIntersecting){photoObserver.unobserve(e.target);loadPhoto(e.target);}
},{rootMargin:'220px'}) : null;
function images() {
  document.querySelectorAll('img[data-photo]').forEach(img=>photoObserver?photoObserver.observe(img):loadPhoto(img));
}
const guides = {
  P001:'Check the edition, syllabus and condition of worked examples.',
  P002:'Check the model allowed in your exam and test the keys and display.',
  P003:'Check the required fabric, sleeve length and fit for your lab.',
  P004:'Check the zips, shoulder straps and size of the laptop sleeve.',
  P005:'Match the edition and topics to the course outline before pickup.',
  P006:'Check the paper size, binding and number of unused pages.'
};
function guideCard(p) {
  return '<article class="card guide-card"><a href="'+href('listing',p.id)+'">'+photoTag(p)+'<div class="info"><small>'+escaped(p.category)+'</small><div class="guide-title"><h3>'+escaped(p.name)+'</h3><span aria-hidden="true">↗</span></div></div></a></article>';
}
function coverListings() {
  const live=model.items.filter(p=>!p.hidden&&!p.guide);
  const el=document.querySelector('#featured'),title=document.querySelector('.market-floor .sectionhead h2');
  title.textContent=live.length?'Latest listings':'Campus buying guides';
  el.innerHTML=live.length?live.slice(0,6).map(card).join(''):model.items.filter(p=>p.guide&&!p.hidden).map(guideCard).join('');
}
function guideView(p) {
  const matches=model.items.filter(x=>!x.guide&&!x.hidden&&x.category===p.category&&x.status==='Available');
  const want='wanted.html?item='+encodeURIComponent(p.name);
  return '<div class="detail">'+photoTag(p)+'<section><small>'+escaped(p.category)+' / BUYING GUIDE</small><h2>'+escaped(p.name)+'</h2><p>'+escaped(p.description)+'</p><p>Reference price · '+cash(p.price)+'</p><p>'+escaped(guides[p.id])+'</p><div class="buttons"><a class="btn" href="'+want+'">Post a wanted request</a><a href="products.html?category='+encodeURIComponent(p.category)+'">Browse '+escaped(p.category.toLowerCase())+'</a></div></section></div><h2>Available from students</h2>'+(matches.length?grid(matches):empty('No current listings in this category','Post a wanted request to let other students know what you need.'));
}
function card(p) {
  const saved=model.saved.includes(p.id);
  return '<article class="card"><a href="'+href('listing',p.id)+'">'+photoTag(p)+'<div class="info"><small>'+escaped(p.category)+' / '+escaped(p.condition)+'</small><h3>'+escaped(p.name)+'</h3><strong>'+cash(p.price)+'</strong><p>'+escaped(p.description)+'</p><small>'+escaped(p.campus)+' Campus · '+escaped(p.status)+'</small></div></a>'+
    (p.mine?'':button(saved?'unsave':'save',saved?'Saved':'Save',p.id,'class="save-control" aria-pressed="'+saved+'" aria-label="'+escaped((saved?'Unsave ':'Save ')+p.name)+'"'))+'</article>';
}
function grid(items) {return items.length?'<div class="grid">'+items.map(card).join('')+'</div>':empty('No listings found','Try another search or category.');}

function filterProducts(announce=false) {
  const filters=document.querySelector('.filters');
  if (!filters) return;
  const f=new FormData(filters), q=String(f.get('q')||'').trim().toLowerCase();
  const filtered=model.items.filter(p=>!p.hidden && [p.name,p.description,p.category].join(' ').toLowerCase().includes(q) &&
    ['category','campus','course','semester'].every(k=>f.get(k)==='All'||String(p[k])===f.get(k)));
  const live=filtered.filter(p=>!p.guide),references=filtered.filter(p=>p.guide);
  const message=live.length+' student listing'+(live.length===1?'':'s')+' found';
  document.querySelector('#results').innerHTML='<p role="status">'+message+'</p>'+(live.length?grid(live):empty('No student listings match','Post what you are looking for or list an item to sell.',link('wanted','Wanted board')))+(references.length?'<h2>Campus buying guides</h2><div class="grid">'+references.map(guideCard).join('')+'</div>':'');
  images();
  clearTimeout(filterTimer);
  if(announce) filterTimer=setTimeout(()=>Feedback.notice(message,'info'),350);
}

function authPage() {
  if(model.user) return panel('<h2>'+escaped(model.user.name)+'</h2><p>You are signed in.</p><div class="buttons">'+link('account','My account')+button('logout','Log out')+'</div>');
  const register=page==='register';
  const next=params.has('next')?'?next='+encodeURIComponent(returnPath()):'';
  const alt='<a href="'+(register?'login':'register')+'.html'+next+'">'+(register?'Already registered? Log in':'Create an account')+'</a>'+(register?'':' · <a href="forgot.html">Forgot password?</a>');
  const fields=(register?input('name','Display name','','required maxlength="60" autocomplete="nickname"'):'')+
    input('student','CampusCart username or student ID','','required minlength="3" maxlength="40" autocomplete="username" autocapitalize="none"')+
    input('email',register?'Email address':'Email address (for email-verified accounts)','','type="email" maxlength="254" autocomplete="email" '+(register?'required':''))+
    (register?'':'<small>Already had a CampusCart account before email verification? Leave the email field empty.</small>')+
    passwordField('password','CampusCart password',register,'password-hint')+
    (register?Market.strength('password')+Market.questionFields():'');
  return '<div class="auth-pair">'+panel('<h2>'+(register?'Join CampusCart':'Welcome back')+'</h2><p>'+(register?'Use an email address you can open. Choose a username for signing in and for account recovery.':'Sign in to see your listings, conversations and pickups.')+'</p>'+form(page,fields,register?'Create account':'Log in','novalidate')+'<p>'+alt+'</p>')+
    '<section class="panel quick-panel"><h2>Browse as a guest</h2><p>Look through student listings and buying guides.</p>'+link('products','Browse marketplace')+'</section></div>';
}

function listingPage() {
  const p=itemById(id);
  if(!p||(p.hidden&&!p.mine&&!model.user?.staff))return empty('Listing unavailable','It may have been removed.',link('products','Browse listings'));
  if(p.guide)return guideView(p);
  const saved=model.saved.includes(id), inCart=model.cart.includes(id);
  const actions=p.mine?(p.locked?link('account','Manage pickup'):link('sell','Edit listing',id)):
    (p.status==='Available'?(inCart?link('cart','View cart'):button('add','Add to cart',id)):'')+
    button(saved?'unsave':'save',saved?'Remove from saved':'Save listing',id);
  return '<div class="detail">'+photoTag(p)+'<section><small>'+escaped(p.category)+' / '+escaped(p.condition)+'</small><h2>'+escaped(p.name)+'</h2><strong>'+cash(p.price)+'</strong><p>'+escaped(p.description)+'</p><dl>'+
    [['Listed by',p.seller],['Campus',p.campus],['Pickup point',p.pickup],['Course',p.course+' · Semester '+p.semester],['Availability',p.status]].map(([k,v])=>'<dt>'+k+'</dt><dd>'+escaped(v)+'</dd>').join('')+
    '</dl><div class="buttons">'+link('profile','Seller profile',p.seller_id)+actions+
      (p.mine?Market.soldButton(p):(['Available','Reserved'].includes(p.status)?button('start-chat','Message seller',p.id):''))+'</div></section></div>'+
    (p.mine?'':panel('<details><summary>Report this listing</summary>'+form('report',select('reason','Reason',reportReasons),'Send report')+'</details>'));
}
function sellPage() {
  const p=id?model.items.find(x=>x.id===id&&(x.mine||model.user.staff)):{};
  if(!p||p.locked)return empty('Listing cannot be edited','Open your account to review the current pickup.',link('account','My account'));
  const fields=input('name','Item name',p.name)+'<label>Description<textarea name="description" required maxlength="350">'+escaped(p.description)+'</textarea></label>'+
    input('price','Price (PKR)',p.price,'type="number" min="1" max="1000000" step="1" required')+select('category','Category',categories,p.category)+
    select('condition','Condition',conditions,p.condition)+select('campus','Campus',campuses,p.campus)+select('course','Course',courses,p.course)+
    select('semester','Semester',semesters,p.semester)+select('pickup','Pickup point',pickups,p.pickup)+select('status','Availability',(p.status==='Sold'?['Sold']:['Available','Reserved','Inactive']),p.status)+'<small>Choose Inactive to take the item off the marketplace. Choose Available to list it again.</small>'+
    '<label>Item photograph<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label><small>Use a photo of your item. A category photograph is used if you leave this blank.</small><img class="photo-preview" alt="Selected item photograph" hidden>';
  return panel(form('sell',fields,id?'Save changes':'Publish listing','data-revision="'+(p.revision||0)+'"'));
}
function wantedPage() {
  const formBox=model.user?form('wanted',input('name','What do you need?',params.get('item')||'')+select('campus','Pickup campus',campuses),'Post request'):
    '<a class="btn" href="'+loginURL()+'">Log in to post a request</a>';
  return panel(formBox)+'<h2>Open requests</h2>'+(model.requests.length?model.requests.map(w=>panel('<h3>'+escaped(w.name)+'</h3><p>'+escaped(w.seller)+' · '+escaped(w.campus)+' Campus</p>'+(w.mine?button('resolve','Close request',w.id):link('sell','List an item')))).join(''):empty('No open requests','Post the first item you are looking for.'));
}

function cartPage() {
  if(!model.cart.length)return empty('Your cart is empty','Choose an available item to arrange a campus pickup.',link('products','Browse listings'));
  let total=0, unavailable=false;
  const rows=model.cart.map(key=>{
    const p=itemById(key), available=p&&!p.hidden&&p.status==='Available';
    if(available)total+=p.price;else unavailable=true;
    return '<div class="row"><div class="basket-item">'+(p?photoTag(p,'basket-image'):'')+'<div><strong>'+escaped(p?.name||'Unavailable listing')+'</strong><p>'+(available?'One item · '+cash(p.price):'Unavailable · remove before checkout')+'</p></div></div>'+button('remove','Remove',key)+'</div>';
  }).join('');
  return panel(rows+'<h2>Total · '+cash(total)+'</h2>'+(unavailable?'<p>Remove unavailable items to continue.</p>':link('checkout','Continue to checkout')));
}
function checkoutPage() {
  const rows=model.cart.map(itemById);
  if(!rows.length||rows.some(p=>!p||p.hidden||p.status!=='Available'))return empty('Review your cart','Availability has changed.',link('cart','View cart'));
  const list=rows.map(p=>'<div class="row"><div><strong>'+escaped(p.name)+'</strong><p>'+escaped(p.campus)+' · '+escaped(p.pickup)+'</p></div><b>'+cash(p.price)+'</b></div>').join('');
  const payment='<fieldset><legend>Payment at pickup</legend><label><input type="radio" name="method" value="Cash at pickup" checked> Cash</label><label><input type="radio" name="method" value="Transfer at pickup"> Transfer</label></fieldset>';
  return panel('<h2>Pickup request</h2>'+list+'<h3>Total · '+cash(rows.reduce((t,p)=>t+p.price,0))+'</h3><p>No money is collected online. Use the pickup thread to agree on a time.</p>'+
    form('checkout',input('buyer','Pickup name',model.user.name,'required maxlength="60"')+payment,'Request pickup'));
}
function lineView(l,seller=false) {
  const attrs=detailsAttrs(l);
  const notes=(l.notes||[]).map(n=>'<div class="thread"><strong>'+escaped(n.author)+'</strong><p>'+escaped(n.body)+'</p></div>').join('');
  let actions='';
  if(isOpen(l)){
    if(seller) actions+=l.status==='Requested'?button('accept','Accept pickup',l.id,attrs):button('mark-sold','Mark as sold',l.id,attrs);
    actions+=button('cancel','Cancel pickup',l.id,attrs);
  }
  return '<section class="orderline"><span class="status">'+escaped(l.status)+'</span><h3>'+escaped(l.name)+'</h3><p>'+cash(l.price)+' · '+escaped(l.campus)+' Campus · '+escaped(l.pickup)+'</p><p>'+(seller?'Buyer: '+escaped(l.buyer):'Seller: '+escaped(l.seller))+'</p><div class="buttons">'+actions+'</div><details><summary>Pickup messages ('+(l.notes?.length||0)+')</summary>'+notes+
    (isOpen(l)?form('note','<label>Message<textarea name="body" required maxlength="360" placeholder="Agree on a time and meeting point"></textarea></label>','Send message','data-item="'+escaped(l.id)+'" '+attrs):'')+'</details></section>';
}
function orderView(o) {
  return panel('<h2>Pickup '+escaped(o.id.slice(0,8))+'</h2><p>'+escaped(when(o.date))+' · '+escaped(o.buyer)+' · '+escaped(o.method)+'</p>'+
    o.lines.map(l=>lineView(l)).join('')+'<p><b>Total for active and collected items · '+cash(o.lines.filter(l=>l.status!=='Cancelled').reduce((t,l)=>t+l.price,0))+'</b></p>');
}
function accountPage() {
  const user=model.user;
  return panel('<h2>'+escaped(user.name)+'</h2><p>'+(user.quick?'Quick access in this tab':'CampusCart member')+'</p><div class="account-menu">'+link('profile','View my profile',user.id)+link('settings','Account settings')+link('messages','Messages')+link('sell','Sell an item')+button('retry','Refresh pickups')+button('logout','Log out')+(user.staff?button('moderation','Admin panel'):'')+'</div>')+
    (user.staff?'<div id="staffQueue"></div>':'')+
    '<h2>My listings</h2>'+(owned().length?owned().map(p=>'<div class="row"><div><strong>'+escaped(p.name)+'</strong><p>'+escaped(p.status)+(p.hidden?' · Hidden from the marketplace':'')+'</p></div><div class="buttons">'+(p.locked?'<a href="#incoming">View pickup</a>':link('sell','Edit',p.id)+Market.soldButton(p)+button('delete','Delete listing',p.id))+'</div></div>').join(''):empty('No listings yet','Publish an item to make it visible to other students.'))+
    '<h2 id="incoming">Incoming pickups</h2>'+(model.sales.length?model.sales.map(l=>panel(lineView(l,true))).join(''):empty('No incoming requests','Your buyers’ pickup requests will appear here.'))+
    '<h2>My pickup history</h2>'+(model.orders.length?model.orders.map(orderView).join(''):empty('No pickup requests yet','Your reservations and seller messages will appear here.'));
}

async function render() {
  const me=model.user, u=document.getElementById('userLink');
  u.textContent=me?me.name:'Log in';u.href=me?'account.html':'login.html';
  if(me && me.status!=='active'){
    if(app){app.innerHTML=Market.inactiveView();return;}
    location.replace('settings.html');return;
  }
  if(page==='index'){
    coverListings();
    images();return;
  }
  if(!app)return;
  if(['cart','wishlist','checkout','sell','account','confirmation','settings','messages'].includes(page)&&!me){
    app.innerHTML=panel('<h2>Sign in to continue</h2><p>Log in with your CampusCart account.</p><a class="btn" href="'+loginURL()+'">Continue to login</a>');return;
  }
  switch(page) {
    case 'profile':await Market.profilePage();break;
    case 'settings':await Market.settingsPage();break;
    case 'messages':await Market.messagesPage();break;
    case 'forgot':app.innerHTML=Market.forgotPage();break;
    case 'products':
      app.innerHTML='<form class="filters">'+input('q','Search',params.get('q')||'','type="search" maxlength="100"')+
        select('category','Category',['All',...categories],params.get('category'))+select('campus','Campus',['All',...campuses],params.get('campus'))+select('course','Course',['All',...courses],params.get('course'))+select('semester','Semester',['All',...semesters],params.get('semester'))+'</form><section id="results"></section>';
      filterProducts();break;
    case 'login':case 'register':app.innerHTML=authPage()+legacyAccess();break;
    case 'listing':app.innerHTML=listingPage();break;
    case 'sell':app.innerHTML=sellPage();break;
    case 'wanted':app.innerHTML=wantedPage();break;
    case 'wishlist':{const saved=model.items.filter(p=>!p.hidden&&model.saved.includes(p.id));app.innerHTML=saved.length?grid(saved):empty('No saved listings','Save an item to find it again later.',link('products','Browse listings'));break;}
    case 'cart':app.innerHTML=cartPage();break;
    case 'checkout':app.innerHTML=checkoutPage();break;
    case 'account':app.innerHTML=accountPage()+legacyAccess();break;
    case 'confirmation':{const o=model.orders.find(x=>x.id===id);app.innerHTML=o?orderView(o)+link('account','My account'):empty('Pickup unavailable','Check the account used to place this request.');break;}
  }
  images();
}
async function refresh() {
  const sequence=++readNumber;
  let result;
  try{result=await rpc('cc_state');}catch(error){
    if(!/session has expired/i.test(error.message))throw error;
    await cloud.auth.signOut({scope:'local'});result=await rpc('cc_state');
  }
  if(sequence!==readNumber)return;
  model=result;
  await render();
}

async function digest(value) {
  const sum = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(sum),b=>b.toString(16).padStart(2,'0')).join('');
}

function legacyRecords() {
  try { return JSON.parse(localStorage.getItem('campuscart.v1')||'null'); } catch { return null; }
}
function legacyAccess() {
  const old=legacyRecords();
  if(!old?.users?.length)return '';
  const active=old.users.some(p=>p.id===sessionStorage.getItem('campuscart.user'));
  const fields=input('student','Previous student ID','','required autocomplete="off"')+
    input('password','Previous device password','','required type="password" autocomplete="off"');
  return panel('<details><summary>Download my earlier records from this device</summary><p>These records were saved before online accounts became available. The download contains only the selected profile’s listings and pickups.</p>'+
    (active?button('legacy-export','Download the active device profile'):'')+form('legacy',fields,'Download my previous records')+'</details>');
}
function exportLegacy(data,person) {
  const own=rows=>(rows||[]).filter(v=>v.owner===person.id);
  const record={name:person.name,listings:own(data.items),wanted:own(data.requests),pickups:own(data.orders),
    saved:data.saved?.[person.id]||[],cart:data.carts?.[person.id]||[]};
  const url=URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}));
  const a=document.createElement('a');a.href=url;a.download='CampusCart-device-records.json';a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);Feedback.notice('Your records are ready to download.');
}

async function authenticate(type,values) {
  const handle=String(values.get('student')||'').trim().toLowerCase(), password=String(values.get('password')||'');
  const email=String(values.get('email')||'').trim().toLowerCase(),register=type==='register';
  if(!/^[a-z0-9][a-z0-9_.-]{2,39}$/.test(handle))throw Error('Start your username with a letter or number. Use 3 to 40 characters.');
  if(!password)throw Error('Enter your password.');
  if(!register && !email){
    const legacy=(await digest('campuscart:'+handle))+'@accounts.campuscart.invalid';
    const {error}=await cloud.auth.signInWithPassword({email:legacy,password});if(error)throw Error(humanError(error));
  }else{
    if(!/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email)||email.endsWith('.invalid'))throw Error('Enter a valid email address, such as name@gmail.com.');
    const name=String(values.get('name')||'').trim(),proof=register?Market.readQuestions(values):{};
    if(register){validateNewPassword(password);if(!name||name.length>60)throw Error('Enter a display name of up to 60 characters.');}
    const temp=supabase.createClient(PROJECT_URL,PUBLIC_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'cc-password-check-'+crypto.randomUUID()}});
    const checked=await temp.auth.signInWithPassword({email,password});
    if(!checked.error)await temp.auth.signOut({scope:'local'});
    if(!register && checked.error)throw Error('The email address or password did not match.');
    let sent;
    if(register && checked.error){
      sent=await temp.auth.signUp({email,password,options:{data:{display_name:name}}});
      if(!sent.error && sent.data.session){await temp.auth.signOut({scope:'local'});sent=await cloud.auth.signInWithOtp({email,options:{shouldCreateUser:false}});}
    }else sent=await cloud.auth.signInWithOtp({email,options:{shouldCreateUser:false}});
    if(sent.error)throw sent.error;
    const confirmed=await Market.verifyEmail(email);
    if(!confirmed)return;
    try{
      const result=await Market.edge('campuscart-access',{action:register?'enroll':'login',handle,password,name,...proof},true);
      if(result.code)await Market.showCode(result.code);
    }catch(error){await cloud.auth.signOut({scope:'local'});throw error;}
  }
  Feedback.go(returnPath(),register?'Account created. You are signed in.':'You are signed in.');
}

async function selectedPhoto(file) {
  if(!file?.size)return '';
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>6*1024*1024)throw Error('Choose a JPEG, PNG or WebP image smaller than 6 MB.');
  const url=URL.createObjectURL(file), picture=new Image();
  try {
    picture.src=url;await picture.decode();
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    for(let longest=840;longest>=320;longest-=120) {
      const scale=Math.min(1,longest/Math.max(picture.naturalWidth,picture.naturalHeight));
      canvas.width=Math.max(1,Math.round(picture.naturalWidth*scale));canvas.height=Math.max(1,Math.round(picture.naturalHeight*scale));
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(picture,0,0,canvas.width,canvas.height);
      for(const quality of [.78,.64,.5]){
        const image=canvas.toDataURL('image/jpeg',quality);
        if(image.length<=345000)return image;
      }
    }
    throw Error('Choose a smaller image.');
  } finally {URL.revokeObjectURL(url);}
}

async function reviewQueue() {
  const list=await rpc('cc_review_queue'),el=document.querySelector('#staffQueue');
  if(!el)return;
  el.innerHTML='<h2>Manage products</h2>'+link('sell','Add product')+model.items.map(p=>'<div class="row"><div><strong>'+escaped(p.name)+'</strong><p>'+escaped(p.guide?'Buying guide':p.seller)+' · '+escaped(p.status==='Inactive'?'Inactive':p.hidden?'Hidden':p.status)+'</p></div>'+(p.locked?'<small>Active pickup</small>':'<div class="buttons">'+link('sell','Edit product',p.id)+button('admin_remove','Remove product',p.id)+'</div>')+'</div>').join('')+'<h2>Reported listings</h2>'+(list.length?list.map(r=>panel('<h3>'+escaped(r.name)+'</h3><p>'+escaped(r.reason)+' · '+escaped(r.status)+'</p>'+(r.status==='Pending'?'<div class="buttons">'+button('dismiss','Dismiss report',r.id)+button('hide','Hide listing',r.id)+'</div>':''))).join(''):empty('No reports to review'));
}
const actionMessages={
  admin_remove:'Product removed.',
  save:'Listing saved.',unsave:'Listing removed from saved items.',add:'Added to your cart.',remove:'Item removed from cart.',
  delete:'Listing deleted.',resolve:'Wanted request closed.',hide:'Listing hidden.',dismiss:'Report dismissed.',
  accept:'Pickup accepted.',complete:'Item marked as collected.',cancel:'Pickup cancelled.'
};
const confirmations={
  admin_remove:['Remove this product?','It will disappear from CampusCart.','Remove product'],
  delete:['Delete this listing?','It will be removed from the marketplace.','Delete listing'],
  resolve:['Close this wanted request?','It will be removed from the wanted board.','Close request'],
  hide:['Hide this listing?','Students will no longer see it in the marketplace.','Hide listing'],
  dismiss:['Dismiss this report?','This closes the report.','Dismiss report'],
  accept:['Accept this pickup?','The buyer will see your confirmation.','Accept pickup'],
  complete:['Has the buyer collected it?','This completes the pickup and marks the listing sold.','Mark collected'],
  cancel:['Cancel this pickup?','The item will be available to other students again.','Cancel pickup']
};
async function act(control) {
  const action=control.dataset.action,key=control.dataset.id;
  if(action==='retry'){await refresh();Feedback.notice('Marketplace refreshed.');return;}
  if(action==='legacy-export'){
    const old=legacyRecords(),person=old?.users.find(p=>p.id===sessionStorage.getItem('campuscart.user'));
    if(!person)throw Error('This device profile is unavailable.');exportLegacy(old,person);return;
  }
  if(action==='recovery-tab'){Market.setRecoveryTab(key);return;}
  if(!gate())return;
  if(await Market.action(action,key,control))return;
  if(action==='logout'){
    if(model.user.quick && !await Feedback.confirm('Leave quick access?','Closing this session ends access to this temporary profile.','Log out'))return;
    const {error}=await cloud.auth.signOut({scope:'local'});if(error)throw error;
    Feedback.go('index.html','You are logged out.');return;
  }
  if(action==='moderation'){await reviewQueue();Feedback.notice('Admin panel opened.','info');return;}
  if(!actionMessages[action])return;
  if(confirmations[action] && !await Feedback.confirm(...confirmations[action]))return;
  const payload={id:key};
  if(control.dataset.order)payload.order=control.dataset.order;
  await change(action,payload);await refresh();
  if(['admin_remove','hide','dismiss'].includes(action))await reviewQueue();
  Feedback.notice(actionMessages[action]);
}

async function submitForm(box) {
  const type=box.dataset.form,values=new FormData(box);
  const str=k=>String(values.get(k)||'').trim();
  if(['register','login','quick'].includes(type)){await authenticate(type,values);return;}
  if(type==='legacy'){
    const old=legacyRecords(),person=old?.users.find(p=>p.student===str('student').toLowerCase());
    if(!person?.hash||person.hash!==await digest(person.salt+String(values.get('password'))))throw Error('Those credentials do not match an earlier profile on this device.');
    exportLegacy(old,person);return;
  }
  if(type==='recover'){await Market.resetPassword(box,values);return;}
  if(!gate())return;
  if(await Market.submit(type,box,values))return;
  if(type==='change-password'){
    const current=String(values.get('current')), replacement=String(values.get('newPassword'));
    validateNewPassword(replacement);
    if(replacement!==values.get('confirmPassword'))throw Error('Your new passwords do not match.');
    if(current===replacement)throw Error('Choose a password different from your current password.');
    const identity=await cloud.auth.getUser();
    if(identity.error)throw identity.error;
    const user=identity.data.user;
    if(!user?.email||user.id!==model.user.id||model.user.quick)throw Error('Log in to your regular CampusCart account.');
    const checker=supabase.createClient(PROJECT_URL,PUBLIC_KEY,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'cc-confirm-'+crypto.randomUUID()}});
    const verified=await checker.auth.signInWithPassword({email:user.email,password:current});
    if(verified.error){
      if(verified.error.code==='invalid_credentials')throw Error('Your current password is incorrect.');
      throw verified.error;
    }
    await checker.auth.signOut({scope:'local'});
    const {error}=await cloud.auth.updateUser({password:replacement,current_password:current});
    if(error)throw error;
    box.reset();Market.updateStrength(box);Feedback.notice('Your password has been changed.');return;
  }
  if(type==='sell'){
    const data=Object.fromEntries(['name','description','category','condition','campus','course','pickup','status'].map(k=>[k,str(k)]));
    data.price=Number(str('price'));data.semester=Number(str('semester'));
    if(id){data.id=id;data.revision=Number(box.dataset.revision);}
    const preview=await selectedPhoto(values.get('photo'));if(preview)data.photo=preview;
    const result=await change('sell',data);
    Feedback.go(href('listing',result.id),id?'Listing updated.':data.status==='Inactive'?'Inactive listing saved.':'Your listing is live.');return;
  }
  if(type==='checkout'){
    const review={},items=model.cart.slice().sort().map(itemById);
    for(const p of items)review[p.id]=[p.revision,p.price];
    const total=cash(items.reduce((n,i)=>n+i.price,0));
    if(!await Feedback.confirm('Request this pickup?',total+' is due when you collect your items.','Request pickup'))return;
    const key='campuscart.checkout.'+model.user.id,signature=JSON.stringify(review);
    let last;try{last=JSON.parse(sessionStorage.getItem(key));}catch{}
    const nonce=last?.signature===signature?last.nonce:crypto.randomUUID();
    sessionStorage.setItem(key,JSON.stringify({signature,nonce}));
    const result=await change('checkout',{buyer:str('buyer'),method:str('method'),nonce,review});
    Feedback.go(href('confirmation',result.id),'Pickup requested.');return;
  }
  let payload,message;
  if(type==='wanted'){payload={name:str('name'),campus:str('campus')};message='Your wanted request is live.';}
  if(type==='report'){payload={id,reason:str('reason')};message='Report sent for moderator review.';}
  if(type==='note'){payload={id:box.dataset.item,order:box.dataset.order,body:str('body')};message='Message sent to the pickup thread.';}
  if(!payload)return;
  await change(type,payload);
  if(type==='wanted'&&params.has('item')){params.delete('item');history.replaceState(null,'',location.pathname);}
  await refresh();
  if(type==='note'){
    const thread=[...document.querySelectorAll('form[data-form="note"]')].find(f=>f.dataset.order===payload.order && f.dataset.item===payload.id);
    if(thread)thread.closest('details').open=true;
  }
  Feedback.notice(message);
}

async function run(control,work) {
  if(busy)return;busy=true;if(control)control.disabled=true;
  try{await work();}catch(error){if(['settings','messages','forgot'].includes(page)){Feedback.notice(humanError(error),'error');}else{await Feedback.error('Could not finish',humanError(error));}}
  finally{busy=false;if(control)control.disabled=false;}
}
function updateFilters() {
  const values=new FormData(document.querySelector('.filters'));
  for(const [key,value] of values){if(!value||value==='All')params.delete(key);else params.set(key,value);}
  const search=params.toString();history.replaceState(null,'',location.pathname+(search?'?'+search:''));
  filterProducts(true);
}
document.addEventListener('click',e=>{
  const control=e.target.closest('[data-action]');
  if(control){e.preventDefault();run(control,()=>act(control));return;}
  if(e.target.closest('summary')){const d=e.target.closest('details');Feedback.notice(d.open?'Section closed.':'Section opened.','info');}
});
document.addEventListener('submit',e=>{
  const box=e.target;
  if(box.classList.contains('cover-search')){Feedback.remember('Search results','info');return;}
  if(box.classList.contains('filters')){e.preventDefault();updateFilters();return;}
  if(!box.dataset.form)return;
  e.preventDefault();run(e.submitter||box.querySelector('[type="submit"]'),()=>submitForm(box));
});
document.addEventListener('input',e=>{
  if(e.target.matches('.filters input'))updateFilters();
});
document.addEventListener('change',async e=>{
  const target=e.target;
  if(target.closest('.filters')){updateFilters();return;}
  if(target.type==='file'){
    const preview=target.closest('form').querySelector('.photo-preview'),file=target.files[0];
    if(!preview)return;
    preview.hidden=true;preview.removeAttribute('src');
    if(!file){Feedback.notice('Photo selection cleared.','info');return;}
    try{const data=await selectedPhoto(file);if(file!==target.files[0])return;preview.src=data;preview.hidden=false;Feedback.notice('Photo selected.');}
    catch(error){target.value='';Feedback.error('Photo unavailable',humanError(error));}
    return;
  }
  if(!target.closest('.swal2-popup') && target.matches('select,input[type="radio"]'))Feedback.notice(target.value+' selected.','info');
});
function showLoadError(error) {
  const target=app||document.querySelector('#featured');if(!target)return;
  target.innerHTML=empty('Could not load the marketplace',humanError(error),button('retry','Try again'));
}
window.addEventListener('pageshow',()=>{
  const target=app||document.querySelector('#featured');
  if(target&&!model)target.innerHTML='<p role="status">Loading marketplace…</p>';
  refresh().catch(showLoadError);
});
