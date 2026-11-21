# -*- coding: utf-8 -*-
"""export_glb.py - schreibt das Modell fuer den Viewer nach public/ (die .blend bleibt unveraendert).

Start in Blender (Scripting), nachdem build_edge.py gelaufen ist:
    ORDNER = r"C:\\path\\to\\repo\\model"
    exec(open(ORDNER + r"\\Skripte\\export_glb.py", encoding="utf-8").read())

Schreibt zwei Dateien direkt in den Ordner public/ des Repos (eine Ebene ueber model/):
    public/edge.glb       das Modell
    public/manifest.json  Kopie von model/Daten/manifest.json (Platz-Katalog aus build_edge.py)
Danach ist nichts mehr von Hand zu kopieren.

Im Export: Gebaeude (Etage_XX, Etage_XX_Innen, Atrium, Anbau) und Umfeld.
Nicht im Export: Tische (zeichnet der Viewer aus manifest.json), Luftbild, Kameras, Licht.
Eigenschaften wie ebene, z_unten, z_oben, z_max stehen als "extras" an den Knoten.
"""
import bpy, os, shutil

ORDNER = globals().get("ORDNER") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUBLIC = os.path.join(os.path.dirname(os.path.normpath(ORDNER)), "public")   # der Viewer liest von hier
ZIEL = os.path.join(PUBLIC, "edge.glb")
KATALOG = os.path.join(ORDNER, "Daten", "manifest.json")
os.makedirs(PUBLIC, exist_ok=True)

def main():
    alt = {ob.name: (ob.hide_viewport, ob.hide_render, ob.select_get()) for ob in bpy.context.view_layer.objects}
    n = 0
    for ob in bpy.context.view_layer.objects:
        mit = ob.type == "MESH" and not ob.name.endswith("_Tische") and not ob.name.startswith("REF_")
        ob.hide_viewport = False; ob.hide_render = False
        ob.hide_set(not mit)
        ob.select_set(mit)
        n += mit
    try:
        bpy.ops.export_scene.gltf(filepath=ZIEL, export_format="GLB", use_selection=True, export_extras=True,
                                  export_yup=True, export_apply=True, export_cameras=False, export_lights=False,
                                  export_animations=False)
    finally:
        for ob in bpy.context.view_layer.objects:
            hv, hr, sel = alt.get(ob.name, (False, False, False))
            ob.hide_set(False); ob.hide_viewport = hv; ob.hide_render = hr; ob.select_set(sel)
    shutil.copyfile(KATALOG, os.path.join(PUBLIC, "manifest.json"))
    return {"datei": ZIEL, "katalog": os.path.join(PUBLIC, "manifest.json"), "objekte": n,
            "mb": round(os.path.getsize(ZIEL) / 1e6, 2)}

EXPORT = main()
