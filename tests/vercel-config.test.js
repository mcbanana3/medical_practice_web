import test from "node:test";
import assert from "node:assert/strict";
import {vercelConfig} from "../scripts/vercel-config.mjs";
test("demo deployment proxies the API before private-route fallbacks and disables indexing",()=>{
 const config=vercelConfig("https://demo-api.example.com");
 assert.deepEqual(config.rewrites[0],{source:"/api/:path*",destination:"https://demo-api.example.com/api/:path*"});
 assert.equal(config.rewrites.length,4);
 assert.ok(config.headers[0].headers[0].value.includes("noindex"));
 assert.ok(!config.rewrites.some(r=>r.source==="/:path*"));
});
test("deployment rejects insecure API URLs and embedded secrets",()=>{
 for(const origin of ["http://localhost:3001","https://user:secret@example.com","https://example.com/api","https://example.com?key=secret"]){assert.throws(()=>vercelConfig(origin));}
});
