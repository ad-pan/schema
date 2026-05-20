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

@doc("Variable type — what GAM accepts as the macro substitution payload.")
union TemplateVariableType {
  String: "STRING",
  Url: "URL",
  List: "LIST",
  Asset: "ASSET",
}

@doc("A single variable slot in a CreativeTemplate. NativeStyles bind values for these at render time.")
model TemplateVariable {
  name: string;
  type: TemplateVariableType;
  required?: boolean = false;
  description?: string | null;
  default?: string | null;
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
