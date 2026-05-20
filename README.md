# @ad-pan/schema

Cross-language schema for ad-pan resources. Source of truth = ad network APIs
(Google Ad Manager today, others later). TypeSpec is the IDL; JSON Schema is
the emitted artifact that Python (`jsonschema`) and TypeScript (`ajv`) consumers
validate against.

## Why this exists

Both [`gampan`](https://github.com/ad-pan/gampan) (Python, GAM IaC) and
[`storybook-adpan`](https://github.com/ad-pan/storybook-adpan) (TypeScript,
creative preview) need to read and write the same resource YAML. Without a
shared schema each tool ends up inventing its own slightly-different model and
the two drift. This package pins both consumers to a single definition that
mirrors the underlying ad network API.

## Layout

```
spec/
├── core/resource.tsp           ← provider/kind envelope every resource shares
├── gam/
│   ├── native-style.tsp        ← GAM NativeStyle (mirrors NativeStyleService)
│   └── creative-template.tsp   ← GAM CreativeTemplate (includes native_eligible flag)
└── presentation/stories.tsp    ← Storybook-only preview sidecar (provider-agnostic)
```

New ad networks (Meta, Naver, Kakao, …) get their own `spec/<provider>/`
namespace. The `Provider` union in `core/resource.tsp` adds the new value.

## Build

```bash
npm install
npm run build           # emits tsp-output/json-schema/*.json
npm test                # validates a local gampan-imported workspace against the schema
npm run test:contract   # validates raw GAM API payloads from gampan's VCR cassettes
```

## Drift protection: the contract test

`npm test` is a dev-shortcut — it points at a developer's local gampan
workspace (off-repo) and just checks that gampan's *current* output still
matches the schema. That catches gampan-side drift but says nothing about
whether the underlying GAM API has changed.

`npm run test:contract` is the real protection. It reads gampan's VCR
cassettes (`<gampan-repo>/tests/integration/cassettes/*.yaml`) — these
record actual Google Ad Manager HTTP responses — extracts each
`CreativeTemplate` payload, runs it through a JS port of gampan's
on-disk transform, and validates against `CreativeTemplate.json`.

The test expects the gampan repo to be a sibling checkout at `../gampan`;
override with `node test/validate-gampan-cassettes.mjs /path/to/gampan`.

What it catches:
- **GAM API drift** — new enum values, new template-variable variants,
  renamed fields. The transform either fails loudly (`DriftError`) or
  schema validation reports the diff.
- **Schema regression** — a schema change that breaks a real cassette
  payload.

What it does *not* catch yet:
- **NativeStyle** — gampan's current cassettes only contain an empty SOAP
  `getNativeStylesByStatement` response, so there's no payload to
  validate. When a real cassette lands, extend the test with SOAP-XML
  extraction.
- **Gampan-side transform drift** — if gampan changes its writer
  (`core/fs/writer.py`) or `from_remote`, the JS port here can fall out
  of sync. The transform is small and explicitly commented; treat it as
  a sibling spec that needs manual review when gampan touches its models.
  Later we'll move cassettes (or a derived fixture pack) into a published
  package so the contract test runs in CI without a sibling-repo checkout.

## Consumer integration sketch

**Python (gampan)** — add the emitted JSON Schema as a runtime dep, validate
on YAML load:

```python
import json, yaml, jsonschema
schema = json.load(open(".../tsp-output/json-schema/NativeStyle.json"))
jsonschema.validate(yaml.safe_load(open("style.native-style.yaml")), schema)
```

**TypeScript (storybook-adpan)** — `ajv` with all emitted files registered so
internal `$ref`s resolve:

```ts
import Ajv2020 from "ajv/dist/2020.js";
const ajv = new Ajv2020({ strict: false });
for (const f of readdirSync(schemaDir)) ajv.addSchema(JSON.parse(readFileSync(...)));
const validate = ajv.getSchema("NativeStyle.json");
```

## Design notes

- **`provider` is optional, defaults to `"gam"`** so existing gampan YAML
  validates as-is. New emitters should set it explicitly.
- **`template_id` is `safeint`** (≤ 2^53−1) — GAM template IDs comfortably fit
  in a JS Number. If Google ever exceeds the safe range, switch to `string`
  here and update both consumers.
- **`!file` YAML tag** is a loader concern, not a schema concern. After tag
  resolution the field is just a string and validates fine.
- **No "NativeFormat" kind.** What tooling calls a "native format" is just a
  `CreativeTemplate` with `native_eligible: true`. Group on that flag, don't
  invent a parallel kind.
- **Storybook variants/args live in `presentation/`**, not in any provider
  namespace — they are preview UX, not domain data.

## Schema evolution

When GAM API releases (e.g. v202405 → v202508) introduce breaking changes,
add a new namespace (`spec/gam/v202508/`) rather than mutating the existing
one. Consumers migrate on their own schedule.
