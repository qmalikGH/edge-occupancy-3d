# -*- coding: utf-8 -*-
"""look_nacht.py - Vorschau des Nacht-Dioramas in Blender (nur zum Beurteilen des Modells).

Start nach build_edge.py:
    exec(open(ORDNER + r"\\Skripte\\look_nacht.py", encoding="utf-8").read())
    nacht_bild(ORDNER + r"\\Renders\\v6_Nacht.png")

Stellt Licht und Leuchtfarben nur fuer das Bild um und setzt danach alles zurueck.
Der Export (edge.glb) bleibt davon unberuehrt; das Nachtlicht der App macht der Viewer selbst.
"""
import bpy, math

def nacht_bild(pfad, kamera="Kamera_Diorama", tag=False):
    sc = bpy.context.scene
    bg = next(n for n in sc.world.node_tree.nodes if n.type == "BACKGROUND")
    alt_bg = (tuple(bg.inputs["Color"].default_value), bg.inputs["Strength"].default_value)
    sonne = bpy.data.objects["Sonne"]; alt_s = (sonne.data.energy, tuple(sonne.data.color), tuple(sonne.rotation_euler), sonne.data.angle)
    alt_cam = sc.camera; alt_exp = sc.view_settings.exposure
    neu = []; alt_mat = {}
    def leuchten(name, farbe, staerke):
        m = bpy.data.materials.get(name)
        if not m: return
        b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        alt_mat[name] = (tuple(b.inputs["Emission Color"].default_value), b.inputs["Emission Strength"].default_value)
        b.inputs["Emission Color"].default_value = (*farbe, 1.0); b.inputs["Emission Strength"].default_value = staerke
    def lampe(art, name, ort, energie, farbe, **kw):
        l = bpy.data.lights.new(name, art); l.energy = energie; l.color = farbe
        for k, v in kw.items(): setattr(l, k, v)
        o = bpy.data.objects.new(name, l); sc.collection.objects.link(o); o.location = ort; neu.append(o); return o
    try:
        if not tag:
            bg.inputs["Color"].default_value = (0.006, 0.010, 0.035, 1.0); bg.inputs["Strength"].default_value = 1.0
            sonne.data.energy = 0.6; sonne.data.color = (0.36, 0.60, 1.0); sonne.data.angle = math.radians(6)   # kuehles Mondlicht
            sonne.rotation_euler = (math.radians(48), 0.0, math.radians(-150))
            leuchten("R_Glas", (1.0, 0.42, 0.10), 1.5); leuchten("R_Glas_Innen", (1.0, 0.46, 0.13), 1.2)
            leuchten("R_Leuchtdecke", (1.0, 0.55, 0.22), 0.8); leuchten("R_Lampe", (1.0, 0.55, 0.22), 2.0); leuchten("R_Laterne", (1.0, 0.60, 0.25), 6.0)
            leuchten("R_Glas_Atrium", (1.0, 0.80, 0.55), 0.15)
            # farbiges Randlicht (pink von Osten), warmes Licht im Atrium und unter dem Vordach, kuehles Licht am Wasser
            p = lampe("SUN", "N_Rand", (0, 0, 0), 0.45, (1.0, 0.18, 0.62)); p.rotation_euler = (math.radians(70), 0.0, math.radians(75))
            lampe("POINT", "N_Atrium", (2.0, 0.0, 9.0), 22000, (1.0, 0.50, 0.18), shadow_soft_size=4.0)
            lampe("POINT", "N_Atrium2", (-12.0, 4.0, 26.0), 14000, (1.0, 0.52, 0.20), shadow_soft_size=4.0)
            lampe("POINT", "N_Eingang", (-15.0, -42.0, 9.0), 9000, (1.0, 0.50, 0.18), shadow_soft_size=2.0)
            lat = bpy.data.objects.get("Laternen")
            if lat and "orte" in lat:
                o = list(lat["orte"])
                for i in range(0, len(o), 2):
                    lampe("SPOT", f"N_Lat_{i}", (o[i], o[i + 1], 5.7), 5000, (1.0, 0.55, 0.20), spot_size=2.2, spot_blend=1.0, shadow_soft_size=0.5)
            sc.view_settings.exposure = 0.0
        if tag: bg.inputs["Strength"].default_value = 0.28; sonne.data.energy = 4.2
        sc.camera = bpy.data.objects[kamera]
        sc.render.filepath = pfad; sc.render.image_settings.file_format = "PNG"
        bpy.ops.render.render(write_still=True)
    finally:
        for o in neu:
            d = o.data; bpy.data.objects.remove(o, do_unlink=True); bpy.data.lights.remove(d)
        for name, (c, s) in alt_mat.items():
            b = next(n for n in bpy.data.materials[name].node_tree.nodes if n.type == "BSDF_PRINCIPLED")
            b.inputs["Emission Color"].default_value = c; b.inputs["Emission Strength"].default_value = s
        bg.inputs["Color"].default_value = alt_bg[0]; bg.inputs["Strength"].default_value = alt_bg[1]
        sonne.data.energy, sonne.data.color, sonne.rotation_euler, sonne.data.angle = alt_s[0], alt_s[1], alt_s[2], alt_s[3]
        sc.camera = alt_cam; sc.view_settings.exposure = alt_exp
    return pfad
