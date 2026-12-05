// Public archive of the full A Network Layer 1 history, so the chain survives
// even if every hosted node is lost. Writes head.json and page-*.json exactly
// as the nodes serve them (raw bytes: re-serialising would round large
// integers), in the layout the node's offline replay reads:
//   ANET_VERIFY_DIR=<dir> cargo test --release -- --ignored verify_downloaded_history
import { mkdir, rm, writeFile } from 'node:fs/promises';

const PEERS = (process.env.ANET_ARCHIVE_PEERS ||
  'https://anet-private-mainnet.onrender.com,https://explorer.a-network.net').split(',');
const OUT = process.env.ANET_ARCHIVE_DIR || 'chain-archive';
const PAGE = 256;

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

async function archive(peer) {
  const headText = await getText(`${peer}/sync/head`);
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

let lastError;
for (const peer of PEERS) {
  try {
    const head = await archive(peer.trim().replace(/\/$/, ''));
    console.log(`archived ${head.block_count} blocks from ${peer}: tip ${head.tip_height} ${head.tip_hash}`);
    process.exit(0);
  } catch (error) {
    lastError = error;
    console.error(`${peer}: ${error.message}`);
  }
}
throw lastError;
