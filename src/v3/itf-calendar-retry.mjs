// Retry only a failed calendar page. Successful pages are consumed exactly once.
export async function requestCalendarPage(url,{request,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),onRetry=()=>{},delays=[5000,15000,30000]}={}){
 for(let attempt=0;;attempt++){
  let response,error;
  try{
   response=await request(url);
   if(response?.ok&&Array.isArray(response.json?.items))return response;
   error=new Error(`invalid_calendar_api_response_${response?.status??'unknown'}`);
  }catch(e){error=e instanceof Error?e:new Error(String(e));}
  const diagnostic={attempt:attempt+1,status:response?.status??null,responseKind:response?.responseKind||'unknown',contentType:response?.contentType||'',error:error.message};
  if(response?.incapsula===true||response?.responseKind==='incapsula_challenge'||attempt>=delays.length){Object.assign(error,{calendarDiagnostic:diagnostic});throw error;}
  await onRetry({...diagnostic,delayMs:delays[attempt]});
  await sleep(delays[attempt]);
 }
}
