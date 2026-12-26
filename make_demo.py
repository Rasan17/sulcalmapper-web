"""Builds docs/, the online viewing demo, from the example result. Usage: make_demo.py <result id>, for example first:Example_Scan_B"""
import gzip, json, os, re, shutil, struct, sys
sys.dont_write_bytecode = True
import numpy as np
import server
R = os.path.dirname(os.path.abspath(__file__)); O = R+"/docs"; i = sys.argv[1]
shutil.rmtree(O, ignore_errors=True); os.makedirs(O+"/data")
info = server.case_info(i); info.update(id="demo", name="Example scan"); json.dump(info, open(O+"/data/case.json", "w"))
for v in ("T1", "sulci", "confidence", "tumour", "gyri_L", "gyri_R"):
    open(f"{O}/data/{v}.bin", "wb").write(gzip.compress(gzip.decompress(server.case_volume(i, v)), 9, mtime=0))
for m in ("L", "R", "sulci", "confidence", "tumour"):  # rounded a little so that it loads faster on a phone
    b = server.case_mesh(i, m); n = 4+struct.unpack("<I", b[:4])[0]; P = json.loads(b[4:n])["points"]
    x = np.round(np.frombuffer(b, "<f4", P*3, n)*16)/16; q = np.round(np.frombuffer(b, "<f4", P*3, n+P*12)*64)/64
    open(f"{O}/data/{m}.mesh.bin", "wb").write(gzip.compress(b[:n]+x.astype("<f4").tobytes()+q.astype("<f4").tobytes()+b[n+P*24:], 9, mtime=0))
for f in ("view.js", "app.js", "style.css", "icon.png"):
    shutil.copyfile(f"{R}/web/{f}", f"{O}/{f}")
shutil.copyfile(R+"/demo.js", O+"/demo.js"); open(O+"/.nojekyll", "w").close()
h = open(R+"/web/index.html").read().replace('="/', '="').replace("<title>SulcalMapper Web</title>", """<title>SulcalMapper Web: viewing demo</title>
<meta name="description" content="Coloured sulci and gyri on one public MRI scan with a brain tumour. A viewing demo, for education and research only.">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'none'; base-uri 'none'">""")
h = h.replace("<body>", '<body class="demo">').replace('<script src="app.js">', '<script src="demo.js"></script>\n<script src="app.js">')
for s in ("s1", "s2", "s3", "s4", "s6"):
    h = h.replace(f'<section id="{s}">', f'<section id="{s}" hidden>')
h = h.replace('<button id="quit" class="quiet">', '<button id="quit" class="quiet" hidden>').replace('<button id="again">', '<button id="again" hidden>').replace('<p class="small">', '<p class="small" hidden>').replace("<h2>5. The result</h2>", "<h2>Example result</h2>")
h = h.replace("Research only. Do not use for treatment or surgery. Check every name yourself.", "For education and research only. Not validated. Not for clinical use.")
h = re.sub(r"<div id=\"hello\">.*?</div>", '<div id="hello"><h2>Loading the example scan…</h2><p>About SIZE MB. This can take a moment on a phone.</p></div>', h)
h = h.replace("</aside>", """  <section class="about"><h2>About this demo</h2>
    <p>This page shows one finished result. You cannot add your own scan here. The names were made by a computer and some are wrong or missing, especially near the tumour.</p>
    <p><b>To name your own scans:</b> <a href="https://github.com/Rasan17/sulcalmapper-web/releases/tag/desktop-v1.0">Download SulcalMapper Desktop for Mac</a> (1.17 GB; Apple chip, M1 or later; macOS 14 or later). It runs on your own Mac, and your scans never leave it. For education and research only.</p>
    <p>Move through the slices with the sliders. Drag the 3D brain to turn it.</p>
    <p><b>Scan.</b> Anonymous scan from the public ReMIND collection, The Cancer Imaging Archive, used under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. Changes made: resampled, tumour outline, names, colours and 3D surfaces added. Juvekar P, et al. <a href="https://doi.org/10.7937/3RAG-D070">Dataset, 2023</a>; <a href="https://doi.org/10.1038/s41597-024-03295-z">Scientific Data, 2024</a>.</p>
    <p><b>Methods.</b> Gyrus labels: <a href="https://github.com/Deep-MI/FastSurfer">FastSurfer</a>. Tumour filling: <a href="https://doi.org/10.1162/imag_a_00446">FastSurfer-LIT</a>.</p>
    <p>Concept and direction: Dr Ganesalingam Narenthiran, Neurosurgeon. Code: Claude (Anthropic). © 2026 Ganesalingam Narenthiran. All rights reserved. The scan belongs to its creators.</p></section>
</aside>""")
mb = sum(os.path.getsize(f"{O}/data/{f}") for f in os.listdir(O+"/data"))/1e6
open(O+"/index.html", "w").write(h.replace("SIZE", str(round(mb)))); print("demo data", round(mb, 1), "MB")
