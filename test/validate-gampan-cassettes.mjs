// Contract test: validate raw GAM API payloads recorded in gampan's VCR
// cassettes against this package's JSON Schemas. This is the canonical
// drift-detector — cassettes capture what the real Google Ad Manager API
// actually returns, so a passing run means our schema still matches reality.
//
// Usage:
//   node test/validate-gampan-cassettes.mjs [<gampan-repo-root>]
//
// Default <gampan-repo-root> is the sibling checkout at ../gampan. We read
// cassettes via the filesystem (no copy into this repo) — later we may
// publish gampan's cassettes as a fixture package and consume that instead.
//
// ── What this validates ────────────────────────────────────────────────────
// CreativeTemplate: cassette has a real GAM REST `list creativeTemplates`
// response (currently 35 templates). We transform it into the on-disk shape
// our schema describes (mirrors gampan's writer.py + model.from_remote)
// and validate every template against CreativeTemplate.json.
//
// NativeStyle: the only NativeStyle cassette interaction in gampan today is
// a SOAP `getNativeStylesByStatement` response with `totalResultSetSize=0`
// (no records). There's nothing to validate; we log the gap and move on.
// When gampan records a real NativeStyle payload we'll wire up the SOAP-XML
// extraction path here.
//
// ── Why we port the transform instead of calling gampan ────────────────────
// gampan converts the raw GAM payload via `_proto_to_remote_dict` (in
// gam/clients/rest.py) then `CreativeTemplate.from_remote` then
// `core/fs/writer._to_user_yaml`. Faithfully invoking that chain from Node
// would require a Python subprocess (brittle, slow, adds a Python dep to a
// JS package). The transform is small enough to mirror here, with the
// trade-off: if gampan changes its transform, this test won't notice.
// What it WILL catch is GAM-side drift — new field names, new enum values,
// new variant types in template variables — because those break the
// transform before validation, and unknown-variant blows up with a clear
// message. See `transformCreativeTemplate` for the explicit mappings.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const __dirname = dirname(fileURLToPath(import.meta.url));
const gampanRoot = resolve(process.argv[2] ?? join(__dirname, "../../gampan"));
const cassetteDir = join(gampanRoot, "tests/integration/cassettes");
const schemaDir = join(__dirname, "../tsp-output/json-schema");

if (!existsSync(cassetteDir)) {
  console.error(`✗ cassette dir not found: ${cassetteDir}`);
  console.error(`  pass the gampan repo root as argv[1] if it's not at ../gampan`);
  process.exit(2);
}

// ── Schema setup ───────────────────────────────────────────────────────────
const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
for (const f of readdirSync(schemaDir)) {
  ajv.addSchema(JSON.parse(readFileSync(join(schemaDir, f), "utf-8")));
}
const validateCT = ajv.getSchema("CreativeTemplate.json");

// ── Cassette parsing ───────────────────────────────────────────────────────
// VCR cassettes are YAML lists of {request, response} interactions. We pull
// out responses by URI + JSON body and ignore everything else (OAuth, SOAP,
// non-200, etc.).
const parseCassette = (path) => parseYaml(readFileSync(path, "utf-8"));

const restCreativeTemplatePayloads = (cassette) => {
  const out = [];
  for (const inter of cassette.interactions ?? []) {
    const uri = inter.request?.uri ?? "";
    if (!/admanager\.googleapis\.com\/v1\/networks\/\d+\/creativeTemplates/.test(uri)) continue;
    const body = inter.response?.body?.string;
    if (typeof body !== "string" || !body.startsWith("{")) continue;
    let parsed;
    try { parsed = JSON.parse(body); }
    catch { continue; }
    for (const ct of parsed.creativeTemplates ?? []) out.push(ct);
  }
  return out;
};

// ── Transform: raw GAM REST CreativeTemplate → on-disk YAML shape ──────────
// Mirrors gampan's `_proto_to_remote_dict` (rest.py) + `from_remote`
// (creative_template.py) + writer's `_to_user_yaml` (fs/writer.py).
// Keep these synced with gampan when its writer changes.

// GAM REST sends int-encoded enums (we requested `enum-encoding=int`).
// Mapping per google-ads-admanager v0.9 proto definitions.
const CT_TYPE_BY_INT = { 0: "CUSTOM", 1: "STANDARD", 2: "CUSTOM" };          // 0=UNSPECIFIED → fallback CUSTOM
const CT_STATUS_BY_INT = { 0: "ACTIVE", 1: "ACTIVE", 2: "DELETED", 3: "INACTIVE" }; // 0=UNSPECIFIED → fallback ACTIVE

// Variant keys map to our flat TemplateVariable.type. We model all 5 GAM
// CreativeTemplateVariable oneof subtypes (string/url/list/asset/long).
// `longVariable` maps to NUMBER (added alongside this schema update; the
// older STRING fallback in gampan/rest.py is being deprecated).
const VARIANT_TYPE_BY_KEY = {
  stringVariable: "STRING",
  urlVariable: "URL",
  listStringVariable: "LIST",
  assetVariable: "ASSET",
  longVariable: "NUMBER",
};

// Subset of variants that expose a structured `choices` array + the
// `allowOtherChoice` flag on the REST oneof. Matches gampan's
// `_VARIANTS_WITH_CHOICES` in rest.py.
const VARIANTS_WITH_CHOICES = new Set(["listStringVariable", "urlVariable"]);

// GAM REST sends `assetVariable.mimeTypes` as int-encoded enum values
// (per `enum-encoding=int` query param). Mapping mirrors the proto enum
// `CreativeTemplateVariable.AssetCreativeTemplateVariable.MimeType` in
// google-ads-admanager v0.9. We surface the enum *names* in the on-disk
// shape so downstream consumers don't have to know the int encoding;
// this matches the convention used for CreativeTemplateType/Status.
const MIME_TYPE_BY_INT = { 0: "MIME_TYPE_UNSPECIFIED", 1: "JPG", 2: "PNG", 3: "GIF" };

class DriftError extends Error {
  constructor(msg, ctx) { super(msg); this.ctx = ctx; }
}

const transformVariable = (v, ctName) => {
  // Find the active oneof variant by inspecting which *Variable key is set.
  let variantKey;
  for (const k of Object.keys(VARIANT_TYPE_BY_KEY)) {
    if (v[k] !== undefined) { variantKey = k; break; }
  }
  if (variantKey === undefined) {
    // Drift: GAM added a new variable subtype we don't recognise.
    const unknown = Object.keys(v).filter((k) => k.endsWith("Variable"));
    throw new DriftError(
      `unknown variable variant in template ${ctName}: saw keys ${JSON.stringify(unknown)}; ` +
      `expected one of ${Object.keys(VARIANT_TYPE_BY_KEY).join(", ")}`,
      { template: ctName, variable: v },
    );
  }
  const variant = v[variantKey];
  const type = VARIANT_TYPE_BY_KEY[variantKey];
  const name = String(v.uniqueDisplayName ?? v.label ?? "(unnamed)");
  const defaultRaw = variant?.defaultValue;
  const def = defaultRaw !== undefined && defaultRaw !== "" ? String(defaultRaw) : undefined;
  const desc = v.description ? String(v.description) : undefined;
  // Match rest.py: drop keys that are None/undefined so optional schema fields
  // stay genuinely optional.
  const out = { name, type, required: !!v.required };
  if (desc !== undefined) out.description = desc;
  if (def !== undefined) out.default = def;
  // For list/url variants, surface structured choices + the allow-other flag.
  // Other variants (string/asset/long) leave both fields absent — matches
  // gampan's `_var_to_dict` behaviour (None → exclude_none drops the key).
  if (VARIANTS_WITH_CHOICES.has(variantKey) && variant && typeof variant === "object") {
    const rawChoices = Array.isArray(variant.choices) ? variant.choices : [];
    const extracted = rawChoices.map((c) => ({
      label: String(c?.label ?? ""),
      value: String(c?.value ?? ""),
    }));
    if (extracted.length > 0) out.choices = extracted;
    out.allow_other_choice = !!variant.allowOtherChoice;
  }
  // For asset variants, surface allowed MIME types (decoded from GAM's
  // int-encoded enum) when GAM actually constrains them. Empty array means
  // "no restriction" per the proto comment ("If unspecified, all MIME types
  // are allowed.") — we drop the key in that case rather than emit `[]` so
  // the absence is unambiguous in the on-disk YAML.
  if (variantKey === "assetVariable" && variant && typeof variant === "object") {
    const rawMime = Array.isArray(variant.mimeTypes) ? variant.mimeTypes : [];
    if (rawMime.length > 0) {
      const decoded = rawMime.map((m) => {
        if (typeof m === "number") {
          const name = MIME_TYPE_BY_INT[m];
          if (name === undefined) {
            throw new DriftError(
              `unknown assetVariable.mimeTypes enum int ${m} in template ${ctName}`,
              { template: ctName, variable: v },
            );
          }
          return name;
        }
        // Defensive: GAM may switch to string-encoded enums for callers that
        // don't set enum-encoding=int. Accept those passthrough.
        return String(m);
      });
      out.mime_types = decoded;
    }
  }
  return out;
};

const transformCreativeTemplate = (ct) => {
  // Step 1: proto-dict equivalent (mirrors `_proto_to_remote_dict`).
  // The REST `name` is a resource path; gampan prefers `displayName` for the
  // user-facing `name`, falling back to the trailing id.
  const display = String(ct.displayName ?? "").trim();
  const name = display || String(ct.name ?? "").split("/").pop() || "(unnamed)";
  const typeInt = ct.type ?? 0;
  const statusInt = ct.status ?? 0;
  if (!(typeInt in CT_TYPE_BY_INT)) {
    throw new DriftError(`unknown CreativeTemplate.type enum int ${typeInt}`, { template: name });
  }
  if (!(statusInt in CT_STATUS_BY_INT)) {
    throw new DriftError(`unknown CreativeTemplate.status enum int ${statusInt}`, { template: name });
  }
  const type = CT_TYPE_BY_INT[typeInt];
  const status = CT_STATUS_BY_INT[statusInt];
  const nativeEligible = !!ct.nativeEligible;
  // Step 2: model from_remote behaviour — native formats drop the snippet.
  const rawSnippet = typeof ct.snippet === "string" ? ct.snippet : "";
  const snippet = nativeEligible ? "" : rawSnippet;
  const variables = (ct.variables ?? []).map((v) => transformVariable(v, name));
  // Step 3: writer's `_to_user_yaml` envelope (the on-disk YAML that the
  // schema validates). We use a dummy gam_id since identity isn't relevant
  // to the schema check; the schema treats it as a string.
  const onDisk = {
    kind: "CreativeTemplate",
    _gam_id: String(ct.name ?? "").split("/").pop() || "0",
    name,
    description: typeof ct.description === "string" ? ct.description : "",
    type,
    is_interstitial: !!ct.interstitial,
    native_eligible: nativeEligible,
    native_video_eligible: !!ct.nativeVideoEligible,
    safe_frame_compatible: !!ct.safeFrameCompatible,
    variables,
    status,
  };
  // Native ad formats omit `snippet:` entirely (writer.py L218). Regular
  // templates carry it (may be inlined or a !file ref on disk; the schema
  // validates either as a string).
  if (!nativeEligible) onDisk.snippet = snippet;
  return onDisk;
};

// ── Validation loop ────────────────────────────────────────────────────────
const cassettes = readdirSync(cassetteDir).filter((f) => f.endsWith(".yaml"));
console.log(`Cassette dir:  ${cassetteDir}`);
console.log(`Schema dir:    ${schemaDir}`);
console.log(`Cassettes:     ${cassettes.length} file(s)`);

let ctTotal = 0, ctOk = 0, ctFail = 0;
// Coverage counters: surface how often the new variant shapes appear in
// real cassettes so additions to the schema are observable in the report.
let numberVarCount = 0;
let assetWithMimeCount = 0;
const drift = [];
const failures = [];

for (const file of cassettes) {
  let cassette;
  try { cassette = parseCassette(join(cassetteDir, file)); }
  catch (e) {
    console.error(`✗ cassette parse failed: ${file}: ${e.message}`);
    continue;
  }
  const payloads = restCreativeTemplatePayloads(cassette);
  if (payloads.length === 0) continue;
  console.log(`\n${file}: ${payloads.length} CreativeTemplate payload(s)`);
  for (const ct of payloads) {
    ctTotal++;
    let transformed;
    try { transformed = transformCreativeTemplate(ct); }
    catch (e) {
      ctFail++;
      drift.push({ file, name: ct.displayName ?? ct.name, error: e.message, ctx: e.ctx });
      console.error(`  ✗ transform drift on "${ct.displayName ?? ct.name}": ${e.message}`);
      continue;
    }
    for (const v of transformed.variables ?? []) {
      if (v.type === "NUMBER") numberVarCount++;
      if (v.type === "ASSET" && Array.isArray(v.mime_types) && v.mime_types.length > 0) {
        assetWithMimeCount++;
      }
    }
    if (validateCT(transformed)) { ctOk++; continue; }
    ctFail++;
    failures.push({ file, name: transformed.name, errors: validateCT.errors });
    console.error(`  ✗ schema mismatch on "${transformed.name}"`);
    for (const e of (validateCT.errors ?? []).slice(0, 5)) {
      console.error(`     ${e.instancePath || "<root>"}: ${e.message} (${JSON.stringify(e.params)})`);
    }
  }
}

// ── NativeStyle: explicitly note the cassette gap ──────────────────────────
// gampan's current cassettes record only an empty SOAP NativeStyle response.
// We don't extract anything; we just surface the gap so it's visible.
let nsNote = "";
{
  let soapNativeStyleSeen = false;
  let soapNativeStyleNonEmpty = false;
  for (const file of cassettes) {
    const raw = readFileSync(join(cassetteDir, file), "utf-8");
    if (!/NativeStyleService/.test(raw)) continue;
    soapNativeStyleSeen = true;
    // crude check: any `<nativeStyle>` element in the body
    if (/<nativeStyle[\s>]/.test(raw) || /<id>\s*\d/.test(raw) && /<htmlSnippet>/.test(raw)) {
      soapNativeStyleNonEmpty = true;
    }
  }
  if (soapNativeStyleSeen && !soapNativeStyleNonEmpty) {
    nsNote = "NativeStyle: cassette interactions exist but all responses are empty " +
             "(totalResultSetSize=0). SOAP-XML extraction not implemented yet — " +
             "add it when gampan records a real NativeStyle payload.";
  } else if (!soapNativeStyleSeen) {
    nsNote = "NativeStyle: no NativeStyleService interactions in any cassette.";
  } else {
    nsNote = "NativeStyle: SOAP cassette appears to contain real records but " +
             "extraction is not implemented in this test. TODO: port SOAP path.";
  }
}

// ── Report ─────────────────────────────────────────────────────────────────
console.log("");
console.log(`CreativeTemplate: ${ctOk}/${ctTotal} pass${ctFail ? ` (${ctFail} fail)` : ""}`);
console.log(`  NUMBER variables captured:     ${numberVarCount}`);
console.log(`  ASSET vars w/ mime_types:      ${assetWithMimeCount}`);
console.log(nsNote);

if (drift.length > 0) {
  console.log("");
  console.log(`Drift detected (${drift.length}):`);
  for (const d of drift) console.log(`  - [${d.file}] ${d.name}: ${d.error}`);
}

process.exit(ctFail === 0 ? 0 : 1);
