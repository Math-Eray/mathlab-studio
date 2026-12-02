# Verification report (seed v1)

Lean leanprover/lean4:v4.36.0, Mathlib v4.36.0 (`fc4f59e577feb1a4956671bc04ac18aaaf8cd842`). Each Mathlib declaration was elaborated with `#check` and audited with `#print axioms`; only declarations depending on the standard axioms (propext, Classical.choice, Quot.sound) and no `sorryAx` keep FORMALLY_VERIFIED.

- Formally verified here: 396
- Lean checks that did not pass: 26
- Everything else (kbr-/math-research claims, MathRSI cases, method descriptions, lessons) is imported as UNVERIFIED with its claimed status recorded; upstream Lean claims were not re-verified because they pin other Lean/Mathlib versions. Finite computations are not generalised; AI review recorded by a source is not proof.

## Lean checks that did not pass

- `fermatLastTheoremThree_case_1`: Unknown constant `fermatLastTheoremThree_case_1`
- `fermatLastTheoremThree_of_three_dvd_only_c`: Unknown constant `fermatLastTheoremThree_of_three_dvd_only_c`
- `FermatLastTheoremForThree_of_FermatLastTheoremThreeGen`: Unknown constant `FermatLastTheoremForThree_of_FermatLastTheoremThreeGen`
- `FermatLastTheoremForThreeGen.Solution'.multiplicity_lambda_c_finite`: Unknown constant `FermatLastTheoremForThreeGen.Solution'.multiplicity_lambda_c_finite`
- `FermatLastTheoremForThreeGen.Solution.exists_minimal`: Unknown constant `FermatLastTheoremForThreeGen.Solution.exists_minimal`
- `FermatLastTheoremForThreeGen.a_cube_b_cube_congr_one_or_neg_one`: Unknown constant `FermatLastTheoremForThreeGen.a_cube_b_cube_congr_one_or_neg_one`
- `FermatLastTheoremForThreeGen.lambda_pow_four_dvd_c_cube`: Unknown constant `FermatLastTheoremForThreeGen.lambda_pow_four_dvd_c_cube`
- `FermatLastTheoremForThreeGen.lambda_sq_dvd_c`: Unknown constant `FermatLastTheoremForThreeGen.lambda_sq_dvd_c`
- `FermatLastTheoremForThreeGen.Solution'.two_le_multiplicity`: Unknown constant `FermatLastTheoremForThreeGen.Solution'.two_le_multiplicity`
- `FermatLastTheoremForThreeGen.Solution.two_le_multiplicity`: Unknown constant `FermatLastTheoremForThreeGen.Solution.two_le_multiplicity`
- `FermatLastTheoremForThreeGen.a_cube_add_b_cube_eq_mul`: Unknown constant `FermatLastTheoremForThreeGen.a_cube_add_b_cube_eq_mul`
- `FermatLastTheoremForThreeGen.lambda_sq_dvd_or_dvd_or_dvd`: Unknown constant `FermatLastTheoremForThreeGen.lambda_sq_dvd_or_dvd_or_dvd`
- `FermatLastTheoremForThreeGen.ex_cube_add_cube_eq_and_isCoprime_and_not_dvd_and_dvd`: Unknown constant `FermatLastTheoremForThreeGen.ex_cube_add_cube_eq_and_isCoprime_and_not_dvd_and_dvd`
- `FermatLastTheoremForThreeGen.exists_Solution_of_Solution'`: Unknown constant `FermatLastTheoremForThreeGen.exists_Solution_of_Solution'`
- `FermatLastTheoremForThreeGen.Solution.lambda_dvd_a_add_eta_mul_b`: Unknown constant `FermatLastTheoremForThreeGen.Solution.lambda_dvd_a_add_eta_mul_b`
- `FermatLastTheoremForThreeGen.Solution.lambda_dvd_a_add_eta_sq_mul_b`: Unknown constant `FermatLastTheoremForThreeGen.Solution.lambda_dvd_a_add_eta_sq_mul_b`
- `FermatLastTheoremForThreeGen.Solution.lambda_sq_not_dvd_a_add_eta_mul_b`: Unknown constant `FermatLastTheoremForThreeGen.Solution.lambda_sq_not_dvd_a_add_eta_mul_b`
- `FermatLastTheoremForThreeGen.Solution.lambda_sq_not_dvd_a_add_eta_sq_mul_b`: Unknown constant `FermatLastTheoremForThreeGen.Solution.lambda_sq_not_dvd_a_add_eta_sq_mul_b`
- `FermatLastTheoremForThreeGen.Solution.associated_of_dvd_a_add_b_of_dvd_a_add_eta_mul_b`: Unknown constant `FermatLastTheoremForThreeGen.Solution.associated_of_dvd_a_add_b_of_dvd_a_add_eta_mul_b`
- `FermatLastTheoremForThreeGen.Solution.associated_of_dvd_a_add_b_of_dvd_a_add_eta_sq_mul_b`: Unknown constant `FermatLastTheoremForThreeGen.Solution.associated_of_dvd_a_add_b_of_dvd_a_add_eta_sq_mul_b`
- `FermatLastTheoremForThreeGen.Solution.associated_of_dvd_a_add_eta_mul_b_of_dvd_a_add_eta_sq_mul_b`: Unknown constant `FermatLastTheoremForThreeGen.Solution.associated_of_dvd_a_add_eta_mul_b_of_dvd_a_add_eta_sq_mul_b`
- `FermatLastTheoremForThreeGen.Solution.lambda_pow_dvd_a_add_b`: Unknown constant `FermatLastTheoremForThreeGen.Solution.lambda_pow_dvd_a_add_b`
- `FermatLastTheoremForThreeGen.Solution.formula3`: Unknown constant `FermatLastTheoremForThreeGen.Solution.formula3`
- `FermatLastTheoremForThreeGen.Solution.Solution'_descent_multiplicity`: Unknown constant `FermatLastTheoremForThreeGen.Solution.Solution'_descent_multiplicity`
- `FermatLastTheoremForThreeGen.Solution.Solution'_descent_multiplicity_lt`: Unknown constant `FermatLastTheoremForThreeGen.Solution.Solution'_descent_multiplicity_lt`
- `FermatLastTheoremForThreeGen.Solution.exists_Solution_multiplicity_lt`: Unknown constant `FermatLastTheoremForThreeGen.Solution.exists_Solution_multiplicity_lt`
