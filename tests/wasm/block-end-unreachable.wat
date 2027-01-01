;; Blocks whose end is not reached from the instruction before it, while other values
;; wait on the stack or in a function whose frame starts with the result of the block.
(module
  (func $nothing (param i32 i32 i32 i32))

  ;; NJS-497: the second br never runs
  (func (export "br_after_br") (param i32) (result i32)
    (i32.add (local.get 0) (i32.const 1))
    (i32.add (local.get 0) (i32.const 2))
    (block (br 0) (br 1))
    (i32.add (local.get 0) (i32.const 3))
    (i32.add)
    (i32.sub))

  (func (export "br_out_of_two_blocks") (param i32) (result i32)
    (i32.add (local.get 0) (i32.const 1))
    (i32.add (local.get 0) (i32.const 2))
    (block
      (br_if 0 (local.get 0))
      (br 1 (i32.const 100)))
    (i32.add (local.get 0) (i32.const 3))
    (i32.add)
    (i32.sub))

  (func (export "br_in_else") (param i32) (result f64)
    (f64.convert_i32_s (local.get 0))
    (f64.convert_i32_s (i32.add (local.get 0) (i32.const 1)))
    (if (local.get 0)
      (then)
      (else (br 1 (f64.const 100))))
    (f64.convert_i32_s (i32.add (local.get 0) (i32.const 2)))
    (f64.add)
    (f64.sub))

  ;; Without parameters and locals, the result is at offset 0 of the frame.
  (func (export "br_table") (result i32)
    (block (result i32) (br_table 0 0 (i32.const 5) (i32.const 0)))
    (i32.eqz (i32.const 0))
    (i32.sub))

  (func (export "unreachable_in_else") (result i32)
    (if (result i32) (i32.const 1) (then (i32.const 5)) (else (unreachable)))
    (i32.eqz (i32.const 0))
    (i32.sub))

  (func (export "return_after_br_if") (result i64)
    (block (result i64) (br_if 0 (i64.const 5) (i32.const 1)) (return))
    (i64.extend_i32_u (i32.eqz (i32.const 0)))
    (i64.sub))

  ;; Nothing after the block needs more of the frame than its result does.
  (func (export "call_after_block") (result i64)
    (block (result i64) (br_table 0 0 (i64.const 5000000000) (i32.const 0)))
    (call $nothing (i32.const -1) (i32.const -1) (i32.const -1) (i32.const -1))))
