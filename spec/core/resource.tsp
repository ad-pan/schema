import "@typespec/json-schema";
using TypeSpec.JsonSchema;

// Common envelope shared by every ad-pan resource. Provider-specific
// schemas (e.g. AdPan.Gam.NativeStyle) extend this with their own fields.
//
// `provider` is optional today and defaults to "gam" — gampan-emitted YAML
// historically did not carry the field. New emitters should include it
// explicitly so multi-provider tooling can dispatch without guessing.
@jsonSchema
namespace AdPan.Core;

@doc("Ad network identifier. Each provider gets its own resource namespace.")
union Provider {
  gam: "gam",
  // Future: meta, naver, kakao, …
}

@doc("Common envelope. Every ad-pan resource declares its provider and kind.")
model ResourceEnvelope {
  @doc("Ad network. Defaults to 'gam' for backwards compatibility with legacy gampan YAML.")
  provider?: Provider = Provider.gam;

  @doc("Resource type name. Unique within a provider's namespace (e.g. 'NativeStyle', 'CreativeTemplate').")
  kind: string;
}
