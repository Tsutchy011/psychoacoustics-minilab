// Tests of the statistics behind the figures of a survey (js/survey/figure-stats.js), against values worked out with
// SciPy 1.17 and NumPy: ttest_ind(equal_var=False), ttest_rel, f_oneway(equal_var=False), chi2_contingency without the
// correction, fisher_exact, pearsonr, spearmanr, linregress, binomtest(…).proportion_ci("wilson"), quantile.
//   node --test server/test/
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  pOfT, pOfF, pOfChi, t95, quantile, describe, shareOf, shapeOf, twoGroups, samePeople, manyGroups, fisher, independence, together,
} from "../../js/survey/figure-stats.js";

/** The same to so many digits. */
const near = (a, b, what = "", eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${what} ${a} is ${b}`);
const A = [3, 5, 4, 6, 2, 5, 7, 4, 5, 6], B = [2, 3, 3, 4, 5, 1, 2, 4, 3, 3, 2], C = [4, 4, 5, 6, 7, 6, 5, 5];
const PRE = [3, 4, 2, 5, 3, 4, 1, 2, 6, 3, 4, 2], POST = [5, 4, 4, 6, 5, 6, 3, 4, 6, 4, 7, 5];
const X = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3, 4, 4.5, 5, 0], Y = [60, 80, 35, 105, 45, 40, 75, 30, 55, 20, 45, 85];

test("the distributions: p of t, F and χ², and the t value of a 95 % interval", () => {
  for (const [t, df, p] of [[2.1, 9, 0.06511828241215196], [0.4, 3.7, 0.711162461101708], [5.5, 40, 2.380421135913141e-6]]) near(pOfT(t, df), p, `t(${df}) = ${t}`);
  near(pOfT(-2.1, 9), pOfT(2.1, 9), "both sides count");
  for (const [f, a, b, p] of [[3.2, 2, 20.5, 0.06173283272050239], [0.7, 4, 11, 0.6078949817042084], [12, 1, 60, 0.0009880110067192946]]) near(pOfF(f, a, b), p, `F(${a}, ${b}) = ${f}`);
  for (const [x, df, p] of [[3.84, 1, 0.050043521248705085], [11.07, 5, 0.05000961862240546], [0.5, 3, 0.9188914116546758]]) near(pOfChi(x, df), p, `χ²(${df}) = ${x}`);
  for (const [df, t] of [[1, 12.706204736174694], [2, 4.302652729749462], [5, 2.5705818356363146], [10, 2.228138851986274], [30, 2.0422724563012378], [120, 1.9799304050824402]]) near(t95(df), t, `t95(${df})`);
});

test("one group: mean, SD, SE, the interval of the mean, quartiles as in a spreadsheet, whiskers and values beyond them", () => {
  const d = describe(A);
  for (const [k, v] of [["mean", 4.7], ["sd", 1.4944341180973264], ["se", 0.47258156262526085], ["ci", 2.2621571627409915 * 0.47258156262526085], ["med", 5], ["q1", 4], ["q3", 5.75], ["min", 2], ["max", 7], ["lo", 2], ["hi", 7]]) near(d[k], v, k);
  assert.deepEqual([d.n, d.out], [10, []]);
  near(quantile([1, 2, 3, 4], 0.25), 1.75);
  const far = describe([1, 2, 2, 3, 3, 3, 4, 4, 20]);
  assert.deepEqual([far.lo, far.hi, far.max, far.out], [1, 4, 20, [20]], "the whisker ends at the last value within 1.5 times the box");
  // One answer has no SD, none has nothing
  const one = describe([3]), none = describe([]);
  assert.deepEqual([one.n, one.mean, one.sd, one.se, one.ci, one.med], [1, 3, null, null, null, 3]);
  assert.deepEqual([none.n, none.mean, none.med, none.out], [0, null, null, []]);
});

test("a share with its interval (Wilson), also at 0 % and 100 %", () => {
  for (const [k, n, lo, hi] of [[3, 10, 10.779126740630101, 60.322185253885465], [0, 12, 0, 24.249400665524085], [38, 38, 90.8190131774416, 100]]) {
    const s = shareOf(k, n);
    near(s.p, (100 * k) / n);
    near(s.lo, lo, `${k}/${n} lower`);
    near(s.hi, hi, `${k}/${n} upper`);
  }
  assert.deepEqual(shareOf(0, 0), { p: null, lo: null, hi: null });
});

test("two groups of different people (Welch), and the same people twice", () => {
  const w = twoGroups(A, B);                                  // the difference is second − first
  for (const [k, v] of [["diff", -1.790909090909091], ["t", -3.068277766884646], ["df", 16.774877559963745], ["p", 0.007044724531975078], ["lo", -3.0236378829770416], ["hi", -0.5581802988411402], ["d", -1.3587312361515205]]) near(w[k], v, k);
  const s = samePeople(PRE, POST);
  for (const [k, v] of [["diff", 5 / 3], ["t", 5.8630196997792865], ["df", 11], ["p", 0.00010880774001793608], ["lo", 1.0409978495738597], ["hi", 2.292335483759474], ["d", 1.692508000965825]]) near(s[k], v, k);
  // Too few answers, or no spread at all: no test
  assert.equal(twoGroups([1], [2, 3]), null);
  assert.equal(twoGroups([3, 3, 3], [5, 5]), null);
  assert.equal(samePeople([1, 2, 3], [2, 3, 4]), null, "everybody went up by the same amount");
  assert.equal(samePeople([1], [2]), null);
});

test("three groups and more (Welch's analysis of variance)", () => {
  const m = manyGroups([A, B, C]);
  for (const [k, v] of [["f", 11.304200640649343], ["df1", 2], ["df2", 16.71841844073176], ["p", 0.0007845253272436229], ["eta", 0.42243675695003136]]) near(m[k], v, k);
  near(manyGroups([A, [], B, [4], C]).f, m.f, "a group with one answer or none does not count");
  assert.equal(manyGroups([A, B]), null);
  assert.equal(manyGroups([A, B, [4, 4, 4]]), null, "a group without any spread");
});

test("shares of answers in groups: χ² and Cramér's V, and Fisher's exact test for a small 2 × 2 table", () => {
  const i = independence([[12, 7, 5], [4, 9, 11]]);
  for (const [k, v] of [["chi", 6.5], ["df", 2], ["p", 0.03877420783172202], ["v", 0.3679900360969936]]) near(i[k], v, k);
  assert.deepEqual([i.few, i.cells, i.exact, i.n], [0, 6, false, 48]);
  near(fisher([[8, 2], [1, 5]]), 0.034965034965034975);
  const small = independence([[8, 2], [1, 5]]);
  assert.equal(small.exact, true);
  near(small.p, 0.034965034965034975);
  // An answer that nobody gave, and a group without anybody, change nothing
  near(independence([[12, 0, 7, 5], [0, 0, 0, 0], [4, 0, 9, 11]]).p, i.p);
  assert.equal(independence([[3, 4], [0, 0]]), null);
  assert.equal(independence([[3, 0], [4, 0]]), null);
});

test("two numbers of each person: r with its interval, Spearman's ρ and the line", () => {
  const r = together(X, Y);
  for (const [k, v] of [["r", -0.5143883673565031], ["p", 0.08707667498479706], ["lo", -0.8402432034244082], ["hi", 0.08444090784376156], ["rho", -0.5272415875321528], ["a", 73.43023255813954], ["b", -7.6356589147286815], ["n", 12], ["df", 10]]) near(r[k], v, k);
  const line = together([1, 2, 3, 4], [3, 5, 7, 9]);
  assert.deepEqual([line.r, line.p, line.lo, line.hi].map(v => Math.round(v * 1e9) / 1e9), [1, 0, 1, 1]);
  assert.equal(together([1, 1, 1], [1, 2, 3]), null, "no spread");
  assert.equal(together([1, 2], [1, 2]), null, "two people");
});

test("the outline of a distribution stays within the scale of the question, with its highest place at 1", () => {
  const s = shapeOf([1, 1, 2, 2, 2, 3, 4, 5, 5], 40, [1, 5]);
  assert.equal(s.length, 41);
  assert.ok(s[0].v >= 1 && s[40].v <= 5);
  near(Math.max(...s.map(x => x.d)), 1);
  assert.ok(s.every(x => x.d >= 0));
  assert.deepEqual(shapeOf([3, 3, 3]), [], "no spread, no outline");
  assert.deepEqual(shapeOf([1, 5]), []);
});
