// Matches the sendMail interface used by the existing persistent outbox workers.
// Sandbox delivery captures messages; it never sends them to recipient inboxes.
export function createMailtrapTransport({apiToken,inboxId,fetchImpl=fetch}) {
 if(!apiToken || !/^\d+$/.test(inboxId)) throw new Error("Invalid Mailtrap sandbox configuration");
 return {
  async sendMail(mail) {
   const body={from:{email:mail.from},to:[{email:mail.to}],subject:mail.subject,text:mail.text,
    ...(mail.html?{html:mail.html}:{}),...(mail.messageId?{headers:{"Message-ID":mail.messageId}}:{})};
   const response=await fetchImpl(`https://sandbox.api.mailtrap.io/api/send/${inboxId}`,{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(20000),
    headers:{Authorization:`Bearer ${apiToken}`,"Content-Type":"application/json"},body:JSON.stringify(body)
   });
   // Never surface provider bodies: they may contain addresses or message content.
   if(!response.ok)throw new Error("MAILTRAP_SANDBOX_DELIVERY_FAILED");
   const result=await response.json();
   if(result.success!==true)throw new Error("MAILTRAP_SANDBOX_DELIVERY_FAILED");
   return {messageId:result.message_ids?.[0] || mail.messageId};
  },
  close() {}
 };
}
