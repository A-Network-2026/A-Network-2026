# Security Policy — A-Network

A-Network operates a real economic system: a Layer 1 chain, a BNB
Chain bridge holding ~10.5M wANET, and a mobile app with paying
users. We take security disclosures seriously.

## Supported components

The following components are in scope for security disclosure:

| Component | Repository / path | Notes |
|---|---|---|
| `AnetBridgeVault.sol` | `contracts/src/AnetBridgeVault.sol` | wANET escrow on BSC. Highest-severity asset. |
| `AnetSwap.sol` | `contracts/src/AnetSwap.sol` | Entry-side swap router (v3.6). |
| ANET BEP-20 token | on-chain `0x791055A7d52AA392eaE8De04250497f33807E46A` | Ownership renounced; report-only. |
| A-Network L1 chain (ANET Core) | `anet-chain` (separate repo) | Covered by its own policy: https://github.com/A-Network-2026/anet-chain/blob/main/SECURITY.md |
| pi-backend relayer | `pi-backend/` | Node.js bridge relayer. |
| Mobile app | `anet-mobile-app/` | Flutter app (iOS + Android). |
| Web frontend | `*.html` in this repo | dex.html, index.html, profile.html, etc. |

Out of scope: third-party services we integrate with (BscScan,
Render, DEX aggregators); social-engineering attacks; theoretical
attacks without a working PoC.

## How to report

**Do not open a public GitHub issue for security disclosures.**

- **GitHub private vulnerability reporting:** open
  https://github.com/A-Network-2026/A-Network-2026/security/advisories/new
  (for the node, use
  https://github.com/A-Network-2026/anet-chain/security/advisories/new).
- **Email:** info@a-network.net, with "Security" in the subject.

These are the same channels as the ANET Core policy, and they are
listed in https://a-network.net/.well-known/security.txt.

When reporting, please include:

1. A clear description of the vulnerability.
2. The component and, where possible, the exact file/line or
   contract address.
3. A minimal proof of concept or call trace, if you have one.
4. Your assessment of severity and impact.
5. Your preferred attribution (real name, handle, or anonymous).

## What to expect

- **Acknowledgement within 48 hours** of receipt.
- **Triage and severity classification within 5 business days.**
- **Coordinated disclosure timeline**:
  - **Critical** (funds at risk, key compromise): patched and
    disclosed within 14 days; mitigations may go out faster than the
    public write-up.
  - **High** (significant degradation, not direct fund loss):
    patched within 30 days.
  - **Medium / Low**: patched in the next normal release cycle.
- **Public credit** on the Decentralization Status Tracker and in
  the patch commit message, unless you request anonymity.

## Recognition program (in lieu of bounty)

A-Network does **not** currently offer monetary rewards — not in
fiat, not in ANET and not in wANET. There is no founder, developer or
administrative allocation of ANET to pay bounties from.

What we offer instead is **public recognition** for external
findings. We will:

- Credit you by name or chosen handle in the patch commit message.
- Credit you in the relevant `whitepaper.html` changelog section.
- Publish your finding as a GitHub security advisory on the affected
  repository once it is fixed (severity, fix commit, your attribution).
- For a Critical or High finding, name you in a pinned acknowledgement
  on the project X account.
- Provide a signed letter of acknowledgement on project letterhead
  if you need it for a portfolio, conference CV, or employment.

### Severity is still classified

| Severity | Examples |
|---|---|
| **Critical** | Direct fund loss, signature forge, vault drain, mint-equivalent bug, 24h global-cap evasion that moves real funds. |
| **High**     | Fund-at-risk without direct loss, timelock bypass under non-trivial conditions, role-split escalation. |
| **Medium**   | Correctness issue without fund risk, observable state corruption, off-by-one in a cap. |
| **Low**      | Spec drift, undocumented behaviour, UX or RPC issue that could mislead a user. |

### Rules

- First disclosure wins. Duplicates do not get separate credit.
- The finding must be against a frozen commit on `main` (current
  target commit is published in `contracts/AUDIT_PACKAGE.md`).
- Follow the safe-harbor rules below. Funds moved beyond PoC
  forfeit the recognition entry.
- We will not negotiate any arrangement that requires you to keep
  a vulnerability undisclosed.

This is the honest stance. We are a zero-budget project with no
liquid treasury. A paid bounty would be a lie, so we don't offer
one. What we can offer is durable public credit, which for many
researchers is worth more than a one-off payment from a small project.
If you want money, the audit firms in `contracts/AUDIT_PACKAGE.md`
§6.1 are reachable; we cannot afford them ourselves.

## Safe harbor

If you make a good-faith effort to follow this policy, A-Network
commits to:

- Not pursue legal action for accidental, good-faith violations.
- Work with you to understand and resolve the issue quickly.
- Recognize your contribution publicly if you wish.

Good-faith effort means: you stop as soon as you can prove the
vulnerability, you do not exfiltrate user data or funds beyond what
is necessary to demonstrate the issue, you do not disclose publicly
before we have had a reasonable patch window, and you give us the
information needed to fix it.

## Out-of-scope behaviour

These do not qualify as security issues:

- DoS against public RPC endpoints (use your own RPC).
- Stale dependency advisories without a working exploit path.
- Issues that require physical access to a user's signed-in device.
- Findings against the renounced ANET BEP-20 contract (we cannot
  fix it; ownership is `0x0`).

## Public disclosures

Past disclosures and our responses are summarised in the project
`whitepaper.html` changelog sections and on the Decentralization
Status Tracker. The first formal external audit is scoped in
`contracts/AUDIT_PACKAGE.md` and will be published on completion.
