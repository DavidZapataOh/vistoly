import { writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { screenForField } from "@/lib/expediente/screens";
import { isFieldVisible } from "@/lib/visa-engine/mapping";
import { US_B1B2_DS160_SCHEMA } from "@/lib/visa-engine/ds160/schema";
import type { Ds160Answers } from "@/lib/visa-engine/ds160/types";
import { add, Covered, FACTORS, followUps, isImpossible, readLevels, TOPICS, topicPlans } from "../simulation/combinations";
import { problemsOf } from "../simulation/check";
import { planTraveler, random, type Plan } from "../simulation/traveler";

/**
 * COMBINATIONS=all runs every one of them, which takes a while. Without it a part runs, a different one each day.
 * COMBINATIONS_SHARD=0/3 splits the work and COMBINATIONS_REPORT=dir writes down what happened.
 */
const ALL = process.env.COMBINATIONS === "all";
const [SHARD, SHARDS] = (process.env.COMBINATIONS_SHARD ?? "0/1").split("/").map(Number) as [number, number];
const TODAY = Math.floor(Date.now() / 86_400_000);
const LIMIT = 3_600_000;
const report = (name: string, data: unknown) => process.env.COMBINATIONS_REPORT && writeFileSync(`${process.env.COMBINATIONS_REPORT}/${name}-${SHARD}.json`, JSON.stringify(data));
const mine = <T,>(list: T[], sample: number) => list.filter((_, index) => (ALL ? index % SHARDS === SHARD : (index + TODAY) % Math.ceil(list.length / sample) === 0));
const text = (value: unknown) => String(value ?? "");

/** Somebody for each combination that is still missing, with nothing else in the way. Returns the ones nobody can answer. */
function insist(covered: Covered, r: ReturnType<typeof random>, meet: (plan: Plan) => void): Plan[] {
  return covered.missing().filter((wanted) => {
    if (isImpossible(wanted, r)) return false;
    for (let attempt = 0; attempt < 30 && covered.missing([wanted]).length > 0; attempt += 1) {
      const plan: Plan = {};
      if (!add(plan, wanted, r)) continue;
      for (const usual of [{ AGE: "adult" }, { JOB_START: "old" }, { travelingWithOthers: "yes" }, { groupTravel: "no" }, { maritalStatus: "married" }] as Plan[]) add(plan, usual, r);
      meet(plan);
    }
    return covered.missing([wanted]).length > 0;
  });
}

describe("every combination of answers", () => {
  it("two by two", () => {
    const covered = new Covered(FACTORS, 2, SHARD, SHARDS, (plan) => isImpossible(plan, random(1)));
    const problems: string[] = [];
    const r = random(TODAY + SHARD);
    let people = 0;
    const meet = (plan: Plan) => {
      const result = planTraveler(TODAY + people++ * SHARDS + SHARD, plan);
      covered.mark(readLevels(result.answers, FACTORS));
      problems.push(...problemsOf(result).map((item) => `${people} ${item} ${JSON.stringify(plan)}`));
    };
    while (people < (ALL ? 20_000 : 60) && !covered.finished) meet(covered.next(r));
    const never = ALL ? insist(covered, r, meet) : [];
    report("two", { people, total: covered.total, done: covered.done, problems, missing: never });
    expect(problems.slice(0, 30)).toEqual([]);
    expect(never).toEqual([]);
  }, LIMIT);

  it.skipIf(!ALL)("three by three", () => {
    const covered = new Covered(FACTORS, 3, SHARD, SHARDS, (plan) => isImpossible(plan, random(1)));
    const problems: string[] = [];
    const r = random(TODAY * 3 + SHARD);
    const limit = Number(process.env.COMBINATIONS_PEOPLE ?? 10_000);
    let people = 0;
    const meet = (plan: Plan) => {
      const result = planTraveler(5_000_000 + people++ * SHARDS + SHARD, plan);
      covered.mark(readLevels(result.answers, FACTORS));
      problems.push(...problemsOf(result).map((item) => `${people} ${item} ${JSON.stringify(plan)}`));
    };
    while (people < limit && !covered.finished) meet(covered.next(r, 4000, 20));
    const never = insist(covered, r, meet);
    report("three", { people, total: covered.total, done: covered.done, problems, missing: never });
    expect(problems.slice(0, 30)).toEqual([]);
    expect(never).toEqual([]);
  }, LIMIT);

  it.each(Object.keys(TOPICS))("everything about %s", (topic) => {
    const plans = mine(topicPlans(topic), 25);
    const problems = plans.flatMap((plan, index) => problemsOf(planTraveler(index * SHARDS + SHARD + 1, plan)).map((item) => `${index} ${item} ${JSON.stringify(plan)}`));
    report(`topic-${topic}`, { people: plans.length, total: topicPlans(topic).length, done: plans.length, problems, missing: [] });
    expect(problems.slice(0, 30)).toEqual([]);
  }, LIMIT);

  it("changing any answer for any other", () => {
    const changes = FACTORS.flatMap(({ id, levels }) => levels.flatMap((from) => levels.filter((to) => to !== from).map((to) => ({ id, from, to }))));
    const people = mine(changes.flatMap((change) => Array.from({ length: ALL ? 15 : 1 }, (_, turn) => ({ ...change, turn }))), 60);
    const problems: string[] = [];
    const kept: Record<string, number> = {};
    for (const [index, { id, from, to, turn }] of people.entries()) {
      const r = random(index + 1);
      const plan: Plan = {};
      add(plan, { [id]: from }, r);
      for (const item of FACTORS) if (plan[item.id] === undefined && r.chance(0.8)) add(plan, { [item.id]: r.pick(item.levels) }, r);
      // Some of them go back to what they had said first.
      const result = planTraveler(index + 1, plan, { [id]: to }, ...(turn % 3 === 2 ? [{ [id]: from }] : []));
      problems.push(...problemsOf(result).map((item) => `${id} ${from}>${to} ${item} ${JSON.stringify(plan)}`));
      const [before, after] = result.moments as [Ds160Answers, Ds160Answers];
      for (const follow of followUps(id)) {
        const field = US_B1B2_DS160_SCHEMA.fields.find((item) => item.id === follow)!;
        if (isFieldVisible(field, before) && isFieldVisible(field, after) && text(before[id]) !== text(after[id]) && text(before[follow]) && before[follow] === after[follow] && screenForField(follow)) {
          const key = `${id} ${from}>${to}: ${follow}`;
          kept[key] = (kept[key] ?? 0) + 1;
        }
      }
    }
    report("changes", { people: people.length, total: changes.length, done: changes.length, problems, missing: [], kept });
    expect(problems.slice(0, 30)).toEqual([]);
  }, LIMIT);
});
