#!/usr/bin/env python3
"""Clean the two source files and write everything the site reads.

Usage:  python3 scripts/build_data.py        (standard library only)
Input:  data/raw/fractracker_data_centers_raw.csv, data/raw/datacenterpolicy_policies_raw.csv
Output: data/*.js for the site, charts/*.csv for Datawrapper and Flourish,
        docs/corrections.csv (every value changed, with the reason)
"""
import csv, json, re, collections
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REFRESH = "2026-12-16"          # date both raw files were retrieved; cutoff for "expired"
csv.field_size_limit(10**8)
log = []                        # corrections

def read(name):
    with open(ROOT / "data/raw" / name, encoding="utf-8-sig", newline="") as f:
        return [{k: (v or "").strip() for k, v in r.items()} for r in csv.DictReader(f)]

def fix(dataset, rec, field, old, new, why):
    log.append([dataset, rec, field, old, new, why])
    return new

def urls(*cells):
    out = []
    for c in cells:
        for u in re.findall(r"https?://[^\s\"'<>]+", c):
            u = u.rstrip(".,;)") if u.count("(") < u.count(")") else u.rstrip(".,;")
            if u not in out: out.append(u)
    return out

def clean(s):
    # The policy export replaced typographic dashes/apostrophes with "?" between word characters.
    s = re.sub(r"(?<=\d)\?(?=\d)|(?<=[A-Z])\?(?=\d)|(?<=\d)\?(?=[A-Z])", "-", s)
    s = re.sub(r"(?<=[a-z])\?(?=s\b)", "'", s)
    s = re.sub(r"(?<=[A-Za-z])\?(?=[a-zA-Z])", "-", s)
    return re.sub(r"\s+", " ", s).strip()

# ---------- boundaries ----------
atlas = json.loads((ROOT / "vendor/counties-albers-10m.json").read_text())
st_name = {g["id"]: g["properties"]["name"] for g in atlas["objects"]["states"]["geometries"]}
cname = {g["id"]: g["properties"]["name"] for g in atlas["objects"]["counties"]["geometries"]}
norm = lambda s: re.sub(r"[^a-z]", "", s.lower())
cidx = collections.defaultdict(list)
for i, n in cname.items(): cidx[(st_name[i[:2]], norm(n))].append(i)
ABBR = dict(zip("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(),
  "Alabama,Alaska,Arizona,Arkansas,California,Colorado,Connecticut,Delaware,District of Columbia,Florida,Georgia,Hawaii,Idaho,Illinois,Indiana,Iowa,Kansas,Kentucky,Louisiana,Maine,Maryland,Massachusetts,Michigan,Minnesota,Mississippi,Missouri,Montana,Nebraska,Nevada,New Hampshire,New Jersey,New Mexico,New York,North Carolina,North Dakota,Ohio,Oklahoma,Oregon,Pennsylvania,Rhode Island,South Carolina,South Dakota,Tennessee,Texas,Utah,Vermont,Virginia,Washington,West Virginia,Wisconsin,Wyoming".split(",")))

# ---------- FracTracker: operating sites ----------
raw = read("fractracker_data_centers_raw.csv")
SIZE = {"small": "Small", "mediu": "Medium", "large": "Large", "hyper": "Hyperscale", "mega ": "Mega", "unkno": "Unknown"}
STATE_FIX = {1016: ("OK", "El Reno is in Oklahoma; the listed coordinates also fall in Oklahoma")}
fac = []
for i, r in enumerate(raw, start=2):            # i = row number in the sheet
    if r["status"] != "Operating": continue
    st = r["state"]
    if i in STATE_FIX: st = fix("FracTracker", f"sheet row {i}", "state", st, *STATE_FIX[i])
    m = r["mw"].replace(",", "")
    fac.append(dict(
        id=i, name=re.sub(r"\s+", " ", r["facility_name"]), addr=r["address"], city=r["city"], st=ABBR[st], county=r["county"],
        lat=float(r["lat"]), lon=float(r["long"]), conf=r["location_confidence"].capitalize() or "Not given",
        op=r["operator_name"], tenant=r["tenant"], mwRaw=r["mw"],
        mw=float(m) if re.fullmatch(r"\d+(\.\d+)?", m) else None,      # single figures only
        size=SIZE[r["sizerank"][:5].lower()], push=r["community_pushback"].lower() == "yes",
        adv=r["advocacy_information"], groups=urls(r["community_group_website_1"], r["community_group_website_2"]),
        petition=urls(r["petition_url"]), src=urls(*[r[f"info_source_{k}"] for k in range(1, 9)]), updated=r["date_updated"]))

# ---------- Policy database: local actions that took effect ----------
pol_raw = read("datacenterpolicy_policies_raw.csv")
P = "Policy database"
LOC = {  # id: (locality as it should read, [counties], reason)
 "78024": ("Cullman, Cullman County", ["Cullman"], "County missing; Cullman is in Cullman County"),
 "78160": ("Dubuque County", ["Dubuque"], "Misspelled county"),
 "78259": ("North Mankato, Nicollet County", ["Nicollet"], "Misspelled county"),
 "78362": ("Washington, Montgomery County", ["Montgomery"], "Misspelled county"),
 "78438": ("Royalton, Windsor County", ["Windsor"], "Misspelled county")}
STATE = {"78029": ("South Carolina", "Source is the Laurens County Advertiser, a South Carolina newspaper; Alabama has no Laurens County"),
         "78193": ("Louisiana", "Misspelled state")}
# End date printed a year early: it precedes adoption, and the record's stated term is six months.
END = {"78032": "2027-02-18", "78395": "2027-01-14", "78397": "2027-01-06"}
CITY_FIPS = {("Maryland", "Baltimore City"): "24510", ("Maryland", "Baltimore County"): "24005", ("Virginia", "Fairfax County"): "51059"}
TYPE_FIX = {"78317": ("moratorium", "Titled 'Limited Moratorium' but tagged only Zoning, Land Use")}
RULES = ("zoning", "land use", "noise", "setback", "water", "size", "definition", "energy planning")

def ptype(r):
    k = r["key_mechanism"].lower()
    if "moratorium" in k: return "moratorium"               # includes 4 records tagged both moratorium and ban
    if re.search(r"\bban\b", k): return "ban"
    if any(w in k for w in RULES): return "zoning"
    return "other"

def fips(rid, loc, state):
    if rid in LOC: names = LOC[rid][1]
    elif (state, loc) in CITY_FIPS: return [CITY_FIPS[(state, loc)]]
    elif "ounties" in loc:
        parts = [x.strip() for x in re.sub(r"\s+Counties.*", "", loc).split(",")]
        names = parts[1:]                                    # first part is the town
    else:
        m = re.search(r"(?:^|,\s*)([^,]+?)\s+(?:County|Parish|Borough)\b", loc)
        names = [m.group(1)] if m else [loc]
    aliases = {"Athens-Clarke": "Clarke", "Augusta-Richmond": "Richmond", "New Orleans": "Orleans"}
    out = []
    for n in names:
        hit = cidx.get((state, norm(aliases.get(n, n))), [])
        assert len(hit) == 1, (rid, loc, state, n, hit)
        out += hit
    return out

pol = []
for r in pol_raw:
    if r["level_of_government"] != "Local" or r["status"] not in ("Passed", "Signed/Enacted"): continue
    rid, state, loc, end = r["id"], r["state"], r["locality"], r["end_date_moratorium"]
    if rid in STATE: state = fix(P, f"id {rid}", "state", state, *STATE[rid])
    if rid in LOC and loc != LOC[rid][0]: loc = fix(P, f"id {rid}", "locality", loc, LOC[rid][0], LOC[rid][2])
    if rid in END:
        assert re.search(r"6.month|180.day|six.month", r["name"] + r["description"], re.I), rid
        end = fix(P, f"id {rid}", "end_date_moratorium", end, END[rid], "End date preceded adoption; the stated term is six months")
    t = ptype(r)
    if rid in TYPE_FIX: t = fix(P, f"id {rid}", "type (derived)", t, *TYPE_FIX[rid])
    pol.append(dict(id=rid, place=loc, st=state, fips=fips(rid, loc, state), type=t,
        name=clean(r["name"]) or "(untitled in source)", date=r["last_action_date"], end=end if t == "moratorium" else "",
        tags=r["key_mechanism"], desc=clean(r["description"]), src=urls(r["source_info"]), srcText="" if urls(r["source_info"]) else r["source_info"]))

# ---------- outputs ----------
def js(name, var, obj):
    (ROOT / "data" / name).write_text(f"window.{var}=" + json.dumps(obj, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/") + ";\n", encoding="utf-8")
def iso(d): m, dd, y = d.split("/"); return f"{y}-{int(m):02d}-{int(dd):02d}"
meta = dict(refresh=REFRESH, updated=REFRESH,
    ftRecent=max(iso(r["date_updated"]) for r in raw if r["date_updated"]),
    polRecent=max(r["last_action_date"] for r in pol_raw if r["last_action_date"] <= REFRESH),
    polLocalRecent=max(p["date"] for p in pol), ftRows=len(raw), polRows=len(pol_raw),
    vaPec=sum(r["status"] == "Operating" and r["state"] == "VA" and r["information_source"] == "PEC" for r in raw),
    ftStatus=collections.Counter(r["status"] for r in raw).most_common())
js("facilities.js", "ATLAS_FACILITIES", fac); js("policies.js", "ATLAS_POLICIES", pol)
js("meta.js", "ATLAS_META", meta); js("boundaries.js", "ATLAS_TOPO", atlas)

T = ["moratorium", "ban", "zoning", "other"]; LAB = ["Moratoria", "Bans", "Zoning and siting rules", "Tax, utility and other"]
def out(path, rows):
    with open(ROOT / path, "w", newline="", encoding="utf-8") as f: csv.writer(f, lineterminator="\n").writerows(rows)
yr = collections.Counter((p["date"][:4], p["type"]) for p in pol if p["date"])
years = [str(y) for y in range(min(int(y) for y, _ in yr), int(REFRESH[:4]) + 1)]
out("charts/datawrapper_actions_per_year.csv", [["Year"] + LAB + ["Total"]] + [[y] + [yr[(y, t)] for t in T] + [sum(yr[(y, t)] for t in T)] for y in years])
sc = collections.Counter((p["st"], p["type"]) for p in pol)
out("charts/flourish_actions_by_state_type.csv", [["State", "Type", "Actions"]] + [[s, LAB[T.index(t)], n] for (s, t), n in sorted(sc.items(), key=lambda x: (x[0][0], T.index(x[0][1])))])
out("docs/corrections.csv", [["dataset", "record", "field", "original", "corrected", "reason"]] + log)

print(json.dumps(meta)); print("operating", len(fac), "| policies", len(pol), collections.Counter(p["type"] for p in pol))
print("counties", len({f for p in pol for f in p["fips"]}), "states", len({p["st"] for p in pol}))
print("expired", sum(1 for p in pol if p["end"] and p["end"] < REFRESH), "no end", sum(1 for p in pol if p["type"] == "moratorium" and not p["end"]))
print("other:", [p["id"] for p in pol if p["type"] == "other"]); print("bans:", [(p["id"], p["place"]) for p in pol if p["type"] == "ban"])
print("no url:", [(p["id"], p["srcText"]) for p in pol if not p["src"]]); print("leftover ?:", sum("?" in p["name"] for p in pol), [p["desc"][:100] for p in pol if re.search(r"\w\?\w", p["desc"])][:5])
