; nvim-treesitter's names (upstream's file has Zed's @indent and @outdent).
[
  (block)
  (struct_item)
  (enum_item)
  (service_item)
  (layer_item)
  (trait_item)
  (impl_item)
  (manifest_item)
  (variant)
  (brace_list)
  (match_expr)
  (catch_expr)
  (try_expr)
  (provide_expr)
  (all_expr)
  (race_expr)
  (construct_expr)
  (call_expr)
  (generic_call_expr)
  (list_expr)
  (tuple_expr)
  (parameters)
  (type_parameters)
  (type_arguments)
  (attribute)
  (binary_expr)
] @indent.begin

; The item under its attribute's line: items stand at the margin.
(_ (attribute) (visibility ["pub" "priv"] @indent.zero) ["struct" "enum" "trait" "type" "service" "layer"])
(struct_item "struct" @indent.zero)
(enum_item "enum" @indent.zero)
(trait_item "trait" @indent.zero)
(impl_item "impl" @indent.zero)
(service_item ["service" "extern" "shareable"] @indent.zero)
(layer_item "layer" @indent.zero)
(struct_item (attribute "@" @indent.zero))
(enum_item (attribute "@" @indent.zero))
(service_item (attribute "@" @indent.zero))

(block "}" @indent.end)

[
  "}"
  ")"
  "]"
] @indent.branch

[
  (string)
  (raw_string)
  (block_string)
] @indent.ignore

[
  (line_comment)
  (doc_comment)
] @indent.auto
