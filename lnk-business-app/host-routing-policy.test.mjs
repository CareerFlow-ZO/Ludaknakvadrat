import {test} from 'node:test';import assert from 'node:assert/strict';import {routeHost} from './host-routing-policy.mjs';
test('separate roots',()=>{assert.equal(routeHost('lnkbusiness.eu').route,'/launch-preview.html');assert.equal(routeHost('app.lnkbusiness.eu').route,'/onboarding-staging.html');assert.equal(routeHost('accounting.lnkbusiness.eu').route,'accounting-project')});
test('admin always blocked',()=>{for(const p of ['/','/login','/workspace.html','/api'])assert.equal(routeHost('admin.lnkbusiness.eu',p).status,403)});
test('api always blocked',()=>{for(const p of ['/','/health','/v1/invoices'])assert.equal(routeHost('api.lnkbusiness.eu',p).status,503)});
test('unknown host fails closed',()=>{assert.equal(routeHost('evil.example').status,404);assert.equal(routeHost('admin.lnkbusiness.eu.evil.example').status,404)});
