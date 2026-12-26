"""Smooth 3D surfaces for the browser. File: 4-byte header length, JSON header, then points, normals, labels, triangles."""
import json, os, struct
import numpy as np, nibabel as nib
from scipy import ndimage as ndi, sparse
from scipy.sparse.csgraph import connected_components
from skimage.measure import marching_cubes


def grid(path):
    return np.asarray(nib.load(path).dataobj).astype(np.int16)


def build(lab, sigma, level, smooth, largest=False):
    box = np.argwhere(lab > 0)
    if len(box) < 50:
        return None
    lo, hi = np.maximum(box.min(0)-4, 0), box.max(0)+5
    lab = np.pad(lab[tuple(slice(a, b) for a, b in zip(lo, hi))], 3)
    lo = lo-3
    x, tri, _, _ = marching_cubes(ndi.gaussian_filter((lab > 0).astype(np.float32), sigma), level)
    n = len(x)
    e = np.vstack([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]])
    A = sparse.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)).tocsr()
    A = ((A+A.T) > 0).astype(np.float32)
    if largest:
        part = connected_components(A, False)[1]
        keep = part == np.bincount(part).argmax()
        new = np.cumsum(keep)-1
        x, tri, A = x[keep], new[tri[keep[tri[:, 0]]]], A[keep][:, keep]
    near = ndi.distance_transform_edt(lab == 0, return_distances=False, return_indices=True)
    i = tuple(np.clip(np.rint(x).astype(int), 0, np.array(lab.shape)-1).T)
    name = lab[tuple(near[k][i] for k in range(3))]
    W = sparse.diags(1/np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A
    for _ in range(smooth):  # smooth without shrinking (Taubin 1995)
        x = x+.5*(W @ x-x)
        x = x-.53*(W @ x-x)
    f = np.cross(x[tri[:, 1]]-x[tri[:, 0]], x[tri[:, 2]]-x[tri[:, 0]])
    c = x-x.mean(0)
    if np.einsum("ij,ij->", c[tri[:, 0]], f) < 0:
        tri, f = tri[:, ::-1], -f
    nn = np.zeros_like(x)
    for k in range(3):
        np.add.at(nn, tri[:, k], f)
    nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-9)
    return (x+lo).astype("<f4"), nn.astype("<f4"), name.astype("u1"), np.ascontiguousarray(tri).astype("<u4")


def write(path, m, zoom):
    x, n, lab, tri = m if m else (np.zeros((0, 3), "<f4"), np.zeros((0, 3), "<f4"), np.zeros(0, "u1"), np.zeros((0, 3), "<u4"))
    x = (x*np.asarray(zoom)).astype("<f4")
    head = json.dumps({"points": len(x), "triangles": len(tri), "low": x.min(0).tolist() if len(x) else [0]*3, "high": x.max(0).tolist() if len(x) else [0]*3}).encode()
    head += b" "*(-(len(head)+4) % 4)
    tmp = path+".part"
    with open(tmp, "wb") as fh:
        fh.write(struct.pack("<I", len(head))+head+x.tobytes()+n.tobytes()+tri.tobytes()+lab.tobytes())
    os.replace(tmp, path)


def make(P, which, out):
    """which: L, R (gyri), sulci, confidence, tumour"""
    if which in "LR":
        a = grid(f"{P}gyri_{which}.nii.gz")
        core = ndi.binary_opening(a > 0, ndi.generate_binary_structure(3, 1), 2)
        a[(a == 99) & ~core] = 0  # thin loose threads of white matter
        m, f = build(a, .7, .5, 6, True), f"{P}gyri_{which}.nii.gz"
    elif which in ("sulci", "confidence"):
        f = f"{P}{which}.nii.gz"
        m = build(grid(f), .6, .3, 4)
    else:
        f = P+"tumourmask.nii.gz"
        m = build((grid(f) > 0).astype(np.int16), 1.6, .5, 12)
    write(out, m, nib.affines.voxel_sizes(nib.load(f).affine))
