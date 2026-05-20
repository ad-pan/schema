// Validate every gampan-imported NativeStyle / CreativeTemplate YAML against
// the emitted JSON Schema. Catches schema drift between the canonical GAM
// model (mirrored in spec/gam/) and what gampan actually writes to disk.
//
// Usage: node test/validate-gam-fixtures.mjs <gampan-workspace-dir>
//   (defaults to the scratch import at /Users/zigbang/.claude/jobs/103c0d14/gampan-import)
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";

const root = resolve(process.argv[2] ?? "/Users/zigbang/.claude/jobs/103c0d14/gampan-import");
const schemaDir = new URL("../tsp-output/json-schema/", import.meta.url).pathname;

const load = (name) => JSON.parse(readFileSync(join(schemaDir, name), "utf-8"));

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
// Resolve $refs across files: register every schema by its $id so Ajv can
// follow Size.json / Targeting.json etc. from inside NativeStyle.json.
for (const f of readdirSync(schemaDir)) ajv.addSchema(load(f));
const validateNS = ajv.getSchema("NativeStyle.json");
const validateCT = ajv.getSchema("CreativeTemplate.json");

// gampan YAML uses the `!file` tag for sibling references. The validator
// doesn't need the file contents — it just needs to see a string in that
// position. Custom tag → resolved value becomes the file path string.
const yamlOpts = {
  customTags: [{
    tag: "!file",
    resolve: (value) => `__file__:${value}`,
  }],
  logLevel: "silent",
};

const stripPydanticTransientFields = (obj) => {
  // gampan YAML carries `_gam_id` (string) and `kind` envelope keys on top of
  // Pydantic fields. Schema knows about these — pass through unmodified.
  return obj;
};

const validateDir = (dir, validator, label) => {
  const files = readdirSync(join(root, dir)).filter((f) => f.endsWith(".yaml"));
  let ok = 0, fail = 0;
  for (const f of files) {
    const raw = readFileSync(join(root, dir, f), "utf-8");
    const data = stripPydanticTransientFields(parseYaml(raw, yamlOpts));
    if (validator(data)) { ok++; continue; }
    fail++;
    console.error(`\n✗ ${label}/${f}`);
    for (const e of validator.errors.slice(0, 5)) {
      console.error(`   ${e.instancePath || "<root>"}: ${e.message} (${JSON.stringify(e.params)})`);
    }
  }
  return { ok, fail, total: files.length };
};

console.log(`Validating against schema at ${schemaDir}`);
console.log(`Loading gampan fixtures from ${root}`);

const ns = validateDir("native-styles", validateNS, "NativeStyle");
const ct = validateDir("creative-templates", validateCT, "CreativeTemplate");
const nf = validateDir("native-formats", validateCT, "CreativeTemplate");

console.log(`\nNativeStyle:      ${ns.ok}/${ns.total} pass${ns.fail ? ` (${ns.fail} fail)` : ""}`);
console.log(`CreativeTemplate (creative-templates/): ${ct.ok}/${ct.total} pass${ct.fail ? ` (${ct.fail} fail)` : ""}`);
console.log(`CreativeTemplate (native-formats/):     ${nf.ok}/${nf.total} pass${nf.fail ? ` (${nf.fail} fail)` : ""}`);

const totalFail = ns.fail + ct.fail + nf.fail;
process.exit(totalFail === 0 ? 0 : 1);
