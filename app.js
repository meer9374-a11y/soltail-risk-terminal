import {
  calcAmmPriceImpactPct,
  calcDepthForImpactUsd,
  calcConcentratedIlPct,
  computeLongTailRiskScore,
  recommendSafePositionUsd
} from './src/risk_engine.mjs';

const SOLANA_RPC = 'https://api.mainnet-beta.solana.com';
const GT_BASE = 'https://api.geckoterminal.com/api/v2/networks/solana';
const CG_SIMPLE = 'https://api.coingecko.com/api/v3/simple/price?ids=solana,bitcoin,ethereum,jupiter-exchange-solana,raydium,bonk&vs_currencies=usd&include_24hr_change=true';

let pools = [];
let selectedPool = null;
let selectedAudit = null;
let solPriceUsd = 180;
let paperTrades = JSON.parse(localStorage.getItem('soltail_blotter_v1') || '[]');

const $ = (id) => document.getElementById(id);

function fmtUsd(n) {
  if (!Number.isFinite(n)) return '--';
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  if (n >= 0.0001) return `$${n.toFixed(5)}`;
  return `$${n.toExponential(2)}`;
}

async function fetchCoinGeckoTicker() {
  try {
    const key = $('cgKeyInput').value.trim();
    const headers = key ? { 'x-cg-pro-api-key': key } : {};
    const url = key
      ? CG_SIMPLE.replace('api.coingecko.com', 'pro-api.coingecko.com')
      : CG_SIMPLE;
    const res = await fetch(url, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data.solana?.usd) solPriceUsd = data.solana.usd;

    const labels = [
      ['solana', 'SOL'],
      ['bitcoin', 'BTC'],
      ['ethereum', 'ETH'],
      ['jupiter-exchange-solana', 'JUP'],
      ['raydium', 'RAY'],
      ['bonk', 'BONK']
    ];
    $('tickerBar').innerHTML = labels
      .filter(([id]) => data[id])
      .map(([id, sym]) => {
        const p = data[id].usd;
        const chg = data[id].usd_24h_change || 0;
        const cls = chg >= 0 ? 'up' : 'down';
        return `<div class="ticker-item"><strong>${sym}</strong> <span>${fmtUsd(p)}</span> <span class="${cls}">${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%</span></div>`;
      })
      .join('');
  } catch (err) {
    $('tickerBar').innerHTML = `<span class="ticker-item muted">CoinGecko ticker rate-limited (${err.message}) — live GeckoTerminal Solana pools active</span>`;
  }
}

async function fetchSolanaPools() {
  const feed = $('feedSelect').value;
  $('dataStatus').textContent = 'Syncing CoinGecko...';
  try {
    const res = await fetch(`${GT_BASE}/${feed}?include=base_token,dex`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const dexMap = new Map();
    for (const inc of json.included || []) {
      if (inc.type === 'dex') dexMap.set(inc.id, inc.attributes?.name || inc.id);
    }

    pools = (json.data || []).map((item) => {
      const a = item.attributes || {};
      const baseRel = item.relationships?.base_token?.data?.id || '';
      const baseMint = baseRel.replace(/^solana_/, '');
      const dexId = item.relationships?.dex?.data?.id || 'solana-dex';
      const buys = Number(a.transactions?.h24?.buys || 0);
      const sells = Number(a.transactions?.h24?.sells || 0);
      const totalTx = buys + sells;
      return {
        id: item.id,
        address: a.address || '',
        name: a.name || 'UNKNOWN / SOL',
        dex: dexMap.get(dexId) || dexId,
        baseMint,
        priceUsd: Number(a.base_token_price_usd || 0),
        change24h: Number(a.price_change_percentage?.h24 || 0),
        reserveUsd: Number(a.reserve_in_usd || 0),
        volume24hUsd: Number(a.volume_usd?.h24 || 0),
        buys24h: buys,
        sells24h: sells,
        buyRatioPct: totalTx > 0 ? (buys / totalTx) * 100 : 50
      };
    });

    $('dataStatus').textContent = `Live: ${pools.length} Solana pools`;
    renderPoolTable();
    if (pools.length > 0 && !selectedPool) {
      selectPool(pools[0]);
    }
    renderBlotter();
  } catch (err) {
    $('dataStatus').textContent = `Error: ${err.message}`;
  }
}

function renderPoolTable() {
  const q = $('searchInput').value.trim().toLowerCase();
  const filtered = pools.filter(
    (p) => !q || p.name.toLowerCase().includes(q) || p.dex.toLowerCase().includes(q) || p.baseMint.toLowerCase().includes(q)
  );
  if (!filtered.length) {
    $('poolTableBody').innerHTML = '<tr><td colspan="8" class="empty-cell">No matching Solana pools.</td></tr>';
    return;
  }

  $('poolTableBody').innerHTML = filtered
    .map((p) => {
      const turnover = p.reserveUsd > 0 ? (p.volume24hUsd / p.reserveUsd).toFixed(1) + 'x' : '--';
      const depth2 = calcDepthForImpactUsd(p.reserveUsd, 2);
      const chgCls = p.change24h >= 0 ? 'up' : 'down';
      const selCls = selectedPool && selectedPool.id === p.id ? 'selected' : '';
      return `
        <tr class="${selCls}" data-pool-id="${p.id}">
          <td><strong>${p.name}</strong><div class="muted">${p.dex}</div></td>
          <td class="num">${fmtUsd(p.priceUsd)}</td>
          <td class="num ${chgCls}">${p.change24h >= 0 ? '+' : ''}${p.change24h.toFixed(1)}%</td>
          <td class="num">${fmtUsd(p.reserveUsd)}</td>
          <td class="num">${fmtUsd(p.volume24hUsd)}</td>
          <td class="num">${turnover}</td>
          <td class="num">${fmtUsd(depth2)}</td>
          <td><button class="btn" data-audit="${p.id}">Audit</button></td>
        </tr>`;
    })
    .join('');

  $('poolTableBody').querySelectorAll('tr[data-pool-id]').forEach((row) => {
    row.addEventListener('click', () => {
      const found = pools.find((p) => p.id === row.dataset.poolId);
      if (found) selectPool(found);
    });
  });
}

async function fetchSolanaOnchainAudit(mintAddress) {
  if (!mintAddress || mintAddress.length < 32) {
    return { mintAuthorityActive: false, freezeAuthorityActive: false, top10HolderPct: 0, rpcOk: false };
  }
  try {
    const rpcCall = async (method, params) => {
      const r = await fetch(SOLANA_RPC, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })
      });
      return r.json();
    };

    const [acctRes, largestRes] = await Promise.all([
      rpcCall('getAccountInfo', [mintAddress, { encoding: 'jsonParsed' }]),
      rpcCall('getTokenLargestAccounts', [mintAddress])
    ]);

    const info = acctRes?.result?.value?.data?.parsed?.info || {};
    const supply = Number(info.supply || 0);
    const mintAuthorityActive = Boolean(info.mintAuthority);
    const freezeAuthorityActive = Boolean(info.freezeAuthority);

    const accounts = largestRes?.result?.value || [];
    const top10Sum = accounts.slice(0, 10).reduce((acc, a) => acc + Number(a.amount || 0), 0);
    const top10HolderPct = supply > 0 ? Math.min(100, (top10Sum / supply) * 100) : 0;

    return { mintAuthorityActive, freezeAuthorityActive, top10HolderPct, rpcOk: true };
  } catch {
    return { mintAuthorityActive: false, freezeAuthorityActive: false, top10HolderPct: 0, rpcOk: false };
  }
}

async function selectPool(pool) {
  selectedPool = pool;
  renderPoolTable();
  $('selPoolName').textContent = `${pool.name} (${pool.dex})`;
  $('selPoolMeta').textContent = `SPL Mint: ${pool.baseMint || 'N/A'} · Pool: ${pool.address}`;
  $('kpiTvl').textContent = fmtUsd(pool.reserveUsd);
  $('kpiVol').textContent = `${fmtUsd(pool.volume24hUsd)} (${pool.reserveUsd > 0 ? (pool.volume24hUsd / pool.reserveUsd).toFixed(1) : 0}x)`;
  $('kpiOrderflow').textContent = `${pool.buyRatioPct.toFixed(0)}% Buys (${pool.buys24h}/${pool.sells24h})`;
  $('kpiMint').textContent = 'Querying Solana RPC...';
  $('kpiFreeze').textContent = 'Querying Solana RPC...';
  $('kpiWhale').textContent = 'Querying Solana RPC...';

  const onchain = await fetchSolanaOnchainAudit(pool.baseMint);
  selectedAudit = computeLongTailRiskScore({
    reserveUsd: pool.reserveUsd,
    volume24hUsd: pool.volume24hUsd,
    mintAuthorityActive: onchain.mintAuthorityActive,
    freezeAuthorityActive: onchain.freezeAuthorityActive,
    top10HolderPct: onchain.top10HolderPct,
    buyRatioPct: pool.buyRatioPct
  });

  if (onchain.rpcOk) {
    $('kpiMint').innerHTML = onchain.mintAuthorityActive ? '<span class="down">ACTIVE (Risk)</span>' : '<span class="up">Revoked (Safe)</span>';
    $('kpiFreeze').innerHTML = onchain.freezeAuthorityActive ? '<span class="down">ACTIVE (Risk)</span>' : '<span class="up">Revoked (Safe)</span>';
    $('kpiWhale').textContent = `${onchain.top10HolderPct.toFixed(1)}% Top-10`;
  } else {
    $('kpiMint').textContent = 'RPC Busy (Retry)';
    $('kpiFreeze').textContent = 'RPC Busy (Retry)';
    $('kpiWhale').textContent = 'RPC Busy';
  }

  const badge = $('riskBadge');
  badge.className = `risk-badge risk-${selectedAudit.tier}`;
  badge.textContent = `Risk ${selectedAudit.score}/100 · ${selectedAudit.tier}`;

  $('riskFlags').innerHTML = selectedAudit.flags.length
    ? selectedAudit.flags.map((f) => `<span class="flag-chip">${f}</span>`).join('')
    : '<span class="flag-chip flag-ok">NO CRITICAL ON-CHAIN OR LIQUIDITY FLAGS</span>';

  recalcSizer();
}

function recalcSizer() {
  if (!selectedPool || !selectedAudit) return;
  const portfolioUsd = Number($('inpPortfolio').value || 0);
  const tradeUsd = Number($('inpTradeUsd').value || 0);
  const maxSlip = Number($('inpMaxSlip').value || 1.5);
  const rangePct = Number($('inpClmmRange').value || 20);

  const safeCap = recommendSafePositionUsd({
    portfolioUsd,
    reserveUsd: selectedPool.reserveUsd,
    riskScore: selectedAudit.score,
    maxSlippagePct: maxSlip
  });
  const impact = calcAmmPriceImpactPct(tradeUsd, selectedPool.reserveUsd);
  const d1 = calcDepthForImpactUsd(selectedPool.reserveUsd, 1);
  const d2 = calcDepthForImpactUsd(selectedPool.reserveUsd, 2);
  const d5 = calcDepthForImpactUsd(selectedPool.reserveUsd, 5);

  $('outSafeCap').textContent = fmtUsd(safeCap);
  $('outImpact').innerHTML = `<span class="${impact > maxSlip ? 'down' : 'up'}">${impact.toFixed(2)}%</span>`;
  $('outDepths').textContent = `${fmtUsd(d1)} / ${fmtUsd(d2)} / ${fmtUsd(d5)}`;

  const scenarios = [
    { label: '-50% Drop', ratio: 0.5 },
    { label: '-25% Drop', ratio: 0.75 },
    { label: '+25% Pump', ratio: 1.25 },
    { label: '+50% Pump', ratio: 1.5 },
    { label: '+100% (2x)', ratio: 2.0 }
  ];
  $('ilGrid').innerHTML = scenarios
    .map((s) => {
      const il = calcConcentratedIlPct(s.ratio, rangePct);
      return `<div class="il-cell"><span>${s.label}</span><strong>-${il.toFixed(1)}% IL</strong></div>`;
    })
    .join('');
}

function renderBlotter() {
  if (!paperTrades.length) {
    $('blotterBody').innerHTML = '<tr><td colspan="6" class="empty-cell">No paper trades logged yet. Select a pool and click "Log Risk-Checked Paper Trade".</td></tr>';
    return;
  }
  $('blotterBody').innerHTML = paperTrades
    .map((t) => {
      const live = pools.find((p) => p.id === t.poolId);
      const curPrice = live ? live.priceUsd : t.entryPrice;
      const pnlPct = t.entryPrice > 0 ? ((curPrice - t.entryPrice) / t.entryPrice) * 100 : 0;
      const pnlUsd = (t.sizeUsd * pnlPct) / 100;
      const cls = pnlUsd >= 0 ? 'up' : 'down';
      return `
        <tr>
          <td><strong>${t.poolName}</strong></td>
          <td class="num">${fmtUsd(t.sizeUsd)}</td>
          <td class="num">${fmtUsd(t.entryPrice)}</td>
          <td class="num">${t.impactPct.toFixed(2)}%</td>
          <td class="num">${t.riskScore}/100</td>
          <td class="num ${cls}">${pnlUsd >= 0 ? '+' : ''}${fmtUsd(pnlUsd)} (${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(1)}%)</td>
        </tr>`;
    })
    .join('');
}

async function connectSolanaWallet() {
  const provider = window.solana || window.phantom?.solana;
  if (!provider) {
    alert('No Solana wallet detected (Phantom/Solflare). You can still enter any Portfolio USD manually.');
    return;
  }
  try {
    const resp = await provider.connect();
    const pubkey = resp.publicKey.toString();
    $('btnWallet').textContent = `${pubkey.slice(0, 4)}...${pubkey.slice(-4)}`;
    const r = await fetch(SOLANA_RPC, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getBalance', params: [pubkey] })
    });
    const j = await r.json();
    const solBal = (j?.result?.value || 0) / 1e9;
    const usdBal = Math.max(100, Math.round(solBal * solPriceUsd));
    $('inpPortfolio').value = usdBal;
    recalcSizer();
  } catch (err) {
    console.warn('Wallet connect cancelled:', err);
  }
}

$('feedSelect').addEventListener('change', fetchSolanaPools);
$('searchInput').addEventListener('input', renderPoolTable);
$('btnRefresh').addEventListener('click', () => { fetchCoinGeckoTicker(); fetchSolanaPools(); });
['inpPortfolio', 'inpTradeUsd', 'inpMaxSlip', 'inpClmmRange'].forEach((id) => $(id).addEventListener('input', recalcSizer));
$('btnWallet').addEventListener('click', connectSolanaWallet);
$('btnPaperTrade').addEventListener('click', () => {
  if (!selectedPool || !selectedAudit) return;
  const sizeUsd = Number($('inpTradeUsd').value || 0);
  const impactPct = calcAmmPriceImpactPct(sizeUsd, selectedPool.reserveUsd);
  paperTrades.unshift({
    poolId: selectedPool.id,
    poolName: selectedPool.name,
    sizeUsd,
    entryPrice: selectedPool.priceUsd,
    impactPct,
    riskScore: selectedAudit.score,
    loggedAt: new Date().toISOString()
  });
  paperTrades = paperTrades.slice(0, 15);
  localStorage.setItem('soltail_blotter_v1', JSON.stringify(paperTrades));
  renderBlotter();
});
$('btnClearBlotter').addEventListener('click', () => {
  paperTrades = [];
  localStorage.removeItem('soltail_blotter_v1');
  renderBlotter();
});

fetchCoinGeckoTicker();
fetchSolanaPools();
