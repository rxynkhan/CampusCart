'use strict';
// One browser holds the classroom dataset. Every action reads the latest saved copy.
const key = 'campuscart.v1';
const blank = {items:seed,users:[],saved:{},carts:{},orders:[],requests:[],reports:[]};
function read(){
 const data=JSON.parse(localStorage.getItem(key) || JSON.stringify(blank));
 const oldGuest=data.users.find(person=>person.id==='demo'&&person.name==='Demo student');
 if(oldGuest)oldGuest.name='CampusCart guest';
 return data;
}
const user = () => sessionStorage.getItem('campuscart.user') || '';
const page = document.body.dataset.page;
const app = document.querySelector('#app');
const params = new URLSearchParams(location.search);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => crypto.randomUUID();
const cash = n => 'Rs ' + Number(n).toLocaleString('en-PK');
const url = (path,id) => path+'.html'+(id?'?id='+encodeURIComponent(id):'');
const link = (path,label,id) => '<a class="btn" href="'+url(path,id)+'">'+esc(label)+'</a>';
const button = (action,label,id='') => '<button type="button" data-action="'+action+'" data-id="'+esc(id)+'">'+esc(label)+'</button>';
const textField = (name,label,value='',attrs='required maxlength="100"') => '<label>'+label+'<input name="'+name+'" value="'+esc(value)+'" '+attrs+'></label>';
const choices = (name,label,values,value='') => '<label>'+label+'<select name="'+name+'">'+values.map(v=>'<option'+(String(v)===String(value)?' selected':'')+'>'+esc(v)+'</option>').join('')+'</select></label>';
const panel = body => '<section class="panel">'+body+'</section>';
const empty = message => panel('<p>'+message+'</p>');
const form = (type,body,submit) => '<form class="stack" data-form="'+type+'">'+body+'<button>'+submit+'</button></form>';
const pickupFields = ['Library entrance','Student centre','Main gate','Lab reception'];
const categories = [...new Set(seed.map(x=>x.category))];
const campuses = ['M9','Main','North'];
const courses = ['General','Computing','Mathematics','Engineering','Science'];
const id = params.get('id');
function notify(message){
 let node=document.querySelector('#feedback');
 if(!node){node=document.createElement('p');node.id='feedback';node.className='message';node.setAttribute('role','status');document.querySelector('main').prepend(node);}
 node.textContent=message;node.scrollIntoView({block:'nearest'});
}
function save(data){localStorage.setItem(key,JSON.stringify(data));}
function requireLogin(){
 if(user()) return true;
 location.href='login.html?next='+encodeURIComponent(location.pathname.split('/').pop()+location.search);
 return false;
}
function afterLogin(){
 const next=params.get('next')||'account.html';
 location.href=/^(listing|sell|wanted|wishlist|cart|checkout|account|products)\.html(?:\?id=[\w-]+)?$/.test(next)?next:'account.html';
}
function imageSource(item){
 if(/^assets\/item-[0-5]\.webp$/.test(item.image)||/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(item.image))return item.image;
 return 'assets/item-5.webp';
}
function card(p){
 return '<article class="card"><a href="'+url('listing',p.id)+'"><img src="'+imageSource(p)+'" alt="'+esc(p.name)+'"><div class="info"><small>'+esc(p.category)+' · '+esc(p.condition)+'</small><h3>'+esc(p.name)+'</h3><strong>'+cash(p.price)+'</strong><p>'+esc(p.description)+'</p><small>'+esc(p.campus)+' Campus · '+esc(p.status)+'</small></div></a></article>';
}
function cards(items){return items.length?'<div class="grid">'+items.map(card).join('')+'</div>':empty('No listings here yet.');}
function filterProducts(){
 const f=new FormData(document.querySelector('.filters'));
 const query=String(f.get('q')).trim().toLowerCase();
 const matches=read().items.filter(p=>!p.hidden && [p.name,p.description,p.category].join(' ').toLowerCase().includes(query) && ['category','campus','course','semester'].every(k=>f.get(k)==='All'||String(p[k])===f.get(k)));
 document.querySelector('#results').innerHTML='<p role="status">'+matches.length+' listing'+(matches.length===1?'':'s')+'</p>'+cards(matches);
}
function orderView(o){
 return panel('<h2>Pickup '+esc(o.id.slice(0,8))+'</h2><p>'+esc(o.date)+' · '+esc(o.method)+'</p>'+o.lines.map(l=>'<div class="row"><div><strong>'+esc(l.name)+'</strong><p>'+esc(l.campus)+' Campus · '+esc(l.pickup)+' · '+esc(l.seller)+'</p></div><span>'+cash(l.price)+'</span></div>').join('')+'<p><b>Total at pickup · '+cash(o.total)+'</b></p>');
}
function render(){
 const data=read(), me=user(), account=data.users.find(x=>x.id===me);
 const u=document.querySelector('#userLink');u.textContent=account?account.name:'Log in';u.href=account?'account.html':'login.html';
 const visible=data.items.filter(x=>!x.hidden);
 const mine=data.items.filter(x=>x.owner===me);
 const cart=visible.filter(x=>(data.carts[me]||[]).includes(x.id)&&x.status==='Available'&&x.owner!==me);
 const total=cart.reduce((sum,x)=>sum+x.price,0);
 const current=data.items.find(x=>x.id===id&&!x.hidden);
 if(page==='index'){document.querySelector('#featured').innerHTML=visible.slice(0,3).map(card).join('');return;}
 if(!app)return;
 if(['sell','account','wishlist','cart','checkout','confirmation'].includes(page)&&!requireLogin())return;
 switch(page){
 case 'products':
  app.innerHTML='<form class="filters">'+textField('q','Search',params.get('q')||'','type="search" maxlength="100"')+choices('category','Category',['All',...categories],params.get('category'))+choices('campus','Campus',['All',...campuses])+choices('course','Course',['All',...courses])+choices('semester','Semester',['All',1,2,3,4,5,6,7,8])+'</form><div id="results"></div>';
  app.querySelector('form').oninput=filterProducts;app.querySelector('form').onsubmit=e=>{e.preventDefault();filterProducts();};filterProducts();break;
 case 'listing':
  if(!current){app.innerHTML=empty('This listing is unavailable.')+link('products','Browse listings');break;}
  {const p=current;
  app.innerHTML='<div class="detail"><img src="'+imageSource(p)+'" alt="'+esc(p.name)+'"><section><small>'+esc(p.category)+' · '+esc(p.condition)+'</small><h2>'+esc(p.name)+'</h2><strong>'+cash(p.price)+'</strong><p>'+esc(p.description)+'</p><p>'+esc(p.course)+' · Semester '+esc(p.semester)+' · '+esc(p.status)+'</p><p>Pickup with '+esc(p.seller)+' at '+esc(p.pickup)+', '+esc(p.campus)+' Campus.</p><div class="buttons">'+(p.owner===me?link('sell','Edit listing',p.id):(p.status==='Available'?(cart.some(x=>x.id===id)?link('cart','View cart'):button('cart','Add to cart',id)):'')+button('wish',(data.saved[me]||[]).includes(id)?'Unsave':'Save listing',id))+'</div></section></div>'+panel('<details><summary>Report this listing</summary>'+form('report',choices('reason','Reason',['Misleading listing','Inappropriate item','Duplicate listing']),'Submit report')+'</details>');}break;
 case 'login':case 'register':{
  const reg=page==='register';
  app.innerHTML=panel('<p>Your account and pickup records stay in this browser. Choose a password just for CampusCart.</p>'+form(page,(reg?textField('name','Display name'):'')+textField('student','Student ID','','required minlength="3" maxlength="40" autocomplete="off" placeholder="Your student ID"')+textField('password','CampusCart password','','type="password" required minlength="6" maxlength="80" autocomplete="off"')+(reg?'<label>Student card preview<select name="verify"><option>Continue without an image</option><option>Choose an image</option></select></label><label>Card preview image (optional)<input type="file" name="card" accept="image/*"></label><small>Use a non-personal image. It stays on this device and is discarded after registration.</small>':''),reg?'Create account':'Log in')+'<div class="buttons">'+'<a href="#quick-access">Continue with your name</a>'+'<a href="'+(reg?'login':'register')+'.html'+esc(location.search)+'">'+(reg?'Log in instead':'Create an account')+'</a></div>')+panel('<h2 id="quick-access">Quick access</h2>'+form('quick',textField('name','Your name'),'Continue'));break;}
 case 'sell':{
  const p=id?mine.find(x=>x.id===id):{};
  if(!p){app.innerHTML=empty('This listing is unavailable for editing.');break;}
  app.innerHTML=panel(form('sell',textField('name','Item name',p.name)+textField('description','Short description',p.description,'required maxlength="260"')+textField('price','Price (PKR)',p.price,'type="number" required min="1" max="1000000" step="1"')+choices('category','Category',categories,p.category)+choices('condition','Condition',['Good','Like new','New','Fair'],p.condition)+choices('campus','Campus',campuses,p.campus)+choices('course','Course',courses,p.course)+choices('semester','Semester',[1,2,3,4,5,6,7,8],p.semester)+choices('pickup','Pickup point',pickupFields,p.pickup)+choices('status','Status',['Available','Reserved','Sold'],p.status)+'<label>Listing image (optional)<input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label><small>A category photo is used when no image is supplied.</small>',id?'Save changes':'Publish listing'));break;}
 case 'wanted':
  app.innerHTML=panel(me?form('wanted',textField('name','What are you looking for?')+choices('campus','Pickup campus',campuses),'Post request'):link('login','Log in to post a request'))+'<h2>Student requests</h2>'+(data.requests.map(x=>panel('<strong>'+esc(x.name)+'</strong><p>'+esc(x.seller)+' · '+esc(x.campus)+' Campus</p>'+(x.owner===me?button('resolve','Close request',x.id):''))).join('')||empty('No open requests yet.'));break;
 case 'wishlist':app.innerHTML=cards(visible.filter(x=>(data.saved[me]||[]).includes(x.id)));break;
 case 'account':app.innerHTML=panel('<h2>'+esc(account?.name)+'</h2><p>CampusCart account · stored on this device</p><div class="buttons">'+link('sell','Post a listing')+button('logout','Log out')+'</div>')+'<h2>My listings</h2>'+(mine.length?mine.map(x=>panel('<strong>'+esc(x.name)+'</strong><p>'+esc(x.status)+(x.hidden?' · Hidden by moderator':'')+'</p><div class="buttons">'+link('sell','Edit',x.id)+button('delete','Delete listing',x.id)+'</div>')).join(''):empty('Your listings will appear here.'))+'<h2>Order history</h2>'+(data.orders.filter(o=>o.owner===me).map(orderView).join('')||empty('No pickups booked yet.'));break;
 case 'cart':app.innerHTML=cart.length?panel(cart.map(x=>'<div class="row"><div><strong>'+esc(x.name)+'</strong><p>Quantity 1 · '+cash(x.price)+'</p></div>'+button('remove','Remove',x.id)+'</div>').join('')+'<h2>Total · '+cash(total)+'</h2>'+link('checkout','Continue to checkout')):empty('Your cart is empty. Each second-hand listing has one unit.')+link('products','Browse listings');break;
 case 'checkout':app.innerHTML=cart.length?panel('<h2>Order summary</h2>'+cart.map(x=>'<p>'+esc(x.name)+' · '+esc(x.pickup)+' · '+cash(x.price)+'</p>').join('')+'<strong>Total · '+cash(total)+'</strong>'+form('checkout',textField('buyer','Pickup name',account?.name)+'<fieldset><legend>Payment at pickup</legend><label><input type="radio" name="method" value="Cash at pickup" checked> Cash</label><label><input type="radio" name="method" value="Transfer at pickup"> Transfer</label></fieldset>','Confirm pickup')):empty('No available items in your cart.');break;
 case 'confirmation':{const o=data.orders.find(x=>x.owner===me&&x.id===id);app.innerHTML=o?'<p>Pickup recorded for '+esc(o.buyer)+'.</p>'+orderView(o)+link('account','View order history'):empty('No matching pickup in this account.');break;}
 case 'admin':app.innerHTML=panel('<p>Review reports saved in this browser.</p>')+'<h2>Reported listings</h2>'+(data.reports.map(r=>{const p=data.items.find(x=>x.id===r.item);return panel('<strong>'+esc(p?.name||'Deleted listing')+'</strong><p>'+esc(r.reason)+' · '+esc(r.status)+'</p>'+(r.status==='Pending'?'<div class="buttons">'+button('dismiss','Dismiss report',r.id)+(p?button('hide','Hide listing',r.id):'')+'</div>':''));}).join('')||empty('No reports to review.'));break;
 }
}
async function digest(value){
 const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
 return Array.from(new Uint8Array(buf),v=>v.toString(16).padStart(2,'0')).join('');
}
async function picture(file){
 if(!file?.size)return '';
 if(file.size>6*1024*1024)throw Error('Choose an image smaller than 6 MB.');
 const bitmap=await createImageBitmap(file);const scale=Math.min(1,700/Math.max(bitmap.width,bitmap.height));
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
 canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();return canvas.toDataURL('image/jpeg',.75);
}
async function submit(type,f){
 const get=k=>String(f.get(k)||'').trim();
 const me=user();
 if(type==='quick'){
  const name=get('name');if(!name)throw Error('Enter your name.');
  const data=read();const account={id:uid(),name};
  data.users.push(account);save(data);sessionStorage.setItem('campuscart.user',account.id);afterLogin();return;
 }
 if(type==='register'||type==='login'){
  const student=get('student').toLowerCase();
  if(student.length<3)throw Error('Enter at least three characters for your student ID.');
  const password=String(f.get('password'));
  let account=read().users.find(x=>x.student===student);
  if(type==='register'){
   if(!get('name'))throw Error('Enter a display name.');
   if(account)throw Error('This student ID already exists.');
   if(get('verify')==='Choose an image'&&!f.get('card')?.type.startsWith('image/'))throw Error('Choose an image or continue without an image.');
   const salt=uid();account={id:uid(),student,name:get('name'),salt,hash:await digest(salt+password)};
   const data=read();if(data.users.some(x=>x.student===student))throw Error('This student ID already exists.');data.users.push(account);save(data);
  }else if(!account?.hash||account.hash!==await digest(account.salt+password))throw Error('Student ID or password does not match.');
  sessionStorage.setItem('campuscart.user',account.id);afterLogin();return;
 }
 if(!requireLogin())return;
 const image=type==='sell'?await picture(f.get('photo')):'';
 const data=read(), account=data.users.find(x=>x.id===me);
 if(!account)throw Error('Log in again to continue.');
 switch(type){
 case 'sell':{
  if(!get('name')||!get('description'))throw Error('Enter an item name and description.');
  const prev=id?data.items.find(x=>x.id===id&&x.owner===me):null;
  if(id&&!prev)throw Error('Listing is no longer available.');
  const p={...prev,...Object.fromEntries(['name','description','category','condition','campus','course','semester','pickup','status'].map(k=>[k,get(k)])),price:Number(get('price')),id:prev?.id||uid(),seller:account.name,owner:me,image:image||prev?.image||seed.find(x=>x.category===get('category')).image};
  if(prev)Object.assign(prev,p);else data.items.unshift(p);
  save(data);location.href='account.html';return;}
 case 'wanted':if(!get('name'))throw Error('Describe the item you need.');data.requests.unshift({id:uid(),name:get('name'),campus:get('campus'),owner:me,seller:account.name});break;
 case 'report':if(!data.items.some(x=>x.id===id&&!x.hidden))throw Error('Listing is unavailable.');if(data.reports.some(r=>r.item===id&&r.owner===me&&r.status==='Pending'))throw Error('You already reported this listing.');data.reports.unshift({id:uid(),item:id,owner:me,reason:get('reason'),status:'Pending'});break;
 case 'checkout':{
  const ids=data.carts[me]||[];const lines=data.items.filter(x=>ids.includes(x.id)&&x.status==='Available'&&!x.hidden&&x.owner!==me);
  if(!lines.length||lines.length!==ids.length){data.carts[me]=lines.map(x=>x.id);save(data);location.href='cart.html';return;}
  if(!get('buyer'))throw Error('Enter a pickup name.');
  const order={id:uid(),date:new Date().toISOString().slice(0,10),owner:me,buyer:get('buyer'),method:get('method'),lines:lines.map(x=>({...x,image:undefined})),total:lines.reduce((s,x)=>s+x.price,0)};
  lines.forEach(x=>x.status='Reserved');data.orders.unshift(order);data.carts[me]=[];save(data);location.href=url('confirmation',order.id);return;}
 }
 save(data);render();notify(type==='report'?'Report sent for review.':'Request posted.');
}
function act(action,id){
 const data=read(),me=user();
 if(action==='logout'){sessionStorage.removeItem('campuscart.user');location.href='index.html';return;}
 if(!['dismiss','hide'].includes(action)&&!requireLogin())return;
 const item=data.items.find(x=>x.id===id);let msg='';
 switch(action){
 case 'cart':if(!item||item.hidden||item.status!=='Available'||item.owner===me)throw Error('This item is unavailable.');data.carts[me]=[...new Set([...(data.carts[me]||[]),id])];msg='Added to your cart.';break;
 case 'remove':data.carts[me]=(data.carts[me]||[]).filter(x=>x!==id);break;
 case 'wish':{const list=data.saved[me]||[];data.saved[me]=list.includes(id)?list.filter(x=>x!==id):[...list,id];msg=data.saved[me].includes(id)?'Listing saved.':'Listing removed from saved items.';break;}
 case 'delete':if(item?.owner!==me||!confirm('Delete this listing?'))return;data.items=data.items.filter(x=>x.id!==id);break;
 case 'resolve':data.requests=data.requests.filter(x=>x.id!==id||x.owner!==me);break;
 case 'hide':case 'dismiss':{const report=data.reports.find(x=>x.id===id&&x.status==='Pending');if(!report)return;report.status=action==='hide'?'Listing hidden':'Dismissed';const p=data.items.find(x=>x.id===report.item);if(action==='hide'&&p)p.hidden=true;break;}
 }
 save(data);render();if(msg)notify(msg);
}
document.addEventListener('click',e=>{const b=e.target.closest('[data-action]');if(b)try{act(b.dataset.action,b.dataset.id);}catch(err){notify(err.message);}});
document.addEventListener('submit',async e=>{
 const type=e.target.dataset.form;if(!type)return;e.preventDefault();const b=e.target.querySelector('button');if(b.disabled)return;b.disabled=true;
 try{await submit(type,new FormData(e.target));}catch(err){notify(err.name==='QuotaExceededError'?'Browser storage is full. Try a smaller image.':err.message);}finally{b.disabled=false;}
});
window.addEventListener('pageshow',render);
window.addEventListener('storage',e=>{if(e.key===key&&!document.activeElement?.closest('form'))render();});
