import "@typespec/json-schema";
using TypeSpec.JsonSchema;

// Storybook presentation sidecar. Not a GAM (or any ad network) concept —
// purely about preview UX. Lives next to a resource YAML as `*.stories.yaml`.
// Provider-agnostic: variants/args apply to any resource that takes a macro
// substitution payload.
@jsonSchema
namespace AdPan.Presentation;

@doc("One story variant: a named set of macro substitution values feeding the renderer.")
model StoryVariant {
  @doc("Story name shown in the Storybook sidebar (e.g. 'Default', 'LongHeadline').")
  name: string;

  @doc("Macro name → substitution value. Keys match the parent resource's variable names (CreativeTemplate.variables[].name for GAM).")
  args: Record<string>;
}

@doc("Stories sidecar — pair this file with a resource YAML as `<resource>.stories.yaml`.")
model StoriesSidecar {
  stories: StoryVariant[];
}
