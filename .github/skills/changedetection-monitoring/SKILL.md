---
name: changedetection-monitoring
description: Use changedetection.io only as an optional, low-frequency alerting layer for public website changes in Catalogo-Placetech. Do not use it to bypass source limits or replace the validated iFonte catalog collector.
---

# changedetection.io monitoring for Catalogo-Placetech

## Purpose

Use changedetection.io to notify an operator about visible changes or availability of a public page. It detects differences between checks; it does not reconcile the iFonte catalog, validate complete product coverage, or write catalog snapshots.

## Source-access rules

- Collect iFonte data only through its public website in a browser. Do not call iFonte APIs.
- Do not use stealth, fingerprint spoofing, proxies, or similar methods to evade rate limits or anti-bot controls.
- If the page or crawler reports HTTP 429, stop checks against that source. Do not retry early or add another monitor that increases request volume.
- Keep any optional watch low-frequency and limited to the pages needed for an alert. Never interpret a page change as proof that a full catalog collection succeeded.
- Do not expose `.env` values, tokens, cookies, or authenticated page content in logs, notifications, or skill output.

## Relationship to the existing collector

- The dedicated collector in `Back/services/ifontePublicCrawler.js` navigates the public interface and extracts product and offer details.
- `Back/services/ifonteSnapshot.js` validates product identities and complete coverage before a snapshot can be applied.
- `Back/scripts/monitor-ifonte-github.js` sends the validated snapshot to the PlaceTech backend using `IFONTE_API_URL`; that destination is not an iFonte collection API.
- Never use changedetection.io as a replacement for the collector, as a source of partial product data, or as authorization to apply incomplete data.

## Operating procedure

1. Before enabling or changing a watch, confirm the intended public URL and check that the source is not currently returning 429.
2. Keep changedetection.io separate from the catalog write path. Use it for alerts only unless a distinct integration is explicitly requested and reviewed.
3. If an alert indicates a page change, inspect it manually. Run the existing full collector only when authorized; accept data only after its coverage and snapshot validations succeed.
4. If collection fails, preserve the last valid snapshot and report the failure. Do not disguise, accelerate, or multiply requests to force success.

## Project references

- [Public iFonte crawler](../../../Back/services/ifontePublicCrawler.js)
- [Snapshot validation](../../../Back/services/ifonteSnapshot.js)
- [Scheduled monitor](../../../Back/scripts/monitor-ifonte-github.js)
- [Monitor documentation](../../../Back/README.md)
