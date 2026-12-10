// Run: node tests/racingScores.test.js  (match racing fixture; the same file is copied into smmc-AI Race Results Automation)
const fs = require("fs"), path = require("path"), assert = require("assert"), vm = require("vm");
const ctx = {}; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "racingScores.js"), "utf8") + ";this.RS = RacingScoring;", ctx);
const J = x => JSON.parse(JSON.stringify(x)), eq = (a, b) => assert.deepStrictEqual(J(a), b);
const RS = ctx.RS, cfg = { win: 10, lose: 0 };

// 6 skippers, single round robin; strength = alphabetical (A beats everyone, ...), except F beats A.
const ids = ["A", "B", "C", "D", "E", "F"];
const rr = RS.rrSchedule(ids).map((s, i) => {
  const w = (s.a === "F" && s.b === "A") || (s.a === "A" && s.b === "F") ? "F" : [s.a, s.b].sort()[0];
  return { stage: "RR", round: s.round, matchNo: i + 1, memberA: s.a, memberB: s.b, winner: w, status: "completed" };
});
assert.strictEqual(rr.length, 15);
const T = RS.roundRobinTable(rr, cfg, ids, {});
eq(T.rows.map(r => r.id), ["A", "B", "C", "D", "E", "F"]);   // A/B and E/F level on points, split by head-to-head
assert.strictEqual(T.unresolved.length, 0);

// Knockout top 4: SF A v D, B v C; D and B win; final B beats D.
const sf = RS.knockoutFirstRound(T.rows.slice(0, 4).map(r => r.id));
eq(sf.map(m => m.stage + ":" + m.memberA + m.memberB), ["SF:AD", "SF:BC"]);
sf[0].winner = "D"; sf[0].status = "completed"; sf[1].winner = "B"; sf[1].status = "completed";
const f = RS.knockoutNext(sf, "F"); f[0].winner = "B"; f[0].status = "completed";
const all = rr.concat(sf, f);
eq(RS.champion(all), { winner: "B", runnerUp: "D" });
eq(RS.placings(all, T).map(p => p.id + p.place), ["B1", "D2", "A3", "C3", "E5", "F6"]);

// No knockout: places follow the round robin table.
eq(RS.placings(rr, T).map(p => p.place), [1, 2, 3, 4, 5, 6]);

// Totals: RR points + knockout points.
const t = RS.seriesTotals(all, cfg, cfg);
assert.strictEqual(t.B, 40 + 20); assert.strictEqual(t.A, 40);
console.log("racingScores: all tests passed");
