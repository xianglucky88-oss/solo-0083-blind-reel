import { balanced } from './order.js';
import { answer, grade } from './answers.js';
import { tail } from './chance.js';
import { createPlan, nextTierIndex, recordBlock, untestedIndexes } from './fade-plan.js';
import { FADE_BLOCK_ROUNDS, FADE_PASS_HITS } from './fade-policy.js';

function openBlock(prepared, tierIndex, random) {
  return {
    tierIndex,
    ratio: prepared.ratios[tierIndex],
    order: balanced(FADE_BLOCK_ROUNDS, random),
    guesses: []
  };
}

function finishBlock(block) {
  const rounds = grade(block.order, block.guesses);
  const correct = rounds.filter(row => row.correct).length;
  const positiveGuesses = block.guesses.filter(guess => guess === 'A').length;
  return {
    tierIndex: block.tierIndex,
    ratio: block.ratio,
    rounds,
    correct,
    passed: correct >= FADE_PASS_HITS,
    probability: tail(FADE_BLOCK_ROUNDS, positiveGuesses, FADE_BLOCK_ROUNDS / 2, correct)
  };
}

export function openFadeSession(prepared, random) {
  let plan = createPlan(prepared.ratios, prepared.budget);
  let phase = 'exploring';
  let block = openBlock(prepared, nextTierIndex(plan), random);
  const exploration = [];
  let confirmation = null;
  let receiptDoc = null;

  function requireActive() {
    if (receiptDoc) throw Error('听测已交卷');
  }

  function buildReceipt() {
    const weakestPassIndex = plan.weakestPassIndex;
    const testedIndexes = new Set(plan.tested.map(entry => entry.tierIndex));
    return {
      mode: 'fade',
      locked: {
        ratios: [...prepared.ratios],
        budget: prepared.budget,
        roundsPerBlock: FADE_BLOCK_ROUNDS,
        passHits: FADE_PASS_HITS
      },
      match: {
        rate: prepared.rate,
        segment: prepared.segment,
        target: prepared.target,
        tiers: prepared.tiers.map(tier => ({
          ratio: tier.ratio,
          measured: tier.measured,
          channels: tier.channels,
          applied: tier.applied
        }))
      },
      exploration,
      untested: untestedIndexes(plan).map(index => ({ tierIndex: index, ratio: prepared.ratios[index] })),
      confirmation,
      reviewPassed: confirmation ? confirmation.passed : null,
      weakestPass: weakestPassIndex === null ? null : {
        tierIndex: weakestPassIndex,
        ratio: prepared.ratios[weakestPassIndex]
      },
      testedIndexes: [...testedIndexes]
    };
  }

  return Object.freeze({
    status() {
      const totalRounds = (Math.min(prepared.budget, prepared.ratios.length) + 1) * FADE_BLOCK_ROUNDS;
      return {
        phase: receiptDoc ? 'revealed' : 'listening',
        answered: block ? block.guesses.length : FADE_BLOCK_ROUNDS,
        count: totalRounds
      };
    },
    audio(choice) {
      requireActive();
      if (!['A', 'B', 'X'].includes(choice)) throw Error('未知试听源');
      const tier = prepared.tiers[block.tierIndex];
      return tier.tracks[choice === 'X' ? block.order[block.guesses.length] : choice];
    },
    submit(choice) {
      requireActive();
      block.guesses.push(answer(choice));
      if (block.guesses.length < FADE_BLOCK_ROUNDS) return;
      const result = finishBlock(block);
      if (phase === 'exploring') {
        exploration.push(result);
        plan = recordBlock(plan, result.tierIndex, result.passed);
        const following = nextTierIndex(plan);
        if (following !== null) {
          block = openBlock(prepared, following, random);
          return;
        }
        // 预算用完或已无可能刷新最弱通过档的未试档：用最弱通过档做一次独立确认。
        if (plan.weakestPassIndex === null) {
          receiptDoc = buildReceipt();
          block = null;
          return;
        }
        phase = 'confirming';
        block = openBlock(prepared, plan.weakestPassIndex, random);
      } else {
        confirmation = result;
        receiptDoc = buildReceipt();
        block = null;
      }
    },
    result() {
      if (!receiptDoc) throw Error('所有轮次作答后才能揭晓');
      return structuredClone(receiptDoc);
    }
  });
}
