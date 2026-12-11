# V8 resource ownership diagnostics

After `npm run build`, run `node --test tests/lifetime/retention.test.mjs`.
The existing Node 22/24 CI matrix runs the diagnostics separately from the
functional tests and Stryker command runner. No new package dependency.

Each probe starts a fresh process, creates 64 or 1024 marked resources and
keeps the public scope or listener cleanup reachable. The pending positive
control must expose all owning paths; after release/cancellation no marked
resource may be reachable along the inspected ownership edges. An unrelated
live global marker must not be attributed to the handle. Functional callback
counts are also checked. The Node form probe tags real Timeout objects at the
platform boundary; it is not a browser timer model.

The heap traversal reads V8 snapshot schema fields, own properties, closure
contexts and backing storage, excluding weak references, shortcuts, prototype
and runtime metadata. This is a Node/V8-specific diagnostic with explicit
positive controls, not a proof of collection or every possible retaining path,
and not an assertion that the entire heap has zero instances. Snapshots are
local temporary data and removed after each test; CI logs compact counts and
one observed ownership path. No timing threshold or cross-engine GC guarantee.
Keep the raw Stryker score separate; these diagnostics run outside its per-mutant
command. Review the diagnostic if V8 changes its heap representation.
