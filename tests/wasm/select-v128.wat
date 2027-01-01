;; select with the type v128 written out.
(module
  (memory 1)
  (data (i32.const 16) "\05\00\00\00\00\00\00\00\06\00\00\00\00\00\00\00")

  (func $lanes (param v128) (result i64 i64)
    (i64x2.extract_lane 0 (local.get 0))
    (i64x2.extract_lane 1 (local.get 0)))

  (func (export "constants") (param i32) (result i64 i64)
    (select (result v128) (v128.const i64x2 5 6) (v128.const i64x2 7 8) (local.get 0))
    (call $lanes))

  (func (export "locals") (param i32) (result i64 i64) (local $a v128) (local $b v128)
    (local.set $a (v128.const i64x2 5 6))
    (local.set $b (v128.const i64x2 7 8))
    (select (result v128) (local.get $a) (local.get $b) (local.get 0))
    (call $lanes))

  ;; The operands are on the stack, and the result takes the place of the first one.
  (func (export "computed") (param i32) (result i64 i64)
    (select (result v128)
      (v128.load (i32.const 16))
      (i64x2.add (v128.load (i32.const 16)) (v128.const i64x2 2 2))
      (local.get 0))
    (call $lanes))

  (func (export "nested") (param i32 i32) (result i64 i64)
    (select (result v128)
      (select (result v128) (v128.const i64x2 1 2) (v128.const i64x2 3 4) (local.get 1))
      (select (result v128) (v128.const i64x2 5 6) (v128.const i64x2 7 8) (local.get 1))
      (local.get 0))
    (call $lanes))

  ;; The values before and after the select keep theirs.
  (func (export "neighbours") (param i32) (result i64 i64 i64 i64)
    (i64.add (i64.extend_i32_u (local.get 0)) (i64.const 100))
    (select (result v128)
      (v128.load (i32.const 16))
      (i64x2.add (v128.load (i32.const 16)) (v128.const i64x2 2 2))
      (local.get 0))
    (call $lanes)
    (i64.add (i64.extend_i32_u (local.get 0)) (i64.const 200)))

  (func (export "without_type") (param i32) (result i64 i64)
    (select (v128.const i64x2 5 6) (v128.const i64x2 7 8) (local.get 0))
    (call $lanes))

  (func (export "never_runs") (result i64 i64)
    (block (result v128)
      (br 0 (v128.const i64x2 5 6))
      (select (result v128)))
    (call $lanes)))
