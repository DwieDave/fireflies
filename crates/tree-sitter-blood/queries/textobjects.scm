; Functions, and tests, which read as functions.
(fn_item) @function.outer
(test_item) @function.outer
(fn_item body: (block "{" _+ @function.inner "}"))
(test_item body: (block "{" _+ @function.inner "}"))

[
  (struct_item)
  (enum_item)
  (trait_item)
  (impl_item)
  (service_item)
  (layer_item)
] @class.outer
(struct_item "{" _+ @class.inner "}")
(enum_item "{" _+ @class.inner "}")
(trait_item "{" _+ @class.inner "}")
(impl_item "{" _+ @class.inner "}")
(service_item "{" _+ @class.inner "}")
(layer_item "{" _+ @class.inner "}")
