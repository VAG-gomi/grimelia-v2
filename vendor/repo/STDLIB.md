# Jerusalem standard library v0.13

Builtins (interpreter and codegen identical):
math: abs min max sqrt floor ceil round pow
text: upper lower trim tlen contains starts ends split join
lists: reverse sort avg maxlist minlist, plus get/len/sum/getf

Modules written in Jerusalem itself, in std/, imported by name
with no importDir needed:
  IMPORT [math]   math.clamp, math.sign, math.gcd
  IMPORT [lists]  lists.range_sum, lists.count_above
  IMPORT [text]   text.shout, text.is_long

Example: examples/stdlib.jerusalem
Output: 100, 12, 55, 2, 76.75, JERUSALEM!, 60-70-85-92
Next stdlib layers: files, time, data, net — detention-gated.
