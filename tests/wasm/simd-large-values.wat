;; SIMD instructions that depend on the highest bit of a lane.
(module
  (func (export "all_true") (param i64 i64) (result i32)
    (i64x2.all_true
      (i64x2.replace_lane 1 (i64x2.splat (local.get 0)) (local.get 1))))

  (func (export "trunc_sat_u") (param f32 f32 f32 f32) (result i32 i32 i32 i32) (local $v v128)
    (local.set $v
      (i32x4.trunc_sat_f32x4_u
        (f32x4.replace_lane 3
          (f32x4.replace_lane 2
            (f32x4.replace_lane 1 (f32x4.splat (local.get 0)) (local.get 1))
            (local.get 2))
          (local.get 3))))
    (i32x4.extract_lane 0 (local.get $v))
    (i32x4.extract_lane 1 (local.get $v))
    (i32x4.extract_lane 2 (local.get $v))
    (i32x4.extract_lane 3 (local.get $v))))
