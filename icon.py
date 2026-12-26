"""Draws the app icon from the example result."""
import sys, json, struct, os, subprocess; sys.dont_write_bytecode = True
import numpy as np; from PIL import Image, ImageDraw, ImageFilter
R = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.expanduser("~/SulcalMapper/app")); from gyri_names import KEYS, COLOURS
b = open(R+"/cache/first_Example_Scan_B/R.v1.mesh", "rb").read(); n = struct.unpack("<I", b[:4])[0]; h = json.loads(b[4:4+n]); P, T, o = h["points"], h["triangles"], 4+n
x = np.frombuffer(b, "<f4", P*3, o).reshape(-1, 3); nn = np.frombuffer(b, "<f4", P*3, o+P*12).reshape(-1, 3); t = np.frombuffer(b, "<u4", T*3, o+P*24).reshape(-1, 3); l = np.frombuffer(b, "u1", P, o+P*24+T*12)
C = np.full((256, 3), 184.); C[1:len(KEYS)+1] = [[255*q for q in COLOURS[k]] for k in KEYS]
W = 2048; im = Image.new("RGBA", (W, W), (0, 0, 0, 0)); d = ImageDraw.Draw(im); d.rounded_rectangle((190, 190, 1858, 1858), 370, fill=(16, 32, 54, 255)); k = 1330/np.ptp(x[:, 1]); u = np.c_[(x[:, 1]-(x[:, 1].min()+x[:, 1].max())/2)*k+W/2, W/2-(x[:, 2]-(x[:, 2].min()+x[:, 2].max())/2)*k]
f = t[(nn[t].mean(1)[:, 0] > 0)]; f = f[np.argsort(x[f][:, :, 0].mean(1))]; s = np.clip(nn[f].mean(1) @ np.array([.88, .15, .45]), 0, 1); c = np.clip(C[l[f[:, 0]]]*(.35+.75*s[:, None]), 0, 255).astype(int)
for q, col in zip(u[f], c): d.polygon([tuple(p) for p in q], fill=(*col, 255), outline=(*col, 255))
im = im.resize((1024, 1024), Image.LANCZOS); S = sys.argv[1]+"/i.iconset"; os.makedirs(S, exist_ok=True)
for z in (16, 32, 128, 256, 512): im.resize((z, z), Image.LANCZOS).save(f"{S}/icon_{z}x{z}.png"); im.resize((2*z, 2*z), Image.LANCZOS).save(f"{S}/icon_{z}x{z}@2x.png")
im.resize((128, 128), Image.LANCZOS).save(R+"/web/icon.png"); subprocess.run(["iconutil", "-c", "icns", S, "-o", sys.argv[1]+"/i.icns"], check=True)
