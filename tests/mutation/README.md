# Runtime mutation measurement

The CI `mutation` job runs StrykerJS 10.1.1 in a disposable project. Build with
the package's pinned compiler before copying every `dist/*.js` and existing
top-level Node test. The copied tests import the mutated runtime, so the
command runner deliberately does not invoke `npm test` (which would rebuild
and overwrite mutants). The package manifest and runtime dependencies stay
unchanged. See the [Stryker configuration reference](https://stryker-mutator.io/docs/stryker-js/configuration/).

All default mutators are enabled. The command runner uses `coverageAnalysis:
off` because it cannot attribute mutants to individual tests; the independent
Node coverage report remains separate. It does not execute browser or consumer
suites for each mutant. A survivor may need independent native browser,
resource-lifetime or contract evidence; no-coverage discrimination is limited
by the command runner. Record all tool statuses and inspect timeouts/errors,
rather than treating them as assertion failures. No score threshold is changed
or imposed by this measurement. CI archives the raw JSON and installed tool
lockfile for repeatability and survivor review.
