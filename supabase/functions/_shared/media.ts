import { admin, Fault } from "./account.ts";

export const listingBucket = "campuscart-listings";
export async function cleanListingPhotos(person:string,closing=false,abandon:string[]=[]):Promise<number> {
  const result=await admin.rpc("cc_media_cleanup",{person,closing,abandon});
  if(result.error)throw new Fault(503,"Photo cleanup could not finish. Please retry.");
  const paths:string[]=result.data||[];
  if(!paths.length)return 0;
  const removed=await admin.storage.from(listingBucket).remove(paths);
  if(removed.error)throw new Fault(503,"Photo cleanup could not finish. Please retry.");
  const done=await admin.rpc("cc_media_cleaned",{paths});
  if(done.error)throw new Fault(503,"Photo cleanup could not finish. Please retry.");
  return paths.length;
}
