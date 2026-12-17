# Building the two charts

## Datawrapper line chart
1. At datawrapper.de choose **Create new > Chart** and upload `charts/datawrapper_actions_per_year.csv`.
2. Check that **Year** is read as a date, then choose **Lines**.
3. Colors: Total #17191d, Moratoria #257de0, Bans #c92a3d, Zoning and siting rules #f2a600, Tax, utility and other #9299a5. Turn on direct labels.
4. Title: **Local data center actions passed per year**
5. Description: **Passed or enacted local actions by type. 2026 is a partial year, with records through November 3.**
6. Notes: **One undated record is left out. Years use the source's last action date.**
7. Source: **The Data Center Policy Database (Bridges et al., 2026)**, link https://doi.org/10.17613/PVSTG-4A775
8. Alternative text: **Line chart of local data center actions per year, 2019 to 2026. Totals stay at 12 or fewer through 2024, then reach 67 in 2025 and 372 in 2026, of which 336 are moratoria.**
9. Publish, then copy the **link to the visualization** and the **embed** address.

## Flourish treemap
1. At flourish.studio choose **New visualization > Hierarchy > Treemap** and upload `charts/flourish_actions_by_state_type.csv`.
2. Set the nesting columns to **Type**, then **State**. Set the size column to **Actions**.
3. Use the same colors as above for each type.
4. Title: **Local data center actions by state and type**
5. Footer source: **The Data Center Policy Database (Bridges et al., 2026)**. Note: **"Tax, utility and other" actions are not limits on data centers.**
6. **Export & publish > Publish to share and embed**, then copy the public link.

## Adding them to the site
Put the links in `js/embeds.js`. Until then, the site draws both charts itself from the same data.
