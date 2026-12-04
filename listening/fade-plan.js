// 渐弱探索调度。档位按比例由弱到强锁定，索引越大越强。
// 探索先试最强档；之后只考虑比当前最弱通过档更弱、且尚未试的档。
// 某档没通过不等于更弱的档已经测过；无通过档时所有未试档仍可尝试。
export function createPlan(ratios, budget) {
  if (!Number.isInteger(budget) || budget < 1 || budget > ratios.length) {
    throw Error('探索块数预算须为不超过档位数的正整数');
  }
  return {
    ratios: [...ratios],
    budget,
    blocksUsed: 0,
    tested: [],
    weakestPassIndex: null
  };
}

export function nextTierIndex(plan) {
  if (plan.blocksUsed >= plan.budget) return null;
  const tested = new Set(plan.tested.map(block => block.tierIndex));
  const ceiling = plan.weakestPassIndex === null ? plan.ratios.length : plan.weakestPassIndex;
  let choice = null;
  for (let index = ceiling - 1; index >= 0; index--) {
    if (!tested.has(index)) { choice = index; break; }
  }
  return choice;
}

export function recordBlock(plan, tierIndex, passed) {
  if (plan.blocksUsed >= plan.budget) throw Error('探索预算已用完');
  if (tierIndex < 0 || tierIndex >= plan.ratios.length) throw Error('未知渐弱档位');
  if (plan.tested.some(block => block.tierIndex === tierIndex)) throw Error('每档最多试一次');
  const next = {
    ...plan,
    blocksUsed: plan.blocksUsed + 1,
    tested: [...plan.tested, { tierIndex, ratio: plan.ratios[tierIndex], passed }],
    weakestPassIndex: plan.weakestPassIndex
  };
  if (passed && (next.weakestPassIndex === null || tierIndex < next.weakestPassIndex)) {
    next.weakestPassIndex = tierIndex;
  }
  return next;
}

export function untestedIndexes(plan) {
  const tested = new Set(plan.tested.map(block => block.tierIndex));
  return plan.ratios.map((_, index) => index).filter(index => !tested.has(index));
}
