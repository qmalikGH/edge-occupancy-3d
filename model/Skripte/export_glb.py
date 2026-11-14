# -*- coding: utf-8 -*-
"""export_glb.py - schreibt das Modell als edge.glb fuer den Viewer (die .blend bleibt unveraendert).

Start in Blender (Scripting), nachdem build_edge.py gelaufen ist:
    ORDNER = r"C:\\path\\to\\repo\\model"
    exec(open(ORDNER + r"\\Skripte\\export_glb.py", encoding="utf-8").read())

Im Export: Gebaeude (Etage_XX, Etage_XX_Innen, Atrium, Anbau) und Umfeld.
Nicht im Export: Tische (zeichnet der Viewer aus manifest.json), Luftbild, Kameras, Licht.
Eigenschaften wie ebene, z_unten, z_oben, z_max stehen als "extras" an den Knoten.
"""
import bpy, os

ORDNER = globals().get("ORDNER") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ZIEL = os.path.join(ORDNER, "App", "edge.glb")
os.makedirs(os.path.dirname(ZIEL), exist_ok=True)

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
                                  export_yup=True, export_apply=False, export_cameras=False, export_lights=False,
                                  export_animations=False)
    finally:
        for ob in bpy.context.view_layer.objects:
            hv, hr, sel = alt.get(ob.name, (False, False, False))
            ob.hide_set(False); ob.hide_viewport = hv; ob.hide_render = hr; ob.select_set(sel)
    return {"datei": ZIEL, "objekte": n, "mb": round(os.path.getsize(ZIEL) / 1e6, 2)}

EXPORT = main()
