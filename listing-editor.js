'use strict';

const ListingEditor = (() => {
  const presets = ['Main gate','Library entrance','Student centre','Lab reception','Public cafe or landmark',"Seller's area"];
  const custom = '__custom';
  const states = new WeakMap();
  const imageCache = new Map();
  const requiredFields = ['name','category','price','description','pickup','pickupText','photo'];
  const service = (action,p={}) => Market.edge('campuscart-product-photos',{action,...p},true);
  const options = (values,current,placeholder) => '<option value="" disabled'+(!current?' selected':'')+'>'+placeholder+'</option>'+
    values.map(v=>'<option value="'+escaped(v)+'"'+(v===current?' selected':'')+'>'+escaped(v)+'</option>').join('');
  const field = (name,label,control) => '<div class="listing-field" data-field="'+name+'"><label for="list-'+name+'">'+label+'</label>'+control+
    '<p id="err-'+name+'" class="field-error" hidden></p></div>';
  const attrs = name => 'id="list-'+name+'" name="'+name+'" aria-describedby="err-'+name+'" required';

  function picture(path,alt,className=''){
    return '<img class="storage-photo '+escaped(className)+'" data-product-image="'+escaped(path)+'" alt="'+escaped(alt)+'" loading="lazy">';
  }
  async function load(img){
    const path=img.dataset.productImage;
    if(!/^[a-f0-9-]{36}\/[a-f0-9-]{36}\.jpg$/.test(path))return;
    if(!imageCache.has(path)){
      const promise=cloud.storage.from('campuscart-listings').download(path).then(({data,error})=>{
        if(error||!data)throw Error('Photo unavailable.');
        return URL.createObjectURL(data);
      });
      imageCache.set(path,promise);
    }
    try{
      const url=await imageCache.get(path);
      if(img.isConnected && img.dataset.productImage===path)img.src=url;
    }catch{imageCache.delete(path);}
  }
  window.addEventListener('pagehide',()=>{
    for(const url of imageCache.values())url.then(value=>URL.revokeObjectURL(value),()=>{});
    imageCache.clear();
  });
  function gallery(p){
    const paths=p.photo_paths||[];
    if(paths.length<2)return photoTag(p);
    return '<div class="product-gallery"><div class="gallery-main">'+picture(paths[0],p.name)+'</div><div class="gallery-thumbs" role="group" aria-label="Product photos">'+
      paths.map((path,i)=>'<button type="button" data-gallery="'+escaped(path)+'" aria-label="View photo '+(i+1)+'" aria-pressed="'+(i===0)+'">'+picture(path,'')+'</button>').join('')+'</div></div>';
  }
  const wordCount = text => (text.match(/\S+/gu)||[]).length;
  function updateCounter(box){
    const count=wordCount(box.elements.description.value), counter=box.querySelector('#description-count');
    counter.textContent=count+' / 150 words';
    counter.classList.toggle('over-limit',count>150);
    if(count>150 || box.elements.description.hasAttribute('aria-invalid'))error(box,'description',problem(box,'description'));
  }
  function editor(p){
    const selected=p.pickup_custom?custom:p.pickup;
    const title=field('name','Title','<input '+attrs('name')+' maxlength="100" value="'+escaped(p.name)+'" placeholder="e.g. Scientific calculator">');
    const category=field('category','Category','<select '+attrs('category')+'>'+options(categories,p.category,'Choose a category')+'</select>');
    const price=field('price','Price (PKR)','<input '+attrs('price')+' type="number" inputmode="decimal" min="0.01" max="1000000" step="0.01" value="'+escaped(p.price)+'" placeholder="0.00">');
    const description=field('description','Description','<textarea '+attrs('description').replace('err-description','description-rules description-count err-description')+' rows="5" placeholder="Describe the item and its condition">'+escaped(p.description)+'</textarea><div class="word-guide"><small id="description-rules">Write 5 to 150 words.</small><output id="description-count" for="list-description">0 / 150 words</output></div>');
    const pickup=field('pickup','Pickup point','<select '+attrs('pickup')+'>'+options(presets,selected,'Choose a pickup point')+
      '<option value="'+custom+'"'+(selected===custom?' selected':'')+'>Custom pickup point</option></select>');
    const instructions=field('pickupText','Custom meeting instructions','<input '+attrs('pickupText')+' maxlength="160" value="'+escaped(p.pickup_custom?p.pickup:'')+'" placeholder="e.g. Near Block B parking">');
    const photos=field('photo','Product photos','<div class="upload-zone"><input id="list-photo" name="photo" type="file" multiple accept="image/jpeg,image/png,image/webp" aria-describedby="photo-help err-photo">'+
      '<small id="photo-help">Add 1 to 4 photos. JPEG, PNG or WebP, up to 6 MB each. The first is the cover.</small></div>')+'<div class="editor-previews" aria-label="Selected product photos"></div>';
    const target=p.id||crypto.randomUUID();
    const statuses=p.status==='Sold'?['Sold']:p.status==='Demo'||bundledDemoPhoto(p)?['Demo','Inactive']:['Available','Reserved','Inactive'];
    return '<form class="listing-editor" data-form="sell" data-target="'+escaped(target)+'" data-revision="'+(p.revision||0)+'" novalidate>'+
      '<div class="editor-columns"><section class="panel"><h2>Product details</h2>'+title+'<div class="editor-pair">'+category+price+'</div>'+description+
      '<div class="editor-pair">'+select('condition','Condition',conditions,p.condition)+select('campus','Campus',campuses,p.campus)+
      select('course','Course',courses,p.course)+select('semester','Semester',semesters,p.semester)+'</div></section>'+
      '<div><section class="panel"><h2>Photographs</h2>'+photos+'</section><section class="panel"><h2>Pickup details</h2>'+pickup+instructions+'</section></div></div>'+
      '<div class="editor-submit">'+select('status','Availability',statuses,p.status)+
      '<button type="submit">'+(p.id?'Save changes':'Publish listing')+'</button><span class="editor-status" role="status" aria-live="polite"></span></div></form>';
  }
  function mount(){
    const box=app?.querySelector('form[data-form="sell"]');
    if(!box || states.has(box))return;
    const item=id?itemById(id):null;
    const photos=(item?.photo_paths||[]).map(path=>({key:crypto.randomUUID(),path,existing:true}));
    states.set(box,{item,photos,pending:Promise.resolve(),loading:false});
    setCustom(box);drawPhotos(box);updateCounter(box);
  }
  function setCustom(box){
    const active=box.elements.pickup.value===custom,el=box.elements.pickupText;
    el.disabled=!active;el.closest('[data-field]').hidden=!active;
    if(!active)error(box,'pickupText','');
  }
  function error(box,name,message){
    const wrap=box.querySelector('[data-field="'+name+'"]'),control=box.elements[name];
    wrap.classList.toggle('has-error',!!message);
    if(message)control.setAttribute('aria-invalid','true');else control.removeAttribute('aria-invalid');
    const hint=wrap.querySelector('.field-error');hint.textContent=message;hint.hidden=!message;
  }
  function problem(box,name){
    const v=String(box.elements[name].value||'').trim(),state=states.get(box);
    switch(name){
      case 'name':return v && v.length<=100?'':'Enter a product title (up to 100 characters).';
      case 'category':return categories.includes(v)?'':'Choose a category.';
      case 'price':return /^[0-9]{1,7}(\.[0-9]{1,2})?$/.test(v)&&Number(v)>0&&Number(v)<=1000000?'':'Enter a price from Rs 0.01 to Rs 1,000,000, with up to two decimal places.';
      case 'description':{const count=wordCount(v);return count<5?'Write at least 5 words about your product.':count>150?'Shorten your description to 150 words or fewer.':'';}
      case 'pickup':return presets.includes(v)||v===custom?'':'Choose a pickup point.';
      case 'pickupText':return box.elements.pickup.value!==custom||(v && v.length<=160)?'':'Enter the meeting instructions (up to 160 characters).';
      case 'photo':{
        const legacy=state.item && !state.item.photo_paths?.length &&
          (state.item.guide||bundledDemoPhoto(state.item)||box.elements.status.value==='Inactive');
        return state.photos.length||legacy?'':'Add at least one product photo before publishing.';
      }
    }
    return '';
  }
  function drawPhotos(box){
    const state=states.get(box),list=box.querySelector('.editor-previews');
    if(!state.photos.length&&state.item&&bundledDemoPhoto(state.item)){
      list.innerHTML='<div class="editor-thumb">'+photoTag(state.item)+'<small>Cover</small></div>';
      return;
    }
    list.innerHTML=state.photos.map((f,i)=>'<div class="editor-thumb">'+(f.preview?'<img alt="Selected photo '+(i+1)+'" src="'+f.preview+'">':picture(f.path,'Saved product photo '+(i+1)))+
      '<button type="button" data-remove-image="'+escaped(f.key)+'" aria-label="Remove photo '+(i+1)+'">×</button>'+(i===0?'<small>Cover</small>':'')+'</div>').join('');
    list.querySelectorAll('img[data-product-image]').forEach(load);
  }
  async function addPhotos(box,files){
    const state=states.get(box);
    if(!files.length)return;
    if(files.length+state.photos.length>4){error(box,'photo','Choose up to four photos. Remove one to make room.');return;}
    try{
      error(box,'photo','');
      box.querySelector('.editor-status').textContent='Checking photos…';
      const added=[];
      for(const file of files){
        if(!file.size)throw Error('Choose a photo that contains an image.');
        const preview=await selectedPhoto(file);
        added.push({key:crypto.randomUUID(),preview});
      }
      state.photos.push(...added);drawPhotos(box);Feedback.notice(added.length===1?'Photo added.':'Photos added.');
    }catch(e){error(box,'photo',/smaller|Choose/.test(e.message)?e.message:'This image could not be opened. Choose a JPEG, PNG or WebP photo.');}
    finally{box.querySelector('.editor-status').textContent='';}
  }
  function cleanup(paths=[]){
    return service('cleanup',{abandon:paths}).catch(()=>{}); // Retired objects are retried on later writes.
  }
  document.addEventListener('change',e=>{
    const box=e.target.closest('form[data-form="sell"]');if(!box)return;
    const st=states.get(box);if(!st)return;
    if(e.target.name==='pickup')setCustom(box);
    if(e.target.name==='photo'){
      const files=[...e.target.files];e.target.value='';
      st.pending=st.pending.then(()=>addPhotos(box,files));return;
    }
    if(requiredFields.includes(e.target.name) && e.target.getAttribute('aria-invalid')==='true')error(box,e.target.name,problem(box,e.target.name));
    if(e.target.name==='status'&&box.elements.photo.hasAttribute('aria-invalid'))error(box,'photo',problem(box,'photo'));
  });
  document.addEventListener('input',e=>{
    const box=e.target.closest('form[data-form="sell"]');if(!box||e.target.name==='photo')return;
    if(e.target.name==='description'){updateCounter(box);return;}
    if(requiredFields.includes(e.target.name)&&e.target.hasAttribute('aria-invalid'))error(box,e.target.name,problem(box,e.target.name));
  });
  document.addEventListener('click',e=>{
    const choice=e.target.closest('[data-gallery]');
    if(choice){
      const gallery=choice.closest('.product-gallery');
      gallery.querySelectorAll('[data-gallery]').forEach(b=>b.setAttribute('aria-pressed',String(b===choice)));
      const hero=gallery.querySelector('.gallery-main img');hero.dataset.productImage=choice.dataset.gallery;load(hero);return;
    }
    const remove=e.target.closest('[data-remove-image]');if(!remove)return;
    const box=remove.closest('form'),state=states.get(box);if(state.loading)return;
    const index=state.photos.findIndex(f=>f.key===remove.dataset.removeImage);
    if(index<0)return;
    const [file]=state.photos.splice(index,1);
    if(file.path&&!file.existing)void cleanup([file.path]);
    drawPhotos(box);error(box,'photo',problem(box,'photo'));Feedback.notice('Photo removed from this selection.');
  });
  async function publish(box){
    const st=states.get(box);if(!st)return;
    await st.pending;
    const bad=[];
    for(const name of requiredFields){const message=problem(box,name);error(box,name,message);if(message)bad.push(name);}
    if(bad.length){box.elements[bad[0]].focus();Feedback.notice('Check the highlighted fields.','error');return;}
    const data=Object.fromEntries(['name','description','category','condition','campus','course','semester','price','pickup','status'].map(k=>[k,box.elements[k].value.trim()]));
    data.pickup_custom=data.pickup===custom;if(data.pickup_custom)data.pickup=box.elements.pickupText.value.trim();
    if(st.item){data.id=st.item.id;data.revision=Number(box.dataset.revision);}else data.new_id=box.dataset.target;
    const enabled=[...box.elements].filter(c=>!c.disabled);enabled.forEach(c=>c.disabled=true);st.loading=true;
    const progress=box.querySelector('.editor-status');
    try{
      for(let i=0;i<st.photos.length;i++){
        const f=st.photos[i];if(f.path)continue;
        progress.textContent='Uploading photo '+(i+1)+' of '+st.photos.length+'…';
        try{f.path=(await service('upload',{item:box.dataset.target,upload:f.key,image:f.preview})).path;}
        catch(e){error(box,'photo',humanError(e));throw e;}
      }
      data.photos=st.photos.map(f=>f.path);
      progress.textContent='Saving listing…';
      const result=await change('sell',data);
      if(st.item)await cleanup();else void cleanup();
      Feedback.go(href('listing',result.id),st.item?'Listing updated.':data.status==='Inactive'?'Inactive listing saved.':'Your listing is live.');
    }finally{st.loading=false;enabled.forEach(c=>c.disabled=false);progress.textContent='';}
  }
  return {editor,mount,publish,picture,load,gallery,cleanup};
})();
