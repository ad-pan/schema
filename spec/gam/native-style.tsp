import "@typespec/json-schema";
import "../core/resource.tsp";
using TypeSpec.JsonSchema;

// Mirror of Google Ad Manager's NativeStyle resource (NativeStyleService).
// Field names match gampan's Pydantic model exactly so YAML emitted by
// `gampan import` validates as-is.
@jsonSchema
namespace AdPan.Gam;

@doc("Status of a NativeStyle in GAM.")
union NativeStyleStatus {
  Active: "ACTIVE",
  Inactive: "INACTIVE",
  Archived: "ARCHIVED",
}

@doc("Creative size. GAM allows width=1/height=1 to mark a fluid placeholder; that case sets `is_fluid: true`.")
model Size {
  width: int32;
  height: int32;
  is_fluid?: boolean = false;
}

@doc("Custom targeting key → values. Empty record means no targeting restriction.")
model Targeting {
  ad_units?: string[] = #[];
  custom?: Record<string[]> = #{};
}

@doc("A GAM NativeStyle: bound HTML+CSS that materialises a CreativeTemplate's variables into a renderable creative.")
model NativeStyle extends AdPan.Core.ResourceEnvelope {
  kind: "NativeStyle";

  @doc("Provider-side resource ID. GAM returns int64; serialised as string to avoid JS precision loss.")
  _gam_id?: string;

  @doc("Human-readable name (the only label GAM stores).")
  name: string;

  size: Size;

  @doc("Foreign key to CreativeTemplate._gam_id. GAM SOAP calls this `creativeTemplateId`. Stored as JS-safe int (≤ 2^53−1) since real GAM IDs fit comfortably in that range; if Google ever exceeds it, switch to string here and adjust both consumers.")
  template_id: safeint;

  @doc("HTML body. Macros: `[%VAR%]` for CreativeTemplate variables, `%%CLICK_URL_UNESC%%` etc. for system macros, `%ecid!` for runtime IDs.")
  html: string;

  @doc("CSS injected into a `<style>` block in the rendered iframe.")
  css: string;

  targeting: Targeting;

  status: NativeStyleStatus;
}
