# Data audit (initial, 16 December 2026)

No records have been changed yet. This lists what was found in the raw files.

## FracTracker data centers (Google Sheet, tab gid 386766486)
- 1,733 rows, 44 columns. Latest `date_updated`: 27 October 2026.
- Status: Proposed 779; Operating 536; Approved/Permitted/Under construction 182; Cancelled 80; Suspended 72; Expanding 70; Pre-proposal 14.
- Missing: `mw` blank in 1,036 rows (328 of the 536 Operating rows); `operator_name` blank in 701 (183 of 536 Operating).
- Some `mw` values are ranges or text ("100-200", "500?"), so they need an explicit parsing rule.
- No fully identical rows. 17 groups share name, city and state; 11 groups share a street address. Many are separate buildings or tenants, so each needs review, not automatic deletion.
- Coordinates against state boundaries: 2 rows have the wrong state (sheet row 443, Rochelle "KS", plots in Illinois; row 1016, El Reno "TX", plots in Oklahoma). Three more are on the shoreline and fall just outside the simplified boundary.
- 24 rows have a plain numeric `mw` that disagrees with `sizerank`; a few are only boundary cases (e.g. exactly 50 MW).
- Formatting: "CO " and "PA " have trailing spaces; "Mega campus"/"Mega Campus", "High"/"high" and "Yes"/"yes" are mixed.
- Coverage bias: the README says the focus is proposals and that existing centers are "slowly being added". 382 rows come from a source coded PEC and 102 from one coded Sci4GA, so state counts partly reflect collection effort.
- The workbook has two hidden tabs. They are not used.
- Terms: attribution is required, and use must be consistent with FracTracker's mission (README, terms 4 and 5).

## Data Center Policy Database (datacenterpolicy.com)
- 1,876 rows: State 1,251; Local 506; Federal 119. Records created 8 December 2026.
- File used: `policies.csv`, already in the user's Downloads folder (saved 16 December 2026, 21:36). Its origin could not be confirmed from file metadata; its first record matches the record shown on the site.
- Local records have place names but no coordinates, so a point map would need geocoding or a county match.
- State misspelled once among local records ("Lousiana").
- 3 local moratoria (ids 78032, 78395, 78397) end before their last action date.
- Moratoria and bans are labelled inconsistently ("Data center moratorium", "Moratorium", "Ban", "Data center ban").
- Some places have several records (e.g. a moratorium followed by a ban), so records are not the same as places.

# What was done about it

- `scripts/build_data.py` makes every change and writes it to `docs/corrections.csv`.
- Page 1 uses the 536 Operating rows. El Reno was moved from Texas to Oklahoma. The Rochelle row is Suspended, so it isn't used.
- Megawatts: only single figures are summed (189 sites, 15,308.55 MW). Ranges and "500?" are skipped.
- Possible duplicates were kept, because the records don't settle which are true duplicates.
- Page 2 uses the 469 local records marked Passed or Signed/Enacted: 367 moratoria, 16 bans, 79 zoning and siting rules, 7 tax, utility and other.
- One record titled "Limited Moratorium" but tagged only as zoning (id 78317) is counted as a moratorium.
- Four records tagged as both moratorium and ban (ids 78066, 78275, 78334, 78355) are counted as moratoria.
- Three end dates were moved forward one year to match each record's stated six-month term. This is an inference from the record, not a date confirmed by a second source.
- State errors were checked by testing whether each county exists in its listed state. A wrong state that also has a county of the same name would not be caught.
- The policy file's origin is now confirmed: a fresh download was byte-for-byte identical.
