# -*- coding: utf-8 -*-
"""layout.py - Masse von The Edge und erfundener Innenausbau (Tische, Raeume, Kerne) je Etage.

Laeuft ohne Blender:   python layout.py <zielordner>   schreibt manifest.json
In Blender wird die Datei von build_edge.py geladen.

Alles hier ist ERFUNDEN (Belegungsplan, Raumaufteilung, Platz-Nummern). Nur der Umriss der
Fluegel und die Hoehen stammen aus offenen Daten (3DBAG, CC BY 4.0).

Koordinaten: Meter, x = Ost, y = Nord, z = oben, Ursprung = Mitte Grundriss, z 0 = Gelaende.
"""
import json, math, os, random, sys

# ----------------------------------------------------------------------------- Masse des Gebaeudes
# Geschosshoehen aus dem veroeffentlichten Schnitt abgegriffen (15 Ebenen im Westen, 13 im Osten)
EG_H, OG1_H, OG_H = 4.6, 3.9, 3.68
W_, NW, NE, SE, SW = (-46.9, -0.8), (-34.6, 10.8), (39.5, 10.8), (39.5, -36.3), (-31.5, -36.3)
D = (-3.8, -20.0)
C_FUSS = (39.5, 26.2)             # Fusspunkt der schraegen Nordverglasung
ANBAU_H = 6.0
URSPRUNG_RD = (119201.693, 483376.477)
TEILE = {
    "West": {"etagen": 15, "poly": [SW, (-14.0, -36.3), (-14.0, -20.0), D, NW, W_]},
    "Sued": {"etagen": 14, "poly": [(-14.0, -36.3), (13.0, -36.3), (13.0, -20.0), D, (-14.0, -20.0)]},
    "Ost":  {"etagen": 13, "poly": [(13.0, -36.3), SE, NE, (22.0, 10.8), (22.0, -20.0), (13.0, -20.0)]},
}
N_ETAGEN = max(t["etagen"] for t in TEILE.values())

def z_unten(i): return 0.0 if i == 0 else (EG_H if i == 1 else EG_H + OG1_H + (i - 2) * OG_H)
def z_oben(i): return z_unten(i + 1)
def z_dach(x): return 59.3 - 0.117 * (x + 46.9)                 # Dachschraege West 59,3 m -> Ost 49,2 m
def z_glas(x): return z_dach(x) + 0.25
def y_ac(x): return NW[1] + (x - NW[0]) / (C_FUSS[0] - NW[0]) * (C_FUSS[1] - NW[1])      # Linie der Nordglaswand
def z_falz(x): return z_glas(NW[0]) + (ANBAU_H - z_glas(NW[0])) * (x - NW[0]) / (C_FUSS[0] - NW[0])   # Knick zwischen Schraege und Wand
def y_schraege(x, z):
    """y-Lage der schraegen Nordverglasung in der Hoehe z (unterhalb des Knicks: die senkrechte Wand)."""
    if z <= z_falz(x): return y_ac(x)
    return NE[1] + (z_glas(x) - z) / (z_glas(x) - z_falz(x)) * (y_ac(x) - NE[1])
def y_sued_terrasse(x): return 3.7 + 2.6 * (x + 26.5) / 48.5      # Suedkante der Terrassen im Atrium (aus dem Grundriss)

ATRIUM = [NW, D, (22.0, -20.0), (22.0, y_ac(22.0))]              # Atrium bis zur Glaswand

def teil_poly(name, i):
    """Umriss eines Gebaeudeteils in Etage i. Der Ostfluegel reicht unter der Glasschraege je Etage weiter nach Norden."""
    p = ccw(TEILE[name]["poly"])
    if name != "Ost" or i >= TEILE["Ost"]["etagen"] - 1: return p
    zc = z_oben(i) + 0.4
    ya = max(NE[1], min(y_schraege(22.0, zc) - 0.4, y_ac(22.0) - 0.6))
    yb = max(NE[1], min(y_schraege(39.5, zc) - 0.4, y_ac(39.5) - 0.6))
    return ccw([(13.0, -36.3), SE, (39.5, round(yb, 2)), (22.0, round(ya, 2)), (22.0, -20.0), (13.0, -20.0)])

def flaeche2(p): return sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p))) / 2
def ccw(p): return list(p) if flaeche2(p) > 0 else list(reversed(p))
def drin(pt, poly):
    x, y = pt; r = False
    for i in range(len(poly)):
        (x1, y1), (x2, y2) = poly[i], poly[(i + 1) % len(poly)]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: r = not r
    return r

# ----------------------------------------------------------------------------- Innenausbau (erfunden)
TISCH_B, TISCH_T = 1.8, 0.9        # Tisch: 1,8 m breit, 0,9 m tief
RASTER = 5.4                       # Abstand der Tischgruppen entlang des Fluegels
S2 = math.sqrt(0.5)
STREIFEN = {  # o = Ursprung, u = entlang des Fluegels, v = von der Atriumseite nach aussen
    # Aufteilung nach dem veroeffentlichten Bueroplan: Tische eher zur Atriumseite, Raeume zur Aussenfassade, Kerne dazwischen
    "W": {"name": "West", "o": NW, "u": (S2, -S2), "v": (-S2, -S2), "L": 48.0, "region": TEILE["West"]["poly"],
          "tische": [(0.8, 4.4), (5.6, 9.2), (17.5, 21.1)], "band": (11.0, 15.0), "kern": (13.5, 21.5, 10.6, 15.4)},
    "S": {"name": "Sued", "o": (-14.0, -20.0), "u": (1.0, 0.0), "v": (0.0, -1.0), "L": 36.0,
          "region": [(-14.0, -36.3), (22.0, -36.3), (22.0, -20.0), (-14.0, -20.0)],
          "tische": [(0.8, 4.4), (5.6, 9.2)], "band": (11.9, 15.5), "kern": (26.0, 35.6, 0.5, 8.2)},
    "O": {"name": "Ost", "o": (22.0, 22.0), "u": (0.0, -1.0), "v": (1.0, 0.0), "L": 58.3,
          "region": [(22.0, -36.3), (39.5, -36.3), (39.5, 27.0), (22.0, 27.0)],
          "tische": [(0.8, 4.4), (13.0, 16.6)], "band": (6.4, 11.2), "kern": (30.0, 47.0, 0.4, 6.0)},
}
# Charakter der Etagen: Anteil belegter Tischgruppen, Anteil Besprechungsraeume im Mittelband
ETAGEN_INFO = [
    ("Erdgeschoss", "Empfang, Restaurant, Konferenz", 0.00, 0.75),
    ("1. OG", "Konferenz und Schulung", 0.30, 0.85),
] + [(f"{i}. OG", "Buero", d, r) for i, (d, r) in enumerate(
    [(0.70, 0.55), (0.75, 0.50), (0.65, 0.60), (0.80, 0.45), (0.70, 0.55), (0.75, 0.50), (0.60, 0.65),
     (0.80, 0.45), (0.70, 0.55), (0.65, 0.60), (0.75, 0.50), (0.60, 0.60), (0.55, 0.70)], start=2)]

def erzeuge_layout(seed=2026):
    for t in TEILE.values(): t["poly"] = ccw(t["poly"])
    etagen, plaetze, kerne = [], [], []
    for i in range(N_ETAGEN):
        da = {k: t for k, t in TEILE.items() if t["etagen"] > i}
        polys = [teil_poly(k, i) for k in da]
        name, nutzung, dichte, raumanteil = ETAGEN_INFO[i]
        zb = round(z_unten(i) + 0.30, 2)                     # Oberkante Fussboden
        def frei(ecken, region, rand=0.45):
            """Rechteck liegt mit Abstand in der Etage und im Bereich des Streifens."""
            cx = sum(p[0] for p in ecken) / 4; cy = sum(p[1] for p in ecken) / 4
            for (x, y) in ecken:
                dx, dy = x - cx, y - cy; l = math.hypot(dx, dy) or 1.0
                p = (x + dx / l * rand, y + dy / l * rand)
                if not drin(p, region) or not any(drin(p, q) for q in polys): return False
            return drin((cx, cy), region)
        n_t = n_r = 0
        for kz, s in STREIFEN.items():
            rnd = random.Random(seed * 1000 + i * 10 + "WSO".index(kz))
            o, u, v = s["o"], s["u"], s["v"]
            def welt(a, b): return (round(o[0] + u[0] * a + v[0] * b, 3), round(o[1] + u[1] * a + v[1] * b, 3))
            def rechteck(a0, a1, b0, b1): return [welt(a0, b0), welt(a1, b0), welt(a1, b1), welt(a0, b1)]
            # --- Mittelband: Kern, Besprechungsraeume, offene Zonen
            b0, b1 = s["band"]; k0, k1, kv0, kv1 = s["kern"]
            kr = rechteck(k0, k1, kv0, kv1)
            if frei(kr, s["region"], 0.2):
                kerne.append({"ebene": i, "fluegel": kz, "umriss": kr})
            kern_im_band = kv0 < b1 and kv1 > b0
            a = 1.6; nr = 0
            while a < s["L"] - 1.6:
                if kern_im_band and a < k1 + 0.6 and a + 1.8 > k0 - 0.6: a = k1 + 0.8; continue
                w = rnd.random()
                if w < raumanteil:
                    lang = rnd.choice([3.6, 3.6, 5.4, 5.4, 7.2] if i > 1 else [5.4, 7.2, 7.2, 9.0])
                    if kern_im_band and a + lang > k0 - 0.6 and a < k0: lang = k0 - 0.6 - a
                    r = rechteck(a, a + lang, b0 + 0.1, b1 - 0.1)
                    if lang >= 2.6 and frei(r, s["region"], 0.3):
                        nr += 1; n_r += 1
                        plaetze.append({"id": f"E{i:02d}-{kz}-R{nr:02d}", "art": "raum", "ebene": i, "fluegel": kz,
                                        "zone": f"{kz}{1 + int(a // (3 * RASTER))}", "plaetze": max(2, int(lang * (b1 - b0) / 2.6)),
                                        "mitte": list(welt(a + lang / 2, (b0 + b1) / 2)), "umriss": [list(p) for p in r], "z": zb})
                    a += max(lang, 2.6) + 0.6
                else:
                    a += rnd.choice([1.8, 3.6])                 # offene Zone: Lounge, Kaffee, Schliessfaecher
            # --- Tischgruppen: je Gruppe zwei Tischreihen Ruecken an Ruecken, quer zur Fassade
            nt = 0
            for zi, (v0, v1) in enumerate(s["tische"]):
                k = 0
                while 3.0 + k * RASTER < s["L"]:
                    uc = 3.0 + k * RASTER; k += 1
                    if rnd.random() > dichte: continue
                    if kv0 < v1 and kv1 > v0 and uc + 1.4 > k0 and uc - 1.4 < k1: continue     # hier steht der Kern
                    reihen = int(round((v1 - v0) / TISCH_B))
                    gruppe = []
                    for spalte in (-1, 1):
                        for r_ in range(reihen):
                            a0 = uc + (-TISCH_T if spalte < 0 else 0.0) + 0.03; a1 = a0 + TISCH_T - 0.06
                            c0 = v0 + r_ * TISCH_B + 0.04; c1 = c0 + TISCH_B - 0.08
                            e = rechteck(a0, a1, c0, c1)
                            if frei(e, s["region"]): gruppe.append((e, welt((a0 + a1) / 2, (c0 + c1) / 2)))
                    if len(gruppe) < 3: continue                 # keine einzelnen Resttische an schraegen Waenden
                    for e, m in gruppe:
                        nt += 1; n_t += 1
                        plaetze.append({"id": f"E{i:02d}-{kz}-T{nt:03d}", "art": "tisch", "ebene": i, "fluegel": kz,
                                        "zone": f"{kz}{1 + int(uc // (3 * RASTER))}",
                                        "mitte": list(m), "umriss": [list(p) for p in e], "z": zb})
        etagen.append({"ebene": i, "name": name, "nutzung": nutzung, "z_unten": round(z_unten(i), 2), "z_oben": round(z_oben(i), 2),
                       "z_boden": zb, "teile": list(da.keys()), "umrisse": [[list(p) for p in q] for q in polys],
                       "tische": n_t, "raeume": n_r})
    return {
        "gebaeude": "The Edge, Amsterdam (Nachbau)",
        "hinweis": "Innenausbau, Platz-Nummern und Raumaufteilung sind frei erfunden. Keine Verbindung zu Eigentuemer oder Mietern.",
        "quelle_umriss": "3DBAG (c) 3DBAG by tudelft3d and 3DGI, CC BY 4.0",
        "koordinaten": "Meter, x = Ost, y = Nord, z = oben, Ursprung = Mitte Grundriss (RD New 119201.693 / 483376.477)",
        "seed": seed, "tisch_m": [TISCH_T, TISCH_B],
        "etagen": etagen, "kerne": kerne, "plaetze": plaetze,
    }

if __name__ == "__main__":
    ziel = sys.argv[1] if len(sys.argv) > 1 else "."
    lay = erzeuge_layout()
    json.dump(lay, open(os.path.join(ziel, "manifest.json"), "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    t = sum(1 for p in lay["plaetze"] if p["art"] == "tisch"); r = len(lay["plaetze"]) - t
    print(f"{t} Tische, {r} Raeume, {len(lay['kerne'])} Kerne")
    for e in lay["etagen"]: print(f"  {e['ebene']:2d} {e['name']:12s} {e['tische']:4d} Tische {e['raeume']:3d} Raeume  {e['nutzung']}")
