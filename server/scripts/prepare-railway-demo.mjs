import fs from "node:fs/promises";
import dotenv from "dotenv";

const values={};
for(const name of [".env",".env.auth",".env.staff"]){
 const parsed=dotenv.parse(await fs.readFile(new URL("../"+name,import.meta.url)));
 for(const [key,value] of Object.entries(parsed)) if(!(key in values)) values[key]=value;
}
Object.assign(values,{
 NODE_ENV:"production",PORT:"3001",
 FRONTEND_ORIGIN:"https://medical-practice-web.vercel.app",
 DEV_FIXTURES:"false",
 DB_HOST:"mysql-20da191a-yalavarthiaryan068-e822.c.aivencloud.com",
 DB_PORT:"13701",DB_NAME:"defaultdb",DB_USER:"avnadmin",DB_PASSWORD:"",
 DB_TLS:"true",DB_CA_FILE:"",DB_CA_PEM:"",DB_POOL_SIZE:"5",
 RECAPTCHA_ALLOWED_HOSTS:"medical-practice-web.vercel.app",
 SMTP_URL:"",EMAIL_FROM:"demo@harikathummalamd.com",
 ADMIN_NOTIFICATION_EMAIL:"demo@harikathummalamd.com",
 MESSAGE_ID_DOMAIN:"harikathummalamd.com",STAFF_LOCAL_ENABLED:"true"
});
for(const key of ["DATA_ENCRYPTION_KEY","HMAC_KEY"]){
 if(!values[key]) throw new Error("Missing local "+key+"; no template written.");
}
const output=new URL("../../local-test-data/railway-demo.env",import.meta.url);
const content=[
 "# PRIVATE: contains existing encryption keys. Paste only into Railway backend variables.",
 "# Fill DB_PASSWORD, DB_CA_PEM, SMTP_URL before deployment.",
 "# Confirm RECAPTCHA_SECRET matches the public Vercel site key.",
 ...Object.entries(values).map(([key,value])=>key+"="+JSON.stringify(value)),""
].join("\n");
await fs.writeFile(output,content,{flag:"wx"});
console.log("Prepared local-test-data/railway-demo.env. Secret values were not printed.");
console.log("Fill the cloud database password, CA certificate, and hosted SMTP sandbox settings in Railway.");
