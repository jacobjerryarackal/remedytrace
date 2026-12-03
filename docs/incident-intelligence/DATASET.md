# Golden Synthetic Evaluation Dataset (`remedytrace-synthetic-golden-v1`)

> **Important:** All 25 incidents in `src/core/incident-intelligence/dataset.ts` are **synthetic evaluation fixtures** (`FIXTURE-01` .. `FIXTURE-25`, marked with `isSyntheticFixture: true` and `FIXTURE_NOTICE = 'SYNTHETIC_EVALUATION_FIXTURE_ONLY_NOT_REAL_JIRA_DATA'`). They do not represent live Jira site data and are never written to Jira.

## Composition (25 Total Fixtures)

| Role | Count | Fixture Keys | Purpose |
| --- | ---: | --- | --- |
| `repeat-earlier` | 6 | `FIXTURE-01` .. `FIXTURE-06` | Original historical root-cause incidents |
| `repeat-later` | 6 | `FIXTURE-13` .. `FIXTURE-18` | Non-verbatim rephrased repeat occurrences paired 1:1 to `FIXTURE-01` .. `FIXTURE-06` |
| `lookalike-decoy` | 5 | `FIXTURE-07` .. `FIXTURE-11` | Same components / similar surface wording (`401`, `timeouts`, `deploy`, `queue`) with distinct root causes |
| `unrelated` | 8 | `FIXTURE-12`, `FIXTURE-19` .. `FIXTURE-25` | Independent failures plus sparse (`FIXTURE-21`) and generic-vocabulary (`FIXTURE-22`) negative controls |

## True Repeat Pairs (`TRUE_REPEAT_RELATIONSHIPS`)

1. `FIXTURE-13 -> FIXTURE-01` (`checkout-api`): HikariPool-1 `idle in transaction` Postgres exhaustion vs `FIXTURE-07` Stripe `429` flash-sale decoy.
2. `FIXTURE-14 -> FIXTURE-02` (`auth-service`): Stale JWKS `public-key-cache` returning `401` after OAuth key rotation vs `FIXTURE-08` SAML `NotBefore` clock skew `401` decoy.
3. `FIXTURE-15 -> FIXTURE-03` (`search-indexer`): Redis `maxmemory` `allkeys-lru` eviction of `facet-index-v2` vs `FIXTURE-24` Elasticsearch 95% disk watermark and `FIXTURE-09` JVM metaspace decoy.
4. `FIXTURE-16 -> FIXTURE-04` (`notifications`): Kafka consumer group `max.poll.interval.ms` rebalance storm vs `FIXTURE-10` expired vendor APNs TLS certificate decoy.
5. `FIXTURE-17 -> FIXTURE-05` (`payments-gateway`): Missing `SETTLEMENT_SIGNING_SECRET` returning `403 signature_verification_failed` vs `FIXTURE-11` Kubernetes `readinessProbe` port mismatch decoy.
6. `FIXTURE-18 -> FIXTURE-06` (`edge-proxy`): CoreDNS `ndots:5` lookup amplification exhausting `nf_conntrack` (`504`/`NXDOMAIN`).

## Ground Truth Isolation

Runtime code never receives fixture annotations (`fixtureRole`, `scenarioCategory`, `failureMechanism`, `fixtureNotice`). The evaluator uses `toRuntimeIncident(fixture)` to strip all ground-truth metadata before invoking either the Phase 2 engine or the keyword baseline.
