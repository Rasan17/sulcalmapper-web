"""SulcalMapper Web: a small server that only this computer can reach. It reuses the naming engine in ~/SulcalMapper unchanged."""
import csv, glob, json, os, re, shutil, signal, subprocess, sys, threading, time, traceback, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlparse
sys.dont_write_bytecode = True
HOME = os.path.expanduser("~")
ROOT = os.path.dirname(os.path.abspath(__file__))
ENGINE = HOME+"/SulcalMapper"
CASES = os.environ.get("SMW_CASES") or ROOT+"/cases"
OLD_CASES = ENGINE+"/cases"
CACHE, DRAFTS = ROOT+"/cache", ROOT+"/drafts"
PORT = int(os.environ.get("SMW_PORT", 8766))
INTERNAL = os.environ.get("SMW_NAME", "case")  # only changed in tests
import numpy as np, nibabel as nib
import scans, surfaces
sys.path.insert(0, ENGINE+"/app")
from gyri_names import NAMES, KEYS, COLOURS

SULCI = [("central", (1, .1, .1)), ("precentral", (1, .6, 0)), ("postcentral", (1, 1, .1)), ("intraparietal", (.2, 1, .2)), ("superior temporal", (0, .85, 1)), ("Sylvian", (.25, .4, 1)), ("cingulate", (.8, .3, 1)), ("parieto-occipital", (1, .45, .8)), ("calcarine", (.6, .9, .6)), ("collateral", (.75, .6, .35)), ("olfactory", (.1, .8, .6))]
ENV = {"HOME": HOME, "PATH": "/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin", "TMPDIR": os.environ.get("TMPDIR", "/tmp"), "LANG": "en_GB.UTF-8", "USER": os.environ.get("USER", ""), "PYTHONDONTWRITEBYTECODE": "1"}
VOLS = {"T1": "T1", "T2": "T2", "sulci": "sulci", "confidence": "confidence", "tumour": "tumourmask", "gyri_L": "gyri_L", "gyri_R": "gyri_R"}
TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".png": "image/png"}
LOCK, MESH_LOCK = threading.RLock(), threading.Lock()
job = None
last_seen = time.monotonic()
rgb = lambda c: [round(255*v) for v in c]
cap = lambda s: s[0].upper()+s[1:]


class Say(Exception):
    """a message in plain words for the person using the app"""


def draft_dir(i):
    if not re.fullmatch(r"[a-f0-9]{16}", i or ""):
        raise Say("Please reload the page and try again.")
    os.makedirs(f"{DRAFTS}/{i}", exist_ok=True)
    return f"{DRAFTS}/{i}"


def draft_scan(d, k):
    f = next(iter(sorted(glob.glob(f"{d}/{k}.n*"))), None)
    return (f, scans.load(f)) if f else (None, None)


def take_scan(d, k, path, name):
    try:
        im = scans.load(path)
    except scans.Unreadable:
        raise Say("That file could not be opened as a scan.")
    sp = [float(x) for x in nib.affines.voxel_sizes(im.affine)]
    if k == "T1" and (max(sp) > 1.6 or min(im.shape) < 90):
        raise Say(f"This scan is not detailed enough (slices {max(sp):.1f} mm apart). Please choose the 3D T1 scan, with slices about 1 mm apart.")
    for f in glob.glob(f"{d}/{k}.*"):
        os.remove(f)
    new = f"{d}/{k}{scans.suffix(path)}"
    os.replace(path, new)
    im = scans.load(new)
    if k == "T1":
        open(f"{d}/T1.screen", "wb").write(scans.pack(scans.screen(im)))
    can = nib.as_closest_canonical(im)
    return {"name": name, "shape": list(can.shape), "zoom": [float(x) for x in nib.affines.voxel_sizes(can.affine)]}


def busy_elsewhere():
    return bool(subprocess.run(["/usr/bin/pgrep", "-f", "app/run_case.sh"], capture_output=True).stdout)


def start_job(d, label, raw):
    global job
    with LOCK:
        if job and job["proc"].poll() is None or busy_elsewhere():
            raise Say("Another scan is still being processed. Please wait for it to finish.")
        f1, t1 = draft_scan(d, "T1")
        if not t1:
            raise Say("Please choose the T1 scan first (step 1).")
        shape = nib.as_closest_canonical(t1).shape
        if len(raw) != int(np.prod(shape)):
            raise Say("The outline does not match the scan. Please reload the page and try again.")
        a = (np.frombuffer(raw, np.uint8).reshape(shape, order="F") > 0).astype(np.uint8)
        if a.sum()*abs(np.linalg.det(t1.affine[:3, :3]))/1000 < .5:
            raise Say("Please outline the tumour first (step 3).")
        lb = "".join(ch for ch in label if ch.isascii() and (ch.isalnum() or ch in "-_ ")).strip().replace(" ", "_")[:40]
        name = time.strftime("%Y-%m-%d_%H%M%S")+("_"+lb if lb else "")
        c = f"{CASES}/{name}"
        os.makedirs(c+"/in")
        scans.save_as_nifti(t1, f1, c+"/in/T1.nii.gz")
        f2, t2 = draft_scan(d, "T2")
        if t2:
            scans.save_as_nifti(t2, f2, c+"/in/T2.nii.gz")
        nib.save(scans.mask_to_scan(a, t1), c+"/in/tumour.nii.gz")
        with open(c+"/log.txt", "w") as log:
            p = subprocess.Popen(["/bin/bash", ENGINE+"/app/run_case.sh", c, INTERNAL], env=ENV, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
        job = {"proc": p, "case": name, "dir": c, "t0": time.time(), "t1": None, "stopped": False}
    return job_state()


def job_state():
    j = job
    if not j:
        return {"state": "none"}
    code = j["proc"].poll()
    lines = open(j["dir"]+"/log.txt", errors="replace").read().splitlines()
    steps = [x for x in lines if x.startswith("STEP ")]
    k = int(steps[-1].split()[1]) if steps else 1
    if code is not None and not j["t1"]:
        j["t1"] = time.time()
    r = {"case": j["case"], "seconds": int((j["t1"] or time.time())-j["t0"]), "step": k, "what": " ".join(steps[-1].split()[2:]) if steps else "Starting", "percent": [3, 20, 55, 72, 92][k-1]}
    if code is None:
        r["state"] = "running"
    elif j["stopped"]:
        r["state"] = "stopped"
    elif "STATE done" in lines:
        r["state"] = "done"
    else:
        r.update(state="failed", message="\n".join(x[4:] for x in lines if x.startswith("MSG ")) or "It stopped before finishing. Your scans are unchanged.")
    return r


def stop_job():
    with LOCK:
        if job and job["proc"].poll() is None:
            job["stopped"] = True
            os.killpg(job["proc"].pid, signal.SIGTERM)
            job["proc"].wait()
    return job_state()


def case_list():
    out = []
    for kind, base in (("web", CASES), ("first", OLD_CASES)):
        for f in glob.glob(glob.escape(base)+"/*/finished.txt"):
            n = f.split("/")[-2]
            out.append({"id": f"{kind}:{n}", "name": n.replace("_", " "), "from": kind, "time": os.path.getmtime(f)})
    return sorted(out, key=lambda x: -x["time"])


def case_of(i):
    kind, _, n = (i or "").partition(":")
    base = {"web": CASES, "first": OLD_CASES}.get(kind)
    if not base or not re.fullmatch(r"[A-Za-z0-9_\-]+", n) or not os.path.exists(f"{base}/{n}/finished.txt"):
        raise Say("That result could not be found.")
    c = f"{base}/{n}"
    N = open(c+"/finished.txt").read().strip()
    keep = f"{CACHE}/{kind}_{n}"
    os.makedirs(keep, exist_ok=True)
    return c, f"{c}/output/{N}_", keep


def centres(lab, names):
    """a point inside each label, as close as possible to its middle"""
    out = {}
    for v in names:
        p = np.argwhere(lab == v)
        if len(p):
            out[v] = p[np.linalg.norm(p-p.mean(0), axis=1).argmin()].tolist()
    return out


def case_info(i):
    c, P, keep = case_of(i)
    side = [x for x in open(c+"/log.txt", errors="replace") if ": tumour on " in x][-1].strip()[-1]
    s = 1 if side == "L" else 2
    t1 = nib.load(P+"T1.nii.gz")
    lab = np.asarray(nib.load(P+"sulci.nii.gz").dataobj).astype(int)
    tum = np.asarray(nib.load(P+"tumourmask.nii.gz").dataobj) > 0
    at = centres(lab, [s*100+k+1 for k in range(len(SULCI))])
    b = np.argwhere(tum)
    R = {"id": i, "name": i.split(":", 1)[1].replace("_", " "), "side": side, "shape": list(t1.shape), "zoom": [float(x) for x in nib.affines.voxel_sizes(t1.affine)], "tumour_at": ((b.min(0)+b.max(0))//2).tolist(), "sulci": [], "gyri": []}
    for k, r in enumerate(csv.DictReader(open(P+"sulci.csv"))):
        n, z = float(r["tumour side voxels"]), r["status"]
        f = "Not found" if z == "MISSING" or not n else "Partly found" if z == "PARTLY MISSING" else "Found"
        q = "–" if f == "Not found" else "Confident" if float(r["confident fraction"]) >= .5 else "Probable"
        R["sulci"].append({"name": cap(SULCI[k][0]), "colour": rgb(SULCI[k][1]), "found": f, "sure": q, "at": None if f == "Not found" else at.get(s*100+k+1)})
    if all(os.path.exists(P+x) for x in ("gyri.csv", "gyri_L.nii.gz", "gyri_R.nii.gz")):
        g = centres(np.asarray(nib.load(P+f"gyri_{side}.nii.gz").dataobj).astype(int), range(1, len(KEYS)+1))
        for k, r in enumerate(csv.DictReader(open(P+"gyri.csv"))):
            n, t, d = float(r["normal side mL"]), float(r["tumour side mL"]), r["nearest tumour mm"]
            q = "Mostly missing" if not d or t < .2*n else "Beside the tumour: check" if float(d) <= 5 else "Uncertain: check" if float(r["same name without filling"]) < .7 else "Near the tumour" if float(d) <= 15 else "Away from the tumour"
            R["gyri"].append({"name": cap(NAMES[KEYS[k]]), "colour": rgb(COLOURS[KEYS[k]]), "status": q, "check": q[0] in "MBU", "at": g.get(k+1)})
    return R


def case_volume(i, v):
    c, P, keep = case_of(i)
    f = P+VOLS[v]+".nii.gz"
    if not os.path.exists(f):
        raise Say("That picture is not part of this result.")
    im = nib.load(f)
    return scans.pack(scans.screen(im) if v in ("T1", "T2") else np.asarray(im.dataobj))


def case_mesh(i, m):
    if m not in ("L", "R", "sulci", "confidence", "tumour"):
        raise Say("That surface is not known.")
    c, P, keep = case_of(i)
    f = f"{keep}/{m}.v1.mesh"
    with MESH_LOCK:
        if not os.path.exists(f):
            surfaces.make(P, m, f)
    return open(f, "rb").read()


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version, sys_version = "SulcalMapperWeb", ""

    def log_message(self, *a):
        pass

    def reply(self, body, kind="application/json", code=200, gz=False):
        body = json.dumps(body).encode() if not isinstance(body, bytes) else body
        self.send_response(code)
        for k, v in {"Content-Type": kind, "Content-Length": str(len(body)), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cross-Origin-Resource-Policy": "same-origin", "X-Frame-Options": "DENY",
                     "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"}.items():
            self.send_header(k, v)
        if gz:
            self.send_header("Content-Encoding", "gzip")
        self.end_headers()
        self.wfile.write(body)

    def allowed(self):
        """only pages served by this app may talk to it"""
        port = self.server.server_port
        hosts = (f"127.0.0.1:{port}", f"localhost:{port}")
        ok = self.headers.get("Host") in hosts and self.headers.get("Sec-Fetch-Site", "none") in ("none", "same-origin")
        if self.command == "POST":
            ok = ok and self.headers.get("X-SulcalMapper") == "1" and self.headers.get("Origin", "http://"+hosts[0]) in ["http://"+h for h in hosts]
        return ok

    def handle_one(self, work):
        global last_seen
        last_seen = time.monotonic()
        self.left = int(self.headers.get("Content-Length") or 0) if self.command == "POST" else 0
        try:
            if not self.allowed():
                self.close_connection = True
                return self.reply({"error": "Not allowed."}, code=403)
            u = urlparse(self.path)
            work(u.path, {k: v[0] for k, v in parse_qs(u.query).items()})
        except Say as e:
            self.drain()
            self.reply({"error": str(e)}, code=400)
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True
        except Exception:
            traceback.print_exc()
            sys.stderr.flush()
            self.close_connection = True
            self.reply({"error": "Something went wrong inside the app. Your scans are unchanged."}, code=500)

    def drain(self):
        while self.left > 0:
            x = self.rfile.read(min(self.left, 1 << 20))
            if not x:
                break
            self.left -= len(x)

    def save(self, path):
        if self.left > 3 << 30:
            self.close_connection = True
            self.left = 0
            raise Say("That file is too large.")
        with open(path, "wb") as fh:
            while self.left > 0:
                x = self.rfile.read(min(self.left, 1 << 20))
                if not x:
                    raise ConnectionResetError
                fh.write(x)
                self.left -= len(x)
        return path

    def body(self):
        x = self.rfile.read(self.left)
        self.left = 0
        return x

    def do_GET(self):
        self.handle_one(self.get)

    def do_POST(self):
        self.handle_one(self.post)

    def get(self, p, q):
        if p == "/api/ping":
            return self.reply({"app": "SulcalMapperWeb", "job": job_state()["state"]})
        if p == "/api/job":
            return self.reply(job_state())
        if p == "/api/cases":
            return self.reply(case_list())
        if p == "/api/case":
            return self.reply(case_info(q.get("id")))
        if p == "/api/volume" and q.get("v") in VOLS:
            return self.reply(case_volume(q.get("id"), q["v"]), "application/octet-stream", gz=True)
        if p == "/api/mesh":
            return self.reply(case_mesh(q.get("id"), q.get("m")), "application/octet-stream")
        if p == "/api/draft/T1":
            return self.reply(open(draft_dir(q.get("d"))+"/T1.screen", "rb").read(), "application/octet-stream", gz=True)
        f = "index.html" if p == "/" else p.lstrip("/")
        if re.fullmatch(r"[a-z0-9]+\.(html|js|css|png)", f) and os.path.exists(f"{ROOT}/web/{f}"):
            return self.reply(open(f"{ROOT}/web/{f}", "rb").read(), TYPES[os.path.splitext(f)[1]])
        self.reply({"error": "Not found."}, code=404)

    def post(self, p, q):
        k = q.get("k") if q.get("k") in ("T1", "T2") else "T1"
        name = os.path.basename(unquote(self.headers.get("X-Name", "")))[:200]
        if p == "/api/stop":
            return self.reply(stop_job())
        if p == "/api/quit":
            if job and job["proc"].poll() is None:
                raise Say("A scan is still being processed. Please wait, or press Stop first.")
            self.close_connection = True
            self.reply({"ok": True})
            threading.Thread(target=self.server.shutdown).start()
            return
        d = draft_dir(q.get("d"))
        if p == "/api/scan":
            s = scans.suffix(name)
            if not s:
                raise Say("Please choose a scan file ending in .nii, .nii.gz or .nrrd. For a hospital disc, use the folder button.")
            return self.reply(take_scan(d, k, self.save(f"{d}/new{s}"), name))
        if p == "/api/mask":
            f1, t1 = draft_scan(d, "T1")
            if not t1:
                raise Say("Please choose the T1 scan first.")
            s = scans.suffix(name)
            try:
                if not s:
                    raise scans.Unreadable
                m = scans.load(self.save(f"{d}/outline{s}"))
            except scans.Unreadable:
                raise Say("That file could not be opened as an outline.")
            if len(np.unique(np.asarray(m.dataobj)[::3, ::3, ::3])) > 50:
                raise Say("That looks like a scan, not an outline.")
            a = scans.mask_to_screen(m, t1)
            if not a.any():
                raise Say("That outline does not lie on this scan. It may belong to a different scan.")
            return self.reply(scans.pack(a), "application/octet-stream", gz=True)
        if p == "/api/dicom/start":
            shutil.rmtree(f"{d}/dicom_{k}", ignore_errors=True)
            os.makedirs(f"{d}/dicom_{k}/in")
            return self.reply({"ok": True})
        if p == "/api/dicom/file":
            self.save(f"{d}/dicom_{k}/in/{int(q['n']):06d}.dcm")
            return self.reply({"ok": True})
        if p == "/api/dicom/finish":
            o = f"{d}/dicom_{k}/out"
            os.makedirs(o, exist_ok=True)
            subprocess.run([ENGINE+"/tools/venv/bin/dcm2niix", "-z", "y", "-b", "n", "-f", "%s_%d", "-o", o, f"{d}/dicom_{k}/in"], env=ENV, capture_output=True, timeout=600)
            shutil.rmtree(f"{d}/dicom_{k}/in", ignore_errors=True)
            f = sorted(glob.glob(o+"/*.nii.gz"))
            if not f:
                raise Say("No MRI scans were found in that folder.")
            return self.reply([os.path.basename(x)[:-7] for x in f])
        if p == "/api/dicom/choose":
            f = sorted(glob.glob(f"{d}/dicom_{k}/out/*.nii.gz"))
            n = int(q["n"])
            if not 0 <= n < len(f):
                raise Say("Please choose the folder again.")
            shutil.copy(f[n], f"{d}/new.nii.gz")
            return self.reply(take_scan(d, k, f"{d}/new.nii.gz", os.path.basename(f[n])[:-7]))
        if p == "/api/run":
            return self.reply(start_job(d, unquote(self.headers.get("X-Label", "")), self.body()))
        if p == "/api/forget":
            shutil.rmtree(d, ignore_errors=True)
            return self.reply({"ok": True})
        raise Say("Not found.")


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def ours(port):
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(f"http://127.0.0.1:{port}/api/ping", timeout=2) as r:
            return json.load(r).get("app") == "SulcalMapperWeb"
    except Exception:
        return False


def main():
    show = lambda port: "--no-open" in sys.argv or subprocess.run(["/usr/bin/open", f"http://127.0.0.1:{port}/"])
    srv = None
    for port in range(PORT, PORT+10):
        if ours(port):
            return show(port)
        try:
            srv = Server(("127.0.0.1", port), Handler)
            break
        except OSError:
            continue
    if not srv:
        sys.exit("No free port.")
    shutil.rmtree(DRAFTS, ignore_errors=True)  # copies of scans left from last time
    for d in (CASES, CACHE, DRAFTS):
        os.makedirs(d, exist_ok=True)

    def idle():
        while True:
            time.sleep(60)
            if time.monotonic()-last_seen > 3*3600 and not (job and job["proc"].poll() is None):
                return srv.shutdown()
    threading.Thread(target=idle, daemon=True).start()
    threading.Timer(.3, show, (port,)).start()
    print("READY", port, flush=True)
    srv.serve_forever()
    shutil.rmtree(DRAFTS, ignore_errors=True)


if __name__ == "__main__":
    main()
