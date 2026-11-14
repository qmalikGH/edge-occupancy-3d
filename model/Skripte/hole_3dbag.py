"""Holt The Edge und die Nachbargebaeude aus der 3DBAG-API und schreibt OBJ + JSON.
Aufruf:  python hole_3dbag.py <zielordner>
Quelle:  3DBAG (c) 3DBAG by tudelft3d and 3DGI, CC BY 4.0, https://3dbag.nl
Koordinaten der Ausgabe: Meter, x = Ost, y = Nord, z = oben.
Ursprung = Mitte des Grundrisses von The Edge, z = 0 auf Gelaendehoehe am Gebaeude.
"""
import json, sys, os, urllib.request

EDGE = "NL.IMBAG.Pand.0363100012239633"
BBOX = (118981, 483163, 119381, 483563)   # RD New (EPSG:28992), 400 x 400 m um The Edge
API = "https://api.3dbag.nl/collections/pand/items"

def get(url):
    return json.load(urllib.request.urlopen(url, timeout=60))

def lade_umfeld():
    seen = {}
    base = f"{API}?bbox={','.join(map(str, BBOX))}&limit=100"
    total = None
    for off in [None] + list(range(1, 60)):
        try:
            d = get(base if off is None else f"{base}&offset={off}")
        except Exception:
            continue
        total = total or d.get("numberMatched")
        if not d.get("features"):
            if total and len(seen) >= total: break
            continue
        T = d["metadata"]["transform"]
        for f in d["features"]:
            f["_transform"] = T
            seen[f["id"]] = f
        if total and len(seen) >= total: break
    return list(seen.values()), total

def real(v, T):
    return [v[i] * T["scale"][i] + T["translate"][i] for i in range(3)]

def flaechen(geom):
    """liefert (ring_liste, semantik_typ) je Flaeche"""
    out = []
    sem = geom.get("semantics")
    if geom["type"] == "Solid":
        for si, shell in enumerate(geom["boundaries"]):
            for fi, surf in enumerate(shell):
                typ = None
                if sem:
                    idx = sem["values"][si][fi]
                    typ = sem["surfaces"][idx]["type"] if idx is not None else None
                out.append((surf, typ))
    elif geom["type"] == "MultiSurface":
        for fi, surf in enumerate(geom["boundaries"]):
            out.append((surf, None))
    return out

def gebaeude(f, lod):
    """alle Flaechen eines Gebaeudes in einem LoD, in echten RD-Koordinaten"""
    T = f["_transform"]
    res = []
    attr = {}
    for cid, co in f["CityObjects"].items():
        if co["type"] == "Building":
            attr = co.get("attributes", {})
        for g in co.get("geometry", []):
            if str(g["lod"]) != lod: continue
            for surf, typ in flaechen(g):
                ringe = [[real(f["vertices"][i], T) for i in ring] for ring in surf]
                res.append((ringe, typ))
    return res, attr

def schreibe_obj(pfad, objekte, ox, oy, oz):
    """objekte: liste (name, flaechen). Loecher in Flaechen werden ignoriert (nur Aussenring)."""
    with open(pfad, "w", encoding="utf-8") as fh:
        fh.write("# 3DBAG (c) 3DBAG by tudelft3d and 3DGI, CC BY 4.0 - Meter, z oben\n")
        n = 0
        for name, fl in objekte:
            fh.write(f"o {name}\n")
            for typ in ("GroundSurface", "WallSurface", "RoofSurface", None):
                teil = [r for r, t in fl if t == typ]
                if not teil: continue
                fh.write(f"g {name}_{typ or 'Flaeche'}\nusemtl {typ or 'Flaeche'}\n")
                for ringe in teil:
                    ring = ringe[0]
                    for x, y, z in ring:
                        fh.write(f"v {x-ox:.3f} {y-oy:.3f} {z-oz:.3f}\n")
                    fh.write("f " + " ".join(str(n + i + 1) for i in range(len(ring))) + "\n")
                    n += len(ring)

def main(ziel):
    os.makedirs(ziel, exist_ok=True)
    d = get(f"{API}/{EDGE}")
    edge = d["feature"]; edge["_transform"] = d["metadata"]["transform"]
    json.dump(d, open(os.path.join(ziel, "the_edge_3dbag_original.city.json"), "w"))
    # Ursprung: Mitte des Grundrisses (LoD0), Gelaende
    lod0, attr = gebaeude(edge, "0")
    ring = lod0[0][0][0]
    xs = [p[0] for p in ring]; ys = [p[1] for p in ring]
    ox, oy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    oz = attr["b3_h_maaiveld"]
    for lod in ("1.2", "1.3", "2.2"):
        fl, _ = gebaeude(edge, lod)
        schreibe_obj(os.path.join(ziel, f"the_edge_lod{lod.replace('.','')}.obj"), [("TheEdge", fl)], ox, oy, oz)
    grundriss = {
        "quelle": "3DBAG v2023.10.08 / BAG, CC BY 4.0, (c) 3DBAG by tudelft3d and 3DGI",
        "bag_pand_id": EDGE,
        "ursprung_rd": [round(ox, 3), round(oy, 3)], "gelaende_nap_m": oz,
        "einheit": "Meter, x = Ost, y = Nord",
        "umriss": [[round(x - ox, 3), round(y - oy, 3)] for x, y, _ in ring],
        "hoehen_ueber_gelaende_m": {k: round(attr[k] - oz, 2) for k in
            ("b3_h_dak_min", "b3_h_dak_50p", "b3_h_dak_70p", "b3_h_dak_max", "b3_h_nok")},
        "baujahr_bag": attr.get("oorspronkelijkbouwjaar"),
    }
    json.dump(grundriss, open(os.path.join(ziel, "the_edge_grundriss.json"), "w"), indent=1)
    feats, total = lade_umfeld()
    nachbarn = []; objs = []
    for f in feats:
        if f["id"] == EDGE: continue
        fl, a = gebaeude(f, "2.2")
        if not fl: continue
        l0, _ = gebaeude(f, "0")
        r0 = l0[0][0][0] if l0 else []
        gz = a.get("b3_h_maaiveld") or oz
        nachbarn.append({"bag_pand_id": f["id"], "baujahr": a.get("oorspronkelijkbouwjaar"),
            "hoehe_70p_m": round((a.get("b3_h_dak_70p") or gz) - gz, 1),
            "hoehe_max_m": round((a.get("b3_h_dak_max") or gz) - gz, 1),
            "umriss": [[round(x - ox, 2), round(y - oy, 2)] for x, y, _ in r0]})
        objs.append(("Nachbar_" + f["id"].split(".")[-1], fl))
    schreibe_obj(os.path.join(ziel, "umfeld_nachbarn_lod22.obj"), objs, ox, oy, oz)
    json.dump({"quelle": grundriss["quelle"], "ausschnitt_rd": BBOX, "ursprung_rd": grundriss["ursprung_rd"],
               "nachbarn": nachbarn}, open(os.path.join(ziel, "umfeld_nachbarn.json"), "w"), indent=1)
    print("The Edge:", grundriss["hoehen_ueber_gelaende_m"], "| Nachbarn:", len(nachbarn), "von", (total or 0) - 1)

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")
