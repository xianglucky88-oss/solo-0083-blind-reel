import { randomIndex } from './random.js';
import { balanced, balancedEven } from './order.js';
import { TRIAL_COUNTS, VALIDATION_COUNTS, MIN_FORMAL_BETWEEN_VALIDATION } from './policy.js';

const STRIDE = MIN_FORMAL_BETWEEN_VALIDATION + 1;

// 所有合法的校验轮位置组合（位置为全场 1-based 序号）：
// 首尾只能是正式轮（校验位置只取 2..total-1），
// 相邻两个校验位置之间至少隔 MIN_FORMAL_BETWEEN_VALIDATION 轮正式轮（位置差至少 STRIDE）。
export function validationPositionCombos(formalCount, validationCount) {
  if (!TRIAL_COUNTS.includes(formalCount)) throw Error('正式轮数必须选择一种偶数场次规格');
  if (!VALIDATION_COUNTS.includes(validationCount)) throw Error('校验轮数只能是 2 或 4');
  const total = formalCount + validationCount;
  const combos = [];
  const chosen = [];
  const walk = (start, left) => {
    if (left === 0) { combos.push([...chosen]); return; }
    // 选定当前位置 p 后，余下 left-1 个校验位置至少以 STRIDE 递增，末位不得超过 total-1。
    const maxPosition = total - 1 - STRIDE * (left - 1);
    for (let position = start; position <= maxPosition; position++) {
      chosen.push(position);
      walk(position + STRIDE, left - 1);
      chosen.pop();
    }
  };
  walk(2, validationCount);
  return combos;
}

export function canPlaceValidation(formalCount, validationCount) {
  return validationPositionCombos(formalCount, validationCount).length > 0;
}

// 在全部合法组合中等概率选取一种；random(bound) 返回 [0, bound) 的整数。
export function chooseValidationPositions(formalCount, validationCount, random = randomIndex) {
  const combos = validationPositionCombos(formalCount, validationCount);
  if (combos.length === 0) {
    throw Error(`当前正式 ${formalCount} 轮排不下 ${validationCount} 个校验轮：首尾须为正式轮，且两次校验之间至少隔 ${MIN_FORMAL_BETWEEN_VALIDATION} 轮正式轮；请把正式轮数增加到至少 ${MIN_FORMAL_BETWEEN_VALIDATION * validationCount} 轮，或把校验改为 ${VALIDATION_COUNTS.find(count => count < validationCount) ?? 2} 轮`);
  }
  return combos[random(combos.length)];
}

// 把两组各自平衡好的隐藏身份按校验位置交织成全场轮次计划。
export function buildPlan(formalAssignments, validationAssignments, positions) {
  const validationAt = new Set(positions);
  const total = formalAssignments.length + validationAssignments.length;
  const rounds = [];
  let formalIndex = 0;
  let validationIndex = 0;
  for (let position = 1; position <= total; position++) {
    if (validationAt.has(position)) {
      rounds.push({ position, kind: 'validation', index: validationIndex + 1, identity: validationAssignments[validationIndex] });
      validationIndex++;
    } else {
      rounds.push({ position, kind: 'formal', index: formalIndex + 1, identity: formalAssignments[formalIndex] });
      formalIndex++;
    }
  }
  return rounds;
}

// 生成完整轮次计划：先等概率选插入位置，再让正式组与校验组各自独立等量平衡分配。
export function createPlan(formalCount, validationCount = 0, random = randomIndex) {
  if (!TRIAL_COUNTS.includes(formalCount)) throw Error('正式轮数必须选择一种偶数场次规格');
  if (validationCount === 0) return buildPlan(balanced(formalCount, random), [], []);
  if (!VALIDATION_COUNTS.includes(validationCount)) throw Error('校验轮数只能是 2 或 4');
  const positions = chooseValidationPositions(formalCount, validationCount, random);
  const formalAssignments = balanced(formalCount, random);
  const validationAssignments = balancedEven(validationCount, random);
  return buildPlan(formalAssignments, validationAssignments, positions);
}
