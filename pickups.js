'use strict';

const CampusPickups = (() => {
  const columns='id,sale,listing,buyer_name,product_name,pickup,request_note,thread,status,read_at,created_at';
  const bell=document.querySelector('#pickup-bell'), inbox=document.querySelector('#pickup-inbox');
  const list=document.querySelector('#pickup-list'), count=document.querySelector('#pickup-count');
  const more=document.querySelector('#pickup-more');
  let active=null;
  function setCount(n){
    count.hidden=!n;count.textContent=n>99?'99+':String(n||'');
    bell.setAttribute('aria-label',n?'Pickup notifications, '+n+' unread':'Pickup notifications');
  }
  const message = row => row.buyer_name+' requested a pickup for '+row.product_name+' at '+row.pickup;
  function draw(s){
    if(active!==s)return;
    const focused=document.activeElement?.closest('#pickup-list [data-notice-id]');
    const previous=focused?[focused.dataset.noticeId,focused.dataset.action]:null;
    list.innerHTML=s.rows.length?s.rows.map(row=>{
      const extra='data-notice-id="'+escaped(row.id)+'" data-order="'+escaped(row.sale)+'"';
      const actions=(row.status==='Requested'?button('pickup-accept','Accept',row.listing,extra)+button('decline','Decline',row.listing,extra):'')+
        (row.thread?'<a class="inbox-chat" data-notice-id="'+escaped(row.id)+'" href="'+href('messages',row.thread)+'">Message buyer</a>':'');
      return '<article class="notice-item"><strong>'+escaped(message(row))+'</strong>'+
        (row.request_note?'<p>'+escaped(row.request_note)+'</p>':'')+'<small>'+escaped(row.status)+' · '+escaped(when(row.created_at))+'</small><div class="notice-actions">'+actions+'</div></article>';
    }).join(''):'<p class="notice-empty">'+(s.loaded?'No pickup requests yet.':'Loading pickup requests…')+'</p>';
    more.hidden=!s.hasMore;
    if(previous)Array.from(list.querySelectorAll('[data-notice-id]')).find(el=>el.dataset.noticeId===previous[0]&&el.dataset.action===previous[1])?.focus({preventScroll:true});
  }
  function toast(row){
    const host=document.querySelector('#pickup-alerts');
    const box=document.createElement('div');box.className='pickup-toast';
    const text=document.createElement('p');text.textContent=message(row);
    const open=document.createElement('button');open.type='button';open.textContent='View requests';
    open.onclick=()=>{box.remove();openInbox();bell.focus();};
    box.append(text,open);host.append(box);
    while(host.children.length>3)host.firstElementChild.remove();
    setTimeout(()=>box.remove(),11000);
  }
  function announce(s,row){
    if(s.announced.has(row.id))return;
    s.announced.add(row.id);
    toast(row);
  }
  function queue(s){
    if(active!==s)return;
    clearTimeout(s.timer);s.timer=setTimeout(()=>load(s),120);
  }
  async function markVisible(s){
    if(active!==s||inbox.hidden)return;
    const ids=s.rows.filter(r=>!r.read_at&&!s.reading.has(r.id)).map(r=>r.id).slice(0,100);
    if(!ids.length)return;
    ids.forEach(id=>s.reading.add(id));
    try{
      await rpc('cc_read_pickups',{ids});
      if(s!==active)return;
      const seen=new Set(ids);s.rows.forEach(r=>{if(seen.has(r.id))r.read_at=r.read_at||new Date().toISOString();});
      queue(s);
    }catch{if(active===s)Feedback.notice('Could not mark these requests as read.','error');}
    finally{ids.forEach(id=>s.reading.delete(id));}
  }
  async function load(s){
    if(!s||s!==active)return;
    if(s.loading){s.again=true;return;}
    s.loading=true;
    try{
      const base=()=>cloud.from('cc_pickup_notifications');
      const [rows,unread]=await Promise.all([
        base().select(columns).eq('seller',s.id).order('created_at',{ascending:false}).order('id',{ascending:false}).limit(s.limit+1),
        base().select('id',{count:'exact',head:true}).eq('seller',s.id).is('read_at',null)
      ]);
      if(active!==s)return;
      if(rows.error||unread.error)throw rows.error||unread.error;
      const batch=rows.data||[];
      if(s.loaded)for(const r of batch.slice().reverse())if(!r.read_at && (r.created_at>s.latest || (r.created_at===s.latest && !s.atLatest.has(r.id))))announce(s,r);
      s.rows=batch.slice(0,s.limit);s.hasMore=batch.length>s.limit;
      if(batch.length){s.latest=batch[0].created_at;s.atLatest=new Set(batch.filter(r=>r.created_at===s.latest).map(r=>r.id));}
      s.unread=unread.count||0;s.loaded=true;setCount(s.unread);draw(s);
      if(!inbox.hidden)void markVisible(s);
    }catch{
      if(s===active&&!s.loaded)list.innerHTML='<p class="notice-empty">Could not load requests. Open the bell to retry.</p>';
    }finally{s.loading=false;if(s.again){s.again=false;queue(s);}}
  }
  function closeInbox(){
    if(!inbox)return;
    inbox.hidden=true;bell.setAttribute('aria-expanded','false');
  }
  function openInbox(){
    inbox.hidden=false;bell.setAttribute('aria-expanded','true');
    if(active){draw(active);void load(active);}
    else{more.hidden=true;list.innerHTML='<p class="notice-empty">Log in to see your pickup requests.</p><a class="btn" href="'+loginURL()+'">Log in</a>';}
  }
  function stop(){
    const s=active;active=null;
    if(s){clearTimeout(s.timer);clearInterval(s.poll);if(s.channel)void cloud.removeChannel(s.channel);}
    closeInbox();if(bell)setCount(0);
    document.querySelector('#pickup-alerts')?.replaceChildren();
  }
  function sync(user){
    if(!bell)return;
    const id=user?.status==='active'?user.id:null;
    if(active?.id===id)return;
    if(!id){if(active)stop();return;}
    stop();
    const s={id,rows:[],limit:15,loaded:false,latest:'',atLatest:new Set(),announced:new Set(),reading:new Set(),unread:0};
    active=s;
    const filter={schema:'public',table:'cc_pickup_notifications',filter:'seller=eq.'+id};
    s.channel=cloud.channel('pickup-inbox-'+id)
      .on('postgres_changes',{...filter,event:'INSERT'},({new:row})=>{
        if(active!==s)return;
        if(!s.announced.has(row.id)){announce(s,row);s.unread++;setCount(s.unread);}
        if(!s.rows.some(r=>r.id===row.id)){s.rows.unshift(row);draw(s);}
        queue(s);
      })
      .on('postgres_changes',{...filter,event:'UPDATE'},()=>queue(s))
      .subscribe(status=>{if(status==='SUBSCRIBED')queue(s);});
    void load(s);
    s.poll=setInterval(()=>{if(!document.hidden)queue(s);},30000);
  }
  bell?.addEventListener('click',()=>inbox.hidden?openInbox():closeInbox());
  more?.addEventListener('click',()=>{if(active){active.limit+=15;void load(active);}});
  document.addEventListener('click',e=>{if(bell&&!inbox.hidden&&!e.target.closest('.notice-wrap,.pickup-toast,.swal2-container'))closeInbox();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&inbox&&!inbox.hidden&&!Swal.isVisible()){closeInbox();bell.focus();}});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&active)queue(active);});
  window.addEventListener('focus',()=>{if(active)queue(active);});
  window.addEventListener('pagehide',stop);

  function requestButton(p,card=false){
    if(p.mine||p.guide||p.hidden||p.status!=='Available')return '';
    const part=card?'card-request':'request-pickup';
    if(!model.user)return '<a class="btn '+part+'" href="login.html?next='+encodeURIComponent(href('listing',p.id))+'">Log in to request pickup</a>';
    return button('request-pickup','Request pickup',p.id,'class="'+part+'"');
  }
  async function request(p){
    if(!p||p.mine||p.status!=='Available')throw Error('This listing is unavailable for pickup.');
    const choice=await Swal.fire({titleText:'Request pickup',html:'<strong>'+escaped(p.name)+'</strong><p>'+escaped(p.pickup)+' · '+escaped(cash(p.price))+' due at pickup</p>',
      input:'textarea',inputLabel:'Note or proposed time (optional)',inputPlaceholder:'e.g. I can meet after class at 2 pm.',
      inputAttributes:{maxlength:'240',rows:'3'},showCancelButton:true,confirmButtonText:'Send pickup request',cancelButtonText:'Go back',
      reverseButtons:true,heightAuto:false,buttonsStyling:false,customClass:{popup:'cc-dialog',confirmButton:'btn',cancelButton:'cc-cancel'}});
    if(!choice.isConfirmed)return;
    const key='campuscart.pickup.'+model.user.id+'.'+p.id+'.'+p.revision;
    let nonce;try{nonce=sessionStorage.getItem(key);}catch{}
    nonce=nonce||crypto.randomUUID();try{sessionStorage.setItem(key,nonce);}catch{}
    const receipt=await rpc('cc_request_pickup',{item:p.id,expected_revision:p.revision,request_key:nonce,buyer_note:String(choice.value||'').trim()});
    Feedback.go(href('confirmation',receipt),'Pickup requested. The seller has been notified.');
  }
  async function action(kind,key,control){
    if(kind==='request-pickup'){await request(itemById(key));return true;}
    if(!['pickup-accept','decline'].includes(kind))return false;
    const accept=kind==='pickup-accept',receipt=control.dataset.order;
    if(!await Feedback.confirm(accept?'Accept this pickup?':'Decline this pickup?',accept?'The buyer will see your confirmation.':'The item will become available for another buyer.',accept?'Accept':'Decline'))return true;
    if(accept)await change('accept',{id:key,order:receipt});else await rpc('cc_decline_pickup',{receipt,item:key});
    if(active)await load(active);
    if(['account','listing','products','index','profile','wishlist','cart','confirmation'].includes(page))await refresh();
    Feedback.notice(accept?'Pickup accepted.':'Pickup declined.');
    return true;
  }
  return {sync,requestButton,action};
})();
