// Project timestamps (shared for time sorting) — extracted from artifacts-section on 9/16, reused by the projects
// section topology view sorting; single source, no more copies.
//
// Same multi-source fallback as plugin projectActivityTs: upstream ListProjects' projectSummary
// may have no timestamp fields (v1.2.3 verified to lack created_at/updated_at entirely — confirmed in plugin comments),
// in which case approximate with the date embedded in project_id (YYYYMMDD segment) so time sorting isn't a no-op.
// (The plugin's third source = project room last_ts, relies on the Matrix room cache, which dashboard doesn't hold.)
export function projectTs(p: {
  project_id?: string;
  created_at?: string | number;
  updated_at?: string | number;
}): number {
  const raw = p.updated_at ?? p.created_at;
  let best = 0;
  if (typeof raw === 'string') best = Date.parse(raw) || 0;
  else if (typeof raw === 'number') best = raw;
  const m = String(p.project_id || '').match(/(20\d{6})/);
  if (m) {
    const approx = new Date(
      Number(m[1].slice(0, 4)),
      Number(m[1].slice(4, 6)) - 1,
      Number(m[1].slice(6, 8)),
    ).getTime();
    if (approx > best) best = approx;
  }
  return best;
}
