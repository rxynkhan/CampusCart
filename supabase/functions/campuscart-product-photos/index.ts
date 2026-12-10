import jpeg from "npm:jpeg-js@0.4.4";
import { admin, Fault, identity, serve } from "../_shared/account.ts";
import { cleanListingPhotos, listingBucket } from "../_shared/media.ts";

const uid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function productImage(input:unknown):Uint8Array {
  const prefix="data:image/jpeg;base64,";
  if(typeof input!=="string" || !input.startsWith(prefix) || input.length>350000)throw new Fault(400,"Choose a valid product photograph.");
  try {
    const raw=atob(input.slice(prefix.length));
    const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
    if(bytes[0]!==255 || bytes[1]!==216 || bytes.at(-2)!==255 || bytes.at(-1)!==217)throw Error();
    const picture=jpeg.decode(bytes,{useTArray:true,tolerantDecoding:false,maxResolutionInMP:1,maxMemoryUsageInMB:40});
    if(!picture.width || !picture.height || picture.width>1024 || picture.height>1024)throw Error();
    // Copy pixels into a fresh JPEG. Drop EXIF, coordinates, comments and any trailing input data.
    const encoded=jpeg.encode({width:picture.width,height:picture.height,data:picture.data},78).data;
    if(encoded.length>524288)throw Error();
    return new Uint8Array(encoded);
  }catch{throw new Fault(400,"That file could not be read as a product photo. Choose a JPEG, PNG or WebP image.");}
}

serve(async(req,p)=>{
  const user=await identity(req);
  if(p.action==="cleanup"){
    const abandon=Array.isArray(p.abandon)?p.abandon:[];
    if(abandon.length>4||abandon.some(x=>typeof x!=="string"||x.length>90))throw new Fault(400,"Invalid photo selection.");
    await cleanListingPhotos(user.id,false,abandon);return {saved:true};
  }
  const target=String(p.item||""),id=String(p.upload||"");
  if(p.action!=="upload"||(!uid.test(target)&&!/^P00[1-6]$/.test(target))||!uid.test(id))throw new Fault(400,"Invalid listing or photo reference.");
  const bytes=productImage(p.image);
  const staged=await admin.rpc("cc_stage_photo",{person:user.id,target_item:target,upload_id:id});
  if(staged.error)throw new Fault(409,staged.error.code==="P0001"?staged.error.message:"This upload could not be started.");
  const {path,state}=staged.data;
  if(state==="ready"||state==="attached")return {path};
  const uploaded=await admin.storage.from(listingBucket).upload(path,bytes,{contentType:"image/jpeg",cacheControl:"0",upsert:false});
  if(uploaded.error && !/already exists|duplicate/i.test(uploaded.error.message))throw new Fault(503,"The photo could not be uploaded. Please retry.");
  const ready=await admin.rpc("cc_photo_ready",{person:user.id,object_path:path});
  if(ready.error)throw new Fault(503,"Could not confirm this upload. Retry with the same photo.");
  if(!ready.data){
    // A concurrent account deletion or cancelled draft can retire this unique object while it is in flight.
    await admin.storage.from(listingBucket).remove([path]);
    throw new Fault(409,"This upload expired. Select the photo again.");
  }
  return {path};
},360000);
