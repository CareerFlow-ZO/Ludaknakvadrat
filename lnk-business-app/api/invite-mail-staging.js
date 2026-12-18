// Test invite email: one configured test mailbox, no arbitrary bulk mail.
const H=require('../stripe-staging-server.cjs');
module.exports=async function(req,res){
 res.setHeader('Cache-Control','no-store');const fail=(code,error)=>res.status(code).json({error});
 if(req.method!=='POST')return fail(405,'Method not allowed');
 const key=process.env.LNK_RESEND_SEND_KEY,recipient=process.env.LNK_INVITE_TEST_RECIPIENT?.toLowerCase();
 if(process.env.VERCEL_ENV!=='preview'||process.env.LNK_RESEND_STAGING_ENABLED!=='true'||!key||!recipient)return fail(503,'Testna e-pošta ni aktivirana.');
 const b=req.body;if(!H.uuid(b?.tenant)||!H.uuid(b?.invite))return fail(400,'Neveljavna zahteva.');
 const auth=req.headers.authorization;
 try{
 const u=await H.user(auth);if(!u)return fail(401,'Prijava je obvezna.');
 const response=await fetch('https://hcunktpmkwrdmtksbqfo.supabase.co/rest/v1/rpc/lnk_ws_owner_invites',{method:'POST',headers:{apikey:'sb_publishable_JERB9KNi26aKNEluTovFdg_4bgrIxoz',Authorization:auth,'Content-Type':'application/json'},body:JSON.stringify({p_tenant:b.tenant}),signal:AbortSignal.timeout(8000)});
 if(!response.ok)return fail(403,'Dostop ni dovoljen.');
 const data=await response.json(),invite=data.find(i=>i.id===b.invite);
 if(!invite||invite.accepted_at||invite.revoked_at||Date.parse(invite.expires_at)<=Date.now()||invite.email.toLowerCase()!==recipient)return fail(403,'Testno vabilo mora biti aktivno in naslovljeno na potrjen testni e-poštni naslov.');
 const roles={member:'sodelavec',accountant:'računovodja',viewer:'samo ogled',client:'stranka'};
 const role=roles[invite.role];if(!role)return fail(400,'Neveljavna vloga.');
 const result=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':'lnk-staging-invite-'+invite.id},body:JSON.stringify({from:'LNK BUSINESS <support@lnkdigital.com>',to:[recipient],subject:'LNK BUSINESS – TEST vabilo',text:'Prejeli ste testno vabilo v LNK BUSINESS. Vloga: '+role+'.\n\nOdprite '+H.ORIGIN+'/onboarding-staging.html in se prijavite s tem e-poštnim naslovom. Vabilo sprejmite v razdelku Prejeta vabila. Velja sedem dni. To je testno okolje, brez dejanskih računov ali plačil.\n\nČe vabila ne pričakujete, ga prezrite.'}),signal:AbortSignal.timeout(10000)});
 if(!result.ok){console.warn('Resend staging status '+result.status);return fail(502,'Dostava testne e-pošte ni uspela.');}
 const sent=await result.json();return res.status(200).json({accepted:typeof sent.id==='string'});
 }catch{return fail(502,'Testna e-pošta ni na voljo.');}
};