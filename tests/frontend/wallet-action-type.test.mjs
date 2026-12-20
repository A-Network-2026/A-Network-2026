// The signed action message is action-v1|<type>|<wallet>|<nonce>|<time>|<chain>|<payload>. A type that carries a '|'
// would shift those fields, so both copies of the wallet library (the website keystore and the extension) sign only
// lowercase snake_case types, the form the L1 expects (it lowercases and trims the type before it checks a signature).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { read } from './harness.mjs';

const CHAIN = 'anet-private-mainnet-1';
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

for (const lib of ['assets/js/anet-wallet.js', 'anet-extension/lib/anet-wallet.js']) {
  test(`${lib} signs a lowercase snake_case action type and refuses any other`, async () => {
    const ctx = vm.createContext({ console, TextEncoder, TextDecoder, Uint8Array, crypto: globalThis.crypto, setTimeout, clearTimeout });
    ctx.window = ctx;
    vm.runInContext(read('assets/js/vendor/anet-crypto.bundle.js'), ctx);
    vm.runInContext(read(lib), ctx);
    const wallet = ctx.AnetWallet;
    try {
      const address = await wallet.importSecret({ secret: '11'.repeat(32), persist: false }); // a dummy key

      const signed = wallet.signAction('dex_swap', { amount: 1 }, CHAIN, 5);
      assert.equal(signed.action_hash, sha256(`action-v1|dex_swap|${address}|5|${Date.parse(signed.timestamp)}|${CHAIN}|{"amount":1}`), 'exactly the documented fields');

      const nonce = 6;
      for (const type of ['dex_swap|' + address + '|1|2|' + CHAIN + '|{}', 'DEX_SWAP', 'dex-swap', 'dex swap', 'dex_swap\n', ' dex_swap', '', 'a'.repeat(49), ['dex_swap'], 5, null, undefined]) {
        assert.throws(() => wallet.signAction(type, {}, CHAIN, nonce), /Invalid action type/, JSON.stringify(type));
      }
      for (const type of ['anet_auth_wallet_proof', 'nft_identity_claim', 'ant_set_resolver', '0', 'a'.repeat(48)]) {
        assert.equal(wallet.signAction(type, {}, CHAIN, nonce).chain_id, CHAIN, type);
        assert.equal(wallet.isValidActionType(type), true, type);
      }
      assert.equal(wallet.isValidActionType('a'.repeat(49)), false);
    } finally {
      wallet.lock(); // clears the auto-lock timer
    }
  });
}
