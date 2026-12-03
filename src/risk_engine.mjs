/**
 * SolTail Risk Terminal — Quantitative AMM, Slippage, Concentration & LP IL Math Engine
 * Pure ES module shared by both the live browser app and Node.js unit test suite.
 */

/**
 * Constant-product AMM price impact for a trade of size `tradeUsd` into a pool with `reserveUsd` total liquidity.
 * Half of reserveUsd is on each side (x = reserveUsd / 2).
 * Exact price impact fraction = tradeUsd / (x + tradeUsd).
 */
export function calcAmmPriceImpactPct(tradeUsd, reserveUsd) {
  if (!Number.isFinite(tradeUsd) || tradeUsd <= 0) return 0;
  if (!Number.isFinite(reserveUsd) || reserveUsd <= 0) return 100;
  const sideReserve = reserveUsd / 2;
  return (tradeUsd / (sideReserve + tradeUsd)) * 100;
}

/**
 * Maximum USD trade size that keeps AMM price impact <= targetImpactPct (e.g., 1%, 2%, 5%).
 * Derived from: tradeUsd / (x + tradeUsd) = p  =>  tradeUsd = x * p / (1 - p).
 */
export function calcDepthForImpactUsd(reserveUsd, targetImpactPct) {
  if (!Number.isFinite(reserveUsd) || reserveUsd <= 0) return 0;
  const p = targetImpactPct / 100;
  if (p <= 0 || p >= 1) return 0;
  const sideReserve = reserveUsd / 2;
  return (sideReserve * p) / (1 - p);
}

/**
 * Standard constant-product Impermanent Loss (%) for price ratio r = P_new / P_entry.
 * IL = 2 * sqrt(r) / (1 + r) - 1  (returns positive loss magnitude in %, e.g. 5.72 for r=2).
 */
export function calcStandardIlPct(priceRatio) {
  if (!Number.isFinite(priceRatio) || priceRatio <= 0) return 0;
  const il = (2 * Math.sqrt(priceRatio)) / (1 + priceRatio) - 1;
  return Math.abs(il) * 100;
}

/**
 * Concentrated Liquidity (Uniswap v3 / Raydium CLMM / Orca Whirlpool) IL amplifier
 * for symmetric range [P / k, P * k] where k = 1 + rangePct/100 (e.g. ±20% => k = 1.2).
 */
export function calcConcentratedIlPct(priceRatio, rangePct) {
  const baseIl = calcStandardIlPct(priceRatio);
  if (!Number.isFinite(rangePct) || rangePct <= 0) return baseIl;
  const k = 1 + rangePct / 100;
  const amplifier = 1 / (1 - 1 / Math.sqrt(k));
  return Math.min(100, baseIl * amplifier);
}

/**
 * Composite Long-Tail Risk Score (0 = safest, 100 = extreme rug/liquidity risk).
 * Combines:
 *  - On-chain Solana SPL Mint & Freeze authority flags (+25 each if active)
 *  - Top-10 holder concentration (+0 to +25)
 *  - Thin liquidity depth (<$100k reserve penalty, +0 to +15)
 *  - Wash-trade / volume-to-TVL anomaly (vol24h / reserve > 20x, +0 to +10)
 */
export function computeLongTailRiskScore({
  reserveUsd = 0,
  volume24hUsd = 0,
  mintAuthorityActive = false,
  freezeAuthorityActive = false,
  top10HolderPct = 0,
  buyRatioPct = 50
}) {
  let score = 0;
  const flags = [];

  if (mintAuthorityActive) {
    score += 25;
    flags.push('MINT_AUTHORITY_ACTIVE');
  }
  if (freezeAuthorityActive) {
    score += 25;
    flags.push('FREEZE_AUTHORITY_ACTIVE');
  }

  if (top10HolderPct >= 60) {
    score += 25;
    flags.push('EXTREME_WHALE_CONCENTRATION');
  } else if (top10HolderPct >= 35) {
    score += 15;
    flags.push('ELEVATED_WHALE_CONCENTRATION');
  } else if (top10HolderPct >= 20) {
    score += 7;
  }

  if (reserveUsd < 25_000) {
    score += 15;
    flags.push('CRITICAL_THIN_LIQUIDITY');
  } else if (reserveUsd < 100_000) {
    score += 8;
    flags.push('THIN_LIQUIDITY');
  } else if (reserveUsd < 500_000) {
    score += 3;
  }

  const turnover = reserveUsd > 0 ? volume24hUsd / reserveUsd : 0;
  if (turnover > 25) {
    score += 10;
    flags.push('ABNORMAL_VOL_TVL_TURNOVER');
  } else if (turnover > 12) {
    score += 5;
  }

  if (buyRatioPct > 85 || buyRatioPct < 15) {
    flags.push('ONE_SIDED_ORDERFLOW');
  }

  const finalScore = Math.min(100, Math.round(score));
  const tier = finalScore >= 65 ? 'CRITICAL' : finalScore >= 35 ? 'ELEVATED' : 'LOW';

  return {
    score: finalScore,
    tier,
    turnoverRatio: Number(turnover.toFixed(2)),
    flags
  };
}

/**
 * Risk-capped Position Sizer:
 * Caps entry size by BOTH:
 *  1) Max portfolio risk fraction adjusted by riskScore
 *  2) Max acceptable AMM slippage (e.g. 1.5% price impact)
 */
export function recommendSafePositionUsd({
  portfolioUsd,
  reserveUsd,
  riskScore,
  maxSlippagePct = 1.5
}) {
  if (!Number.isFinite(portfolioUsd) || portfolioUsd <= 0) return 0;
  const maxDepthUsd = calcDepthForImpactUsd(reserveUsd, maxSlippagePct);
  const riskFactor = Math.max(0.05, 1 - riskScore / 100);
  const portfolioCapUsd = portfolioUsd * 0.15 * riskFactor;
  return Number(Math.max(0, Math.min(maxDepthUsd, portfolioCapUsd)).toFixed(2));
}
