// Load the entire selected calendar range without exposing queue pagination.
export async function loadRequestPages(path, fetchPage, options) {
  let nextPath=path, first, items=[];
  const visited=new Set();
  while(nextPath){
    if(visited.has(nextPath)) throw new Error("The calendar could not load the complete range. Please refresh.");
    visited.add(nextPath);
    const page=await fetchPage(nextPath,options);
    first ||= page;
    items.push(...page.items);
    if(page.nextOffset == null) break;
    const [route,search]=path.split("?");
    const params=new URLSearchParams(search);
    params.set("offset",String(page.nextOffset));
    nextPath=route+"?"+params;
  }
  const unique=[...new Map(items.map(item=>[item.reference,item])).values()];
  if(first.total>items.length) throw new Error("The calendar could not load the complete range. Choose a shorter date range and try again.");
  return {...first,items:unique,nextOffset:null};
}
