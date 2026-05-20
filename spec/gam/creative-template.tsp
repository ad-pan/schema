import "@typespec/json-schema";
import "../core/resource.tsp";
using TypeSpec.JsonSchema;

// Mirror of Google Ad Manager's CreativeTemplate resource. `native_eligible`
// templates also act as "NativeFormat" definitions — there is no separate
// NativeFormat resource in GAM. Storybook-adpan should group by this flag,
// not invent a parallel kind.
@jsonSchema
namespace AdPan.Gam;

@doc("CreativeTemplate type. STANDARD = Google-supplied; CUSTOM = user-authored.")
union CreativeTemplateType {
  Standard: "STANDARD",
  Custom: "CUSTOM",
}

@doc("CreativeTemplate lifecycle status.")
union CreativeTemplateStatus {
  Active: "ACTIVE",
  Inactive: "INACTIVE",
  Deleted: "DELETED",
}

@doc("Variable type — what GAM accepts as the macro substitution payload. Mirrors the 5 oneof variants on GAM's CreativeTemplateVariable (stringVariable, urlVariable, listStringVariable, assetVariable, longVariable).")
union TemplateVariableType {
  String: "STRING",
  Url: "URL",
  List: "LIST",
  Asset: "ASSET",
  Number: "NUMBER",
}

@doc("A single selectable option for a LIST (or constrained URL) TemplateVariable. The user-facing `label` may differ from the macro substitution `value`.")
model Choice {
  label: string;
  value: string;
}

@doc("A single variable slot in a CreativeTemplate. NativeStyles bind values for these at render time.")
model TemplateVariable {
  name: string;
  type: TemplateVariableType;
  required?: boolean = false;
  description?: string | null;
  default?: string | null;

  @doc("Structured dropdown options for LIST (and occasionally URL) variants. Absent for STRING/ASSET; absent for admin-authored LIST variables that have no upstream choices.")
  choices?: Choice[];

  @doc("If true, free-form input is accepted alongside the listed choices. GAM only exposes this on list/url variants.")
  allow_other_choice?: boolean = false;

  @doc("Allowed asset MIME types for ASSET variables. Mirrors `assetVariable.mimeTypes` on the GAM REST CreativeTemplateVariable. Values are GAM's enum names — `JPG`, `PNG`, `GIF` — NOT MIME strings (`image/jpeg` etc.). Absent or empty array means GAM imposes no restriction. Absent entirely on non-ASSET variants.")
  mime_types?: string[];
}

@doc("A GAM CreativeTemplate. Templates with `native_eligible: true` are bindable by NativeStyles.")
model CreativeTemplate extends AdPan.Core.ResourceEnvelope {
  kind: "CreativeTemplate";

  _gam_id?: string;

  name: string;

  description?: string = "";

  type?: CreativeTemplateType = CreativeTemplateType.Custom;

  @doc("HTML snippet. Empty for native templates — Google auto-generates a <table> layout the UI doesn't expose.")
  snippet?: string = "";

  variables?: TemplateVariable[] = #[];

  status?: CreativeTemplateStatus = CreativeTemplateStatus.Active;

  is_interstitial?: boolean = false;

  @doc("If true, this template is bindable by NativeStyles. The 'NativeFormat' concept in tooling = template with this flag set.")
  native_eligible?: boolean = false;

  native_video_eligible?: boolean = false;

  safe_frame_compatible?: boolean = false;
}
