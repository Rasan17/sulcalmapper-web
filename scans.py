"""Reading scans and outlines, and moving between the scan's own grid and the on-screen grid. No Slicer needed."""
import gzip, os, zlib
import numpy as np, nibabel as nib
from nibabel import orientations as orn
from nibabel.processing import resample_from_to

NRRD = {"signed char": "i1", "int8": "i1", "int8_t": "i1", "uchar": "u1", "unsigned char": "u1", "uint8": "u1", "uint8_t": "u1",
        "short": "i2", "short int": "i2", "signed short": "i2", "int16": "i2", "int16_t": "i2", "ushort": "u2", "unsigned short": "u2", "uint16": "u2", "uint16_t": "u2",
        "int": "i4", "signed int": "i4", "int32": "i4", "int32_t": "i4", "uint": "u4", "unsigned int": "u4", "uint32": "u4", "uint32_t": "u4", "float": "f4", "double": "f8"}


class Unreadable(Exception):
    pass


def read_nrrd(path):
    raw = open(path, "rb").read()
    cut = min((i, n) for i, n in ((raw.find(b"\n\n"), 2), (raw.find(b"\r\n\r\n"), 4)) if i > 0)
    head = {}
    for line in raw[:cut[0]].decode("latin-1").splitlines()[1:]:
        if line.startswith("#") or ":=" in line or ": " not in line:
            continue
        k, v = line.split(": ", 1)
        head[k.strip().lower()] = v.strip()
    if "data file" in head or "datafile" in head or int(head["dimension"]) != 3:
        raise Unreadable
    data = raw[cut[0]+cut[1]:]
    enc = head["encoding"].lower()
    if enc in ("gzip", "gz"):
        data = zlib.decompress(data, 31)
    elif enc != "raw":
        raise Unreadable
    dt = np.dtype(NRRD[head["type"].lower()]).newbyteorder(">" if head.get("endian", "little") == "big" else "<")
    size = [int(x) for x in head["sizes"].split()]
    a = np.frombuffer(data, dt, int(np.prod(size))).reshape(size, order="F")
    vec = lambda t: [float(x) for x in t.strip("()").split(",")]
    aff = np.eye(4)
    aff[:3, :3] = np.array([vec(t) for t in head["space directions"].replace(", ", ",").split()]).T
    aff[:3, 3] = vec(head["space origin"].replace(" ", ""))
    space = head.get("space", "").lower()
    if space in ("left-posterior-superior", "lps"):
        aff = np.diag([-1., -1, 1, 1]) @ aff
    elif space not in ("right-anterior-superior", "ras"):
        raise Unreadable
    return nib.Nifti1Image(a.astype(dt.newbyteorder("=")), aff)


def load(path):
    """a 3D image, or Unreadable"""
    try:
        im = read_nrrd(path) if path.endswith(".nrrd") else nib.load(path)
        if len(im.shape) == 4 and im.shape[3] == 1:
            im = im.slicer[..., 0]
        if len(im.shape) != 3 or im.get_data_dtype().fields:
            raise Unreadable
        np.asarray(im.dataobj[::16, ::16, ::16])
        if abs(np.linalg.det(im.affine[:3, :3])) < 1e-6:
            raise Unreadable
        return im
    except Unreadable:
        raise
    except Exception as e:
        raise Unreadable(str(e))


def suffix(name):
    n = name.lower()
    return next((s for s in (".nii.gz", ".nii", ".nrrd") if n.endswith(s)), None)


def save_as_nifti(im, src, dst):
    """keep the original file untouched where possible, as the first app does"""
    if src.endswith(".nii.gz") and len(nib.load(src).shape) == 3:
        os.link(src, dst) if not os.path.exists(dst) else None
    else:
        nib.save(nib.Nifti1Image(np.asarray(im.dataobj), im.affine), dst)


def screen(im):
    """grey levels 0-255 on the on-screen grid: x to the patient's right, y to the front, z up"""
    a = np.nan_to_num(np.asarray(nib.as_closest_canonical(im).dataobj).astype(np.float32))
    lo, hi = np.percentile(a[::2, ::2, ::2], (.5, 99.7))
    return np.clip((a-lo)/max(hi-lo, 1e-6)*255, 0, 255).astype(np.uint8)


def mask_to_screen(mask, t1):
    can = nib.as_closest_canonical(t1)
    a = np.nan_to_num(np.asarray(mask.dataobj))
    if mask.shape == t1.shape and np.allclose(mask.affine, t1.affine, atol=1e-3):
        return (np.asarray(nib.as_closest_canonical(nib.Nifti1Image((a > 0).astype(np.uint8), t1.affine)).dataobj) > 0).astype(np.uint8)
    m = nib.Nifti1Image((a > 0).astype(np.uint8), mask.affine)
    return (np.asarray(resample_from_to(m, (can.shape, can.affine), order=0).dataobj) > 0).astype(np.uint8)


def mask_to_scan(a, t1):
    """put an on-screen outline back on the scan's own grid"""
    back = orn.ornt_transform(np.array([[0, 1], [1, 1], [2, 1]]), orn.io_orientation(t1.affine))
    out = orn.apply_orientation(a, back).astype(np.uint8)
    assert out.shape == t1.shape
    return nib.Nifti1Image(np.ascontiguousarray(out), t1.affine)


def pack(a):
    return gzip.compress(np.asarray(a, np.uint8).tobytes(order="F"), 1)
