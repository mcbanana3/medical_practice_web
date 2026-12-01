import assert from "node:assert/strict";
import fs from "node:fs/promises";
import {createServer} from "vite";
import React from "react";
import {renderToString} from "react-dom/server";
import {StaticRouter} from "react-router-dom/server.js";
import {staffPermissions,workspaceHome} from "../shared/staff-permissions.js";
const vite=await createServer({server:{middlewareMode:true},appType:"custom"});
try {
 const {StaffRoutes}=await vite.ssrLoadModule("/src/staff/StaffApp.jsx");
 const {StaffContext,AppointmentTable}=await vite.ssrLoadModule("/src/staff/ui.jsx");
 const {Value}=await vite.ssrLoadModule("/src/staff/ui.jsx");
 const structuredDetails=renderToString(React.createElement(Value,{value:{medicalHistory:[{conditionName:"Synthetic example",recorded_date:"2026-12-01"}]}}));
 assert.ok(structuredDetails.includes("medical History"));assert.ok(structuredDetails.includes("condition Name"));assert.ok(structuredDetails.includes("recorded date"));assert.ok(structuredDetails.includes("Synthetic example"));assert.ok(!structuredDetails.includes("[object Object]"));
 console.log("PASS structured patient details and readable field labels");
 const options={clinicTimeZone:"America/Chicago",pairs:[],types:[],minDate:"2026-11-26",maxDate:"2026-12-26"};
 for(const [role,route,expected] of [
  ["administrator","/admin","Welcome"],["scheduler","/staff","Welcome"],
  ["administrator","/staff/patients","Patient directory"],
  ["administrator","/staff","Welcome"],
  ["administrator","/staff/appointments","Appointment request queue"],
  ["administrator","/staff/reviews","Review moderation"],
  ["administrator","/admin/access","Staff accounts"],["administrator","/admin/blacklist","Patient profiles &amp; blacklist"],["scheduler","/staff/reviews","Review moderation"],
  ["scheduler","/staff/patients","Access unavailable"],["scheduler","/staff/availability","Access unavailable"],
  ["scheduler","/admin/patients","Page unavailable"]
 ]) {
  const session={name:"Synthetic team member",grants:[{role,locationId:1,providerId:1}]};
  const value={session,options,basePath:route.startsWith("/admin") && role==="administrator"?"/admin":"/staff",can:p=>staffPermissions[role].includes(p),pairsFor:()=>[],endSession:()=>{},askLogout:()=>{}};
  const html=renderToString(React.createElement(StaticRouter,{location:route},React.createElement(StaffContext.Provider,{value},React.createElement(StaffRoutes))));
  assert.ok(html.includes(expected),role+" "+route+" expected "+expected);
  if(role==="scheduler")assert.ok(!html.includes("Patient-reported medical information"));
  console.log("PASS "+role+" "+route);
 }
 const {LocalAuthPage}=await vite.ssrLoadModule("/src/staff/LocalAuth.jsx");
 for(const path of ["login","forgot-password","reset-password","activate","recover","verify-email"]) {
  const html=renderToString(React.createElement(StaticRouter,{location:"/staff/"+path},React.createElement(LocalAuthPage,{onLogin:async()=>{},signedIn:false})));
  assert.ok(html.includes("staff-auth-shell"));assert.ok(html.includes('id="staff-auth-title"'));
  if(path==="login"){assert.ok(html.includes('aria-label="Show password"'));assert.ok(html.includes('autoComplete="username"'));}
  if(["activate","reset-password","recover"].includes(path))assert.ok(html.includes("Confirm new password"));
  console.log("PASS shared team auth /staff/"+path);
 }
 for(const path of ["login","forgot-password","reset-password","activate","recover","verify-email"]) {
  const html=renderToString(React.createElement(StaticRouter,{location:"/admin/"+path},React.createElement(LocalAuthPage,{onLogin:async()=>{},signedIn:false})));
  assert.ok(html.includes("staff-auth-scene--admin"));assert.ok(html.includes("Admin portal"));
  if(path==="login")assert.ok(html.includes("Administrator sign in."));
  console.log("PASS administrator auth /admin/"+path);
 }
 const {BookingSettingsPanel}=await vite.ssrLoadModule("/src/staff/Dashboard.jsx");
 const settingsHtml=renderToString(React.createElement(StaticRouter,{location:"/admin"},React.createElement(BookingSettingsPanel,{data:{appointmentMinutes:30,horizonDays:60,version:1},reload:()=>{}})));
 for(const text of ["How long is each appointment?","How many days ahead can patients book?","Save booking settings","30-minute appointments","Existing appointments keep"])assert.ok(settingsHtml.replace(/<!--.*?-->/g,"").includes(text),text);
 assert.ok(settingsHtml.includes('max="365"'));assert.ok(settingsHtml.includes('value="30" selected=""'));
 console.log("PASS doctor-friendly booking settings");
 const {DayEditor,MonthGrid}=await vite.ssrLoadModule("/src/staff/BookingCalendar.jsx");
 const calendarData={date:"2026-12-03",hash:"a".repeat(64),closed:false,clinicTimeZone:"America/Chicago",bookings:[{reference:"b".repeat(32),name:"Synthetic Patient",startsAt:"2026-12-03T15:00:00Z",endsAt:"2026-12-03T15:30:00Z",status:"approved"}],slots:Array.from({length:8},(_,i)=>({startsAt:new Date(Date.UTC(2026,11,3,15,i*30)).toISOString(),endsAt:new Date(Date.UTC(2026,11,3,15,(i+1)*30)).toISOString(),blocked:i===3}))};
 calendarData.blocks=calendarData.slots.filter(slot=>slot.blocked);
 const monthHtml=renderToString(React.createElement(MonthGrid,{month:"2026-12",today:"2026-12-03",last:"2026-12-28",date:"2026-12-07",data:{days:[{date:"2026-12-05",closed:true},{date:"2026-12-06",closed:true}],blocks:[{date:"2026-12-09"}]},choose:()=>{}}));
 assert.ok(monthHtml.includes('doctor-date--closed'));assert.ok(monthHtml.includes('doctor-date--partial'));assert.ok(monthHtml.includes('doctor-date--open'));assert.ok(monthHtml.includes('aria-current="date"'));assert.ok(monthHtml.includes('Selected date'));assert.ok(monthHtml.includes('Wednesday, December 9, 2026, Limited'));
 console.log("PASS calendar date states and accessible labels");
 const dayHtml=renderToString(React.createElement(StaticRouter,{location:"/admin/availability"},React.createElement(DayEditor,{data:calendarData,pair:{locationId:1,providerId:1},onDirty:()=>{},reload:()=>{},saved:()=>{}})));
 assert.ok(dayHtml.includes("Close this whole day"));assert.ok(dayHtml.includes("Save availability"));assert.ok(!dayHtml.includes("<details"));assert.ok(dayHtml.includes("Synthetic Patient"));assert.ok(dayHtml.includes("doctor-slot--booked"));assert.equal((dayHtml.match(/type="checkbox"/g)||[]).length,9);
 console.log("PASS doctor calendar slots and booked patient details");
 if(process.argv.includes("--preview")) {
  const css=(await fs.readdir("dist/assets")).filter(n=>n.endsWith(".css")).map(n=>'<link rel="stylesheet" href="/assets/'+n+'">').join("");
  await fs.writeFile("dist/calendar-layout-preview.html",'<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+css+'</head><body><div class="staff staff--workspace"><main class="staff-main"><div class="workspace-content"><h1>Choose when patients can book</h1>'+settingsHtml+'<div class="doctor-calendar-layout"><section class="staff-panel doctor-month"><div class="doctor-month-heading"><h2>December 2026</h2></div>'+monthHtml+'</section><section class="staff-panel doctor-day">'+dayHtml+'</section></div></div></main></div></body></html>');
 }
 const item={reference:"a".repeat(32),patient:{name:"Synthetic Patient",email:"synthetic-patient@example.test",phone:"+1 (432) 337-0555",reason:"Synthetic layout verification only. A longer visit reason checks wrapping in the appointment list."},startsAt:"2026-12-03T15:00:00Z",endsAt:"2026-12-03T15:30:00Z",status:"pending"};
 const table=renderToString(React.createElement(StaticRouter,{location:"/admin"},React.createElement(StaffContext.Provider,{value:{basePath:"/admin"}},React.createElement(AppointmentTable,{items:[item],zone:"America/Chicago"}))));
 assert.ok(table.includes("Synthetic Patient"));assert.ok(table.includes("synthetic-patient@example.test"));assert.ok(!table.includes("Location / provider"));assert.ok(table.includes("/admin/requests/"));
 console.log("PASS patient-first appointment table");
 const {default:WorkspaceShell}=await vite.ssrLoadModule("/src/staff/WorkspaceShell.jsx");
 const {DashboardWelcome,DashboardMetrics,PendingRequests}=await vite.ssrLoadModule("/src/staff/Dashboard.jsx");
 for(const [role,basePath] of [["administrator","/admin"],["administrator","/staff"],["scheduler","/staff"]]) {
  const session={name:"Synthetic team member",grants:[{role,locationId:1,providerId:1}]};
  const admin=basePath==="/admin";
  const value={session,options,basePath,can:p=>staffPermissions[role].includes(p),pairsFor:()=>[]};
  const summary={todayDate:"2026-11-26",pending:3,today:4,upcoming:7,reviews:2,patients:role==="administrator"?12:null,clinicTimeZone:"America/Chicago"};
  const dashboard=React.createElement("section",{className:"workspace-dashboard"},
    React.createElement(DashboardWelcome,{session,basePath,onRefresh:()=>{}}),
    !admin && React.createElement(DashboardMetrics,{data:summary,basePath}),
    !admin && React.createElement(PendingRequests,{data:{total:3,items:[item,{...item,reference:"b".repeat(32),patient:{...item.patient,name:"Synthetic Second Patient",reason:"Synthetic follow-up appointment."}}],clinicTimeZone:"America/Chicago"},basePath}));
  const html=renderToString(React.createElement(StaticRouter,{location:basePath},React.createElement(StaffContext.Provider,{value},React.createElement(WorkspaceShell,{onLogout:()=>{}},dashboard))));
  assert.ok(html.includes("workspace-sidebar"));assert.equal(html.includes(basePath+"/appointments"),!admin);
  assert.ok(html.includes(admin?'href="/staff"':'href="/staff/appointments"'));
  assert.equal(html.includes('href="/admin/patients"'),false);
  assert.equal(html.includes(basePath+"/access"),admin);
  assert.equal(html.includes('href="/admin/practice"'),false);
  assert.equal(html.includes('href="/admin/blacklist"'),admin);
  assert.ok(html.includes('aria-expanded="false"'));assert.ok(html.includes('aria-current="page"'));
  if(role==="administrator" && !admin) {
   assert.ok(html.includes('href="/admin"'));assert.ok(html.includes('href="/staff/patients"'));assert.ok(html.includes('href="/staff/reviews"'));
  }
  console.log("PASS "+role+" "+basePath+" workspace navigation and dashboard");
  if(process.argv.includes("--preview")) {
    const cssLinks=(await fs.readdir("dist/assets")).filter(name=>name.endsWith(".css")).map(name=>'<link rel="stylesheet" href="/assets/'+name+'">').join("");
    await fs.writeFile("dist/"+(role==="administrator"?"admin":"staff")+"-layout-preview.html",`<!doctype html><html><head><meta charset="UTF-8"><meta name="robots" content="noindex,nofollow"><meta name="viewport" content="width=device-width,initial-scale=1">${cssLinks}<title>Synthetic ${role} layout check</title></head><body><div class="staff staff--workspace"><main class="staff-main">${html}</main></div></body></html>`);
  }
 }

} finally {await vite.close();}
