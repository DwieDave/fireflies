; extends

; Fireflies' additions to upstream's highlights.scm, which stays as it is.
; Each of these wins over upstream's capture of the same node: the crate puts
; them first (its reader takes the earliest pattern), Neovim reads them last
; (after/queries/blood/highlights.scm). So no two here may name the same node.

; Names Neovim's themes know, for upstream's Zed ones.
(doc_comment) @comment.documentation
(self) @variable.builtin
(variant name: (_) @constructor)
(interpolation_expression) @none

; Declared names.
(namespace_item (identifier) @module)
(struct_item name: (_) @type)
(enum_item name: (_) @type)
(trait_item name: (_) @type)
(type_item name: (_) @type)
(service_item name: (_) @type)
(layer_item name: (_) @type)
(bundle_item name: (_) @type)
(const_item name: (_) @constant)

; `fn Line.total`: the type, and the method, which upstream's `name:` pattern
; misses (a query's field finds only the first of a dotted name's parts).
(fn_item name: (identifier) @type . ".")
(fn_item "." . (identifier) @function . [(parameters) (type_parameters)])

; `needs { std.sys.Clock }`.
((brace_list (identifier) @module) (#match? @module "^[a-z_]"))
((brace_list (identifier) @type) (#match? @type "^[A-Z]"))

; Neovim takes upstream's later (member_expr property: _) @property otherwise.
((call_expr function: (member_expr property: (identifier) @function.call)) (#match? @function.call "^[a-z_]"))
((generic_call_expr function: (member_expr property: (identifier) @function.call)) (#match? @function.call "^[a-z_]"))
(argument label: (identifier) @variable.parameter)

; Paths: `std.sys.Clock.now()`, `Option.None`, `MAX_LINES`. Upstream colors
; every segment of a called path as the function.
((path (path_segment (identifier) @type) . ".") (#match? @type "^[A-Z]"))
((path (path_segment (identifier) @variable) . ".") (#match? @variable "^[a-z_]"))
((member_expr object: (member_expr property: (identifier) @type)) (#match? @type "^[A-Z]"))
((call_expr function: (member_expr property: (identifier) @constructor)) (#match? @constructor "^[A-Z]"))
((path "." (path_segment (identifier) @constructor) .) (#match? @constructor "^[A-Z].*[a-z]"))
((path . (path_segment (identifier) @type) .) (#match? @type "^[A-Z].*[a-z]"))
((path (path_segment (identifier) @constant) .) (#match? @constant "^[A-Z][A-Z0-9_]+$"))
