# Working on Yearlight

The one command that starts the demo:

```sh
npm install && npm run demo
```

It serves the site on http://localhost:5173 against the contract on Stellar's test network. The
contract's address is in `web/public/deployments/testnet.json`. No keys or wallet are needed: choose
"A test account, made for you on the spot".

## Checks

| Command | What | Needs |
| --- | --- | --- |
| `npm test` | days, stars, proofs, links, wording, calendar | Node 22.18 |
| `npm run test:contract` | every rule and every refusal of the contract | Rust 1.91 |
| `npm run build` | types and the static site | Node 22.18 |
| `npm run network`, then `npm run test:network` | the whole story on a private network | Docker, `npm run build:contract` first |

## Things to know before changing something

- Leaf and node hashing exist twice, in `contract/src/catalogue.rs` and `web/src/lib/merkle.ts`.
  `contract/testdata/catalogue.txt` ties them together; `npm run catalogue` writes it.
- `npm run catalogue` changes the Merkle root when the star list changes. A contract that is already
  out there keeps the old root, so the site needs a new deployment after that.
- Days are whole days since 1 January 1970, UTC, and negative before it, everywhere.
- Refusals of the contract start at 101. Numbers below that come from the lumen contract.
- TypeScript runs in Node without a build step, so only erasable syntax is allowed, and imports carry
  their `.ts`.
- Never write a name or the words to the ledger, a log or a URL before the `#`.
