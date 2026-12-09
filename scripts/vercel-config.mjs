export function vercelConfig(apiOrigin) {
 const api=new URL(apiOrigin);
 if(api.protocol!=="https:" || api.username || api.password || api.pathname!=="/" || api.search || api.hash || ["localhost","127.0.0.1"].includes(api.hostname)) {
  throw new Error("Use the public HTTPS API origin, without a path or credentials.");
 }
 return {
  $schema:"https://openapi.vercel.sh/vercel.json",
  framework:"vite",buildCommand:"npm run build",outputDirectory:"dist",
  rewrites:[
   {source:"/api/:path*",destination:api.origin+"/api/:path*"},
   ...["staff","admin","portal"].map(prefix=>({source:`/${prefix}/:path*`,destination:"/index.html"}))
  ],
  headers:[
   {source:"/(.*)",headers:[{key:"X-Robots-Tag",value:"noindex, nofollow, noarchive"}]},
   {source:"/api/:path*",headers:[{key:"Cache-Control",value:"private, no-store"}]},
   ...["staff","admin","portal"].map(prefix=>({source:`/${prefix}/:path*`,headers:[{key:"Cache-Control",value:"private, no-store"}]}))
  ]
 };
}
