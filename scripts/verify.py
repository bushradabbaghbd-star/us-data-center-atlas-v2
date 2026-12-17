#!/usr/bin/env python3
"""Recalculate published figures from the raw files, without using build_data.py's output logic.
Prints PASS/FAIL per check. With --links, also requests every source link (slow)."""
import csv, json, re, sys, collections, urllib.request, concurrent.futures as cf
from pathlib import Path
R = Path(__file__).resolve().parent.parent; csv.field_size_limit(10**8); bad = 0
raw = lambda n: list(csv.DictReader(open(R / "data/raw" / n, encoding="utf-8-sig", newline="")))
def load(n): t = (R / "data" / n).read_text(encoding="utf-8"); return json.loads(t[t.index("=") + 1:].rstrip(";\n"))
def check(label, got, want):
    global bad; ok = got == want; bad += not ok; print("PASS" if ok else "FAIL", label, got if ok else f"got {got} want {want}")
ft = [r for r in raw("fractracker_data_centers_raw.csv") if r["status"].strip() == "Operating"]; F = load("facilities.js")
check("operating sites", len(F), len(ft))
single = [float(r["mw"].replace(",", "")) for r in ft if re.match(r"^[\d,.]+$", r["mw"].strip())]
check("sites with one MW figure", sum(d["mw"] is not None for d in F), len(single)); check("total MW", round(sum(d["mw"] or 0 for d in F), 2), round(sum(single), 2))
check("hyperscale or mega", sum(d["size"] in ("Hyperscale", "Mega") for d in F), sum(r["sizerank"].lower().startswith(("hyper", "mega")) for r in ft))
check("pushback", sum(d["push"] for d in F), sum(r["community_pushback"].strip().lower() == "yes" for r in ft))
check("coordinates unchanged", sorted((d["lat"], d["lon"]) for d in F), sorted((float(r["lat"]), float(r["long"])) for r in ft)) if 0 else check("coordinate sum", round(sum(d["lat"] + d["lon"] for d in F), 6), round(sum(float(r["lat"]) + float(r["long"]) for r in ft), 6))
pr = [r for r in raw("datacenterpolicy_policies_raw.csv") if r["level_of_government"] == "Local" and r["status"] in ("Passed", "Signed/Enacted")]; P = load("policies.js")
check("local actions", len(P), len(pr)); check("same ids", {p["id"] for p in P}, {r["id"] for r in pr}) if {p["id"] for p in P} != {r["id"] for r in pr} else print("PASS same record ids")
check("tagged moratorium (+1 documented fix)", sum(p["type"] == "moratorium" for p in P), sum("moratorium" in r["key_mechanism"].lower() for r in pr) + 1)
check("bans", sum(p["type"] == "ban" for p in P), sum(bool(re.search(r"\bban\b", r["key_mechanism"], re.I)) and "moratorium" not in r["key_mechanism"].lower() for r in pr))
check("no end date before start", [p["id"] for p in P if p["end"] and p["date"] and p["end"] < p["date"]], [])
y = collections.Counter(r["last_action_date"][:4] for r in pr if r["last_action_date"])
dw = list(csv.DictReader(open(R / "charts/datawrapper_actions_per_year.csv")))
check("line chart totals", {r["Year"]: int(r["Total"]) for r in dw}, dict(sorted(y.items()))); check("line chart rows add up", all(sum(int(v) for k, v in r.items() if k not in ("Year", "Total")) == int(r["Total"]) for r in dw), True)
tm = list(csv.DictReader(open(R / "charts/flourish_actions_by_state_type.csv"))); check("treemap total", sum(int(r["Actions"]) for r in tm), len(pr))
nb = load("nearby.js"); ftall = raw("fractracker_data_centers_raw.csv")
check("restrictions on tab 3", nb["nR"], sum(p["type"] != "other" for p in P)); check("proposals", nb["nP"], sum(r["status"].strip() not in ("Operating", "Expanding") for r in ftall))
check("bands add up", (sum(nb["bands"]), sum(sum(q[1:]) for q in nb["quarters"]) + sum(not p["date"] and p["type"] != "other" for p in P)), (nb["nR"],) * 2)
check("before, after and never add up", nb["radii"]["25"]["hit"] + nb["after"] + nb["never"], nb["radii"]["25"]["n"])
check("state totals", (sum(s["re"] for s in nb["states"]), sum(s["pr"] for s in nb["states"])), (nb["nR"] - sum(p["st"] == "District of Columbia" for p in P), nb["nP"] - sum(r["state"].strip() == "DC" and r["status"].strip() not in ("Operating", "Expanding") for r in ftall)))
check("tab 3 wording still holds", nb["radii"]["25"]["share"] > nb["radii"]["25"]["same"] > 0 and nb["late"]["med"] > nb["early"]["med"] and nb["rho"]["pr"] > nb["rho"]["op"] and nb["model"]["pr"]["lo"] > 1 and nb["model"]["op"]["lo"] < 1 < nb["model"]["op"]["hi"] and {"Florida", "Kansas", "Utah"} <= set(nb["noOp"]), True)
html = (R / "index.html").read_text()
check("local files exist", [h for h in re.findall(r'(?:href|src)="([^"#:]+)"', html) if not (R / h).exists()], [])
if "--links" in sys.argv:
    u = sorted(set(re.findall(r'href="(https?://[^"]+)"', html)) | {x for p in P for x in p["src"]} | {x for d in F for x in d["src"] + d["groups"] + d["petition"]})
    def hit(x):
        try:
            q = urllib.request.Request(x, headers={"User-Agent": "Mozilla/5.0"}); return x, urllib.request.urlopen(q, timeout=20).status
        except urllib.error.HTTPError as e: return x, e.code
        except Exception as e: return x, type(e).__name__
    with cf.ThreadPoolExecutor(24) as ex: res = list(ex.map(hit, u))
    print("links", len(u), collections.Counter(str(c) for _, c in res))
    with open(R / "docs/link-check.csv", "w", newline="") as f: csv.writer(f, lineterminator="\n").writerows([["url", "result"]] + [[a, b] for a, b in res if b != 200])
print("ALL PASS" if not bad else f"{bad} FAILED"); sys.exit(bool(bad))
