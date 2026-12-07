// Server-only ePoslovanje v2 sandbox adapter. No live host or write endpoints.
const BASE='https://test.eposlovanje.hr';
export function createHrSandboxClient({apiKey,fetchImpl=globalThis.fetch}={}){
 if(typeof apiKey!=='string'||!apiKey.trim()||/[\r\n]/.test(apiKey))throw new Error('SANDBOX_KEY_REQUIRED');
 if(typeof fetchImpl!=='function')throw new Error('FETCH_REQUIRED');
 async function get(path){
  const response=await fetchImpl(BASE+path,{method:'GET',headers:{Authorization:apiKey,Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error('PROVIDER_HTTP_'+response.status);
  return response.json();
 }
 function idPath(id){if(typeof id!=='string'||! /^[A-Za-z0-9_-]{1,128}$/.test(id))throw new Error('INVALID_DOCUMENT_ID');return encodeURIComponent(id);}
 return Object.freeze({
  ping:()=>get('/api/v2/ping'),
  companyInfo:()=>get('/api/v2/company/info'),
  incoming:()=>get('/api/v2/document/incoming'),
  outgoing:()=>get('/api/v2/document/outgoing'),
  status:id=>get('/api/v2/document/status/'+idPath(id)),
  document:id=>get('/api/v2/document/get/'+idPath(id)),
  transmission:'blocked',
 });
}
