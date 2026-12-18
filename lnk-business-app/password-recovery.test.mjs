import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('password recovery requires recovery authorization, validates passwords, and returns to login', async () => {
 const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
 const start = html.indexOf('const recoveryLink=');
 const end = html.indexOf("$('#auth-form').addEventListener", start);
 assert.ok(start >= 0 && end > start);
 const elements = new Map();
 const $ = id => {
   if (!elements.has(id)) {
     const classes = new Set();
     elements.set(id, { value:'', classList:{add(x){classes.add(x)},remove(x){classes.delete(x)},contains(x){return classes.has(x)}},reportValidity:()=>true,reset(){},addEventListener(event,fn){this[event]=fn}});
   }
   return elements.get(id);
 };
 const state = {authMode:'login'};
 const location = {origin:'https://app.lnkbusiness.eu',search:'?reset=1',hash:'',pathname:'/'};
 let sends=0,updates=0,signouts=0;
 const supa={auth:{
   resetPasswordForEmail:async(email,opt)=>{assert.equal(email,'qa@example.test');assert.equal(opt.redirectTo,'https://app.lnkbusiness.eu/?reset=1');sends++;return{}},
   updateUser:async({password})=>{assert.equal(password,'password123');updates++;return{}},
   signOut:async()=>{signouts++;return{}}
 }};
 const context={$, state, location, history:{replaceState(){}}, supa, URLSearchParams, toggleAuth(){}};
 runInNewContext("$('#auth-switch').onclick=toggleAuth;\n"+html.slice(start,end)+"\nglobalThis.testAuthorize=()=>showRecovery(true);globalThis.isPending=()=>recoveryPending;",context);
 assert.equal($('#recovery-submit').disabled,true);
 await $('#recovery-form').submit({preventDefault(){}});
 assert.equal(updates,0);
 context.testAuthorize();
 $('#new-password').value='password123';
 $('#confirm-password').value='wrongpass';
 await $('#recovery-form').submit({preventDefault(){}});
 assert.equal(updates,0);
 $('#confirm-password').value='password123';
 await $('#recovery-form').submit({preventDefault(){}});
 assert.equal(updates,1);
 assert.equal(signouts,1);
 assert.equal(context.isPending(),false);
 $('#auth-email').value='qa@example.test';
 await $('#auth-forgot').onclick();
 assert.equal(sends,1);
});
