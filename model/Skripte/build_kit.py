# -*- coding: utf-8 -*-
"""build_kit.py - the things on the office floors, for the scene page (scene.html), and the soft light on every floor.

Runs without a window, from the repository's root:
    blender --background --factory-startup --python model/Skripte/build_kit.py              everything (one to two minutes with a graphics card)
    blender --background --factory-startup --python model/Skripte/build_kit.py -- kit       only the things (seconds)
    ... -- light 7 8        the light of these levels        ... -- patterns        ... -- small   the small pictures, from the large ones
    add "preview" to also render a picture of the things to model/Renders/kit.png

Reads  model/Daten/scene_floors.json     what stands where (written by `npm run scene`)
Writes src/scene/assets/kit.glb          the things, all modelled here; no templates, no photos
       src/scene/assets/wood.webp, carpet.webp            patterns, calculated
       src/scene/assets/floor-02-sky.webp, -lamps.webp …  how much light of the sky and of the lamps reaches each spot of a floor
       src/scene/assets/floors-sky.webp, -lamps.webp      the same of all floors, small, in one picture (for the whole building)

The kit: metres, z up, every thing stands on z = 0 and looks along +y (in the glb: -z). Parts of a person are separate, because they move.
People have no faces and resemble nobody.
"""
import bpy, bmesh, json, math, os, sys
import numpy as np
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, "src", "scene", "assets")
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []

# ----------------------------------------------------------------------------- materials
MATERIALS = {  # colour (linear), roughness, metal. "Tint_*" are white: the page gives every instance its own colour.
    "Tint_Shirt": ((1, 1, 1), 0.85, 0), "Tint_Skin": ((1, 1, 1), 0.6, 0), "Tint_Hair": ((1, 1, 1), 0.7, 0),
    "Trousers": ((0.035, 0.045, 0.075), 0.9, 0), "Shoes": ((0.012, 0.012, 0.015), 0.5, 0),
    "Oak": ((0.55, 0.34, 0.17), 0.55, 0), "White": ((0.82, 0.82, 0.80), 0.45, 0), "Dark": ((0.025, 0.028, 0.035), 0.5, 0.2),
    "Steel": ((0.42, 0.44, 0.47), 0.35, 0.8), "Fabric": ((0.10, 0.17, 0.23), 0.95, 0), "Screen": ((0.35, 0.55, 0.80), 0.3, 0),
    "Paper": ((0.88, 0.86, 0.80), 0.9, 0), "Mug": ((0.75, 0.28, 0.12), 0.4, 0), "Leaf": ((0.07, 0.22, 0.06), 0.8, 0),
    "Pot": ((0.75, 0.73, 0.69), 0.8, 0), "Tint_Case": ((1, 1, 1), 0.45, 0.1), "Blade": ((0.12, 0.30, 0.55), 0.4, 0.2), "Lamp": ((1.0, 0.86, 0.62), 0.5, 0),
}

def material(name):
    m = bpy.data.materials.get(name)
    if m: return m
    colour, rough, metal = MATERIALS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*colour, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    if name in ("Screen", "Lamp"):
        b.inputs["Emission Color"].default_value = (*colour, 1); b.inputs["Emission Strength"].default_value = 1.0
    return m

# ----------------------------------------------------------------------------- shapes
def finish(name, bm, mat, smooth=True, angle=40):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    me.materials.append(material(mat))
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    if smooth:
        for p in me.polygons: p.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(angle))
    return ob

def box(name, mat, size, at, bevel=0.0, segments=1, turn=None):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=segments, profile=0.5, affect="EDGES")
    if turn: bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=turn, verts=bm.verts)
    bmesh.ops.translate(bm, vec=at, verts=bm.verts)
    return finish(name, bm, mat)

def tube(name, mat, a, b, r, r2=None, sides=10):
    a, b = Vector(a), Vector(b); d = b - a
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=sides, radius1=r, radius2=r if r2 is None else r2, depth=d.length)
    bmesh.ops.transform(bm, matrix=Matrix.Translation((a + b) / 2) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4(), verts=bm.verts)
    return finish(name, bm, mat)

def ball(name, mat, at, r, u=14, v=10):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=1.0)
    bmesh.ops.scale(bm, vec=r if isinstance(r, (tuple, list)) else (r, r, r), verts=bm.verts); bmesh.ops.translate(bm, vec=at, verts=bm.verts)
    return finish(name, bm, mat, angle=180)

def join(name, parts):
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1: bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active; ob.name = ob.data.name = name
    return ob

def melt(ob, voxel, triangles, smooth=6):
    """Grows overlapping shapes together into one soft body, like clay, and thins it out."""
    bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    m = ob.modifiers.new("melt", "REMESH"); m.mode = "VOXEL"; m.voxel_size = voxel; m.use_smooth_shade = True
    s = ob.modifiers.new("smooth", "SMOOTH"); s.factor = 0.5; s.iterations = smooth
    bpy.ops.object.modifier_apply(modifier="melt"); bpy.ops.object.modifier_apply(modifier="smooth")
    n = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    d = ob.modifiers.new("thin", "DECIMATE"); d.ratio = min(1.0, triangles / n)
    bpy.ops.object.modifier_apply(modifier="thin")
    for p in ob.data.polygons: p.use_smooth = True
    return ob

def capsules(name, mat, segments):
    """Segments (a, b, radius at a, radius at b) with round ends, to be melted."""
    parts = []
    for i, (a, b, ra, rb) in enumerate(segments):
        parts += [tube(f"{name}{i}", mat, a, b, ra, rb, 14), ball(f"{name}{i}a", mat, a, ra), ball(f"{name}{i}b", mat, b, rb)]
    return join(name, parts)

# ----------------------------------------------------------------------------- people
SEAT_H = 0.47
SHOULDER = Vector((0.205, 0.02, 1.06))   # right shoulder; the arms turn about it
NECK = Vector((0, 0.03, 1.135))           # the head turns about it

def person():
    # Shirt: hips to shoulders, with a collar. Slightly big heads and soft shapes, like figures in an architecture model.
    shirt = [((-0.07, 0, 0.60), (0.07, 0, 0.60), 0.145, 0.145), ((0, 0.0, 0.62), (0, 0.015, 0.98), 0.155, 0.165),
             ((-0.15, 0.02, 1.02), (0.15, 0.02, 1.02), 0.082, 0.082), ((-0.06, 0.02, 0.92), (0.06, 0.02, 0.92), 0.145, 0.145)]
    a = melt(capsules("Person_Shirt", "Tint_Shirt", shirt), 0.026, 420)
    legs = []
    for s in (-1, 1):
        legs += [((s * 0.085, -0.02, 0.55), (s * 0.105, 0.40, 0.53), 0.10, 0.072), ((s * 0.105, 0.40, 0.53), (s * 0.11, 0.38, 0.11), 0.068, 0.05)]
    b = melt(capsules("Person_Trousers", "Trousers", legs + [((-0.07, -0.02, 0.555), (0.07, -0.02, 0.555), 0.125, 0.125)]), 0.026, 420)
    c = join("Person_Shoes", [box(f"shoe{s}", "Shoes", (0.095, 0.25, 0.08), (s * 0.112, 0.43, 0.045), 0.032, 3) for s in (-1, 1)])
    # Head and neck, origin at the neck.
    head = [ball("h", "Tint_Skin", (0, 0.012, 0.175), (0.104, 0.118, 0.135), 20, 14), tube("n", "Tint_Skin", (0, -0.012, -0.05), (0, 0, 0.10), 0.052, 0.05, 12)]
    d = melt(join("Person_Head", head), 0.018, 360, 4)
    hair = {  # three cuts; all of them simple caps that leave the front of the head free
        "Person_Hair_Short": [ball("a", "Tint_Hair", (0, -0.018, 0.205), (0.114, 0.118, 0.122), 20, 14)],
        "Person_Hair_Long": [ball("a", "Tint_Hair", (0, -0.018, 0.205), (0.118, 0.12, 0.124), 20, 14), ball("b", "Tint_Hair", (0, -0.075, 0.08), (0.10, 0.062, 0.145), 16, 12)],
        "Person_Hair_Bun": [ball("a", "Tint_Hair", (0, -0.018, 0.203), (0.114, 0.118, 0.12), 20, 14), ball("b", "Tint_Hair", (0, -0.115, 0.275), 0.056, 14, 10)],
    }
    caps = []
    for name, parts in hair.items():
        h = join(name, parts)
        bm = bmesh.new(); bm.from_mesh(h.data)
        # The face side is cut free along a slanted plane.
        g = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0.055, 0.22), plane_no=(0, 0.80, -0.60), clear_outer=True)
        edges = [e for e in g["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
        if edges: bmesh.ops.holes_fill(bm, edges=edges)
        bm.to_mesh(h.data); bm.free()
        caps.append(melt(h, 0.017, 300, 3))
    # Right arm, bent to the keyboard, origin at the shoulder. The page mirrors it for the left one.
    e, w = Vector((0.055, 0.05, -0.245)), Vector((-0.045, 0.31, -0.225))
    arm = melt(capsules("Person_Arm", "Tint_Shirt", [((0, 0, 0), e, 0.062, 0.05), (e, w, 0.049, 0.038)]), 0.016, 260, 4)
    hand = melt(join("Person_Hand", [ball("p", "Tint_Skin", w + Vector((-0.012, 0.055, -0.004)), (0.04, 0.062, 0.026), 14, 10), tube("t", "Tint_Skin", w, w + Vector((-0.01, 0.04, 0)), 0.029, 0.03, 10)]), 0.012, 120, 2)
    # A folded sheet of paper to fan with, held in the right hand.
    p = w + Vector((-0.02, 0.10, 0.0))
    fan = join("Fan", [box(f"f{i}", "Paper", (0.066, 0.27, 0.004), (p.x + (i - 2) * 0.060, p.y + 0.135, p.z + (0.008 if i % 2 else -0.008)), turn=Matrix.Rotation(math.radians(10 if i % 2 else -10), 3, "Y")) for i in range(5)])
    return [a, b, c, d, *caps, arm, hand, fan]

# ----------------------------------------------------------------------------- furniture
def furniture():
    out = []
    # Desk 1.8 x 0.84 m, its person sits at -y. White top with an oak edge, steel frame, thin screen towards the neighbour opposite.
    top = [box("t", "White", (1.76, 0.82, 0.022), (0, 0, 0.729), 0.006), box("e", "Oak", (1.77, 0.83, 0.020), (0, 0, 0.708), 0.006)]
    frame = []
    for s in (-1, 1):
        frame += [box(f"l{s}", "Steel", (0.045, 0.045, 0.69), (s * 0.80, -0.30, 0.35), 0.01), box(f"k{s}", "Steel", (0.045, 0.045, 0.69), (s * 0.80, 0.34, 0.35), 0.01),
                  box(f"b{s}", "Steel", (0.04, 0.66, 0.035), (s * 0.80, 0.02, 0.675), 0.008)]
    frame.append(box("c", "Steel", (1.58, 0.035, 0.035), (0, 0.30, 0.675), 0.008))
    out.append(join("Desk", top + frame))
    out.append(join("Desk_Divider", [box("d", "Fabric", (1.70, 0.025, 0.36), (0, 0.405, 0.90), 0.011)]))
    screen = [box("s", "Dark", (0.60, 0.022, 0.355), (0, 0.17, 1.075), 0.009), box("f", "Dark", (0.05, 0.03, 0.22), (0, 0.195, 0.86), 0.008), box("g", "Dark", (0.24, 0.17, 0.012), (0, 0.19, 0.747), 0.005)]
    out.append(join("Screen", screen))
    out.append(box("Screen_Picture", "Screen", (0.575, 0.002, 0.325), (0, 0.1575, 1.077)))
    keys = [box("k", "Dark", (0.40, 0.125, 0.014), (0, -0.16, 0.748), 0.005), box("m", "Dark", (0.055, 0.095, 0.022), (0.30, -0.16, 0.751), 0.009, 3)]
    out.append(join("Keyboard", keys))
    mug = [tube("a", "Mug", (-0.52, -0.02, 0.741), (-0.52, -0.02, 0.835), 0.036, 0.040, 16), tube("b", "Dark", (-0.52, -0.02, 0.834), (-0.52, -0.02, 0.837), 0.033, 0.033, 16)]
    out.append(join("Things_A", mug + [box("n", "Paper", (0.21, 0.29, 0.016), (-0.56, -0.24, 0.749), 0.003, turn=Matrix.Rotation(0.18, 3, "Z"))]))
    plant = [tube("p", "Pot", (0.62, 0.12, 0.741), (0.62, 0.12, 0.83), 0.045, 0.058, 16)]
    for i in range(9):
        a = i * 2.4; plant.append(ball(f"l{i}", "Leaf", (0.62 + math.cos(a) * 0.045, 0.12 + math.sin(a) * 0.045, 0.88 + (i % 3) * 0.028), (0.038, 0.038, 0.05), 6, 4))
    out.append(join("Things_B", plant + [box("n", "Paper", (0.21, 0.29, 0.008), (-0.50, -0.14, 0.745), 0.002, turn=Matrix.Rotation(-0.25, 3, "Z")), box("q", "Oak", (0.15, 0.22, 0.03), (-0.62, 0.16, 0.756), 0.005)]))
    # Chair: shell of fabric, steel column, star of five.
    chair = [box("s", "Fabric", (0.47, 0.45, 0.07), (0, 0.02, SEAT_H - 0.03), 0.032, 4), box("b", "Fabric", (0.43, 0.055, 0.46), (0, -0.235, 0.82), 0.026, 4, Matrix.Rotation(math.radians(6), 3, "X")),
             box("h", "Dark", (0.06, 0.03, 0.30), (0, -0.262, 0.56), 0.01), box("i", "Dark", (0.07, 0.26, 0.03), (0, -0.14, 0.405), 0.01), tube("c", "Steel", (0, 0, 0.10), (0, 0, 0.41), 0.028)]
    for i in range(5):
        a = math.radians(90 + i * 72); chair += [tube(f"a{i}", "Dark", (0, 0, 0.11), (math.cos(a) * 0.27, math.sin(a) * 0.27, 0.07), 0.022, 0.016, 6), ball(f"r{i}", "Dark", (math.cos(a) * 0.27, math.sin(a) * 0.27, 0.032), 0.032, 8, 6)]
    out.append(join("Chair", chair))
    # Lamp: a long slim pendant over two desks side by side (its length is along x).
    out.append(join("Lamp", [box("b", "Steel", (3.2, 0.06, 0.04), (0, 0, 2.285), 0.01, 1), tube("w1", "Dark", (-1.2, 0, 2.30), (-1.2, 0, 3.0), 0.006, sides=5), tube("w2", "Dark", (1.2, 0, 2.30), (1.2, 0, 3.0), 0.006, sides=5)]))
    out.append(box("Lamp_Light", "Lamp", (3.2, 0.15, 0.03), (0, 0, 2.25), 0.01, 1))
    # Meeting table of unit length: the page stretches it along x.
    out.append(join("Table", [box("t", "Oak", (1.0, 1.1, 0.04), (0, 0, 0.73), 0.01, 2), box("f", "Dark", (0.82, 0.12, 0.70), (0, 0, 0.36), 0.01)]))
    # Plant in a tall pot.
    big = [tube("p", "Pot", (0, 0, 0), (0, 0, 0.42), 0.17, 0.22, 20), tube("e", "Dark", (0, 0, 0.415), (0, 0, 0.425), 0.2, 0.2, 20)]
    rnd = np.random.default_rng(7)
    for i in range(16):
        a = i * 2.39996; r = 0.10 + 0.16 * (i / 16); z = 0.75 + 0.75 * (1 - i / 16) + rnd.uniform(-0.06, 0.06)
        tip = Vector((math.cos(a) * r, math.sin(a) * r, z)); big.append(tube(f"s{i}", "Leaf", (0, 0, 0.42), tip, 0.008, 0.005, 4))
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=6, radius=1.0); bmesh.ops.scale(bm, vec=(0.055, 0.17, 0.016), verts=bm.verts)
        bmesh.ops.transform(bm, matrix=Matrix.Translation(tip) @ Matrix.Rotation(a - math.pi / 2, 4, "Z") @ Matrix.Rotation(math.radians(28), 4, "X"), verts=bm.verts)
        big.append(finish(f"b{i}", bm, "Leaf", angle=180))
    out.append(join("Plant", big))
    return out

# ----------------------------------------------------------------------------- simple versions, for the whole building
def simple():
    out = []
    out.append(join("Far_Desk", [box("t", "White", (1.77, 0.83, 0.05), (0, 0, 0.72)), box("l", "Steel", (0.05, 0.70, 0.70), (-0.82, 0, 0.35)), box("r", "Steel", (0.05, 0.70, 0.70), (0.82, 0, 0.35)),
                                  box("d", "Fabric", (1.70, 0.03, 0.36), (0, 0.405, 0.90)), box("s", "Dark", (0.60, 0.03, 0.36), (0, 0.17, 1.07)), box("p", "Screen", (0.56, 0.005, 0.32), (0, 0.15, 1.07))]))
    out.append(join("Far_Chair", [box("s", "Fabric", (0.46, 0.44, 0.08), (0, 0.02, SEAT_H - 0.03)), box("b", "Fabric", (0.42, 0.06, 0.48), (0, -0.24, 0.80)), box("f", "Dark", (0.34, 0.34, 0.05), (0, 0, 0.05)), box("c", "Dark", (0.05, 0.05, 0.40), (0, 0, 0.25))]))
    body = capsules("b", "Tint_Shirt", [((0, 0, 0.62), (0, 0.015, 0.95), 0.165, 0.175), ((-0.17, 0.02, 1.02), (0.17, 0.02, 1.02), 0.085, 0.085), ((0.20, 0.06, 0.96), (0.14, 0.36, 0.82), 0.055, 0.045), ((-0.20, 0.06, 0.96), (-0.14, 0.36, 0.82), 0.055, 0.045)])
    out.append(melt(body, 0.035, 90)); out[-1].name = out[-1].data.name = "Far_Shirt"
    out.append(join("Far_Trousers", [box("a", "Trousers", (0.34, 0.50, 0.16), (0, 0.18, 0.54)), box("b", "Trousers", (0.30, 0.13, 0.46), (0, 0.40, 0.25))]))
    out.append(ball("Far_Head", "Tint_Skin", (0, 0.045, 1.31), (0.115, 0.125, 0.14), 7, 5))
    h = ball("Far_Hair", "Tint_Hair", (0, 0.008, 1.345), (0.128, 0.130, 0.128), 7, 5); out.append(h)
    return out

# ----------------------------------------------------------------------------- cooling unit on the roof
def cooler():
    """5.2 x 3.5 x 2.4 m on a frame, fan on top; the fan turns, the case gets its colour from the page."""
    case = [box("c", "Tint_Case", (5.2, 3.5, 1.9), (0, 0, 1.45), 0.08, 3), box("k", "Tint_Case", (5.3, 3.6, 0.14), (0, 0, 2.42), 0.05, 2)]
    dark = []
    for s in (-1, 1):
        dark += [box(f"g{s}{i}", "Dark", (4.5, 0.06, 0.07), (0, s * 1.76, 0.78 + i * 0.16), turn=Matrix.Rotation(s * 0.5, 3, "X")) for i in range(9)]
        dark += [box(f"e{s}", "Steel", (4.7, 0.03, 1.55), (0, s * 1.745, 1.42))]
        dark += [box(f"f{s}{t}", "Steel", (0.16, 0.16, 0.5), (t * 2.3, s * 1.45, 0.25), 0.02) for t in (-1, 1)]
    ring = []
    bm = bmesh.new(); outer, inner = [], []
    for i in range(32):
        a = i / 32 * math.tau; ring.append(tube(f"r{i}", "Dark", (math.cos(a) * 1.5, math.sin(a) * 1.5, 2.62), (math.cos(a + math.tau / 32) * 1.5, math.sin(a + math.tau / 32) * 1.5, 2.62), 0.07, sides=6))
    bm.free()
    well = [tube("w", "Dark", (0, 0, 2.47), (0, 0, 2.52), 1.46, sides=32)]
    pipe = [tube("p1", "Steel", (2.6, -0.8, 0.9), (3.1, -0.8, 0.9), 0.11, sides=10), tube("p2", "Steel", (3.1, -0.8, 0.9), (3.1, -0.8, 0.05), 0.11, sides=10), tube("p3", "Steel", (2.6, 0.8, 0.9), (3.1, 0.8, 0.9), 0.11, sides=10), tube("p4", "Steel", (3.1, 0.8, 0.9), (3.1, 0.8, 0.05), 0.11, sides=10)]
    a = join("Cooler", case + dark + ring + well + pipe)
    blades = [tube("hub", "Steel", (0, 0, 2.55), (0, 0, 2.70), 0.24, sides=14)]
    for i in range(5):
        t = i / 5 * math.tau
        blades.append(box(f"b{i}", "Blade", (1.14, 0.52, 0.035), (0, 0, 0), 0.015, 1, Matrix.Rotation(0.42, 3, "X"))); blades[-1].matrix_world = Matrix.Rotation(t, 4, "Z") @ Matrix.Translation((0.80, 0, 2.62))
    for b in blades[1:]:
        b.data.transform(b.matrix_world); b.matrix_world = Matrix()
    return [a, join("Cooler_Fan", blades)]

def counts(objects):
    return {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objects}

def export(objects):
    os.makedirs(OUT, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects: o.select_set(True)
    path = os.path.join(OUT, "kit.glb")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_apply=True, export_texcoords=False, export_cameras=False, export_lights=False, export_animations=False)
    print("KIT", round(os.path.getsize(path) / 1e3), "kB", counts(objects))

# ----------------------------------------------------------------------------- a picture of the kit, to look at
def gpu():
    p = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA", "HIP", "ONEAPI"):
        try: p.compute_device_type = kind; p.get_devices()
        except Exception: continue
        if any(d.type == kind for d in p.devices):
            for d in p.devices: d.use = d.type == kind
            return "GPU"
    return "CPU"

def place(source, matrix, colours=None):
    o = source.copy()
    if colours:  # its own colour, as the page does it
        o.data = source.data.copy(); m = material(o.data.materials[0].name).copy()
        next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (*colours, 1); o.data.materials[0] = m
    o.matrix_world = matrix; bpy.context.scene.collection.objects.link(o); o.hide_render = False
    return o

def preview(kit):
    k = {o.name: o for o in kit}
    for o in kit: o.hide_render = True
    sc = bpy.context.scene
    mirror = Matrix.Scale(-1, 4, (1, 0, 0))
    shirts = [(0.10, 0.20, 0.34), (0.55, 0.50, 0.42), (0.16, 0.30, 0.22), (0.42, 0.16, 0.12)]; skins = [(0.72, 0.45, 0.32), (0.30, 0.15, 0.09), (0.60, 0.34, 0.22), (0.82, 0.56, 0.43)]
    hairs = [(0.02, 0.015, 0.012), (0.20, 0.09, 0.03), (0.45, 0.30, 0.13), (0.03, 0.02, 0.02)]; cuts = ["Short", "Long", "Bun", "Short"]
    for i in range(4):
        row, col = i // 2, i % 2
        turn = Matrix.Rotation(math.pi if row else 0, 4, "Z"); base = turn @ Matrix.Translation((-0.9 + col * 1.8, -0.45, 0))
        for n in ("Desk", "Screen", "Screen_Picture", "Keyboard", "Things_A" if i % 2 else "Things_B") + (("Desk_Divider",) if row == 0 else ()): place(k[n], base)
        at = base @ Matrix.Translation((0, -0.5, 0)); place(k["Chair"], at)
        place(k["Person_Shirt"], at, shirts[i]); place(k["Person_Trousers"], at); place(k["Person_Shoes"], at)
        head = at @ Matrix.Translation(NECK) @ Matrix.Rotation(math.radians(-8), 4, "X")
        place(k["Person_Head"], head, skins[i]); place(k["Person_Hair_" + cuts[i]], head, hairs[i])
        right = at @ Matrix.Translation(SHOULDER) @ (Matrix.Rotation(math.radians(62), 4, "X") @ Matrix.Rotation(math.radians(25), 4, "Z") if i == 1 else Matrix())
        left = at @ mirror @ Matrix.Translation(SHOULDER)
        for m in (right, left): place(k["Person_Arm"], m, shirts[i]); place(k["Person_Hand"], m, skins[i])
        if i == 1: place(k["Fan"], right)
    for x in range(3):  # the simple ones beside them
        base = Matrix.Translation((-2.6 - x * 1.8, -0.45, 0)); at = base @ Matrix.Translation((0, -0.5, 0)); place(k["Far_Desk"], base); place(k["Far_Chair"], at)
        place(k["Far_Shirt"], at, shirts[x]); place(k["Far_Trousers"], at); place(k["Far_Head"], at, skins[x]); place(k["Far_Hair"], at, hairs[x])
    place(k["Cooler"], Matrix.Translation((-3.5, 5, 0)), (0.75, 0.80, 0.86)); place(k["Cooler_Fan"], Matrix.Translation((-3.5, 5, 0)))
    place(k["Lamp"], Matrix()); place(k["Lamp_Light"], Matrix()); place(k["Plant"], Matrix.Translation((2.6, 0.8, 0)))
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=12); finish("ground", bm, "Oak", False)
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.85, 0.92, 1, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 0.9
    sun = bpy.data.lights.new("s", "SUN"); sun.energy = 2.5; sun.angle = 0.05; so = bpy.data.objects.new("s", sun); so.rotation_euler = (0.8, 0.1, 0.7); sc.collection.objects.link(so)
    c = bpy.data.cameras.new("c"); c.lens = 55; co = bpy.data.objects.new("c", c); sc.collection.objects.link(co); sc.camera = co
    co.location = (3.2, -10.5, 6.4); co.rotation_euler = (Vector((-2.4, 1.0, 0.9)) - co.location).to_track_quat("-Z", "Y").to_euler()
    sc.render.engine = "CYCLES"; sc.cycles.device = gpu(); sc.cycles.samples = 96; sc.render.resolution_x, sc.render.resolution_y = 1400, 900
    sc.render.filepath = os.path.join(ROOT, "model", "Renders", "kit.png"); bpy.ops.render.render(write_still=True)
    print("PREVIEW", sc.render.filepath)

# ----------------------------------------------------------------------------- patterns
def load(name):
    """The first channel of a picture that save() has written."""
    img = bpy.data.images.load(os.path.join(OUT, name + ".webp")); w, h = img.size
    a = np.empty(w * h * 4, np.float32); img.pixels.foreach_get(a); bpy.data.images.remove(img)
    return a.reshape(h, w, 4)[:, :, 0]

def save(name, grey_or_rgb, quality=88):
    a = np.asarray(grey_or_rgb, dtype=np.float32)
    if a.ndim == 2: a = np.repeat(a[:, :, None], 3, axis=2)
    h, w, _ = a.shape
    img = bpy.data.images.new(name, w, h, alpha=False); img.colorspace_settings.name = "sRGB"
    img.pixels.foreach_set(np.dstack([np.clip(a, 0, 1), np.ones((h, w), np.float32)]).ravel())
    path = os.path.join(OUT, name + ".webp"); img.filepath_raw = path; img.file_format = "WEBP"; img.save(quality=quality)
    print("PICTURE", name, f"{w} x {h}", round(os.path.getsize(path) / 1e3), "kB")

def noise(n, low, high, seed, stretch=(1, 1)):
    """Noise without a seam, made of waves between `low` and `high` per tile."""
    r = np.random.default_rng(seed); f = np.fft.fftfreq(n, 1 / n)
    k = np.hypot(f[:, None] / stretch[0], f[None, :] / stretch[1]); keep = (k >= low) & (k <= high)
    s = np.where(keep, 1 / np.maximum(k, 1), 0) * np.exp(2j * np.pi * r.random((n, n)))
    a = np.real(np.fft.ifft2(s)); return (a - a.mean()) / a.std()

def patterns():
    n = 512
    # Oak boards, a tile of 2.4 x 2.4 m: twelve rows of 20 cm, joints shifted, every board its own tone.
    y, x = np.mgrid[0:n, 0:n] / n; rows = 12; row = np.floor(y * rows).astype(int); r = np.random.default_rng(3)
    shift = r.random(rows); board = np.floor((x + shift[row]) * 2).astype(int) % 2; tone = r.normal(0, 1, (rows, 2))[row, board]
    grain = 0.65 * noise(n, 2, 120, 5, (9, 1)) + 0.35 * noise(n, 20, 200, 6, (3, 1))
    v = 1 + 0.075 * tone + 0.06 * grain
    fy = (y * rows) % 1; fx = ((x + shift[row]) * 2) % 1
    gap = np.minimum(np.minimum(fy, 1 - fy) * (n / rows), np.minimum(fx, 1 - fx) * (n / 2)); v = v * (1 - 0.35 * np.clip(1.2 - gap, 0, 1))
    oak = np.array([0.76, 0.635, 0.49]) + np.array([0.0, -0.008, -0.022]) * tone[..., None]
    save("wood", oak * v[..., None])
    # Carpet, a tile of 1 m: short pile in four squares that lie the other way round, as carpet tiles do.
    pile = 0.5 * noise(n, 40, 256, 8) + 0.5 * noise(n, 60, 256, 9, (2.5, 1)); turned = np.rot90(pile)
    sq = (np.floor(y * 2) + np.floor(x * 2)) % 2; p = np.where(sq > 0, pile, turned)
    v = 1 + 0.10 * p + 0.02 * (sq * 2 - 1)
    save("carpet", np.array([0.44, 0.50, 0.56]) * v[..., None], 80)

# ----------------------------------------------------------------------------- light on the floor
BOUNDS = (-50.0, -40.0, 42.0, 20.0)     # x0, y0, x1, y1 of the light pictures, metres (src/scene/ground.ts knows them, too)
PIXELS = (2048, 1336)
LAMP_FULL = 1.1                          # what the brightest spots under a lamp get; the same for every floor, so that all are equally bright

SMALL = (512, 334)                        # a floor in the picture of all floors, four beside each other from level 2 on (src/scene/ground.ts knows it, too)

def floors():
    with open(os.path.join(ROOT, "model", "Daten", "scene_floors.json"), encoding="utf-8") as f: return json.load(f)

def small():
    """All floors in one picture, for the whole building."""
    for kind in ("sky", "lamps"):
        rows = math.ceil(len(floors()) / 4); sheet = np.zeros((rows * SMALL[1], 4 * SMALL[0]), np.float32)
        for i, d in enumerate(floors()):
            a = load(f"floor-{d['level']:02d}-{kind}"); k = PIXELS[0] // SMALL[0]
            a = a[:SMALL[1] * k, :SMALL[0] * k].reshape(SMALL[1], k, SMALL[0], k).mean(axis=(1, 3)); r, c = divmod(i, 4)
            sheet[r * SMALL[1]:(r + 1) * SMALL[1], c * SMALL[0]:(c + 1) * SMALL[0]] = a
        save(f"floors-{kind}", sheet, 85)

def light(kit, d):
    k = {o.name: o for o in kit}; before = set(bpy.data.objects)
    for o in kit: o.hide_render = True
    at = lambda s: Matrix.Translation((s["x"], s["y"], 0)) @ Matrix.Rotation(-s["angle"], 4, "Z")
    for s in d["desks"]:
        for n in ("Desk", "Desk_Divider"): place(k[n], at(s))
    for s in d["chairs"]: place(k["Chair"], at(s))
    for s in d["plants"]: place(k["Plant"], at(s))
    for t in d["tables"]:
        place(k["Table"], at(t) @ Matrix.Rotation(math.pi / 2, 4, "Z") @ Matrix.Diagonal((t["length"], 1, 1, 1)))
        for c in t["chairs"]: place(k["Chair"], at(c))
    def block(poly, h, thick=None):
        bm = bmesh.new(); p = [Vector(q) for q in poly]
        if thick is None:
            f = bm.faces.new([bm.verts.new((q.x, q.y, 0)) for q in p]); g = bmesh.ops.extrude_face_region(bm, geom=[f]); bmesh.ops.translate(bm, vec=(0, 0, h), verts=[v for v in g["geom"] if isinstance(v, bmesh.types.BMVert)])
            finish("block", bm, "White", False); return
        bm.free()
        for i, a in enumerate(p):
            b = p[(i + 1) % len(p)]; m = (a + b) / 2; l = (b - a).length
            box("wall", "White", (l, thick, h), (m.x, m.y, h / 2), turn=None).matrix_world = Matrix.Translation((m.x, m.y, h / 2)) @ Matrix.Rotation(math.atan2(b.y - a.y, b.x - a.x), 4, "Z") @ Matrix.Translation((-m.x, -m.y, -h / 2))
    for c in d["cores"]: block(c, 1.15)
    for r in d["rooms"]: block(r, 1.5, 0.12)
    for w in d["windows"]:
        b = box("sill", "White", (w["width"], 0.22, 0.95), (0, 0.12, 0.475)); b.matrix_world = at(w)  # outside the line, as in ground.ts
    # The floor that catches the light: one face over the whole picture.
    x0, y0, x1, y1 = BOUNDS
    me = bpy.data.meshes.new("catch"); me.from_pydata([(x0, y0, 0), (x1, y0, 0), (x1, y1, 0), (x0, y1, 0)], [], [(0, 1, 2, 3)])
    uv = me.uv_layers.new(name="uv")
    for i, c in enumerate([(0, 0), (1, 0), (1, 1), (0, 1)]): uv.data[i].uv = c
    m = bpy.data.materials.get("catch") or bpy.data.materials.new("catch"); m.use_nodes = True; me.materials.append(m)
    floor = bpy.data.objects.new("catch", me); bpy.context.scene.collection.objects.link(floor)
    tex = m.node_tree.nodes.new("ShaderNodeTexImage"); m.node_tree.nodes.active = tex
    sc = bpy.context.scene; sc.render.engine = "CYCLES"; sc.cycles.device = gpu(); sc.cycles.samples = 512
    world = bpy.data.worlds.new("sky"); sc.world = world; world.use_nodes = True; bg = world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (1, 1, 1, 1)
    bk = sc.render.bake; bk.use_pass_direct = True; bk.use_pass_indirect = True; bk.use_pass_color = False; bk.margin = 0
    def bake(name):
        img = bpy.data.images.new("bake_" + name, *PIXELS, float_buffer=True, is_data=True); tex.image = img
        bpy.ops.object.select_all(action="DESELECT"); floor.select_set(True); bpy.context.view_layer.objects.active = floor
        bpy.ops.object.bake(type="DIFFUSE")
        a = np.empty(PIXELS[0] * PIXELS[1] * 4, np.float32); img.pixels.foreach_get(a); a = a.reshape(PIXELS[1], PIXELS[0], 4)[:, :, :3].mean(axis=2)
        for _ in range(2):  # takes the grain out; the light is soft anyway
            a = (a + np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 5
        return a
    name = f"floor-{d['level']:02d}-"
    sky = bake("sky"); save(name + "sky", sky / np.percentile(sky, 99.5), 85)
    bg.inputs[1].default_value = 0.0
    for s in d["lamps"]:
        l = bpy.data.lights.new("lamp", "AREA"); l.shape = "RECTANGLE"; l.size = 3.14; l.size_y = 0.13; l.energy = 100
        o = bpy.data.objects.new("lamp", l); o.matrix_world = Matrix.Translation((s["x"], s["y"], 2.2)) @ Matrix.Rotation(-s["angle"], 4, "Z"); sc.collection.objects.link(o)
    lamps = bake("lamps"); save(name + "lamps", lamps / 0.9 / LAMP_FULL, 85)
    for o in set(bpy.data.objects) - before: bpy.data.objects.remove(o, do_unlink=True)

def main():
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
    kit = person() + furniture() + simple() + cooler()
    every = not [a for a in ARGS if a != "preview"]
    if every or "kit" in ARGS: export(kit)
    if every or "patterns" in ARGS: patterns()
    levels = [int(a) for a in ARGS if a.isdigit()]
    for d in floors():
        if every or ("light" in ARGS and d["level"] in levels): light(kit, d)
    if every or "small" in ARGS: small()
    if "preview" in ARGS: preview(kit)

main()
