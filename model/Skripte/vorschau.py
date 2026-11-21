"""Zeichnet eine einfache Vorschau der OBJ-Dateien (ohne Blender). Aufruf: python vorschau.py <ordner>"""
import sys, os
import matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt
from mpl_toolkits.mplot3d.art3d import Poly3DCollection

def lade(pfad):
    vs = []; fl = []; mtl = None
    for z in open(pfad, encoding="utf-8"):
        p = z.split()
        if not p: continue
        if p[0] == "v": vs.append(tuple(map(float, p[1:4])))
        elif p[0] == "usemtl": mtl = p[1]
        elif p[0] == "f": fl.append(([vs[int(i) - 1] for i in p[1:]], mtl))
    return fl

FARBE = {"RoofSurface": "#3b6fb5", "WallSurface": "#e9ebef", "GroundSurface": "#999999", "Flaeche": "#cccccc"}
def bild(ordner, lod, ziel):
    edge = lade(os.path.join(ordner, f"the_edge_lod{lod}.obj"))
    nb = lade(os.path.join(ordner, "umfeld_nachbarn_lod22.obj"))
    fig = plt.figure(figsize=(16, 8))
    for k, (elev, azim, titel) in enumerate([(28, -60, "von Suedwesten"), (28, 120, "von Nordosten (Atriumseite)")]):
        ax = fig.add_subplot(1, 2, k + 1, projection="3d")
        ax.add_collection3d(Poly3DCollection([f for f, m in nb if all(abs(c) < 160 for v in f for c in v[:2])],
                                             facecolor="#d5d8dd", edgecolor="#b0b4bb", linewidths=0.2, alpha=0.5))
        for typ in ("WallSurface", "RoofSurface"):
            ax.add_collection3d(Poly3DCollection([f for f, m in edge if m == typ], facecolor=FARBE[typ],
                                                 edgecolor="#222222", linewidths=0.25))
        ax.set_xlim(-110, 110); ax.set_ylim(-110, 110); ax.set_zlim(0, 120)
        ax.set_box_aspect((220, 220, 120)); ax.view_init(elev, azim); ax.set_axis_off()
        ax.set_title(f"The Edge, 3DBAG LoD {lod[0]}.{lod[1]} - {titel}")
    fig.tight_layout(); fig.savefig(ziel, dpi=110); plt.close(fig)

if __name__ == "__main__":
    o = sys.argv[1]
    for lod in ("22", "13"):
        bild(o, lod, os.path.join(o, f"vorschau_lod{lod}.png"))
