# -*- coding: utf-8 -*-
"""build_edge.py (v6, Diorama) - baut The Edge (Amsterdam) samt Umfeld in Blender komplett neu auf.

Start in Blender (Scripting):
    ORDNER = r"C:\\path\\to\\repo\\model"
    exec(open(ORDNER + r"\\Skripte\\build_edge.py", encoding="utf-8").read())

Quellen
  Grundriss, Hoehen, Nachbarn: 3DBAG (c) 3DBAG by tudelft3d and 3DGI, CC BY 4.0
  Strassen, Wasser, Gruen, Gleise, Baeume: (c) OpenStreetMap-Mitwirkende, ODbL
  Form der Fluegel, des Atriums und des Dachs: abgeleitet aus Laserscan-Dachflaechen, Luftbild und Fotos.
Annahmen: Geschosshoehen, Etagenzahl je Fluegel, Fassadenraster (siehe 03_Modellier-Notizen.md).

Koordinaten: Meter, x = Ost, y = Nord, z = oben, Ursprung = Mitte Grundriss, z 0 = Gelaende.
"""
import bpy, bmesh, json, math, os, random
from mathutils import Vector

ORDNER = globals().get("ORDNER") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# ----------------------------------------------------------------------------- Masse (aus layout.py)
ATTIKA = 0.9                      # Dachrand
NACHBARN = "niedrig"              # "niedrig" (gekappt, zurueckhaltend) | "voll" | "flach" | "aus"
NACHBAR_MAX = 14.0                # Kapphoehe der Nachbarn bei "niedrig"
RAND = 125.0                      # halbe Kantenlaenge der Insel
VOR = 0.28                        # so weit stehen Bruestung, Sturz und Pfeiler vor dem Fensterband
FASE = 0.14                       # abgerundete Kanten am Gebaeude
WAND_H = 1.5                      # Innenwaende sind auf dieser Hoehe abgeschnitten (Blick von oben)
SOCKEL_H = 3.6                    # verglaster Sockel des Anbaus, darueber begruente Stufen
_lay = {"__name__": "layout"}
exec(compile(open(os.path.join(ORDNER, "Skripte", "layout.py"), encoding="utf-8").read(), "layout.py", "exec"), _lay)
for _k in ("EG_H", "OG1_H", "OG_H", "y_ac", "z_falz", "y_schraege", "y_sued_terrasse", "teil_poly", "W_", "NW", "NE", "SE", "SW", "D", "TEILE", "N_ETAGEN", "C_FUSS", "ATRIUM", "ANBAU_H",
           "URSPRUNG_RD", "z_unten", "z_oben", "z_dach", "z_glas", "erzeuge_layout"):
    globals()[_k] = _lay[_k]

# ----------------------------------------------------------------------------- Helfer
def flaeche2(p): return sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p))) / 2
def ccw(p): return list(p) if flaeche2(p) > 0 else list(reversed(p))
def drin(pt, poly):
    x, y = pt; r = False
    for i in range(len(poly)):
        (x1, y1), (x2, y2) = poly[i], poly[(i + 1) % len(poly)]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: r = not r
    return r
def einruecken(poly, d):
    n = len(poly); out = []
    for i in range(n):
        p0, p1, p2 = poly[i - 1], poly[i], poly[(i + 1) % n]
        a = Vector((p1[0] - p0[0], p1[1] - p0[1])).normalized(); b = Vector((p2[0] - p1[0], p2[1] - p1[1])).normalized()
        n1 = Vector((-a.y, a.x)); n2 = Vector((-b.y, b.x))
        k = 1.0 + n1.dot(n2)
        m = (n1 + n2) / k if k > 0.15 else n1
        out.append((p1[0] + m.x * d, p1[1] + m.y * d))
    return out
def kante_key(p, q): return (round(p[0], 2), round(p[1], 2), round(q[0], 2), round(q[1], 2))
def rd(lat, lon):
    """WGS84 -> RD New (Naeherungsformel, Fehler < 0,5 m)."""
    dp = 0.36 * (lat - 52.15517440); dl = 0.36 * (lon - 5.38720621)
    R = {(0, 1): 190094.945, (1, 1): -11832.228, (2, 1): -114.221, (0, 3): -32.391, (1, 0): -0.705, (3, 1): -2.340, (1, 3): -0.608, (0, 2): -0.008, (2, 3): 0.148}
    S = {(1, 0): 309056.544, (0, 2): 3638.893, (2, 0): 73.077, (1, 2): -157.984, (3, 0): 59.788, (0, 1): 0.433, (2, 2): -6.439, (1, 1): -0.032, (0, 4): 0.092, (1, 4): -0.054}
    return (155000 + sum(v * dp ** p * dl ** q for (p, q), v in R.items()), 463000 + sum(v * dp ** p * dl ** q for (p, q), v in S.items()))
def lokal(lat, lon):
    x, y = rd(lat, lon); return (x - URSPRUNG_RD[0], y - URSPRUNG_RD[1])

MAT_DEF = [  # Name, Farbe, Rauheit, Metall, Alpha
    ("R_Fassade",       (0.90, 0.88, 0.84), 0.55, 0.0, 1.0),
    ("R_Glas",          (0.06, 0.14, 0.26), 0.08, 0.2, 1.0),
    ("R_Glas_Innen",    (0.12, 0.24, 0.38), 0.10, 0.1, 1.0),
    ("R_Glas_Atrium",   (0.55, 0.76, 0.92), 0.04, 0.0, 0.22),
    ("R_Rahmen",        (0.13, 0.15, 0.20), 0.45, 0.3, 1.0),
    ("R_Solar",         (0.04, 0.08, 0.30), 0.25, 0.4, 1.0),
    ("R_Dach",          (0.36, 0.39, 0.46), 0.85, 0.0, 1.0),
    ("R_Decke",         (0.78, 0.79, 0.80), 0.80, 0.0, 1.0),
    ("R_Dach_Gruen",    (0.28, 0.55, 0.26), 0.95, 0.0, 1.0),
    ("R_Atriumboden",   (0.50, 0.52, 0.55), 0.60, 0.0, 1.0),
    ("R_Pflaster",      (0.60, 0.57, 0.53), 0.90, 0.0, 1.0),
    ("R_Technik",       (0.62, 0.64, 0.67), 0.60, 0.5, 1.0),
    ("R_Nachbar",       (0.44, 0.48, 0.58), 0.85, 0.0, 1.0),
    ("R_Boden",         (0.35, 0.45, 0.38), 0.95, 0.0, 1.0),
    ("R_Strasse",       (0.20, 0.22, 0.28), 0.90, 0.0, 1.0),
    ("R_Radweg",        (0.70, 0.32, 0.24), 0.90, 0.0, 1.0),
    ("R_Gehweg",        (0.58, 0.56, 0.55), 0.90, 0.0, 1.0),
    ("R_Gras",          (0.30, 0.56, 0.25), 0.95, 0.0, 1.0),
    ("R_Wasser",        (0.10, 0.42, 0.72), 0.05, 0.0, 1.0),
    ("R_Schotter",      (0.52, 0.49, 0.46), 0.95, 0.0, 1.0),
    ("R_Schiene",       (0.20, 0.21, 0.23), 0.40, 0.8, 1.0),
    ("R_Baum",          (0.18, 0.50, 0.24), 0.90, 0.0, 1.0),
    ("R_Stamm",         (0.33, 0.24, 0.17), 0.90, 0.0, 1.0),
    ("R_Parkett",       (0.45, 0.32, 0.21), 0.70, 0.0, 1.0),
    ("R_Raumboden",     (0.45, 0.55, 0.68), 0.80, 0.0, 1.0),
    ("R_Wand",          (0.22, 0.24, 0.28), 0.70, 0.0, 1.0),
    ("R_Kern",          (0.30, 0.32, 0.36), 0.70, 0.0, 1.0),
    ("R_Tisch",         (0.94, 0.94, 0.92), 0.50, 0.0, 1.0),
    ("R_Tischfuss",     (0.30, 0.31, 0.34), 0.50, 0.3, 1.0),
    ("R_Holz",          (0.66, 0.46, 0.27), 0.60, 0.0, 1.0),
    ("R_Leuchtdecke",   (1.00, 0.88, 0.70), 0.50, 0.0, 1.0, 1.6),
    ("R_Lampe",         (1.00, 0.80, 0.55), 0.50, 0.0, 1.0, 3.0),
    ("R_Sofa",          (0.10, 0.19, 0.38), 0.80, 0.0, 1.0),
    ("R_Topf",          (0.93, 0.93, 0.92), 0.50, 0.0, 1.0),
    ("R_Erde",          (0.42, 0.31, 0.24), 0.95, 0.0, 1.0),
    ("R_Fels",          (0.20, 0.21, 0.27), 0.90, 0.0, 1.0),
    ("R_Mast",          (0.15, 0.16, 0.20), 0.60, 0.4, 1.0),
    ("R_Laterne",       (1.00, 0.84, 0.58), 0.50, 0.0, 1.0, 4.0),
]
MI = {m[0]: i for i, m in enumerate(MAT_DEF)}

def materialien():
    out = []
    for name, col, rau, met, alpha, *rest in MAT_DEF:
        m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
        m.use_nodes = True
        b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        b.inputs["Base Color"].default_value = (*col, 1.0)
        b.inputs["Roughness"].default_value = rau
        b.inputs["Metallic"].default_value = met
        b.inputs["Alpha"].default_value = alpha
        if rest:
            try:
                b.inputs["Emission Color"].default_value = (*col, 1.0); b.inputs["Emission Strength"].default_value = rest[0]
            except Exception: pass
        m.diffuse_color = (*col, alpha)
        if alpha < 1.0:
            for attr, val in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
                try: setattr(m, attr, val)
                except Exception: pass
        out.append(m)
    return out

def F(bm, pts, mat):
    try:
        f = bm.faces.new([bm.verts.new(p) for p in pts])
    except ValueError:
        return None
    f.material_index = MI[mat]
    return f

def schnitt(poly, nx, ny, c):
    """Polygon auf die Halbebene nx*x + ny*y <= c beschneiden."""
    out = []; n = len(poly)
    for i in range(n):
        a = poly[i]; q = poly[(i + 1) % n]
        da = nx * a[0] + ny * a[1] - c; db = nx * q[0] + ny * q[1] - c
        if da <= 0: out.append(a)
        if (da < 0 and db > 0) or (da > 0 and db < 0):
            t = da / (da - db); out.append((a[0] + (q[0] - a[0]) * t, a[1] + (q[1] - a[1]) * t))
    return out

def objekt(name, bm, coll, mats, normalen=False, zuschnitt=False, fase=0.0):
    if zuschnitt:
        for co, no in (((RAND, 0, 0), (1, 0, 0)), ((-RAND, 0, 0), (-1, 0, 0)), ((0, RAND, 0), (0, 1, 0)), ((0, -RAND, 0), (0, -1, 0))):
            geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
            bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no, clear_outer=True)
    if fase: bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.003)      # gemeinsame Kanten, sonst greift die Fase nicht
    if normalen: bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for m in mats: me.materials.append(m)
    ob = bpy.data.objects.new(name, me); coll.objects.link(ob)
    if fase:
        mod = ob.modifiers.new("Fase", "BEVEL"); mod.width = fase; mod.segments = 2
        mod.limit_method = "ANGLE"; mod.angle_limit = math.radians(40)
    return ob

def sammlung(name, eltern=None):
    c = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    par = eltern or bpy.context.scene.collection
    if c.name not in par.children: par.children.link(c)
    return c

def aufraeumen():
    for ob in list(bpy.data.objects): bpy.data.objects.remove(ob, do_unlink=True)
    for c in list(bpy.data.collections): bpy.data.collections.remove(c)
    for blk in (bpy.data.meshes, bpy.data.cameras, bpy.data.lights, bpy.data.curves):
        for d in list(blk):
            if d.users == 0: blk.remove(d)

# ----------------------------------------------------------------------------- Fassade
def wand(bm, p, q, z0, zp, zq, art, eg=False, dachgeschoss=False):
    """Fassadenstueck von p nach q (aussen liegt rechts). Oberkante zp bei p, zq bei q.
    art: 'aussen' (kraeftige Baender, Fenster in 3,6-m-Feldern) | 'sued' (Fenster und Solarfelder im Wechsel) | 'atrium' (Glas)
    Bruestung, Sturz und Pfeiler stehen um VOR vor, das Fensterband liegt zurueck. Das gibt Schattenkanten."""
    p = Vector(p); q = Vector(q); L = (q - p).length
    if L < 0.05: return
    r = (q - p) / L; n = Vector((r.y, -r.x))
    if art == "atrium": b0, kopf, vor = 0.30, 0.45, 0.0
    elif eg:            b0, kopf, vor = 0.25, 0.70, VOR
    else:               b0, kopf, vor = 0.95, 0.80, VOR
    if dachgeschoss: kopf = 0.45
    def top(t): return zp + (zq - zp) * max(0.0, min(L, t)) / L
    def q4(ta, tb, lo, hi, mat, v=0.0):
        """lo/hi: Funktionen oder Zahlen fuer Unter-/Oberkante entlang der Wand; v = Abstand vor der Wandebene"""
        A = p + r * ta + n * v; B = p + r * tb + n * v
        fl = lambda w, t: w(t) if callable(w) else w
        F(bm, [(A.x, A.y, fl(lo, ta)), (B.x, B.y, fl(lo, tb)), (B.x, B.y, fl(hi, tb)), (A.x, A.y, fl(hi, ta))], mat)
    band_o = lambda t: top(t) - kopf
    q4(-vor, L + vor, z0, z0 + b0, "R_Fassade", vor)                           # Bruestung
    q4(-vor, L + vor, band_o, top, "R_Fassade", vor)                           # Sturz
    q4(0, L, z0 + b0, band_o, "R_Glas_Innen" if art == "atrium" else "R_Glas")  # Fensterband
    if vor:                                                                    # Laibungen unten und oben
        po = p + n * vor; qo = q + n * vor
        F(bm, [(po.x, po.y, z0 + b0), (qo.x, qo.y, z0 + b0), (q.x, q.y, z0 + b0), (p.x, p.y, z0 + b0)], "R_Fassade")
        F(bm, [(p.x, p.y, band_o(0)), (q.x, q.y, band_o(L)), (qo.x, qo.y, band_o(L)), (po.x, po.y, band_o(0))], "R_Fassade")
    def pfeiler(t, breite, v, mat):
        a = max(-v, t - breite / 2); b = min(L + v, t + breite / 2)
        if b - a < 0.05: return
        q4(a, b, z0 + b0, band_o, mat, v)
        for s, flip in ((a, True), (b, False)):
            S = p + r * s
            pts = [(S.x, S.y, z0 + b0), (S.x + n.x * v, S.y + n.y * v, z0 + b0),
                   (S.x + n.x * v, S.y + n.y * v, band_o(s)), (S.x, S.y, band_o(s))]
            F(bm, list(reversed(pts)) if flip else pts, mat)
    if art == "atrium":
        k = max(1, round(L / 7.2))
        for i in range(k + 1): pfeiler(L * i / k, 0.45, 0.12, "R_Fassade")
    elif eg:
        k = max(1, round(L / 7.2))
        for i in range(k + 1): pfeiler(L * i / k, 0.95, vor, "R_Fassade")       # Stuetzen vor zurueckgesetztem Glas
    elif art == "sued" and not dachgeschoss:
        k = max(1, round(L / 1.8))
        for i in range(k):                                                      # Fenster und Solarfeld im Wechsel
            if i % 2 == 0: pfeiler(L * (i + 0.5) / k, L / k * 0.96, vor, "R_Solar")
    else:
        k = max(1, round(L / 3.6))
        for i in range(k + 1): pfeiler(L * i / k, 0.62, vor, "R_Fassade")       # kraeftige Pfeiler, ein Fensterfeld je 3,6 m

def dach(bm, poly, hoehere_kanten):
    """Schraeges Dach mit Dachrand (steht wie die Fassadenbaender vor) und Solarfeld in breiten Reihen."""
    innen = einruecken(poly, 0.55); aussen = einruecken(poly, -VOR); n = len(poly)
    F(bm, [(x, y, z_dach(x)) for x, y in poly], "R_Dach")
    for i in range(n):
        j = (i + 1) % n
        if kante_key(poly[i], poly[j]) in hoehere_kanten: continue
        a, b, ai, bi = aussen[i], aussen[j], innen[i], innen[j]
        za, zb, zai, zbi = z_dach(a[0]), z_dach(b[0]), z_dach(ai[0]), z_dach(bi[0])
        F(bm, [(a[0], a[1], za - 0.05), (b[0], b[1], zb - 0.05), (b[0], b[1], zb + ATTIKA), (a[0], a[1], za + ATTIKA)], "R_Fassade")
        F(bm, [(a[0], a[1], za + ATTIKA), (b[0], b[1], zb + ATTIKA), (bi[0], bi[1], zbi + ATTIKA), (ai[0], ai[1], zai + ATTIKA)], "R_Fassade")
        F(bm, [(bi[0], bi[1], zbi), (ai[0], ai[1], zai), (ai[0], ai[1], zai + ATTIKA), (bi[0], bi[1], zbi + ATTIKA)], "R_Fassade")
    feld = einruecken(poly, 2.4)
    if flaeche2(feld) > 30:
        xs = [q[0] for q in feld]; x = min(xs)
        while x < max(xs):
            s = schnitt(schnitt(feld, -1.0, 0.0, -x), 1.0, 0.0, x + 3.3)       # eine Modulreihe, 3,3 m breit
            if len(s) >= 3 and abs(flaeche2(s)) > 4.0:
                s = ccw(s)
                F(bm, [(u, v, z_dach(u) + 0.55) for u, v in s], "R_Solar")
                for i in range(len(s)):
                    a, b = s[i], s[(i + 1) % len(s)]
                    F(bm, [(a[0], a[1], z_dach(a[0]) + 0.05), (b[0], b[1], z_dach(b[0]) + 0.05), (b[0], b[1], z_dach(b[0]) + 0.55), (a[0], a[1], z_dach(a[0]) + 0.55)], "R_Rahmen")
            x += 4.3

def kasten(bm, x0, y0, x1, y1, z0, z1, mat):
    p = [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]
    F(bm, [(x, y, z1) for x, y in p], mat); F(bm, [(x, y, z0) for x, y in reversed(p)], mat)
    for i in range(4):
        a, b = p[i], p[(i + 1) % 4]
        F(bm, [(a[0], a[1], z0), (b[0], b[1], z0), (b[0], b[1], z1), (a[0], a[1], z1)], mat)

def etagen(coll, mats):
    atrium = ccw(ATRIUM)
    for i in range(N_ETAGEN):
        z0, z1 = z_unten(i), z_oben(i)
        da = {k: t for k, t in TEILE.items() if t["etagen"] > i}
        polys = {k: teil_poly(k, i) for k in da}
        kanten = {kante_key(p, q[(j + 1) % len(q)]) for q in polys.values() for j, p in enumerate(q)}
        bm = bmesh.new()
        for name, t in da.items():
            poly = polys[name]; oben = t["etagen"] == i + 1
            if not oben: F(bm, [(x, y, z1) for x, y in poly], "R_Decke")
            F(bm, [(x, y, z0) for x, y in reversed(poly)], "R_Decke")
            for j, p in enumerate(poly):
                q = poly[(j + 1) % len(poly)]
                if kante_key(q, p) in kanten: continue                      # Nachbarteil schliesst an
                r = Vector((q[0] - p[0], q[1] - p[1])).normalized(); nrm = Vector((r.y, -r.x))
                m = ((p[0] + q[0]) / 2 + nrm.x * 0.6, (p[1] + q[1]) / 2 + nrm.y * 0.6)
                art = "atrium" if drin(m, atrium) else ("sued" if nrm.y < -0.9 else "aussen")
                zp, zq = (z_dach(p[0]), z_dach(q[0])) if oben else (z1, z1)
                wand(bm, p, q, z0, zp, zq, art, eg=(i == 0), dachgeschoss=oben)
            if oben:
                hoeher = set()
                for gname in TEILE:
                    if gname != name:
                        gp = teil_poly(gname, i)
                        hoeher |= {kante_key(gp[(j + 1) % len(gp)], gp[j]) for j in range(len(gp))}
                dach(bm, poly, hoeher)
                if name == "Ost": kasten(bm, 29.5, -17.5, 36.0, -11.0, z_dach(36.0), z_dach(29.5) + 2.4, "R_Technik")
                if name == "West": kasten(bm, -33.5, -6.0, -30.5, -3.0, z_dach(-30.5), z_dach(-33.5) + 1.5, "R_Technik")
        if i == 0: kasten(bm, -20.5, -39.2, -10.5, -36.3, 4.0, 4.5, "R_Rahmen")     # Vordach am Eingang (Sued)
        ob = objekt(f"Etage_{i:02d}", bm, coll, mats, fase=FASE)
        ob["ebene"] = i; ob["z_unten"] = z0; ob["z_oben"] = z1; ob["teile"] = ",".join(da.keys())

# ----------------------------------------------------------------------------- Atrium
def balken(bm, a, b, n, t, mat):
    d = b - a
    if d.length < 0.05: return
    r = d.normalized(); s = n.cross(r).normalized(); h = t / 2
    c = [a + s * h + n * h, a - s * h + n * h, a - s * h - n * h, a + s * h - n * h]
    e = [p + d for p in c]
    for i in range(4):
        j = (i + 1) % 4
        F(bm, [c[i], c[j], e[j], e[i]], mat)
    F(bm, list(reversed(c)), mat); F(bm, e, mat)

def glasflaeche(name, pts, coll, mats, raster_u=7.2, raster_v=7.2, dicke=0.42, rand=0.75):
    """Ebene, konvexe Glasflaeche mit Sprossen. raster_u: Abstand der Sprossen quer zur ersten Kante."""
    P = [Vector(p) for p in pts]
    u = (P[1] - P[0]).normalized(); n = (P[1] - P[0]).cross(P[2] - P[0]).normalized(); v = n.cross(u)
    o = P[0]
    p2 = [((p - o).dot(u), (p - o).dot(v)) for p in P]
    if flaeche2(p2) < 0: p2 = list(reversed(p2))
    def zu3(a, b): return o + u * a + v * b
    def clip(p0, d):
        t0, t1 = -1e9, 1e9
        for i in range(len(p2)):
            a, b = p2[i], p2[(i + 1) % len(p2)]
            nx, ny = -(b[1] - a[1]), (b[0] - a[0])
            den = nx * d[0] + ny * d[1]; num = nx * (p0[0] - a[0]) + ny * (p0[1] - a[1])
            if abs(den) < 1e-9:
                if num < 0: return None
                continue
            t = -num / den
            if den > 0: t0 = max(t0, t)
            else: t1 = min(t1, t)
        return (t0, t1) if t1 - t0 > 0.3 else None
    bm = bmesh.new(); F(bm, P, "R_Glas_Atrium")
    glas = objekt(name, bm, coll, mats)
    bm = bmesh.new()
    us = [a for a, _ in p2]; vs = [b for _, b in p2]
    k = math.floor(min(us) / raster_u)
    while k * raster_u <= max(us):
        c = clip((k * raster_u, 0.0), (0.0, 1.0))
        if c: balken(bm, zu3(k * raster_u, c[0]), zu3(k * raster_u, c[1]), n, dicke, "R_Rahmen")
        k += 1
    k = math.floor(min(vs) / raster_v)
    while k * raster_v <= max(vs):
        c = clip((0.0, k * raster_v), (1.0, 0.0))
        if c: balken(bm, zu3(c[0], k * raster_v), zu3(c[1], k * raster_v), n, dicke, "R_Rahmen")
        k += 1
    for i in range(len(P)): balken(bm, P[i], P[(i + 1) % len(P)], n, rand, "R_Rahmen")
    rahmen = objekt(name + "_Rahmen", bm, coll, mats, normalen=True)
    rahmen.parent = glas
    return glas

def atrium(coll, mats):
    A = (NW[0], NW[1], z_glas(NW[0])); B = (NE[0], NE[1], z_glas(NE[0])); C = (C_FUSS[0], C_FUSS[1], ANBAU_H)
    glasflaeche("Atrium_Glasdach", [A, (D[0], D[1], z_glas(D[0])), (22.0, -20.0, z_glas(22.0)), (22.0, 10.8, z_glas(22.0))], coll, mats, 6.4, 6.4)
    glasflaeche("Atrium_Nordglas_schraeg", [A, B, C], coll, mats, 7.2, 3.68)       # schraeges Dreieck, dichte Querlinien
    glasflaeche("Atrium_Nordglas_Wand", [(C_FUSS[0], C_FUSS[1], 0.0), (NW[0], NW[1], 0.0), A, C], coll, mats, 7.2, 7.36)
    o = NE[0] + VOR + 0.08                                                                  # knapp vor der Ostwand der Etagen
    glasflaeche("Atrium_Ostglas", [(o, NE[1], 0.0), (o, C_FUSS[1], 0.0), (o, C_FUSS[1], ANBAU_H), (o, NE[1], z_glas(NE[0]))], coll, mats, 7.2, 7.36)
    bm = bmesh.new()
    F(bm, [(x, y, 0.16) for x, y in ccw(ATRIUM)], "R_Atriumboden")
    objekt("Atrium_Boden", bm, coll, mats)

def anbau_und_sockel(coll, mats):
    g = json.load(open(os.path.join(ORDNER, "Daten", "the_edge_grundriss.json"), encoding="utf-8"))
    um = [tuple(p) for p in g["umriss"]]
    bm = bmesh.new()
    F(bm, [(x, y, 0.12) for x, y in ccw(um)], "R_Pflaster")
    um_c = ccw(um)
    for i in range(len(um_c)):
        a, b = um_c[i], um_c[(i + 1) % len(um_c)]
        F(bm, [(a[0], a[1], 0.0), (b[0], b[1], 0.0), (b[0], b[1], 0.12), (a[0], a[1], 0.12)], "R_Pflaster")
    objekt("Sockelplatte", bm, coll, mats)
    def y_ac(x): return NW[1] + (x - NW[0]) / (C_FUSS[0] - NW[0]) * (C_FUSS[1] - NW[1])
    nord = um[1:21]                                   # getreppte Nordkante laut Register
    poly = nord + [(nord[0][0], y_ac(nord[0][0]) + 0.15)]
    poly[-2] = (poly[-2][0], y_ac(poly[-2][0]) + 0.15)
    # verglaster Sockel
    bm = bmesh.new()
    F(bm, [(x, y, SOCKEL_H) for x, y in poly], "R_Dach_Gruen")
    for i in range(len(poly)):
        if i == len(poly) - 2: continue               # Seite an der Glaswand bleibt offen
        a, b = poly[i], poly[(i + 1) % len(poly)]
        wand(bm, a, b, 0.0, SOCKEL_H - 0.35, SOCKEL_H - 0.35, "aussen", eg=True)
        F(bm, [(a[0], a[1], SOCKEL_H - 0.35), (b[0], b[1], SOCKEL_H - 0.35), (b[0], b[1], SOCKEL_H + 0.25), (a[0], a[1], SOCKEL_H + 0.25)], "R_Fassade")
    objekt("Anbau_Nord", bm, coll, mats)
    # begruente Stufen, die zur Glaswand hin ansteigen
    ac = Vector((C_FUSS[0] - NW[0], C_FUSS[1] - NW[1])).normalized(); n = Vector((-ac.y, ac.x))
    for name, tiefe, hoehe in (("Anbau_Stufe_1", 8.0, (SOCKEL_H + ANBAU_H) / 2), ("Anbau_Stufe_2", 4.0, ANBAU_H)):
        bm = bmesh.new()
        bm.faces.new([bm.verts.new((x, y, SOCKEL_H + 0.01)) for x, y in poly])
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(NW[0] + n.x * tiefe, NW[1] + n.y * tiefe, 0.0),
                               plane_no=(n.x, n.y, 0.0), clear_outer=True)
        if not bm.faces: bm.free(); continue
        ret = bmesh.ops.extrude_face_region(bm, geom=bm.faces[:])
        bmesh.ops.translate(bm, verts=[e for e in ret["geom"] if isinstance(e, bmesh.types.BMVert)], vec=(0.0, 0.0, hoehe - SOCKEL_H))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        for f in bm.faces: f.material_index = MI["R_Dach_Gruen"] if f.normal.z > 0.5 else MI["R_Fassade"]
        objekt(name, bm, coll, mats)

# ----------------------------------------------------------------------------- Innenausbau (erfunden, aus layout.py)
def quader(bm, ecken, z0, z1, mat, deckel=None):
    e = ccw(ecken)
    F(bm, [(x, y, z1) for x, y in e], deckel or mat)
    for i in range(len(e)):
        a, b = e[i], e[(i + 1) % len(e)]
        F(bm, [(a[0], a[1], z0), (b[0], b[1], z0), (b[0], b[1], z1), (a[0], a[1], z1)], mat)

def innenausbau(coll, mats, lay):
    c_in = sammlung("Innenausbau", coll); c_t = sammlung("Tische", coll)
    for e in lay["etagen"]:
        i = e["ebene"]; zb = e["z_boden"]
        bm = bmesh.new(); bt = bmesh.new()
        for q in e["umrisse"]:
            F(bm, [(x, y, zb) for x, y in ccw([tuple(p) for p in q])], "R_Parkett")
        for k in lay["kerne"]:
            if k["ebene"] == i: quader(bm, [tuple(p) for p in k["umriss"]], zb, zb + WAND_H, "R_Kern")
        for p in lay["plaetze"]:
            if p["ebene"] != i: continue
            um = ccw([tuple(q) for q in p["umriss"]])
            if p["art"] == "raum":
                F(bm, [(x, y, zb + 0.02) for x, y in um], "R_Raumboden")
                inn = einruecken(um, 0.12); zt = zb + WAND_H
                for j in range(4):
                    a, b, ai, bi = um[j], um[(j + 1) % 4], inn[j], inn[(j + 1) % 4]
                    F(bm, [(a[0], a[1], zb), (b[0], b[1], zb), (b[0], b[1], zt), (a[0], a[1], zt)], "R_Wand")
                    F(bm, [(a[0], a[1], zt), (b[0], b[1], zt), (bi[0], bi[1], zt), (ai[0], ai[1], zt)], "R_Wand")
                    F(bm, [(bi[0], bi[1], zb), (ai[0], ai[1], zb), (ai[0], ai[1], zt), (bi[0], bi[1], zt)], "R_Wand")
            else:
                quader(bt, einruecken(um, 0.28), zb, zb + 0.69, "R_Tischfuss")
                quader(bt, um, zb + 0.69, zb + 0.75, "R_Tisch")
        o1 = objekt(f"Etage_{i:02d}_Innen", bm, c_in, mats); o1["ebene"] = i
        o2 = objekt(f"Etage_{i:02d}_Tische", bt, c_t, mats); o2["ebene"] = i; o2["tische"] = e["tische"]

# ----------------------------------------------------------------------------- Atrium innen (nach Fotos nachempfunden)
def atrium_innen(coll, mats):
    """Terrassenblock, Holztreppe, gestufter Holzbau, Kernturm mit Balkonen, Bruecken, Moebel.
    Lage und Masse sind geschaetzt: Die Fotos zeigen, was es gibt, aber nicht genau wo."""
    c_a = sammlung("Atrium_Innen", coll)
    a = Vector((C_FUSS[0] - NW[0], C_FUSS[1] - NW[1])).normalized()      # entlang der Glaswand nach Osten
    m = Vector((a.y, -a.x))                                              # von der Glaswand ins Atrium
    def P(s, d):
        p = Vector(NW) + a * s + m * d; return (p.x, p.y)
    def viereck(s0, s1, d0, d1): return [P(s0, d1), P(s1, d1), P(s1, d0), P(s0, d0)]
    def fertig(name, bm, zmax):
        ob = objekt(name, bm, c_a, mats); ob["z_max"] = zmax; return ob
    def deck(bm, poly, z, gelaender=True):
        F(bm, [(x, y, z) for x, y in poly], "R_Holz")
        if gelaender:
            for i in range(len(poly)):
                p, q = poly[i], poly[(i + 1) % len(poly)]
                F(bm, [(p[0], p[1], z), (q[0], q[1], z), (q[0], q[1], z + 1.1), (p[0], p[1], z + 1.1)], "R_Glas_Atrium")
    z_eg = 0.16
    def geschosse(z0, z1): return [z0] + [z_unten(k) for k in range(1, N_ETAGEN) if z0 + 0.5 < z_unten(k) < z1 - 0.5] + [z1]
    def verglast(bm, poly, z0, z1):
        g = geschosse(z0, z1)
        for za, zb in zip(g, g[1:]):
            for i in range(len(poly)): wand(bm, poly[i], poly[(i + 1) % len(poly)], za, zb, zb, "atrium")
    # Nach Grundriss und Schnitt: Zwischen der Linie y_sued_terrasse und der Glaswand liegt eine Terrassenlandschaft,
    # die von West nach Ost Geschoss fuer Geschoss ansteigt (bis 4. OG). Das offene Atrium liegt suedlich davon.
    def feld(x0, x1): return [(x0, y_sued_terrasse(x0)), (x1, y_sued_terrasse(x1)), (x1, y_ac(x1) - 0.8), (x0, y_ac(x0) - 0.8)]
    # --- grosse Holztreppe Erdgeschoss -> 1. OG ganz im Westen
    bm = bmesh.new(); n = 16; ys = y_sued_terrasse(-22.0) + 0.6
    for k in range(n):
        x0 = -26.0 + 9.0 * k / n; x1 = -26.0 + 9.0 * (k + 1) / n
        quader(bm, [(x0, ys), (x1, ys), (x1, ys + 4.6), (x0, ys + 4.6)], z_eg, z_eg + (EG_H - z_eg) * (k + 1) / n, "R_Holz")
    fertig("Atrium_Treppe", bm, EG_H)
    # --- Terrassen: Holzsockel im Erdgeschoss, darueber verglast, oben Holzdeck mit Glasgelaender
    terrassen = [(-17.0, -6.0, 1), (-6.0, 4.0, 2), (4.0, 13.0, 3), (13.0, 22.0, 4)]
    for k, (x0, x1, ebene) in enumerate(terrassen):
        bm = bmesh.new(); v = feld(x0, x1); zt = z_unten(ebene)
        quader(bm, v, z_eg, EG_H, "R_Holz")
        if zt > EG_H + 0.5: verglast(bm, v, EG_H, zt)
        deck(bm, v, zt)
        ob = fertig(f"Atrium_Terrasse_{ebene}", bm, zt + 1.1); ob["ebene"] = ebene
    # --- Kernturm mit versetzten Balkonen an der Ecke West-/Suedfluegel
    bi = Vector((0.383, 0.924)); pe = Vector((0.924, -0.383)); c = Vector(D) + bi * 3.2
    def T(u, v):
        q = c + bi * u + pe * v; return (q.x, q.y)
    turm = [T(-3.2, -3.2), T(-3.2, 3.2), T(3.2, 3.2), T(3.2, -3.2)]
    zt = z_glas(c.x) - 0.6
    bm = bmesh.new(); quader(bm, turm, z_eg, zt, "R_Fassade")
    for i in range(1, N_ETAGEN - 1):
        z = z_unten(i) + 0.3; s = 1 if i % 2 else -1
        tri = [T(3.2, -3.2), T(3.2, 3.2), T(6.6, s * 2.4)]
        quader(bm, tri, z - 0.25, z, "R_Fassade")
        t3 = ccw(tri)
        for j in range(3):
            p, q = t3[j], t3[(j + 1) % 3]
            if abs((Vector(p) - c).dot(bi) - 3.2) < 0.01 and abs((Vector(q) - c).dot(bi) - 3.2) < 0.01: continue
            F(bm, [(p[0], p[1], z), (q[0], q[1], z), (q[0], q[1], z + 1.1), (p[0], p[1], z + 1.1)], "R_Glas_Atrium")
    fertig("Atrium_Kernturm", bm, zt)
    # --- Bruecken: Holzdeck, leuchtende Unterseite, Glasgelaender
    def bruecke(name, pts, z0, z1, breite=2.6):
        bm = bmesh.new(); L = [0.0]
        for i in range(1, len(pts)): L.append(L[-1] + (Vector(pts[i]) - Vector(pts[i - 1])).length)
        li, re = [], []
        for i, p in enumerate(pts):
            d = Vector(pts[min(i + 1, len(pts) - 1)]) - Vector(pts[max(i - 1, 0)]); d.normalize()
            s = Vector((-d.y, d.x)) * (breite / 2); z = z0 + (z1 - z0) * L[i] / L[-1]
            li.append((p[0] + s.x, p[1] + s.y, z)); re.append((p[0] - s.x, p[1] - s.y, z))
        up = lambda p, dz: (p[0], p[1], p[2] + dz)
        for i in range(len(pts) - 1):
            F(bm, [re[i], re[i + 1], li[i + 1], li[i]], "R_Holz")
            F(bm, [up(li[i], -0.45), up(li[i + 1], -0.45), up(re[i + 1], -0.45), up(re[i], -0.45)], "R_Leuchtdecke")
            for side in (li, re):
                F(bm, [up(side[i], -0.45), up(side[i + 1], -0.45), side[i + 1], side[i]], "R_Fassade")
                F(bm, [side[i], side[i + 1], up(side[i + 1], 1.1), up(side[i], 1.1)], "R_Glas_Atrium")
        fertig(name, bm, max(z0, z1) + 1.1)
    def FW(t): return (NW[0] + 0.7071 * t, NW[1] - 0.7071 * t)            # Punkt auf der Atriumfassade des Westfluegels
    # Zwei waagerechte Bruecken entlang der Glaswand (im Schnitt auf Hoehe 6. und 9. OG), Westfluegel -> Ostfluegel
    for name, ebene, t in (("Atrium_Bruecke_06", 6, 5.0), ("Atrium_Bruecke_09", 9, 7.0)):
        ost = [p for p in teil_poly("Ost", ebene) if abs(p[0] - 22.0) < 0.01]
        y_land = max(p[1] for p in ost) - 2.0
        z = z_unten(ebene) + 0.3
        bruecke(name, [FW(t), (22.0, y_land)], z, z)
    # --- Moebel im Erdgeschoss: Sofas und Tische
    bm = bmesh.new()
    for (x0, y0, x1, y1) in [(-3, -9.0, 5, -7.8), (5, -9.0, 6.2, -3), (8, -14, 14, -12.8), (-10, -3, -4, -1.8), (11, -5, 12.2, 1)]:
        quader(bm, [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], z_eg, z_eg + 0.45, "R_Sofa")
        quader(bm, [(x0, y0), (x1, y0), (x1, y0 + 0.35), (x0, y0 + 0.35)] if x1 - x0 > y1 - y0 else [(x0, y0), (x0 + 0.35, y0), (x0 + 0.35, y1), (x0, y1)], z_eg + 0.45, z_eg + 0.95, "R_Sofa")
    rnd = random.Random(11); leer = [(-26.5, 3.7), D, (22.0, -20.0), (22.0, 6.3)]
    for _ in range(22):
        x, y = rnd.uniform(-14, 18), rnd.uniform(-17, 1.5)
        if not drin((x, y), leer) or (Vector((x, y)) - c).length < 9: continue
        r = 0.45; pts = [(x + r * math.cos(k * math.pi / 4), y + r * math.sin(k * math.pi / 4)) for k in range(8)]
        quader(bm, pts, z_eg + 0.68, z_eg + 0.74, "R_Topf"); quader(bm, [(x + 0.08 * math.cos(k * math.pi / 2), y + 0.08 * math.sin(k * math.pi / 2)) for k in range(4)], z_eg, z_eg + 0.68, "R_Tischfuss")
    fertig("Atrium_Moebel", bm, 1.0)
    # --- Baeume in weissen Toepfen und Haengeleuchten
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=0.5, radius2=0.72, depth=0.9)
    for v in bm.verts: v.co.z += 0.45
    for f in bm.faces: f.material_index = MI["R_Topf"]
    alt = set(bm.verts)
    bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.09, radius2=0.07, depth=2.0)
    for v in bm.verts:
        if v not in alt: v.co.z += 1.9
    for f in bm.faces:
        if not all(v in alt for v in f.verts): f.material_index = MI["R_Stamm"]
    alt = set(bm.verts)
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.15)
    for v in bm.verts:
        if v not in alt: v.co.z += 3.5
    for f in bm.faces:
        if not all(v in alt for v in f.verts): f.material_index = MI["R_Baum"]
    me = bpy.data.meshes.new("Topfbaum"); bm.to_mesh(me); bm.free()
    for mt in mats: me.materials.append(mt)
    def mitte(x0, x1, f): xm = (x0 + x1) / 2; return (xm, y_sued_terrasse(xm) + f * (y_ac(xm) - 0.8 - y_sued_terrasse(xm)))
    orte = [((-9, -5), z_eg), ((14, -8), z_eg), ((2, 0.5), z_eg), ((17, -16), z_eg)]
    for (x0, x1, ebene) in terrassen:
        orte += [(mitte(x0, x1 - 3, 0.25), z_unten(ebene)), (mitte(x0 + 4, x1, 0.7), z_unten(ebene))]
    for k, ((x, y), z) in enumerate(orte):
        ob = bpy.data.objects.new(f"Atrium_Baum_{k:02d}", me); c_a.objects.link(ob); ob.location = (x, y, z); ob["z_max"] = z + 4.6
        ob.scale = (1.0, 1.0, 1.0) if z > 1 else (1.5, 1.5, 1.6)
    bm = bmesh.new(); t_z = z_unten(4)
    for k in range(6):
        x = 14.0 + k * 1.4; y = y_sued_terrasse(x) + (3.0 if k % 2 else 7.5)
        ring_u = [(x + 0.35 * math.cos(j * math.pi / 5), y + 0.35 * math.sin(j * math.pi / 5), t_z + 3.3) for j in range(10)]
        ring_d = [(x + 0.95 * math.cos(j * math.pi / 5), y + 0.95 * math.sin(j * math.pi / 5), t_z + 2.5) for j in range(10)]
        F(bm, ring_u, "R_Lampe")
        for j in range(10): F(bm, [ring_d[j], ring_d[(j + 1) % 10], ring_u[(j + 1) % 10], ring_u[j]], "R_Lampe")
    fertig("Atrium_Leuchten", bm, t_z + 3.4)

def ansicht(etage=None):
    """etage=None: ganzes Gebaeude. etage=n: Etage n ist von oben offen, alles darueber ausgeblendet."""
    for ob in bpy.data.objects:
        n = ob.name
        if n.startswith("REF_"): continue
        weg = False
        if etage is not None:
            if n.startswith("Etage_"):
                k = int(n[6:8])
                weg = k > etage if (n.endswith("_Innen") or n.endswith("_Tische")) else k >= etage
            elif n.startswith("Atrium_") and not n.startswith("Atrium_Boden"): weg = ob.get("z_max", 999.0) > z_unten(etage) + 1.6
        ob.hide_render = weg; ob.hide_viewport = weg
    f = bpy.data.objects.get("Fokus")
    if f: f.location.z = 24.0 if etage is None else z_unten(etage) + 1.0

# ----------------------------------------------------------------------------- Umfeld
def band(bm, pts, breite, z, mat):
    """Strasse/Weg als Band entlang einer Linie."""
    n = len(pts)
    if n < 2: return
    li, re = [], []
    for i in range(n):
        a = Vector(pts[max(i - 1, 0)]); b = Vector(pts[min(i + 1, n - 1)])
        d = b - a
        if d.length < 1e-6: d = Vector((1, 0))
        d.normalize(); s = Vector((-d.y, d.x)) * (breite / 2)
        li.append((pts[i][0] + s.x, pts[i][1] + s.y, z)); re.append((pts[i][0] - s.x, pts[i][1] - s.y, z))
    for i in range(n - 1):
        F(bm, [re[i], re[i + 1], li[i + 1], li[i]], mat)

BREITE = {"motorway": 15.0, "motorway_link": 7.5, "trunk": 12.0, "primary": 10.0, "secondary": 8.5, "tertiary": 7.0,
          "residential": 6.0, "unclassified": 6.0, "service": 4.0, "busway": 6.5, "living_street": 5.5}
def wellen(bm, z):
    """Wasserflaeche fein unterteilen und leicht wellig machen, damit sie Licht spiegelt."""
    if not bm.faces: return
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=0.01)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    for _ in range(3):
        lang = [e for e in bm.edges if e.calc_length() > 4.0]
        if lang: bmesh.ops.subdivide_edges(bm, edges=lang, cuts=1)
        bmesh.ops.triangulate(bm, faces=bm.faces[:])
    for v in bm.verts: v.co.z = z + 0.09 * math.sin(v.co.x * 0.55) + 0.07 * math.cos(v.co.y * 0.65 + v.co.x * 0.25)
    for f in bm.faces: f.smooth = True

def umfeld(coll, mats):
    """Insel mit Sockel: nur der Ausschnitt +-RAND um das Gebaeude, alles andere entfaellt."""
    R = RAND
    bm = bmesh.new(); q = [(-R, -R), (R, -R), (R, R), (-R, R)]
    F(bm, [(x, y, 0.0) for x, y in q], "R_Boden"); F(bm, [(x, y, -2.2) for x, y in reversed(q)], "R_Erde")
    for i in range(4):
        a, b = q[i], q[(i + 1) % 4]
        F(bm, [(a[0], a[1], -2.2), (b[0], b[1], -2.2), (b[0], b[1], 0.0), (a[0], a[1], 0.0)], "R_Erde")
    objekt("Gelaende", bm, coll, mats, fase=0.5)
    bm = bmesh.new(); kasten(bm, -R + 3.5, -R + 3.5, R - 3.5, R - 3.5, -12.0, -2.2, "R_Fels")
    objekt("Insel_Sockel", bm, coll, mats, fase=0.9)
    pfad = os.path.join(ORDNER, "Daten", "osm_umfeld.json")
    baeume = []; rnd = random.Random(7)
    um = [tuple(p) for p in json.load(open(os.path.join(ORDNER, "Daten", "the_edge_grundriss.json"), encoding="utf-8"))["umriss"]]
    um_weit = einruecken(ccw(um), -5.0)
    um_baum = einruecken(ccw(um), -13.0)                          # Baeume halten Abstand, das Gebaeude bleibt frei sichtbar
    nachbar_d = json.load(open(os.path.join(ORDNER, "Daten", "umfeld_nachbarn.json"), encoding="utf-8"))["nachbarn"]
    sperr_l = []                                                  # Linien mit halber Breite: hier stehen keine Baeume
    sperr_f = [einruecken(ccw([tuple(p) for p in nb["umriss"]]), -3.0) for nb in nachbar_d] + [um_weit]
    def frei(x, y, luft=2.4):
        c = Vector((x, y))
        for pts, hb in sperr_l:
            for i in range(len(pts) - 1):
                a, q = Vector(pts[i]), Vector(pts[i + 1]); d = q - a; l2 = d.length_squared
                t = 0.0 if l2 < 1e-9 else max(0.0, min(1.0, (c - a).dot(d) / l2))
                if (c - (a + d * t)).length < hb + luft: return False
        return not any(drin((x, y), f) for f in sperr_f)
    def auf_insel(x, y, rand=5.0): return abs(x) < R - rand and abs(y) < R - rand
    if os.path.exists(pfad):
        d = json.load(open(pfad, encoding="utf-8"))
        b_gras, b_wasser, b_str, b_rad, b_geh, b_gleis = (bmesh.new() for _ in range(6))
        fahrbahnen = []
        def flaeche(bmx, pts, z, mat):
            if len(pts) > 3 and pts[0] == pts[-1]: pts = pts[:-1]
            if len(pts) >= 3: F(bmx, [(x, y, z) for x, y in ccw(pts)], mat)
        for e in d["elements"]:
            t = e.get("tags", {})
            if e["type"] == "node":
                if t.get("natural") == "tree": baeume.append(lokal(e["lat"], e["lon"]))
                continue
            if t.get("tunnel") or t.get("location") == "underground" or str(t.get("layer", "0")).startswith("-"): continue
            ringe = []
            if e["type"] == "way" and "geometry" in e:
                ringe = [[lokal(g["lat"], g["lon"]) for g in e["geometry"]]]
            elif e["type"] == "relation":
                ringe = [[lokal(g["lat"], g["lon"]) for g in m["geometry"]] for m in e.get("members", []) if m.get("role") == "outer" and "geometry" in m]
            for pts in ringe:
                if not any(abs(x) < R + 30 and abs(y) < R + 30 for x, y in pts): continue
                zu = len(pts) > 3 and pts[0] == pts[-1]
                hw = t.get("highway"); rw = t.get("railway")
                if t.get("natural") == "water" and zu: flaeche(b_wasser, pts, 0.2, "R_Wasser"); sperr_f.append(pts[:-1])
                elif t.get("waterway") in ("ditch", "stream", "canal", "drain"): band(b_wasser, pts, 4.5, 0.2, "R_Wasser"); sperr_l.append((pts, 2.25))
                elif (t.get("landuse") in ("grass", "forest", "meadow", "flowerbed", "village_green") or t.get("natural") in ("scrub", "wood", "grassland")
                      or t.get("leisure") in ("park", "garden", "pitch")) and zu:
                    flaeche(b_gras, pts, 0.03 + rnd.random() * 0.01, "R_Gras")
                    wald = t.get("landuse") == "forest" or t.get("natural") in ("scrub", "wood")
                    xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
                    x0, x1 = max(min(xs), -R), min(max(xs), R); y0, y1 = max(min(ys), -R), min(max(ys), R)
                    if x1 > x0 and y1 > y0:                                    # nur im Inselausschnitt der Flaeche suchen
                        soll = int(min(26 if wald else 10, (x1 - x0) * (y1 - y0) / (60 if wald else 150) + 1)); ok = 0
                        for _ in range(soll * 8):
                            c = (rnd.uniform(x0, x1), rnd.uniform(y0, y1))
                            if drin(c, pts): baeume.append(c); ok += 1
                            if ok >= soll: break
                elif t.get("natural") == "tree_row":
                    for i in range(len(pts) - 1):
                        a, b = Vector(pts[i]), Vector(pts[i + 1]); k = max(1, int((b - a).length / 9))
                        for j in range(k): baeume.append(tuple(a.lerp(b, (j + 0.5) / k)))
                elif hw in BREITE:
                    br = BREITE[hw]
                    if hw == "motorway":
                        try: br = max(8.0, 3.7 * float(t.get("lanes", 3)) + 2)
                        except ValueError: pass
                    band(b_str, pts, br, 0.10, "R_Strasse"); sperr_l.append((pts, br / 2))
                    if hw not in ("motorway", "motorway_link"): fahrbahnen.append((pts, br))
                elif hw == "cycleway": band(b_rad, pts, 3.0, 0.08, "R_Radweg"); sperr_l.append((pts, 1.5))
                elif hw in ("footway", "path", "steps", "pedestrian", "platform"):
                    if zu and (t.get("area") == "yes" or hw in ("pedestrian", "platform")): flaeche(b_geh, pts, 0.06, "R_Gehweg"); sperr_f.append(pts[:-1])
                    else: band(b_geh, pts, 2.6, 0.06, "R_Gehweg"); sperr_l.append((pts, 1.3))
                elif rw in ("rail", "tram", "light_rail", "subway"):
                    band(b_gleis, pts, 3.4, 0.07, "R_Schotter"); sperr_l.append((pts, 1.7))
                    band(b_gleis, pts, 1.6, 0.14, "R_Schiene")                 # Gleis als ein kraeftiges Band statt zwei Haarlinien
                elif rw == "platform" and zu: flaeche(b_geh, pts, 0.30, "R_Gehweg")
        wellen(b_wasser, 0.2)
        for nm, bmx in (("Gruen", b_gras), ("Wasser", b_wasser), ("Strassen", b_str), ("Radwege", b_rad), ("Gehwege", b_geh), ("Gleise", b_gleis)):
            objekt(nm, bmx, coll, mats, zuschnitt=True)
        # Laternen: Mast mit leuchtendem Kopf, alle ~32 m entlang der Fahrbahnen, abwechselnd links und rechts
        bm = bmesh.new(); orte = []; seite = 1
        for pts, br in fahrbahnen:
            weg = 16.0
            for i in range(len(pts) - 1):
                a, b = Vector(pts[i]), Vector(pts[i + 1]); L = (b - a).length
                if L < 1e-6: continue
                r = (b - a) / L; n = Vector((-r.y, r.x))
                while weg < L:
                    c = a + r * weg + n * seite * (br / 2 + 1.6); weg += 32.0; seite = -seite
                    if not auf_insel(c.x, c.y, 4.0) or drin((c.x, c.y), um_weit) or any((c - o).length < 14.0 for o in orte) or len(orte) >= 70: continue
                    orte.append(c); k = c - n * seite * -1.0 * 1.3                # Kopf zeigt zur Fahrbahn
                    kasten(bm, c.x - 0.16, c.y - 0.16, c.x + 0.16, c.y + 0.16, 0.0, 6.4, "R_Mast")
                    kasten(bm, min(c.x, k.x) - 0.3, min(c.y, k.y) - 0.3, max(c.x, k.x) + 0.3, max(c.y, k.y) + 0.3, 6.25, 6.6, "R_Mast")
                    kasten(bm, k.x - 0.45, k.y - 0.45, k.x + 0.45, k.y + 0.45, 5.95, 6.25, "R_Laterne")
                weg -= L
        lat = objekt("Laternen", bm, coll, mats); lat["anzahl"] = len(orte)
        lat["orte"] = [round(v, 2) for o in orte for v in (o.x, o.y)]
        # Baeume: Stamm und rundliche Krone aus drei Kugeln (ein gemeinsames Mesh, viele Platzierungen)
        bm = bmesh.new()
        for v in bmesh.ops.create_cone(bm, cap_ends=True, segments=7, radius1=0.42, radius2=0.28, depth=3.4)["verts"]: v.co.z += 1.7
        n_stamm = len(bm.faces)
        for rad, dx, dy, dz, fz in ((3.0, 0.0, 0.0, 5.6, 0.9), (2.1, 1.7, 0.5, 7.0, 1.0), (1.8, -1.5, -1.0, 4.7, 1.0)):
            for v in bmesh.ops.create_icosphere(bm, subdivisions=2, radius=rad)["verts"]:
                v.co.x += dx; v.co.y += dy; v.co.z = v.co.z * fz + dz
        for i, f in enumerate(bm.faces):
            f.material_index = MI["R_Stamm"] if i < n_stamm else MI["R_Baum"]; f.smooth = i >= n_stamm
        me = bpy.data.meshes.new("Baum"); bm.to_mesh(me); bm.free()
        for m in mats: me.materials.append(m)
        c_b = sammlung("Baeume", coll); k = 0; gesetzt = []
        for _ in range(260): baeume.append((rnd.uniform(-R, R), rnd.uniform(-R, R)))   # frei gesetzte Baeume auf unbebautem Grund (Dekoration)
        for (x, y) in baeume:
            if len(gesetzt) >= 95: break
            if not auf_insel(x, y, 6.0) or not frei(x, y) or drin((x, y), um_baum) or any((x - u) ** 2 + (y - v) ** 2 < 49 for u, v in gesetzt): continue
            gesetzt.append((x, y))
            ob = bpy.data.objects.new(f"Baum_{k:03d}", me); c_b.objects.link(ob); k += 1
            ob.location = (x, y, 0.0); s = rnd.uniform(0.75, 1.3); ob.scale = (s, s, s * rnd.uniform(0.9, 1.25)); ob.rotation_euler.z = rnd.uniform(0, 6.28)
    if NACHBARN == "aus": return
    for nb in nachbar_d:
        um2 = [tuple(p) for p in nb["umriss"]]
        for nx, ny in ((1, 0), (-1, 0), (0, 1), (0, -1)): um2 = schnitt(um2, nx, ny, R - 0.6)
        if len(um2) < 3 or abs(flaeche2(um2)) < 25: continue
        um2 = ccw(um2)
        h = max(3.0, nb["hoehe_70p_m"])
        h = 0.6 if NACHBARN == "flach" else (min(h, NACHBAR_MAX) if NACHBARN == "niedrig" else h)
        bm = bmesh.new()
        F(bm, [(x, y, h) for x, y in um2], "R_Nachbar")
        for i in range(len(um2)):
            a, b = um2[i], um2[(i + 1) % len(um2)]
            F(bm, [(a[0], a[1], 0), (b[0], b[1], 0), (b[0], b[1], h), (a[0], a[1], h)], "R_Nachbar")
        ob = objekt("Nachbar_" + nb["bag_pand_id"].split(".")[-1], bm, coll, mats, fase=0.35)
        ob["hoehe_m"] = nb["hoehe_70p_m"]; ob["gekappt"] = NACHBARN == "niedrig" and nb["hoehe_70p_m"] > NACHBAR_MAX

def referenz(coll):
    """Luftbild als Ebene (nur zum Abgleich, wird nicht gerendert)."""
    pfad = os.path.join(ORDNER, "Referenz", "luftbild_the_edge.jpg")
    if not os.path.exists(pfad): return
    img = bpy.data.images.load(pfad, check_existing=True)
    m = bpy.data.materials.get("REF_Luftbild") or bpy.data.materials.new("REF_Luftbild")
    m.use_nodes = True; nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    t = nt.nodes.get("Luftbild") or nt.nodes.new("ShaderNodeTexImage"); t.name = "Luftbild"; t.image = img
    nt.links.new(t.outputs["Color"], b.inputs["Base Color"]); b.inputs["Roughness"].default_value = 1.0
    me = bpy.data.meshes.new("REF_Luftbild")
    me.from_pydata([(-80, -65, 0.3), (80, -65, 0.3), (80, 65, 0.3), (-80, 65, 0.3)], [], [(0, 1, 2, 3)])
    uv = me.uv_layers.new(name="UV")
    for i, c in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]): uv.data[i].uv = c
    me.materials.append(m)
    ob = bpy.data.objects.new("REF_Luftbild", me); coll.objects.link(ob)
    ob.hide_render = True; ob.hide_viewport = True

def licht_und_kameras(coll):
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    w = sc.world or bpy.data.worlds.new("Welt"); sc.world = w; w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.70, 0.81, 0.96, 1.0); bg.inputs["Strength"].default_value = 0.6
    sonne = bpy.data.lights.new("Sonne", "SUN"); sonne.energy = 3.0; sonne.angle = math.radians(1.5)
    so = bpy.data.objects.new("Sonne", sonne); coll.objects.link(so)
    so.rotation_euler = (math.radians(55), 0.0, math.radians(-112))      # Abendsonne aus Westnordwest
    ziel = bpy.data.objects.new("Fokus", None); coll.objects.link(ziel); ziel.location = (-2.0, -4.0, 24.0)
    def kamera(name, ort, skala):
        c = bpy.data.cameras.new(name); c.type = "ORTHO"; c.ortho_scale = skala; c.clip_start = 1.0; c.clip_end = 3000.0
        ob = bpy.data.objects.new(name, c); coll.objects.link(ob); ob.location = ort
        t = ob.constraints.new("TRACK_TO"); t.target = ziel; t.track_axis = "TRACK_NEGATIVE_Z"; t.up_axis = "UP_Y"
        return ob
    kamera("Kamera_Nordwest", (-300, 330, 300), 200)
    kamera("Kamera_Nordost", (330, 300, 300), 200)
    kamera("Kamera_Suedwest", (-330, -300, 300), 200)
    kamera("Kamera_Suedost", (300, -330, 300), 200)
    kamera("Kamera_Oben", (-2.0, -4.01, 800), 170)
    kamera("Kamera_Weit", (-520, 560, 560), 620)
    kamera("Kamera_Etage", (-150, 190, 330), 125)
    z3 = bpy.data.objects.new("Fokus_Insel", None); coll.objects.link(z3); z3.location = (0.0, 0.0, 14.0)
    kd = kamera("Kamera_Diorama", (-330, 370, 340), 330); kd.constraints[0].target = z3
    z2 = bpy.data.objects.new("Fokus_Atrium", None); coll.objects.link(z2); z2.location = (-2.0, 12.0, 15.0)
    ci = bpy.data.cameras.new("Kamera_Atrium"); ci.lens = 17.0; ci.clip_start = 0.2; ci.clip_end = 2000.0
    oi = bpy.data.objects.new("Kamera_Atrium", ci); coll.objects.link(oi); oi.location = (14.0, -17.0, 1.7)
    ti = oi.constraints.new("TRACK_TO"); ti.target = z2; ti.track_axis = "TRACK_NEGATIVE_Z"; ti.up_axis = "UP_Y"
    sc.camera = bpy.data.objects["Kamera_Nordwest"]
    sc.render.resolution_x, sc.render.resolution_y = 1920, 1200
    for vt in ("AgX", "Filmic", "Standard"):
        try: sc.view_settings.view_transform = vt; break
        except Exception: pass
    sc.view_settings.exposure = 0.0
    try: sc.view_settings.look = "AgX - Medium High Contrast"
    except Exception: pass
    for attr, val in (("taa_render_samples", 64), ("use_raytracing", True), ("use_shadows", True), ("use_gtao", True)):
        try: setattr(sc.eevee, attr, val)
        except Exception: pass

def main():
    aufraeumen()
    mats = materialien()
    c_geb = sammlung("Gebaeude"); c_um = sammlung("Umfeld"); c_ref = sammlung("Referenz"); c_licht = sammlung("Licht_Kamera")
    etagen(c_geb, mats)
    atrium(c_geb, mats)
    anbau_und_sockel(c_geb, mats)
    lay = erzeuge_layout()
    json.dump(lay, open(os.path.join(ORDNER, "Daten", "manifest.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    innenausbau(c_geb, mats, lay)
    atrium_innen(c_geb, mats)
    umfeld(c_um, mats)
    referenz(c_ref)
    licht_und_kameras(c_licht)
    return {"objekte": len(bpy.data.objects), "etagen": N_ETAGEN,
            "tische": sum(1 for p in lay["plaetze"] if p["art"] == "tisch"), "raeume": sum(1 for p in lay["plaetze"] if p["art"] == "raum"),
            "flaechen": sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH" and not o.name.startswith("Baum_")),
            "baeume": sum(1 for o in bpy.data.objects if o.name.startswith("Baum_"))}

ERGEBNIS = main()
