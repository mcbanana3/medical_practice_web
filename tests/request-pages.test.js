import test from 'node:test';
import assert from 'node:assert/strict';
import {loadRequestPages} from '../src/staff/request-pages.js';

test('calendar loads all approved pages and preserves date and search filters',async()=>{
 const calls=[],controller=new AbortController();
 const data=await loadRequestPages('/requests?status=approved&from=2026-12-01&to=2026-12-07&q=test%40example.test',async(path,options)=>{
  calls.push(path);assert.equal(options.signal,controller.signal);
  return calls.length===1?{items:[{reference:'a'}],total:2,nextOffset:50}:{items:[{reference:'b'}],total:2,nextOffset:null};
 },{signal:controller.signal});
 assert.deepEqual(data.items.map(i=>i.reference),['a','b']);assert.equal(data.nextOffset,null);
 const params=new URLSearchParams(calls[1].split('?')[1]);
 assert.equal(params.get('offset'),'50');assert.equal(params.get('status'),'approved');assert.equal(params.get('from'),'2026-12-01');assert.equal(params.get('q'),'test@example.test');
});
test('calendar reports incomplete or failed loads instead of showing a partial schedule',async()=>{
 await assert.rejects(()=>loadRequestPages('/requests',async()=>({items:[],total:2,nextOffset:null})),/complete range/);
 await assert.rejects(()=>loadRequestPages('/requests',async()=>{throw new Error('Unavailable');}),/Unavailable/);
});
