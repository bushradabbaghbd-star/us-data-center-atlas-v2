#!/usr/bin/env python3
"""Compare local restrictions with nearby data centers (the "Backlash next door" tab).

Usage:  python3 scripts/analyze_nearby.py     (standard library only; run after build_data.py)
Output: data/nearby.js

Places: every restriction sits at the center of the first county it names, because the source gives no coordinates.
"Proposals": FracTracker rows that are Proposed, Pre-proposal, Approved/Permitted/Under construction, Suspended or
Cancelled. Their date is the day FracTracker logged the row, not the day a project was announced.
"""
import csv, json, math, collections, statistics
from pathlib import Path
from math import sin, cos, asin, atan2, sqrt, radians, degrees, log, exp, lgamma, erfc

ROOT = Path(__file__).resolve().parent.parent
csv.field_size_limit(10**8)
def load(n): t = (ROOT / "data" / n).read_text(encoding="utf-8"); return json.loads(t[t.index("=") + 1:].rstrip(";\n"))
F, P, TOPO = load("facilities.js"), load("policies.js"), load("boundaries.js")

# ---------- map projection (same as d3.geoAlbersUsa at scale 1300), forward and inverse ----------
class Albers:
    def __init__(s, rot, center, par, k, tx, ty):
        a, b = map(radians, par); s.n = (sin(a) + sin(b)) / 2; s.c = 1 + sin(a) * (2 * s.n - sin(a)); s.r0 = sqrt(s.c) / s.n
        s.rot, s.k = rot, k; x, y = s.raw(radians(center[0]), radians(center[1])); s.tx, s.ty = tx - k * x, ty + k * y
    def raw(s, l, p): r = sqrt(s.c - 2 * s.n * sin(p)) / s.n; return r * sin(l * s.n), s.r0 - r * cos(l * s.n)
    def fwd(s, lon, lat): x, y = s.raw(radians((lon + s.rot + 540) % 360 - 180), radians(lat)); return s.tx + s.k * x, s.ty - s.k * y
    def inv(s, X, Y):
        x, y = (X - s.tx) / s.k, (s.ty - Y) / s.k; d = s.r0 - y
        return degrees(atan2(x, d) / s.n) - s.rot, degrees(asin((s.c - (x * x + d * d) * s.n ** 2) / (2 * s.n)))
K = 1300; LOW = Albers(96, (-.6, 38.7), (29.5, 45.5), K, 487.5, 305)
AK = Albers(154, (-2, 58.5), (55, 65), K * .35, 487.5 - .307 * K, 305 + .201 * K); HI = Albers(157, (-3, 19.9), (8, 18), K, 487.5 - .205 * K, 305 + .212 * K)
proj = lambda fips: AK if fips[:2] == "02" else HI if fips[:2] == "15" else LOW

# ---------- counties: rings, centers, and which county a point falls in ----------
sx, sy = TOPO["transform"]["scale"]; ox, oy = TOPO["transform"]["translate"]; arcs = []
for a in TOPO["arcs"]:
    x = y = 0; pts = []
    for dx, dy in a: x += dx; y += dy; pts.append((x * sx + ox, y * sy + oy))
    arcs.append(pts)
def ring(ids):
    out = []
    for i in ids: p = arcs[i] if i >= 0 else arcs[~i][::-1]; out += p[1 if out else 0:]
    return out
def area_center(r):
    A = cx = cy = 0
    for (x0, y0), (x1, y1) in zip(r, r[1:] + r[:1]): c = x0 * y1 - x1 * y0; A += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c
    return (abs(A / 2), cx / (3 * A), cy / (3 * A)) if A else (0, *r[0])
def inside(r, x, y):
    hit = False
    for (x0, y0), (x1, y1) in zip(r, r[1:] + r[:1]):
        if (y0 > y) != (y1 > y) and x < (x1 - x0) * (y - y0) / (y1 - y0) + x0: hit = not hit
    return hit
ST = {g["id"]: g["properties"]["name"] for g in TOPO["objects"]["states"]["geometries"]}
CTY = {}
for g in TOPO["objects"]["counties"]["geometries"]:
    if g["id"][:2] > "56" or not g.get("arcs"): continue           # 50 states and DC
    polys = [g["arcs"]] if g["type"] == "Polygon" else g["arcs"]; rings = [ring(p[0]) for p in polys]
    _, x, y = max(area_center(r) for r in rings); CTY[g["id"]] = dict(rings=rings, ll=proj(g["id"]).inv(x, y), st=ST[g["id"][:2]])
def miles(a, b):
    (lo1, la1), (lo2, la2) = a, b; la1, la2 = radians(la1), radians(la2)
    h = sin((la2 - la1) / 2) ** 2 + cos(la1) * cos(la2) * sin(radians(lo2 - lo1) / 2) ** 2; return 7917.5 * asin(sqrt(h))
def county_of(lon, lat, state):
    for f, c in CTY.items():
        if c["st"] == state:
            x, y = proj(f).fwd(lon, lat)
            if any(inside(r, x, y) for r in c["rings"]): return f
    return min((f for f in CTY if CTY[f]["st"] == state), key=lambda f: miles(CTY[f]["ll"], (lon, lat)))   # just offshore or on a simplified border

# ---------- inputs ----------
ABBRS = "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split()
NAMES = "Alabama,Alaska,Arizona,Arkansas,California,Colorado,Connecticut,Delaware,District of Columbia,Florida,Georgia,Hawaii,Idaho,Illinois,Indiana,Iowa,Kansas,Kentucky,Louisiana,Maine,Maryland,Massachusetts,Michigan,Minnesota,Mississippi,Missouri,Montana,Nebraska,Nevada,New Hampshire,New Jersey,New Mexico,New York,North Carolina,North Dakota,Ohio,Oklahoma,Oregon,Pennsylvania,Rhode Island,South Carolina,South Dakota,Tennessee,Texas,Utah,Vermont,Virginia,Washington,West Virginia,Wisconsin,Wyoming".split(",")
AB = dict(zip(ABBRS, NAMES))
iso = lambda d: "{2}-{0:0>2}-{1:0>2}".format(*d.split("/")) if d else ""
PROP = {"Proposed", "Pre-proposal", "Approved/Permitted/Under construction", "Suspended", "Cancelled"}
prop, skipped = [], []
with open(ROOT / "data/raw/fractracker_data_centers_raw.csv", encoding="utf-8-sig", newline="") as f:
    for i, r in enumerate(csv.DictReader(f), 2):
        if r["status"].strip() in PROP:
            if r["state"].strip() not in AB: skipped.append((i, r["state"])); continue
            prop.append(dict(ll=(float(r["long"]), float(r["lat"])), st=AB[r["state"].strip()], d=iso(r["date_created"].strip())))
R = [dict(id=p["id"], f=p["fips"][0], all=p["fips"], st=p["st"], d=p["date"], t=p["type"]) for p in P if p["type"] != "other"]
OP = [((d["lon"], d["lat"]), d["st"]) for d in F]
near = {f: min(miles(c["ll"], o[0]) for o in OP) for f, c in CTY.items()}

# ---------- 1. distance to the nearest operating site ----------
band = lambda m: 0 if m < 25 else 1 if m < 50 else 2 if m < 100 else 3
bands = collections.Counter(band(near[r["f"]]) for r in R); allb = collections.Counter(band(m) for m in near.values())
def q(d): return f"{d[:4]} Q{(int(d[5:7]) + 2) // 3}"
quarters = collections.defaultdict(lambda: [0] * 4)
for r in R:
    if r["d"]: quarters[q(r["d"])][band(near[r["f"]])] += 1

# ---------- 2. did a proposal come first? ----------
START, RAD = "2024-07-01", 25
ndays = lambda a, b: (__import__("datetime").date.fromisoformat(a) - __import__("datetime").date.fromisoformat(b)).days
# earliest logged proposal within the radius of each county center ("9" = none)
def firsts(rad): return {f: min((p["d"] for p in prop if p["d"] and miles(c["ll"], p["ll"]) <= rad), default="9") for f, c in CTY.items()}
def test(rs, fs):
    hit = [r for r in rs if fs[r["f"]] < r["d"]]
    by = collections.defaultdict(list)
    for f in CTY: by[CTY[f]["st"]].append(f)
    us = statistics.mean(sum(fs[f] < r["d"] for f in CTY) / len(CTY) for r in rs)
    same = statistics.mean(sum(fs[f] < r["d"] for f in by[r["st"]]) / len(by[r["st"]]) for r in rs)
    return dict(n=len(rs), hit=len(hit), share=len(hit) / len(rs), us=us, same=same, gap=statistics.median(ndays(r["d"], fs[r["f"]]) for r in hit) / 30.44)
recent = [r for r in R if r["d"] >= START]
radii = {rad: test(recent, firsts(rad)) for rad in (10, 25, 50)}
onePer = {}; [onePer.setdefault(r["f"], r) for r in sorted(recent, key=lambda r: r["d"])]
counties1 = test(list(onePer.values()), firsts(25))

# ---------- 3. states ----------
S = [n for n in NAMES if n != "District of Columbia"]
cnt = lambda a: collections.Counter(a); co, cp, cr = cnt(o[1] for o in OP), cnt(p["st"] for p in prop), cnt(r["st"] for r in R)
states = [dict(st=s, op=co[s], pr=cp[s], re=cr[s]) for s in S]
def ranks(v):
    o = sorted(range(len(v)), key=v.__getitem__); r = [0] * len(v); i = 0
    while i < len(o):
        j = i
        while j + 1 < len(o) and v[o[j + 1]] == v[o[i]]: j += 1
        for k in range(i, j + 1): r[o[k]] = (i + j) / 2 + 1
        i = j + 1
    return r
def pearson(a, b): ma, mb = statistics.mean(a), statistics.mean(b); return sum((x - ma) * (y - mb) for x, y in zip(a, b)) / sqrt(sum((x - ma) ** 2 for x in a) * sum((y - mb) ** 2 for y in b))
spear = lambda a, b: pearson(ranks(a), ranks(b))
col = lambda k: [s[k] for s in states]
rho = dict(op=spear(col("op"), col("re")), pr=spear(col("pr"), col("re")), both=spear(col("op"), col("pr")))

def solve(A, b):
    n = len(b); M = [r[:] + [v] for r, v in zip(A, b)]
    for i in range(n):
        p = max(range(i, n), key=lambda k: abs(M[k][i])); M[i], M[p] = M[p], M[i]
        for k in range(n):
            if k != i: f = M[k][i] / M[i][i]; M[k] = [x - f * y for x, y in zip(M[k], M[i])]
    return [M[i][n] / M[i][i] for i in range(n)]
def negbin(rows):
    """NB2 maximum likelihood: log E[restrictions] = b0 + b1*log2(1+operating) + b2*log2(1+proposed); variance mu + a*mu^2."""
    X = [[1, math.log2(1 + r["op"]), math.log2(1 + r["pr"])] for r in rows]; Y = [r["re"] for r in rows]
    def ll(t):
        a = exp(t[3]); v = 1 / a; s = 0
        for x, y in zip(X, Y): m = exp(sum(p * q for p, q in zip(x, t))); s += lgamma(y + v) - lgamma(v) - lgamma(y + 1) + v * log(v / (v + m)) + y * log(m / (v + m))
        return s
    def deriv(t, h=1e-4):
        n = len(t); e = lambda *ix: ll([v + sum(s * h for j, s in ix if j == i) for i, v in enumerate(t)])
        g = [(e((i, 1)) - e((i, -1))) / (2 * h) for i in range(n)]
        H = [[(e((i, 1), (j, 1)) - e((i, 1), (j, -1)) - e((i, -1), (j, 1)) + e((i, -1), (j, -1))) / (4 * h * h) for j in range(n)] for i in range(n)]
        return g, H
    t = [log(statistics.mean(Y)), 0, 0, 0]
    for _ in range(200):
        g, H = deriv(t)
        try: step = solve(H, g)
        except ZeroDivisionError: step = [-x for x in g]
        if sum(a * b for a, b in zip(step, g)) > 0: step = [-.01 * x for x in g]          # keep moving uphill
        k = 1
        while ll([a - k * b for a, b in zip(t, step)]) < ll(t) - 1e-12 and k > 1e-8: k /= 2
        t = [a - k * b for a, b in zip(t, step)]
        if max(map(abs, g)) < 1e-6: break
    g, H = deriv(t); cov = [solve([[-x for x in r] for r in H], [float(i == j) for j in range(4)]) for i in range(4)]
    out = {"n": len(rows), "alpha": exp(t[3]), "grad": max(map(abs, g)), "ll": ll(t)}
    for i, k in ((1, "op"), (2, "pr")):
        se = sqrt(cov[i][i]); z = t[i] / se; out[k] = dict(x=exp(t[i]), lo=exp(t[i] - 1.96 * se), hi=exp(t[i] + 1.96 * se), p=erfc(abs(z) / sqrt(2)))
    return out
model = negbin(states); trimmed = negbin([s for s in states if s["st"] not in ("Virginia", "Texas")])

# ---------- 4. county overlap ----------
opC = {county_of(d["lon"], d["lat"], d["st"]) for d in F}; prC = {county_of(*p["ll"], p["st"]) for p in prop}; reC = {f for r in R for f in r["all"]}
over = dict(re=len(reC), op=len(opC), pr=len(prC), reOp=len(reC & opC), rePr=len(reC & prC), reEither=len(reC & (opC | prC)), all=len(CTY))

F25 = firsts(25)
def period(a, b):
    m = [near[r["f"]] for r in R if a <= r["d"] <= b]; return dict(n=len(m), med=statistics.median(m), near=sum(x < 25 for x in m) / len(m))
out = dict(nR=len(R), nP=len(prop), bands=[bands[i] for i in range(4)], allBands=[allb[i] for i in range(4)], med=statistics.median(near[r["f"]] for r in R), medAll=statistics.median(near.values()),
    quarters=[[k, *v] for k, v in sorted(quarters.items())], radii=radii, perCounty=counties1, start=START, rho=rho, model=model, trimmed=trimmed, states=states, over=over,
    firstLog=min(p["d"] for p in prop if p["d"]), noDate=sum(not p["d"] for p in prop),
    after=sum("9" > F25[r["f"]] >= r["d"] for r in recent), never=sum(F25[r["f"]] == "9" for r in recent), early=period("2024-07-01", "2025-12-31"), late=period("2026-01-01", "2026-12-31"),
    noOp=[s["st"] for s in states if not s["op"]], noOpRe=sum(s["re"] for s in states if not s["op"]), lead90=sum(F25[r["f"]] != "9" and ndays(r["d"], F25[r["f"]]) >= 90 for r in recent) / len(recent),
    prop=[[round(p["ll"][0], 3), round(p["ll"][1], 3), p["d"]] for p in prop])
if __name__ == "__main__":
    rnd = lambda o: round(o, 4) if isinstance(o, float) else {k: rnd(v) for k, v in o.items()} if isinstance(o, dict) else [rnd(v) for v in o] if isinstance(o, list) else o
    (ROOT / "data/nearby.js").write_text("window.ATLAS_NEARBY=" + json.dumps(rnd(out), separators=(",", ":")) + ";\n", encoding="utf-8")
    show = rnd(out); show.pop("states"); show.pop("prop"); show.pop("quarters"); print(json.dumps(show, indent=1)); print("skipped", skipped, "counties", len(CTY))
    print("logged by month", sorted(cnt(p["d"][:7] for p in prop).items()))
    print("county field agreement", sum(1 for d in F if d["county"]))
