# SolTail Risk Terminal — Solana Long-Tail Liquidity, Rug-Risk & CLMM Position Sizer

**Built from scratch on December 4, 2026 for the Long Tail: CoinGecko API Hackathon on Solana (`Trading & Financial Markets` Track)**

- **Live Web App (GitHub Pages):** https://meer9374-a11y.github.io/soltail-risk-terminal/
- **Public Repository:** https://github.com/meer9374-a11y/soltail-risk-terminal

SolTail Risk Terminal is a real-time risk and position-sizing terminal for Solana's long-tail DEX markets. Long-tail Solana pools frequently exhibit thin liquidity, hidden SPL mint/freeze authorities, extreme whale concentration, and wash-traded volume spikes. SolTail combines **live CoinGecko / GeckoTerminal Solana pool data** with **live Solana Mainnet RPC verification** and **exact constant-product AMM & concentrated-LP (CLMM) math** so traders and LPs can size entries safely before touching execution.

## Screenshots

![SolTail Risk Terminal — Live Solana Long-Tail Scanner](./screenshots/terminal_overview.png)
![SolTail Risk Terminal — Quantitative Position Sizer & CLMM IL Stress Table](./screenshots/risk_sizer_closeup.png)

## How CoinGecko API is Used
- **Solana Ecosystem Price Ticker (`GET /api/v3/simple/price`):** Streams live USD spot prices and 24h percentage changes for `SOL`, `BTC`, `ETH`, `JUP`, `RAY`, and `BONK` (supports optional `x-cg-pro-api-key` for Analyst/Pro endpoints, falling back cleanly to public endpoints with zero leaked keys).
- **Solana Long-Tail DEX Pool Discovery (`GET /api/v2/networks/solana/trending_pools` & `new_pools` via CoinGecko's GeckoTerminal API):** Streams live Raydium, Orca, Meteora, and PumpSwap pools including `reserve_in_usd`, `volume_usd.h24`, `price_change_percentage.h24`, 24h buy/sell transaction counts, and underlying Solana SPL base token mint addresses.
- **Mark-to-Market Paper Trade Blotter:** Re-values logged long-tail paper entries against live CoinGecko pool prices.

## How Solana is Used
- **Live SPL Mint & Freeze Authority Audit (`getAccountInfo` with `jsonParsed` on Solana Mainnet RPC):** Inspects every selected token's SPL Mint account on-chain to flag active `mintAuthority` (infinite supply rug risk) and `freezeAuthority` (honeypot freeze risk).
- **Live Whale Concentration Analysis (`getTokenLargestAccounts` on Solana Mainnet RPC):** Computes exact Top-10 holder share against total SPL supply to penalize heavily concentrated long-tail tokens.
- **Native Solana Wallet Integration (`window.solana` — Phantom / Solflare):** Connects directly to the trader's Solana wallet, reads live on-chain SOL balance via `getBalance`, converts to USD via CoinGecko's SOL price feed, and automatically populates the risk-capped position sizer.

## Quantitative Risk & Math Engine (`src/risk_engine.mjs`)
- **Exact Constant-Product AMM Price Impact:** $\Delta P = \frac{\Delta x}{x + \Delta x}$ where $x = \text{TVL} / 2$, plus inverse depth calculation for `1%`, `2%`, and `5%` price impact.
- **Concentrated Liquidity (CLMM) Impermanent Loss Stress Table:** Computes amplified IL across `-50%`, `-25%`, `+25%`, `+50%`, and `+100%` price moves for configurable Raydium CLMM / Orca Whirlpool tick ranges (`±2%` to `±200%`).
- **Composite Long-Tail Risk Score (`0–100`):** Combines Solana mint/freeze authorities, Top-10 whale concentration, thin-liquidity thresholds, and abnormal Volume/TVL wash-turnover ratios.
- **Dual-Capped Safe Position Sizer:** Caps recommended trade size by the minimum of (a) max acceptable AMM slippage depth and (b) risk-adjusted portfolio allocation.

## Built From Scratch (Dec 4, 2026)
All code in this repository (`src/risk_engine.mjs`, `src/risk_engine.test.mjs`, `index.html`, `styles.css`, `app.js`, and demo asset generator) was authored newly on **December 4, 2026** specifically for the Long Tail Hackathon.

## Setup & Running Locally
```bash
# 1. Clone the repository
git clone https://github.com/meer9374-a11y/soltail-risk-terminal.git
cd soltail-risk-terminal

# 2. Copy environment template (optional API key)
cp .env.example .env

# 3. Run the quantitative math unit tests (4/4 passing)
node --test src/risk_engine.test.mjs

# 4. Serve locally (any static server, e.g. npx serve .)
npx serve .
```

## Attribution
Market prices and Solana DEX pool data are powered by **CoinGecko API** & **GeckoTerminal** (https://www.coingecko.com/en/api).
