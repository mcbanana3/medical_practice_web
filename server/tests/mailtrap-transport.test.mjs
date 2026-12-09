import test from "node:test";
import assert from "node:assert/strict";
import {createMailtrapTransport} from "../src/mailtrap-transport.mjs";
test("sandbox transport sends text, HTML and message IDs over authenticated HTTPS",async()=>{
 let called;
 const transport=createMailtrapTransport({apiToken:"synthetic-token",inboxId:"123",fetchImpl:async(url,options)=>{called={url,options};return {ok:true,json:async()=>({success:true,message_ids:["accepted"]})};}});
 const result=await transport.sendMail({from:"demo@example.test",to:"patient@example.test",subject:"Test",text:"Synthetic text",html:"<p>Synthetic text</p>",messageId:"<synthetic@example.test>"});
 assert.equal(called.url,"https://sandbox.api.mailtrap.io/api/send/123");
 assert.equal(called.options.headers.Authorization,"Bearer synthetic-token");assert.equal(called.options.redirect,"error");
 const body=JSON.parse(called.options.body);assert.equal(body.to[0].email,"patient@example.test");assert.equal(body.html,"<p>Synthetic text</p>");assert.equal(body.headers["Message-ID"],"<synthetic@example.test>");
 assert.equal(result.messageId,"accepted");
});
test("sandbox failures propagate for outbox retry without leaking provider response data",async()=>{
 for(const response of [{ok:false,json:async()=>({errors:["private"]})},{ok:true,json:async()=>({success:false})}]){
  const transport=createMailtrapTransport({apiToken:"synthetic-token",inboxId:"123",fetchImpl:async()=>response});
  await assert.rejects(()=>transport.sendMail({from:"a@example.test",to:"b@example.test",subject:"Test",text:"Test"}),/^Error: MAILTRAP_SANDBOX_DELIVERY_FAILED$/);
 }
 assert.throws(()=>createMailtrapTransport({apiToken:"token",inboxId:"../other"}));
});
