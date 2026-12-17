(() => {
"use strict";
const F = window.ATLAS_FACILITIES, P = window.ATLAS_POLICIES, META = window.ATLAS_META, TOPO = window.ATLAS_TOPO, EMB = window.ATLAS_EMBEDS;
const $ = s => document.querySelector(s), W = 975, H = 610;
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const num = d3.format(","), parse = d3.timeParse("%Y-%m-%d");
const day = s => s ? d3.timeFormat("%B %-d, %Y")(parse(s)) : "date not given";
const plural = (n, one, many = one + "s") => `${num(n)} ${n === 1 ? one : many}`;
const states = topojson.feature(TOPO, TOPO.objects.states), counties = topojson.feature(TOPO, TOPO.objects.counties);
const path = d3.geoPath(), proj = d3.geoAlbersUsa().scale(1300).translate([487.5, 305]);
const stateMesh = path(topojson.mesh(TOPO, TOPO.objects.states, (a, b) => a !== b));
const stateByName = new Map(states.features.map(f => [f.properties.name, f]));
const ctyById = new Map(counties.features.map(f => [f.id, f]));
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

/* tooltip */
const tip = $("#tip");
function showTip(html, x, y) {
  tip.innerHTML = html; tip.hidden = false;
  const r = tip.getBoundingClientRect();
  tip.style.left = Math.max(6, Math.min(x + 14, innerWidth - r.width - 6)) + "px";
  tip.style.top = (y + 16 + r.height > innerHeight ? y - r.height - 12 : y + 16) + "px";
}
const hideTip = () => { tip.hidden = true; };
addEventListener("keydown", e => { if (e.key === "Escape") hideTip(); });

/* map shell with zoom */
function makeMap(sel, label) {
  const box = d3.select(sel), svg = box.append("svg").attr("viewBox", `0 0 ${W} ${H}`).attr("role", "img").attr("aria-label", label);
  const g = svg.append("g"); let onZoom = () => {};
  const zoom = d3.zoom().scaleExtent([1, 60]).translateExtent([[0, 0], [W, H]])
    .filter(e => e.type === "wheel" ? (e.ctrlKey || e.metaKey || k() > 1) : !e.button && !(e.type === "touchstart" && e.touches.length < 2 && k() === 1))
    .on("zoom", e => { g.attr("transform", e.transform); onZoom(e.transform.k); });
  const k = () => d3.zoomTransform(svg.node()).k;
  svg.call(zoom).on("dblclick.zoom", null);
  const go = f => (still ? svg : svg.transition().duration(500)).call(f);
  const z = box.append("div").attr("class", "zoom");
  [["+", "Zoom in", () => go(s => zoom.scaleBy(s, 2))], ["−", "Zoom out", () => go(s => zoom.scaleBy(s, .5))], ["↺", "Reset map", () => reset()]]
    .forEach(([t, l, fn]) => z.append("button").attr("type", "button").attr("aria-label", l).attr("title", l).text(t).on("click", fn));
  const reset = () => go(s => zoom.transform(s, d3.zoomIdentity));
  function fit(feature) {
    if (!feature) return reset();
    const [[a, b], [c, d]] = path.bounds(feature), s = Math.min(14, .82 / Math.max((c - a) / W, (d - b) / H));
    go(x => zoom.transform(x, d3.zoomIdentity.translate(W / 2, H / 2).scale(s).translate(-(a + c) / 2, -(b + d) / 2)));
  }
  return { svg, g, fit, reset, k, onZoom: f => { onZoom = f; } };
}
const stat = (el, rows) => { $(el).innerHTML = rows.map(([v, l]) => `<div><dt>${l}</dt><dd>${v}</dd></div>`).join(""); };

/* sortable table */
function table(sel, cols, rows, onState) {
  const el = $(sel); let key = 1, dir = -1;
  function draw(focus) {
    const s = [...rows].sort((a, b) => dir * d3.ascending(a[cols[key].k], b[cols[key].k]) || d3.ascending(a.state, b.state));
    el.innerHTML = `<thead><tr>${cols.map((c, i) => `<th scope="col" class="${c.num ? "num" : ""}" ${c.k ? `aria-sort="${i === key ? (dir > 0 ? "ascending" : "descending") : "none"}"` : ""}>${c.k ? `<button type="button" data-i="${i}">${c.t}${i === key ? (dir > 0 ? " ▲" : " ▼") : ""}</button>` : c.t}${c.d ? `<button type="button" class="q" data-d="${esc(c.d)}" aria-label="${esc(c.t)}: ${esc(c.d)}">?</button>` : ""}</th>`).join("")}</tr></thead><tbody>${s.map(r => `<tr>${cols.map((c, i) => i === 0 ? `<th scope="row"><button type="button" data-s="${esc(r.state)}">${esc(r.state)}</button></th>` : `<td class="${c.num ? "num" : ""}">${c.f ? c.f(r) : num(r[c.k])}</td>`).join("")}</tr>`).join("")}</tbody>`;
    if (focus != null) el.querySelector(`[data-i="${focus}"]`).focus();
  }
  el.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.i) { const i = +b.dataset.i; dir = i === key ? -dir : (i ? -1 : 1); key = i; draw(i); }
    else if (b.dataset.s) onState(b.dataset.s);
    else tipFor(b);
  });
  const tipFor = b => { const r = b.getBoundingClientRect(); showTip(esc(b.dataset.d), r.left, r.bottom - 12); };
  for (const ev of ["mouseover", "focusin"]) el.addEventListener(ev, e => { const b = e.target.closest(".q"); if (b) tipFor(b); });
  for (const ev of ["mouseout", "focusout"]) el.addEventListener(ev, hideTip);
  draw();
}

/* ---------- 1. operating data centers ---------- */
const SIZES = ["Mega", "Hyperscale", "Large", "Medium", "Small", "Unknown"];
const SLAB = { Mega: "Mega campus (1,000+ MW)", Hyperscale: "Hyperscale (100–999 MW)", Large: "Large (51–99 MW)", Medium: "Medium (11–50 MW)", Small: "Small (up to 10 MW)", Unknown: "Size not reported" };
const R = { Mega: 13, Hyperscale: 9.5, Large: 7.2, Medium: 5.4, Small: 3.8, Unknown: 3.2 };
F.forEach(d => { [d.x, d.y] = proj([d.lon, d.lat]) || [NaN, NaN]; });
const bySize = (a, b) => SIZES.indexOf(a.size) - SIZES.indexOf(b.size) || (b.mw || 0) - (a.mw || 0) || d3.ascending(a.name, b.name);
const op = { q: "", st: "", size: "", push: false, pick: null, show: 40 };
const om = makeMap("#op-map", "Map of operating data centers. The panel beside it lists the same sites.");
om.g.append("path").attr("class", "land").attr("d", path(states)); om.g.append("path").attr("class", "stroke").attr("d", stateMesh);
const dots = om.g.append("g").selectAll("circle").data([...F].sort(bySize), d => d.id).join("circle")
  .attr("class", "dot").attr("cx", d => d.x).attr("cy", d => d.y)
  .style("fill", d => d.size === "Unknown" ? "var(--card)" : `var(--${d.push ? "push" : "none"})`).style("stroke", d => `var(--${d.push ? "push" : "none"})`)
  .attr("stroke-dasharray", d => d.conf === "High" ? null : "2.5 2")
  .on("mousemove", (e, d) => showTip(`<b>${esc(d.name)}</b><br>${esc(d.op || "Operator not listed")}<br>${esc(d.city)}, ${esc(d.st)}<br>${d.mwRaw ? esc(d.mwRaw) + " MW" : SLAB[d.size]}`, e.clientX, e.clientY))
  .on("mouseleave", hideTip).on("click", (e, d) => { hideTip(); pickSite(d); });
const sizeDots = k => dots.attr("r", d => R[d.size] * Math.min(1 + Math.log2(k) * .18, 1.9) / k);
om.onZoom(sizeDots); sizeDots(1);
const hotDot = id => dots.classed("hot", d => d.id === id).filter(d => d.id === id).raise();
const opMatch = d => (!op.st || d.st === op.st) && (!op.size || d.size === op.size) && (!op.push || d.push) && (!op.q || `${d.name} ${d.op} ${d.tenant} ${d.city} ${d.county} ${d.st}`.toLowerCase().includes(op.q));
const links = (a, word) => a.length ? `<ul class="links">${a.map(u => { let h = u; try { h = new URL(u).hostname.replace(/^www\./, ""); } catch {} return `<li><a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(h)}</a></li>`; }).join("")}</ul>` : `<p class="sub">${word}</p>`;
function drawOp() {
  const v = F.filter(opMatch), set = new Set(v.map(d => d.id)), mw = v.filter(d => d.mw != null);
  dots.attr("display", d => set.has(d.id) ? null : "none");
  stat("#op-stats", [[num(v.length), "operating sites"], [num(new Set(v.map(d => d.st)).size), "states"], [num(v.filter(d => d.size === "Mega" || d.size === "Hyperscale").length), "hyperscale or mega campuses"], [num(v.filter(d => d.push).length), "with reported pushback"], [num(Math.round(d3.sum(mw, d => d.mw))) + " MW", `reported by ${num(mw.length)} sites`]]);
  const p = $("#op-panel"), d = op.pick;
  if (d) {
    const row = (l, x) => x ? `<dt>${l}</dt><dd>${esc(x)}</dd>` : "";
    p.innerHTML = `<p><button type="button" data-back>← Back to list</button></p><h3>${esc(d.name)}</h3><p class="sub">${esc([d.addr, d.city, d.st].filter(Boolean).join(", "))}</p>
      <dl>${row("Operator", d.op || "Not listed")}${row("Tenant", d.tenant)}${row("Size class", SLAB[d.size])}${row("Capacity", d.mwRaw ? d.mwRaw + " MW" : "Not reported")}${row("County", d.county)}${row("Location", d.conf + " confidence")}${row("Pushback", d.push ? "Reported" : "None reported")}${row("Record updated", d.updated)}</dl>
      ${d.push ? `<h4>Community groups and petitions</h4>${d.adv ? `<p>${esc(d.adv)}</p>` : ""}${links([...d.groups, ...d.petition], "FracTracker lists no group or petition link.")}` : ""}<h4>FracTracker’s sources</h4>${links(d.src, "No source link is listed.")}`;
  } else {
    const s = [...v].sort(bySize);
    p.innerHTML = `<h3>${plural(v.length, "site")}${v.length === F.length ? ", largest first" : " found"}</h3><p class="sub">${v.length ? "Select a site here or on the map." : "No sites match. Try clearing a filter."}</p><ul class="list">${s.slice(0, op.show).map(x => `<li><button type="button" data-id="${x.id}">${esc(x.name)}<small>${esc(x.op || "Operator not listed")} · ${esc(x.city)}, ${esc(x.st)} · ${x.mwRaw ? esc(x.mwRaw) + " MW" : x.size === "Unknown" ? "size not reported" : x.size.toLowerCase()}</small></button></li>`).join("")}</ul>${s.length > op.show ? `<button type="button" data-more>Show more (${num(s.length - op.show)} left)</button>` : ""}`;
  }
  hotDot(d ? d.id : null);
}
function pickSite(d) { op.pick = d; drawOp(); $("#op-panel").scrollTop = 0; $("#op-panel").focus({ preventScroll: true }); }
$("#op-panel").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.id) pickSite(F.find(d => d.id === +b.dataset.id)); else if ("more" in b.dataset) { op.show += 60; drawOp(); } else { op.pick = null; drawOp(); } });
for (const ev of ["mouseover", "focusin"]) $("#op-panel").addEventListener(ev, e => { const b = e.target.closest("[data-id]"); if (b) hotDot(+b.dataset.id); });
$("#op-panel").addEventListener("mouseleave", () => hotDot(op.pick ? op.pick.id : null));
const opts = (sel, a) => a.forEach(([v, t]) => $(sel).add(new Option(t, v)));
opts("#op-state", [...new Set(F.map(d => d.st))].sort().map(s => [s, s])); opts("#op-size", SIZES.map(s => [s, SLAB[s]]));
const readOp = () => { Object.assign(op, { q: $("#op-q").value.trim().toLowerCase(), st: $("#op-state").value, size: $("#op-size").value, push: $("#op-push").checked, pick: null, show: 40 }); drawOp(); };
$("#op-filters").addEventListener("input", readOp); $("#op-filters").addEventListener("submit", e => { e.preventDefault(); readOp(); });
$("#op-state").addEventListener("change", () => om.fit(stateByName.get($("#op-state").value)));
$("#op-filters").addEventListener("reset", () => setTimeout(() => { readOp(); om.reset(); }));
$("#op-legend").innerHTML = `<span><i class="sw" style="background:var(--push);border-radius:50%"></i>Pushback reported</span><span><i class="sw" style="background:var(--none);border-radius:50%"></i>None reported</span>`
  + SIZES.map(s => `<span><svg width="${2 * R[s] + 3}" height="${2 * R[s] + 3}" aria-hidden="true"><circle cx="${R[s] + 1.5}" cy="${R[s] + 1.5}" r="${R[s]}" fill="${s === "Unknown" ? "none" : "currentColor"}" fill-opacity=".35" stroke="currentColor"/></svg>${SLAB[s]}</span>`).join("")
  + `<span><svg width="15" height="15" aria-hidden="true"><circle cx="7.5" cy="7.5" r="6" fill="none" stroke="currentColor" stroke-dasharray="2.5 2"/></svg>Approximate location</span>`;
const jump = (map, sel, st, after) => { $(sel).value = st; after(); map.fit(stateByName.get(st)); map.svg.node().closest(".stage").scrollIntoView({ behavior: still ? "auto" : "smooth", block: "center" }); };
table("#op-table", [{ t: "State", k: "state" }, { t: "Operating sites", k: "n", num: 1, d: "Every FracTracker row with status Operating in this state." }, { t: "Hyperscale or mega", k: "big", num: 1, d: "Sites in FracTracker’s two largest size classes, 100 MW and up." }, { t: "With pushback", k: "push", num: 1, d: "Sites where FracTracker records community pushback." }, { t: "With reported MW", k: "mwn", num: 1, d: "Sites with a single megawatt figure. Ranges are not counted." }, { t: "Reported MW", k: "mw", num: 1, d: "Sum of those single figures only, so it is a minimum.", f: r => r.mwn ? num(Math.round(r.mw)) : "–" }],
  d3.groups(F, d => d.st).map(([state, a]) => ({ state, n: a.length, big: a.filter(d => d.size === "Mega" || d.size === "Hyperscale").length, push: a.filter(d => d.push).length, mwn: a.filter(d => d.mw != null).length, mw: d3.sum(a, d => d.mw) })),
  s => jump(om, "#op-state", s, readOp));

/* ---------- 2. local restrictions ---------- */
const T = { ban: ["Ban", "Bans"], moratorium: ["Moratorium", "Moratoria"], zoning: ["Zoning or siting rule", "Zoning and siting rules"], other: ["Tax, utility or other", "Tax, utility and other"] };
const COL = { ban: "var(--ban)", moratorium: "var(--mor)", expired: "var(--exp)", zoning: "var(--zon)", other: "var(--oth)" };
const RANK = ["ban", "moratorium", "expired", "zoning", "other"];
const RLAB = { ban: "Ban", moratorium: "Moratorium in effect", expired: "Moratorium expired", zoning: "Zoning or siting rule", other: "Tax, utility or other (not a limit)" };
const months = d3.timeMonth.range(new Date(2023, 11, 1), d3.timeMonth.offset(d3.timeMonth.floor(parse(META.refresh)), 1)), LAST = months.length - 1;
const iso = d3.timeFormat("%Y-%m-%d");
const re = { off: new Set(), st: "", hide: false, t: LAST, cty: null, show: 25 };
const asOf = () => re.t === LAST ? META.refresh : iso(d3.timeDay.offset(d3.timeMonth.offset(months[re.t], 1), -1));
const kind = (p, d) => p.type === "moratorium" && p.end && p.end < d ? "expired" : p.type;
const rm = makeMap("#re-map", "County map of local data center actions. The panel beside it lists the same actions.");
rm.g.append("path").attr("class", "land").attr("d", path(states));
const acted = [...new Set(P.flatMap(p => p.fips))].map(id => ctyById.get(id));
let shade = new Map();
const cty = rm.g.append("g").selectAll("path").data(acted, d => d.id).join("path").attr("class", "cty").attr("d", path)
  .on("mousemove", (e, d) => { const a = shade.get(d.id) || [], c = d3.rollup(a, v => v.length, p => kind(p, asOf())); showTip(`<b>${esc(ctyLabel(d.id))}</b><br>` + RANK.filter(k => c.has(k)).map(k => `${RLAB[k]}: ${c.get(k)}`).join("<br>"), e.clientX, e.clientY); })
  .on("mouseleave", hideTip).on("click", (e, d) => { hideTip(); re.cty = d.id; drawRe(); $("#re-panel").focus({ preventScroll: true }); });
rm.g.append("path").attr("class", "stroke").attr("d", stateMesh);
const stOf = new Map(states.features.map(f => [f.id, f.properties.name]));
const cityNames = new Set(["24510", "51550", "51630", "51660", "51810"]);
function ctyLabel(id) { const n = ctyById.get(id).properties.name, s = stOf.get(id.slice(0, 2)); return `${n}${cityNames.has(id) ? (/City$/.test(n) ? "" : " (city)") : s === "Louisiana" ? " Parish" : s === "Alaska" ? "" : " County"}, ${s}`; }
const hotCty = ids => cty.classed("hot", d => ids.includes(d.id)).filter(d => ids.includes(d.id)).raise();
function card(p, d) {
  const k = kind(p, d);
  return `<article class="act" data-f="${p.fips.join(" ")}"><h4>${esc(p.place)}, ${esc(p.st)}</h4><p class="tag"><i class="sw" style="background:${COL[k]}"></i>${RLAB[k]} · ${day(p.date)}</p>${p.type === "moratorium" ? `<p class="sub">${p.end ? `${k === "expired" ? "Ended" : "Ends"} ${day(p.end)}` : "No end date listed"}</p>` : ""}<p><b>${esc(p.name)}</b></p><p>${esc(p.desc)}</p>${p.src.length ? p.src.map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">Source${p.src.length > 1 ? " " + (i + 1) : ""}</a>`).join(" ") : `<span class="sub">No working source link in the database${p.srcText ? ` (listed as “${esc(p.srcText)}”)` : ""}</span>`}</article>`;
}
function drawRe() {
  const d = asOf();
  const v = P.filter(p => !re.off.has(p.type) && (!re.st || p.st === re.st) && (p.date ? p.date <= d : re.t === LAST) && !(re.hide && kind(p, d) === "expired"));
  shade = new Map(); v.forEach(p => p.fips.forEach(f => shade.has(f) ? shade.get(f).push(p) : shade.set(f, [p])));
  cty.attr("display", c => shade.has(c.id) ? null : "none").style("fill", c => { const a = shade.get(c.id); return a ? COL[RANK[d3.min(a, p => RANK.indexOf(kind(p, d)))]] : null; });
  const n = k => v.filter(p => kind(p, d) === k).length;
  stat("#re-stats", [[num(v.length), "local actions"], [num(shade.size), "counties"], [num(new Set(v.map(p => p.st)).size), "states"], [num(n("moratorium")), "moratoria in effect"], [num(n("expired")), "moratoria expired"], [num(n("ban")), "bans"]]);
  $("#re-when").textContent = re.t === LAST ? `Through ${d3.timeFormat("%b %-d, %Y")(parse(d))}` : `Through ${d3.timeFormat("%b %Y")(months[re.t])}`;
  $("#re-time").setAttribute("aria-valuetext", $("#re-when").textContent);
  const list = (re.cty ? shade.get(re.cty) || [] : v).slice().sort((a, b) => d3.descending(a.date, b.date) || d3.ascending(a.place, b.place));
  const back = `<p><button type="button" data-back>← Back to all</button></p>`;
  $("#re-panel").innerHTML = (re.cty ? `${back}<h3>${esc(ctyLabel(re.cty))}</h3><p class="sub">${plural(list.length, "action")} shown with the current filters</p>` : `<h3>${plural(list.length, "action")}, newest first</h3><p class="sub">${list.length ? "Select a shaded county to see only its actions." : "No actions match. Try clearing a filter."}</p>`)
    + list.slice(0, re.show).map(p => card(p, d)).join("") + (list.length > re.show ? `<button type="button" data-more>Show more (${num(list.length - re.show)} left)</button>` : "");
  hotCty(re.cty ? [re.cty] : []);
}
$("#re-panel").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; if ("more" in b.dataset) { re.show += 50; drawRe(); } else { re.cty = null; drawRe(); $("#re-panel").scrollTop = 0; } });
$("#re-panel").addEventListener("mouseover", e => { const a = e.target.closest(".act"); if (a) hotCty(a.dataset.f.split(" ")); });
$("#re-panel").addEventListener("mouseleave", () => hotCty(re.cty ? [re.cty] : []));
const chips = () => { $("#re-types").innerHTML = ["ban", "moratorium", "zoning", "other"].map(t => `<button type="button" data-t="${t}" aria-pressed="${!re.off.has(t)}"><i class="sw" style="background:${COL[t]}"></i>${T[t][1]} (${num(P.filter(p => p.type === t).length)})</button>`).join(""); };
$("#re-types").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; const t = b.dataset.t; re.off.has(t) ? re.off.delete(t) : re.off.add(t); b.setAttribute("aria-pressed", !re.off.has(t)); re.cty = null; re.show = 25; drawRe(); });
opts("#re-state", [...new Set(P.map(p => p.st))].sort().map(s => [s, s]));
const readRe = () => { re.st = $("#re-state").value; re.hide = $("#re-hide").checked; re.cty = null; re.show = 25; drawRe(); };
$("#re-state").addEventListener("change", () => { readRe(); rm.fit(stateByName.get(re.st)); });
$("#re-hide").addEventListener("change", readRe); $("#re-filters").addEventListener("submit", e => e.preventDefault());
let timer = null;
const stop = () => { clearInterval(timer); timer = null; $("#re-play").textContent = "Play"; $("#re-play").setAttribute("aria-label", "Play timeline"); };
$("#re-filters").addEventListener("reset", () => setTimeout(() => { stop(); re.off.clear(); re.t = LAST; $("#re-time").value = LAST; chips(); readRe(); rm.reset(); }));
$("#re-time").max = LAST; $("#re-time").value = LAST;
$("#re-time").addEventListener("input", e => { stop(); re.t = +e.target.value; drawRe(); });
$("#re-play").addEventListener("click", () => {
  if (timer) return stop();
  if (re.t === LAST) re.t = 0;
  $("#re-play").textContent = "Pause"; $("#re-play").setAttribute("aria-label", "Pause timeline");
  timer = setInterval(() => { if (re.t >= LAST) return stop(); re.t++; $("#re-time").value = re.t; drawRe(); }, 450); $("#re-time").value = re.t; drawRe();
});
$("#re-legend").innerHTML = RANK.map(k => `<span><i class="sw" style="background:${COL[k]}"></i>${RLAB[k]}</span>`).join("");
table("#re-table", [{ t: "State", k: "state" }, { t: "Actions", k: "n", num: 1, d: "Local records marked Passed or Signed/Enacted." }, { t: "Counties", k: "c", num: 1, d: "Counties and independent cities where at least one action applies." }, { t: "Moratoria", k: "moratorium", num: 1, d: "Temporary pauses, including expired ones." }, { t: "Bans", k: "ban", num: 1, d: "Actions tagged as a ban. Some cover only part of a place." }, { t: "Zoning", k: "zoning", num: 1, d: "Zoning, land-use, noise and similar rules. Some allow data centers." }, { t: "Other", k: "other", num: 1, d: "Tax breaks, utility and cable agreements." },
  { t: "Mix", f: r => `<span class="mix" aria-hidden="true">${["moratorium", "ban", "zoning", "other"].filter(t => r[t]).map(t => `<i style="flex:${r[t]};background:${COL[t]}"></i>`).join("")}</span>` }],
  d3.groups(P, p => p.st).map(([state, a]) => ({ state, n: a.length, c: new Set(a.flatMap(p => p.fips)).size, ...Object.fromEntries(Object.keys(T).map(t => [t, a.filter(p => p.type === t).length])) })),
  s => jump(rm, "#re-state", s, readRe));

/* charts: published embeds when available, otherwise drawn here */
function embed(sel, src, link, title, name, csv) {
  $(sel).innerHTML = `<iframe src="${esc(src)}" title="${esc(title)}" height="460" loading="lazy"></iframe><p><a href="${esc(link || src)}">Open this chart in ${name}</a> · <a href="charts/${csv}" download>Download the data</a></p>`;
}
addEventListener("message", e => { const h = e.data && e.data["datawrapper-height"]; if (!h) return; document.querySelectorAll("#chart-line iframe").forEach(f => { if (f.contentWindow === e.source) f.height = Object.values(h)[0]; }); });
addEventListener("message", e => {
  const f = $("#chart-tree iframe"); if (!f || f.contentWindow !== e.source || typeof e.data !== "string") return;
  try { const m = JSON.parse(e.data); if (m.sender === "Flourish" && m.context === "iframe.resize" && m.height > 0) f.height = Math.ceil(m.height); } catch {}
});
function lineChart() {
  const ys = d3.range(2019, +META.refresh.slice(0, 4) + 1), ser = [["total", "Total", "var(--tot)"], ["moratorium", T.moratorium[1], COL.moratorium], ["zoning", T.zoning[1], COL.zoning], ["ban", "Bans", COL.ban], ["other", T.other[1], COL.other]];
  const val = (k, y) => P.filter(p => p.date.startsWith(y) && (k === "total" || p.type === k)).length;
  const box = $("#chart-line"), w = Math.max(320, box.clientWidth - 24), h = 380, small = w < 560, m = { t: 14, r: small ? 28 : 190, b: 30, l: 40 };
  box.innerHTML = "";
  const x = d3.scalePoint(ys, [m.l, w - m.r]), y = d3.scaleLinear([0, d3.max(ys, t => val("total", t))], [h - m.b, m.t]).nice();
  const s = d3.select(box).append("svg").attr("viewBox", `0 0 ${w} ${h}`).attr("role", "img").attr("aria-label", "Line chart of local actions per year by type. Values: " + ys.map(t => `${t}: ${val("total", t)}`).join(", "));
  const a = s.append("g").attr("class", "ax");
  y.ticks(5).forEach(t => { a.append("line").attr("x1", m.l).attr("x2", w - m.r).attr("y1", y(t)).attr("y2", y(t)); a.append("text").attr("x", m.l - 8).attr("y", y(t) + 5).attr("text-anchor", "end").text(t); });
  ys.filter(t => !small || t % 2 === 0).forEach(t => a.append("text").attr("x", x(t)).attr("y", h - 8).attr("text-anchor", "middle").text(t === ys.at(-1) ? `${t}*` : t));
  const ends = ser.map(([k, l, c]) => ({ l, c, v: val(k, ys.at(-1)), y: y(val(k, ys.at(-1))) })).sort((p, q) => p.y - q.y);
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 18);
  const over = ends.at(-1).y - (h - m.b); if (over > 0) for (let i = ends.length - 1; i >= 0; i--) { const cap = h - m.b - (ends.length - 1 - i) * 18; ends[i].y = Math.min(ends[i].y, cap); }
  [...ser].reverse().forEach(([k, , c]) => {
    const L = d3.line().x(t => x(t)).y(t => y(val(k, t)));
    s.append("path").attr("d", L(ys.slice(0, -1))).attr("fill", "none").style("stroke", c).attr("stroke-width", 2);
    s.append("path").attr("d", L(ys.slice(-2))).attr("fill", "none").style("stroke", c).attr("stroke-width", 2).attr("stroke-dasharray", "6 4");
    s.append("circle").attr("cx", x(ys.at(-1))).attr("cy", y(val(k, ys.at(-1)))).attr("r", 4).style("fill", c);
  });
  if (!small) ends.forEach(e => s.append("text").attr("x", w - m.r + 12).attr("y", e.y + 5).text(`${e.l}, ${e.v}`));
  const rule = s.append("line").attr("y1", m.t).attr("y2", h - m.b).style("stroke", "var(--mut)").attr("display", "none");
  s.on("mousemove", e => { const px = d3.pointer(e)[0], t = d3.least(ys, q => Math.abs(x(q) - px)); rule.attr("x1", x(t)).attr("x2", x(t)).attr("display", null); showTip(`<b>${t}${t === ys.at(-1) ? " (partial year)" : ""}</b><br>` + ser.map(([k, l]) => `${l}: ${val(k, t)}`).join("<br>"), e.clientX, e.clientY); })
    .on("mouseleave", () => { rule.attr("display", "none"); hideTip(); });
  box.insertAdjacentHTML("beforeend", `<div class="legend">${ser.map(([, l, c]) => `<span><i class="sw" style="background:${c}"></i>${l}</span>`).join("")}</div><p>* Partial year. One undated record is left out, so the years add up to ${num(P.length - 1)}. Source: The Data Center Policy Database. <a href="charts/datawrapper_actions_per_year.csv" download>Download the data</a></p>`);
}
function treeChart() {
  const box = $("#chart-tree"), w = Math.max(320, box.clientWidth - 24), h = w < 560 ? 620 : 520; box.innerHTML = "";
  const root = d3.hierarchy({ children: ["moratorium", "zoning", "ban", "other"].map(t => ({ t, children: d3.rollups(P.filter(p => p.type === t), v => v.length, p => p.st).map(([s, n]) => ({ s, t, n })) })) }).sum(d => d.n || 0).sort((a, b) => b.value - a.value);
  d3.treemap().size([w, h]).paddingInner(2).round(true)(root);
  const s = d3.select(box).append("svg").attr("viewBox", `0 0 ${w} ${h}`).attr("role", "img").attr("aria-label", "Treemap of local actions by type and state. The table below gives the same counts.");
  const g = s.selectAll("g").data(root.leaves()).join("g").attr("transform", d => `translate(${d.x0},${d.y0})`);
  g.append("rect").attr("width", d => d.x1 - d.x0).attr("height", d => d.y1 - d.y0).attr("rx", 2).style("fill", d => COL[d.data.t]);
  g.append("text").style("fill", d => d.data.t === "ban" ? "#fff" : "#0b0d10").style("font-size", "13px").style("font-weight", 600).style("pointer-events", "none").each(function (d) {
    const wide = d.x1 - d.x0 - 10, tall = d.y1 - d.y0 - 6, one = `${d.data.s} ${d.data.n}`, fits = t => t.length * 7.6 <= wide;
    const lines = fits(one) ? [one] : [...d.data.s.split(" "), String(d.data.n)];
    if (lines.every(fits) && lines.length * 16 <= tall) lines.forEach((t, i) => d3.select(this).append("tspan").attr("x", 6).attr("y", 18 + i * 16).text(t));
  });
  g.on("mousemove", (e, d) => showTip(`<b>${esc(d.data.s)}</b><br>${T[d.data.t][1]}: ${d.data.n}`, e.clientX, e.clientY)).on("mouseleave", hideTip);
  box.insertAdjacentHTML("beforeend", `<div class="legend">${["moratorium", "zoning", "ban", "other"].map(t => `<span><i class="sw" style="background:${COL[t]}"></i>${T[t][1]}</span>`).join("")}</div><p>Source: The Data Center Policy Database. <a href="charts/flourish_actions_by_state_type.csv" download>Download the data</a></p>`);
}
function charts() {
  EMB.datawrapper ? embed("#chart-line", EMB.datawrapper, EMB.datawrapperLink, "Line chart: local actions passed per year, by type", "Datawrapper", "datawrapper_actions_per_year.csv") : lineChart();
  EMB.flourish ? embed("#chart-tree", EMB.flourish, EMB.flourishLink, "Treemap: local actions by state and type", "Flourish", "flourish_actions_by_state_type.csv") : treeChart();
}

/* numbers in the text, all computed from the data */
const inSt = s => F.filter(d => d.st === s).length, yr = y => P.filter(p => p.date.startsWith(y)).length, pt = t => P.filter(p => p.type === t).length;
const N = { opTotal: F.length, opStates: new Set(F.map(d => d.st)).size, vaShare: Math.round(100 * inSt("Virginia") / F.length) + "%", vaTotal: inSt("Virginia"), vaPec: META.vaPec, txTotal: inSt("Texas"), okTotal: inSt("Oklahoma"),
  mwSites: F.filter(d => d.mw != null).length, noMw: F.filter(d => !d.mwRaw).length, noSize: F.filter(d => d.size === "Unknown").length, approx: F.filter(d => d.conf !== "High").length, pushTotal: F.filter(d => d.push).length,
  ftRows: META.ftRows, polRows: META.polRows, polTotal: P.length, polCounties: acted.length, polZoning: pt("zoning"), polOther: pt("other"), noEnd: P.filter(p => p.type === "moratorium" && !p.end).length,
  pol2026: yr("2026"), y2024: yr("2024"), y2025: yr("2025"), y2026: yr("2026"),
  updated: day(META.updated), refresh: day(META.refresh), ftRecent: day(META.ftRecent), polRecent: day(META.polRecent), polLocalRecent: day(META.polLocalRecent) };
document.querySelectorAll("[data-n]").forEach(e => { const v = N[e.dataset.n]; e.textContent = typeof v === "number" ? num(v) : v; });

/* tabs and theme */
const TABS = ["operating", "restrictions", "process"]; let drawnAt = 0;
function route(ev) {
  const h = location.hash.slice(1); if (h === "main") return; const t = TABS.includes(h) ? h : "operating";
  document.querySelectorAll("[data-sec]").forEach(s => { s.hidden = s.dataset.sec !== t; });
  document.querySelectorAll("nav a").forEach(a => a.dataset.tab === t ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  document.title = document.querySelector(`[data-tab="${t}"]`).textContent + " | U.S. Data Center Atlas";
  hideTip(); if (t !== "restrictions") stop(); else if (drawnAt !== innerWidth) { charts(); drawnAt = innerWidth; }
  if (ev) { scrollTo(0, 0); $("#main").focus({ preventScroll: true }); }
}
let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { if (!$("#sec-restrictions").hidden && drawnAt !== innerWidth) { charts(); drawnAt = innerWidth; } else if ($("#sec-restrictions").hidden) drawnAt = 0; }, 150); });
const theme = t => { document.documentElement.dataset.theme = t; $("#theme").textContent = t === "dark" ? "Light" : "Dark"; };
let saved = null; try { saved = localStorage.getItem("atlas-theme"); } catch {}
theme(saved || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
$("#theme").addEventListener("click", () => { const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; theme(t); try { localStorage.setItem("atlas-theme", t); } catch {} });
chips(); drawOp(); drawRe(); route(); addEventListener("hashchange", route);
})();
