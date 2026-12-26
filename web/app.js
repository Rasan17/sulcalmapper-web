"use strict";
const draftId = () => [...crypto.getRandomValues(new Uint8Array(8))].map(x => x.toString(16).padStart(2, "0")).join("");
const NEED = { T1: "Needed: a detailed 3D T1 MRI of the whole head.", T2: "Optional. You can skip this.", mask: "Needed. Colour the whole tumour, on every slice where you see it." };
const GREY = [184, 184, 184], FADED = [128, 128, 133], WHITE = [242, 242, 242], SURE = { 1: [51, 204, 77], 2: [255, 191, 26], 3: [153, 153, 153] };
let D = draftId(), scan = { T1: null, T2: null }, drawing = false, undo = [], running = false, R = null, vols = {}, mode = null, one = null, turn = 0, unsaved = false;

async function ask(path, o = {}) {
  if (window.demoAsk) return window.demoAsk(path, o); // the online viewing demo has no engine behind it
  let r; try { r = await fetch(path, { method: o.post ? "POST" : "GET", body: o.body, headers: o.post ? { "X-SulcalMapper": "1", ...o.headers } : {} }); $("#lost").hidden = true; } catch { $("#lost").hidden = false; throw Error("The app has stopped. Double-click SulcalMapper Web to open it again."); }
  if (!r.ok) throw Error((await r.json().catch(() => ({}))).error || "Something went wrong. Please try again.");
  return o.raw ? r.arrayBuffer() : r.json();
}
const note = (id, t, kind = "") => { const e = $(id); e.textContent = t; e.className = "note " + kind; }, say = (t, k) => note("#msg", t, k);
const millilitres = () => { let n = 0; if (V.mask) for (const x of V.mask) n += x; return V.zoom ? n * V.zoom[0] * V.zoom[1] * V.zoom[2] / 1000 : 0; };
const outlineNote = () => note("#mask-note", `Tumour outline: ${millilitres().toFixed(1)} mL.`, "good");

/* ---------- steps 1 and 2 ---------- */
let want = "T1", wantMask = false;
document.querySelectorAll("[data-file]").forEach(b => b.onclick = () => { want = b.dataset.file; wantMask = false; const f = $("#file"); f.accept = ".nii,.gz,.nrrd"; f.value = ""; f.click(); });
document.querySelectorAll("[data-folder]").forEach(b => b.onclick = () => { want = b.dataset.folder; const f = $("#folder"); f.value = ""; f.click(); });
$("#file").onchange = e => { const f = e.target.files[0]; if (f) wantMask ? useMask(f) : useScan(want, f); };
async function useScan(k, f) {
  $(`#${k}-list`).hidden = true; note(`#${k}-note`, "Opening the scan…");
  try { await gotScan(k, await ask(`/api/scan?d=${D}&k=${k}`, { post: 1, body: f, headers: { "X-Name": encodeURIComponent(f.name) } })); } catch (e) { note(`#${k}-note`, e.message + (scan[k] ? " The scan you chose before is still in use." : ""), "bad"); }
}
async function gotScan(k, s) {
  if (k === "T1") { const g = new Uint8Array(await ask(`/api/draft/T1?d=${D}`, { raw: 1 })), had = V.mask && !R && millilitres() > 0; closeResult(); setDrawing(false); undo = []; Object.assign(V, { shape: s.shape, zoom: s.zoom, grey: g, label: null, mask: new Uint8Array(g.length), maskFill: .38, at: s.shape.map(x => x >> 1) }); unsaved = false; note("#mask-note", had ? "New scan chosen, so please outline the tumour again." : NEED.mask); arrange("four", [{ id: "axial" }, { id: "sagittal" }, { id: "coronal" }, { id: "blank", title: "The 3D picture appears here when the naming is finished" }]); }
  scan[k] = s; note(`#${k}-note`, "Chosen: " + s.name, "good");
}
$("#folder").onchange = async e => {
  const k = want, F = [...e.target.files].filter(f => !f.name.startsWith(".")), L = $(`#${k}-list`), me = ++turn; L.hidden = true; if (!F.length) return note(`#${k}-note`, "That folder is empty.", "bad");
  try {
    await ask(`/api/dicom/start?d=${D}&k=${k}`, { post: 1 }); let i = 0, done = 0;
    const one = async () => { while (i < F.length && me === turn) { const n = i++; await ask(`/api/dicom/file?d=${D}&k=${k}&n=${n}`, { post: 1, body: F[n] }); note(`#${k}-note`, `Reading the folder… ${++done} of ${F.length} files`); } };
    await Promise.all([one(), one(), one(), one()]); if (me !== turn) return; note(`#${k}-note`, "Putting the slices together…");
    const names = await ask(`/api/dicom/finish?d=${D}&k=${k}`, { post: 1 }), pick = async n => { L.hidden = true; note(`#${k}-note`, "Opening the scan…"); try { await gotScan(k, await ask(`/api/dicom/choose?d=${D}&k=${k}&n=${n}`, { post: 1 })); } catch (x) { note(`#${k}-note`, x.message, "bad"); L.hidden = names.length < 2; } };
    if (names.length === 1) return pick(0);
    note(`#${k}-note`, `This folder holds ${names.length} scans. Which one is the ${k}?`); L.replaceChildren(...names.map((n, j) => { const b = make("button", "", n); b.onclick = () => pick(j); return b; })); L.hidden = false;
  } catch (x) { note(`#${k}-note`, x.message, "bad"); }
};

/* ---------- step 3 ---------- */
function setDrawing(on) { drawing = on; V.tool = on ? "paint" : null; $("#tools").hidden = !on; $("#draw").textContent = on ? "Finished drawing" : "Draw it"; tool("paint"); moved(); }
function tool(t) { if (drawing) V.tool = t; $("#paint").setAttribute("aria-pressed", t === "paint"); $("#erase").setAttribute("aria-pressed", t === "erase"); }
$("#draw").onclick = () => {
  if (!scan.T1 || R) return note("#mask-note", R ? "This is a finished result. Press “Start again with a new scan” to outline another one." : "Please choose the T1 scan first.", "bad");
  setDrawing(!drawing); drawing ? note("#mask-note", "Hold the mouse button and paint over the tumour. The brush is a ball, so it also fills nearby slices. Scroll to move through the slices. Then press Finished drawing.") : outlineNote();
};
$("#paint").onclick = () => tool("paint"); $("#erase").onclick = () => tool("erase");
$("#brush").oninput = e => { V.brush = +e.target.value; $("#brushout").textContent = V.brush + " mm"; };
V.onstroke = w => { if (w === "start") V.step = []; else if (V.step && V.step.length) { undo.push(V.step); if (undo.length > 30) undo.shift(); V.step = null; unsaved = true; outlineNote(); if (!running) say(""); } };
$("#undo").onclick = () => { const s = undo.pop(); if (!s) return; for (const n of s) V.mask[n] ^= 1; outlineNote(); moved(); };
$("#clear").onclick = () => { const s = []; V.mask.forEach((x, n) => { if (x) { s.push(n); V.mask[n] = 0; } }); if (s.length) undo.push(s); outlineNote(); moved(); };
$("#maskfile").onclick = () => { if (!scan.T1 || R) return $("#draw").onclick(); wantMask = true; const f = $("#file"); f.accept = ".nii,.gz,.nrrd"; f.value = ""; f.click(); };
async function useMask(f) {
  note("#mask-note", "Opening the outline…");
  try {
    const a = new Uint8Array(await ask(`/api/mask?d=${D}`, { post: 1, raw: 1, body: f, headers: { "X-Name": encodeURIComponent(f.name) } })), lo = [1e9, 1e9, 1e9], hi = [-1, -1, -1], S = V.shape; if (a.length !== V.grey.length) throw Error("The outline does not match the scan."); setDrawing(false); V.mask = a; undo = [];
    a.forEach((x, n) => { if (x) [n % S[0], Math.floor(n / S[0]) % S[1], Math.floor(n / S[0] / S[1])].forEach((q, i) => { if (q < lo[i]) lo[i] = q; if (q > hi[i]) hi[i] = q; }); }); V.at = lo.map((q, i) => (q + hi[i]) >> 1); outlineNote(); say(""); moved();
  } catch (e) { note("#mask-note", e.message, "bad"); }
}

/* ---------- step 4 ---------- */
$("#go").onclick = async () => {
  if (running) return; if (R) return say("This is a finished result. Press “Start again with a new scan” to name another one.", "bad");
  if (!scan.T1) return say("Please choose the T1 scan first (step 1).", "bad"); if (millilitres() < .5) return say("Please outline the tumour first (step 3).", "bad");
  if (drawing) $("#draw").onclick(); $("#go").disabled = true; say("Starting…");
  try { await ask(`/api/run?d=${D}`, { post: 1, body: V.mask, headers: { "X-Label": encodeURIComponent($("#label").value) } }); unsaved = false; watch(); } catch (e) { $("#go").disabled = false; say(e.message, "bad"); }
};
$("#stop").onclick = () => ask("/api/stop", { post: 1 }).catch(e => say(e.message, "bad"));
const clock = s => `${Math.floor(s / 60)} min ${s % 60} s`;
async function watch() {
  running = true; $("#go").disabled = true; $("#bar").hidden = $("#stop").hidden = false;
  for (;;) {
    let j; try { j = await ask("/api/job"); } catch (e) { say(e.message, "bad"); break; }
    if (j.state === "running") { $("#bar i").style.width = j.percent + "%"; say(`Step ${j.step} of 5: ${j.what}…\nTime so far: ${clock(j.seconds)}. You can leave this running.`); await new Promise(r => setTimeout(r, 1000)); continue; }
    if (j.state === "done") { say(`Finished in ${clock(j.seconds)}.`, "good"); listCases(); if (unsaved) say(`Finished in ${clock(j.seconds)}. Your new outline is still open. The finished result is under “Earlier results”.`, "good"); else await openCase("web:" + j.case); } else if (j.state === "stopped") say("Stopped. Your scans are unchanged.", "bad"); else if (j.state === "failed") say(j.message, "bad"); break;
  }
  running = false; $("#go").disabled = false; $("#bar").hidden = $("#stop").hidden = true;
}

/* ---------- step 5 ---------- */
async function listCases() {
  const c = await ask("/api/cases").catch(() => []), box = $("#cases"); if (!c.length) return box.replaceChildren(make("p", "note", "There are no earlier results yet."));
  box.replaceChildren(...c.map(x => { const b = make("button", "", x.name); b.append(make("small", "", new Date(x.time * 1000).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) + (x.from === "first" ? ", from the first SulcalMapper app" : ""))); b.onclick = () => { if (!unsaved || confirm("Your tumour outline has not been used yet and will be lost. Open this result anyway?")) openCase(x.id); }; return b; }));
}
function closeResult() { R = null; vols = {}; mode = one = null; GL.clear(); V.label = null; $("#result").hidden = true; $("#side").textContent = "Nothing yet."; }
async function openCase(id) {
  const me = ++turn; note("#side", "Opening the result…");
  try {
    const info = await ask("/api/case?id=" + encodeURIComponent(id)), q = encodeURIComponent(id), has = info.gyri.length > 0, names = ["T1", "sulci", "confidence", "tumour", ...(has ? ["gyri_L", "gyri_R"] : [])], M = ["sulci", "confidence", "tumour", ...(has ? ["L", "R"] : [])];
    const [a, m] = await Promise.all([Promise.all(names.map(v => ask(`/api/volume?id=${q}&v=${v}`, { raw: 1 }))), Promise.all(M.map(v => ask(`/api/mesh?id=${q}&m=${v}`, { raw: 1 })))]); if (me !== turn) return;
    setDrawing(false); closeResult(); resetDraft(); R = info; names.forEach((v, i) => vols[v] = new Uint8Array(a[i])); if (has) { vols.gyri = vols.gyri_L.slice(); vols.gyri_R.forEach((x, i) => { if (x) vols.gyri[i] = x; }); delete vols.gyri_L; delete vols.gyri_R; }
    M.forEach((v, i) => GL.add(v, m[i])); GL.colour("tumour", () => WHITE); GL.colour("sulci", l => R.sulci[l % 100 - 1].colour); GL.colour("confidence", l => SURE[l]);
    Object.assign(V, { shape: R.shape, zoom: R.zoom, grey: vols.T1, mask: vols.tumour, maskFill: 0, at: R.tumour_at.slice() });
    const s = $("#side"); s.className = "note"; s.replaceChildren(make("b", "", `The tumour is on the patient's ${R.side === "L" ? "LEFT" : "RIGHT"}.`), make("br"), "On the horizontal picture, the patient's left is on the right.", make("br"), "Showing: " + R.name); $("#result").hidden = false; $("#gyributtons").hidden = !has; tables(); view("sulci"); if (!running) say(""); $("#s5").scrollIntoView();
  } catch (e) { if (me === turn) note("#side", e.message, "bad"); }
}
function tables() {
  const ink = c => .3 * c[0] + .59 * c[1] + .11 * c[2] > 102 ? "#000" : "#fff";
  $("#sulcitable tbody").replaceChildren(...R.sulci.map(s => { const r = make("tr"), n = make("td", "", s.name), b = make("td"); n.style.cssText = `background:rgb(${s.colour});color:${ink(s.colour)}`; if (s.at) { const k = make("button", "", "Show"); k.setAttribute("aria-label", "Show " + s.name); k.onclick = () => { V.at = s.at.slice(); moved(); }; b.append(k); } r.append(n, make("td", s.found === "Not found" ? "check" : "", s.found), make("td", "", s.sure), b); return r; }));
  $("#gyritable tbody").replaceChildren(...R.gyri.map((g, i) => { const r = make("tr"), n = make("td"), b = make("button", "", g.name); b.style.cssText = `background:rgb(${g.colour});color:${ink(g.colour)}`; b.setAttribute("aria-pressed", "false"); n.append(b); r.append(n, make("td", g.check ? "check" : "", g.status)); r.onclick = () => pick(i); return r; }));
}
function pick(i) { one = one === i ? null : i; if (one !== null && mode === "gyri" && R.gyri[i].at) V.at = R.gyri[i].at.slice(); paintGyri(); }
function paintGyri() {
  if (!R || !R.gyri.length) return; const c = l => l === 99 ? GREY : one === null || one === l - 1 ? R.gyri[l - 1].colour : FADED; GL.colour("L", c); GL.colour("R", c); if (mode === "gyri") V.colours = Object.fromEntries(R.gyri.map((g, i) => [i + 1, c(i + 1)]));
  document.querySelectorAll("#gyritable tbody tr").forEach((r, i) => { r.classList.toggle("on", i === one); r.querySelector("button").setAttribute("aria-pressed", i === one); }); keyText(); moved(); GL.draw();
}
const front = c => [["Front", c]], T = () => R.side, sideName = h => h === T() ? " (tumour side)" : " (normal side)";
function five() {
  const show = h => () => [[h, 1], ...(h === T() ? [["tumour", 1]] : [])], S = (id, d, t, c) => ({ id, d, u: [0, 0, 1], title: t + sideName(id[0]), tags: front(c), show: show(id[0]), frame: () => [id[0]] });
  return [S("RO", [1, 0, 0], "Patient's RIGHT: outer surface", "br"), S("LO", [-1, 0, 0], "Patient's LEFT: outer surface", "bl"), { id: "UN", d: [0, 0, -1], u: [0, 1, 0], title: "Underside", tags: [["RIGHT", "ml"], ["LEFT", "mr"], ["Front", "fc"]], show: () => [["L", 1], ["R", 1], ["tumour", 1]], frame: () => ["L", "R"] }, S("RI", [-1, 0, 0], "Patient's RIGHT: inner surface", "bl"), S("LI", [1, 0, 0], "Patient's LEFT: inner surface", "br")];
}
const four = () => [{ id: "axial" }, { id: "3D", d: [0, -330, 190], u: [0, 0, 1], title: "Seen from behind and above", tags: [["Patient's LEFT", "bl"], ["Patient's RIGHT", "br"]], show: () => mode === "gyri" ? [["L", 1], ["R", 1], ["tumour", .9]] : mode === "plain" ? [["tumour", .45]] : [[mode, 1], ["tumour", .45]], frame: () => mode === "gyri" ? ["L", "R"] : ["confidence"] }, { id: "coronal" }, { id: "sagittal" }];
function view(m) {
  if (m === mode) return; const was = mode; mode = m; one = null; const g = m === "gyri" || m === "surface"; document.querySelectorAll("[data-view]").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === m)); $("#gyritable").hidden = !g; $("#sulcitable").hidden = g;
  if (m === "sulci") { V.label = vols.sulci; V.alpha = .9; V.colours = {}; R.sulci.forEach((s, i) => V.colours[101 + i] = V.colours[201 + i] = s.colour); } else if (m === "confidence") { V.label = vols.confidence; V.alpha = .9; V.colours = SURE; } else if (m === "gyri") { V.label = vols.gyri; V.alpha = .55; } else V.label = null;
  if (m === "surface") arrange("five", five()); else if (!was || was === "surface") arrange("four", four()); if (g) paintGyri(); else { keyText(); moved(); GL.draw(); }
  if (!GL.ok && was === null) say("This browser cannot show the 3D pictures. The slices still work.", "bad");
}
document.querySelectorAll("[data-view]").forEach(b => b.onclick = () => view(b.dataset.view));
function under() {
  if (!V.label || mode === "surface") return ""; const n = V.at[0] + V.shape[0] * (V.at[1] + V.shape[1] * V.at[2]), l = V.label[n]; if (!l) return "";
  return " At the cross: " + (mode === "sulci" ? `${l < 200 ? "left" : "right"} ${R.sulci[l % 100 - 1].name.toLowerCase().replace("sylvian", "Sylvian")}.` : mode === "confidence" ? ["", "confident.", "probable.", "cannot tell."][l] : l === 99 ? "not a named gyrus." : R.gyri[l - 1].name.toLowerCase() + ".");
}
function keyText() {
  if (!R || !mode) return; const g = one !== null ? `Showing: ${R.gyri[one].name}. Click it again to see all the colours.` : "The same colour is the same gyrus on both sides. Click a gyrus below to pick it out.";
  $("#key").textContent = { sulci: "Each colour is one sulcus. The colours are listed below.", confidence: "Green: confident. Amber: probable. Grey: cannot tell. Even green can be wrong.", plain: "Plain scan, with the tumour outline.", gyri: g, surface: g + " White is the tumour. The cerebellum is hidden." }[mode] + under();
}
V.onmove = keyText;

/* ---------- starting again, closing ---------- */
function resetDraft() { ask(`/api/forget?d=${D}`, { post: 1 }).catch(() => {}); D = draftId(); scan = { T1: null, T2: null }; undo = []; unsaved = false; for (const k of ["T1", "T2"]) { note(`#${k}-note`, NEED[k]); $(`#${k}-list`).hidden = true; } note("#mask-note", NEED.mask); }
$("#again").onclick = () => {
  if (running) return say("Please wait, or press Stop first.", "bad"); if (unsaved && !confirm("Your tumour outline has not been used yet and will be lost. Start again?")) return;
  turn++; setDrawing(false); closeResult(); resetDraft(); V.shape = V.grey = V.mask = null; $("#label").value = ""; say(""); arrange("empty", []); $("#panel").scrollTop = 0;
};
$("#quit").onclick = async () => { if (unsaved && !confirm("Your tumour outline has not been used yet and will be lost. Close the app?")) return; try { await ask("/api/quit", { post: 1 }); unsaved = false; document.body.replaceChildren(make("p", "small", "SulcalMapper Web is closed. You can close this page.")); document.body.style.cssText = "padding:40px"; clearInterval(beat); } catch (e) { alert(e.message); } };
addEventListener("beforeunload", e => { if (unsaved) e.preventDefault(); });
const beat = setInterval(() => ask("/api/ping").catch(() => {}), 30000);
try { GL.init(); } catch (e) { GL.ok = false; console.error(e); }
if (!GL.ok) { GL.colour = GL.clear = GL.add = () => {}; }
for (const k of ["T1", "T2"]) note(`#${k}-note`, NEED[k]); note("#mask-note", NEED.mask); arrange("empty", []); listCases(); ask("/api/job").then(j => { if (j.state === "running") watch(); }).catch(() => {});
