import fs from "node:fs/promises";
import {vercelConfig} from "./vercel-config.mjs";
const origin=process.argv[2];
if(!origin)throw new Error("Usage: node scripts/configure-vercel.mjs https://YOUR-API-HOST");
const config=vercelConfig(origin);
await fs.writeFile(new URL("../vercel.json",import.meta.url),JSON.stringify(config,null,2)+"\n");
console.log("Wrote demo vercel.json. Keep VITE_API_BASE_URL empty; set VITE_PUBLIC_INDEXING=false in Vercel.");
