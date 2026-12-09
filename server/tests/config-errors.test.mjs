import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
test("production startup reports failing field names without revealing secrets",()=>{
 const result=spawnSync(process.execPath,["--input-type=module","-e","await import('./src/config.mjs')"],{
  cwd:fileURLToPath(new URL("../",import.meta.url)),encoding:"utf8",timeout:10000,
  env:{...process.env,NODE_ENV:"production",MAIL_PROVIDER:"smtp",SMTP_URL:"smtp://private-user:private-password@example.com:587",DEV_FIXTURES:"true",PRACTICE_CONFIG_VERIFIED:"false",MINIMUM_IDENTITY_FIELDS_APPROVED:"false",DB_TLS:"false",FRONTEND_ORIGIN:"http://localhost:5173",PUBLIC_SUPPORT_CONTACT:"[PLACEHOLDER: support]",EMAIL_FROM:"sender@example.test",ADMIN_NOTIFICATION_EMAIL:"admin@example.test",RECAPTCHA_ALLOWED_HOSTS:"localhost,127.0.0.1"}
 });
 assert.notEqual(result.status,0);
 for(const name of ["DEV_FIXTURES","PRACTICE_CONFIG_VERIFIED","MINIMUM_IDENTITY_FIELDS_APPROVED","DB_TLS","FRONTEND_ORIGIN","PUBLIC_SUPPORT_CONTACT","EMAIL_FROM","ADMIN_NOTIFICATION_EMAIL","RECAPTCHA_ALLOWED_HOSTS"]) assert.ok(result.stderr.includes(name),name);
 assert.ok(!result.stderr.includes("private-password"));assert.ok(!result.stderr.includes(process.env.DATA_ENCRYPTION_KEY));
});
