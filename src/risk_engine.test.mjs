import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calcAmmPriceImpactPct,
  calcDepthForImpactUsd,
  calcStandardIlPct,
  calcConcentratedIlPct,
  computeLongTailRiskScore,
  recommendSafePositionUsd
} from './risk_engine.mjs';

test('AMM price impact and inverse depth calculation are exact', () => {
  // Pool reserve = $200,000 ($100,000 per side). Trade $1,000 => 1000 / 101000 = 0.990099%
  const impact = calcAmmPriceImpactPct(1000, 200_000);
  assert.ok(Math.abs(impact - 0.990099) < 1e-4);

  // Depth for 2% impact on $200,000 pool => 100000 * 0.02 / 0.98 = 2040.8163
  const depth2Pct = calcDepthForImpactUsd(200_000, 2);
  assert.ok(Math.abs(depth2Pct - 2040.8163) < 0.01);
  assert.ok(Math.abs(calcAmmPriceImpactPct(depth2Pct, 200_000) - 2) < 1e-6);
});

test('Standard and concentrated LP impermanent loss math', () => {
  // 2x price move => standard IL is ~5.719%
  const il2x = calcStandardIlPct(2);
  assert.ok(Math.abs(il2x - 5.7191) < 0.01);

  // Concentrated ±20% range amplifies IL significantly
  const clIl = calcConcentratedIlPct(2, 20);
  assert.ok(clIl > il2x * 5);
});

test('Long-tail risk score flags mint/freeze authorities, whale concentration, and wash turnover', () => {
  const highRisk = computeLongTailRiskScore({
    reserveUsd: 18_000,
    volume24hUsd: 600_000,
    mintAuthorityActive: true,
    freezeAuthorityActive: true,
    top10HolderPct: 72
  });
  assert.equal(highRisk.tier, 'CRITICAL');
  assert.ok(highRisk.score >= 90);
  assert.ok(highRisk.flags.includes('MINT_AUTHORITY_ACTIVE'));
  assert.ok(highRisk.flags.includes('FREEZE_AUTHORITY_ACTIVE'));
  assert.ok(highRisk.flags.includes('EXTREME_WHALE_CONCENTRATION'));

  const clean = computeLongTailRiskScore({
    reserveUsd: 1_500_000,
    volume24hUsd: 900_000,
    mintAuthorityActive: false,
    freezeAuthorityActive: false,
    top10HolderPct: 14
  });
  assert.equal(clean.tier, 'LOW');
  assert.equal(clean.score, 0);
});

test('Safe position sizer caps by both slippage depth and risk-adjusted portfolio limit', () => {
  const posThin = recommendSafePositionUsd({
    portfolioUsd: 100_000,
    reserveUsd: 50_000,
    riskScore: 10,
    maxSlippagePct: 1.5
  });
  // Thin pool caps position to ~1.5% impact depth (~$380.71), far below portfolio cap
  assert.ok(posThin > 370 && posThin < 390);

  const posRisky = recommendSafePositionUsd({
    portfolioUsd: 10_000,
    reserveUsd: 5_000_000,
    riskScore: 80,
    maxSlippagePct: 1.5
  });
  // High riskScore=80 caps portfolio fraction to 10000 * 0.15 * 0.20 = $300
  assert.equal(posRisky, 300);
});
