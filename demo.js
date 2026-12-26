"use strict";
/* The online demo: answers the page's questions from saved files instead of the engine. Nothing is ever sent anywhere. */
const unzip = async f => { const r = await fetch("data/" + f); if (!r.ok) throw Error("The example could not be loaded. Please reload the page."); if (!window.DecompressionStream) throw Error("This browser is too old for the demo. Please update it."); return new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(); };
window.demoAsk = async path => {
  const u = new URL(path, location.origin), q = u.searchParams;
  if (u.pathname === "/api/case") return (await fetch("data/case.json")).json();
  if (u.pathname === "/api/volume") return unzip(q.get("v") + ".bin");
  if (u.pathname === "/api/mesh") return unzip(q.get("m") + ".mesh.bin");
  if (u.pathname === "/api/cases") return [];
  if (u.pathname === "/api/job") return { state: "none" };
  return { ok: true };
};
addEventListener("load", () => openCase("demo").then(() => { if (!R) { document.querySelector("#hello h2").textContent = document.querySelector("#side").textContent; document.querySelector("#hello p").textContent = ""; } document.querySelector("#panel").scrollTop = 0; }));
