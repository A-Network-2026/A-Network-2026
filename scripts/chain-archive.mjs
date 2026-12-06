// Public archive of the full A Network Layer 1 history, so the chain survives
// even if every hosted node is lost. Writes head.json and page-*.json exactly
// as the nodes serve them (raw bytes: re-serialising would round large
// integers), in the layout the node's offline replay reads, plus genesis.json
// and the producer's genesis configuration (producer-genesis.json), which
// `anet-private-mainnet --restore-from` uses to rebuild a producer:
//   ANET_VERIFY_DIR=<dir> cargo test --release -- --ignored verify_downloaded_history
import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';

const PEERS = (process.env.ANET_ARCHIVE_PEERS ||
  'https://anet-private-mainnet.onrender.com,https://explorer.a-network.net')
  .split(',').map((peer) => peer.trim().replace(/\/$/, ''));
const PUBLISHED_HEAD = process.env.ANET_ARCHIVE_PUBLISHED_HEAD ??
  'https://github.com/A-Network-2026/A-Network-2026/releases/download/chain-archive/anet-mainnet-head.json';
const OUT = process.env.ANET_ARCHIVE_DIR || 'chain-archive';
const PAGE = 256;
// Published in the whitepaper and at /genesis/genesis.sha256; genesis never changes.
const GENESIS_SHA256 = 'f8719ae352bdc77b40390580ef2149f271f823635da2a928c766e639fd13d27a';
// Pinned in the node (authority.rs, MAINNET_GENESIS_CONFIG_SHA256).
const PRODUCER_GENESIS_SHA256 = '9ca1f3412c684aaacc5f130cac0377be6ba59e01de02613a53e19e08668531d8';

async function getText(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (error) {
      if (attempt >= 5) throw new Error(`${url}: ${error.message}`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 5_000));
    }
  }
}

async function archive(peer, headText) {
  const head = JSON.parse(headText);
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  let previous = 'GENESIS';
  for (let from = 0; from < head.block_count; from += PAGE) {
    const to = Math.min(from + PAGE, head.block_count) - 1;
    const text = await getText(`${peer}/blocks?from=${from}&to=${to}&position=true`);
    const blocks = JSON.parse(text);
    if (blocks.length !== to - from + 1) {
      throw new Error(`positions ${from}-${to}: got ${blocks.length} blocks`);
    }
    if (from === 0 && blocks[0].hash !== head.genesis_hash) {
      throw new Error('first block is not the published genesis');
    }
    for (const block of blocks) {
      if (block.previous_hash !== previous) {
        throw new Error(`block ${block.block_height} does not link to the block before it`);
      }
      previous = block.hash;
    }
    await writeFile(`${OUT}/page-${String(from).padStart(6, '0')}.json`, text);
  }
  if (previous !== head.tip_hash) throw new Error('last block is not the reported tip');
  await writeFile(`${OUT}/head.json`, headText);
  return head;
}

// A fixed file served by some node, kept only if it has the published digest.
async function archiveFile(route, name, sha256) {
  for (const peer of PEERS) {
    try {
      const response = await fetch(`${peer}${route}`, { signal: AbortSignal.timeout(120_000) });
      if (!response.ok) continue;
      const bytes = Buffer.from(await response.arrayBuffer());
      if (createHash('sha256').update(bytes).digest('hex') !== sha256) continue;
      await writeFile(`${OUT}/${name}`, bytes);
      return `${name} included`;
    } catch {
      // try the next peer
    }
  }
  return `${name} unavailable; skipped`;
}

// A restarting node serves only the blocks it has re-verified so far, so take
// the longest chain and never replace the published archive with a shorter one.
const published = PUBLISHED_HEAD
  ? await getText(PUBLISHED_HEAD).then((text) => JSON.parse(text).block_count, () => 0)
  : 0;
const heads = await Promise.all(PEERS.map((peer) => getText(`${peer}/sync/head`).then(
  (text) => ({ peer, text, count: JSON.parse(text).block_count }),
  (error) => ({ peer, error, count: -1 }),
)));
heads.sort((a, b) => b.count - a.count);

let lastError = new Error('no peer answered');
for (const { peer, text, count, error } of heads) {
  try {
    if (error) throw error;
    if (count < published) throw new Error(`serves ${count} blocks; the archive already has ${published}`);
    const head = await archive(peer, text);
    console.log(`archived ${head.block_count} blocks from ${peer}: tip ${head.tip_height} ${head.tip_hash}`);
    console.log(await archiveFile('/genesis/genesis.json', 'genesis.json', GENESIS_SHA256));
    console.log(await archiveFile('/genesis/producer-config.json', 'producer-genesis.json', PRODUCER_GENESIS_SHA256));
    process.exit(0);
  } catch (failure) {
    lastError = failure;
    console.error(`${peer}: ${failure.message}`);
  }
}
throw lastError;
