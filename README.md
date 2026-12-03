# How trust lines work on the XRP Ledger, in one TypeScript script

Companion code for the DEV article
[How trust lines work on the XRP Ledger, in one TypeScript script](https://dev.to/joesimo/how-trust-lines-work-on-the-xrp-ledger-in-one-typescript-script-4bgg),
my entry for the XRP Ledger Foundation's #XRPEducationMonth.

The script runs on the public XRPL **Testnet** (no real funds, no keys of yours). It:

1. Funds two fresh accounts from the Testnet faucet: an issuer and a holder.
2. Enables Default Ripple on the issuer (`AccountSet`).
3. Opens a trust line from the holder for up to 100 `LRN` (`TrustSet`).
4. Pays 40 `LRN` from the issuer to the holder (`Payment`).
5. Reads the line from both sides with `account_lines` and `gateway_balances`.
6. Tries to pay 70 more `LRN`, which goes past the limit and fails with `tecPATH_PARTIAL`.

## Run it

```bash
npm install
npm start
```

Needs Node 18 or newer. To use another Testnet server:

```bash
XRPL_WS=wss://testnet.xrpl-labs.com npm start
```

`sample-output.txt` is a real run on the Testnet (Dec 3, 2026), with links to each transaction on testnet.xrpl.org.

## Notes

This is educational code about how the ledger works. It is not financial advice and does not promote any token, project, exchange or wallet. `LRN` is a made-up currency code on the Testnet.

Facts were checked against [xrpl.org](https://xrpl.org/docs).

## AI use disclosure

I wrote this with help from AI tools. I ran every code sample on the XRPL Testnet and checked the facts against xrpl.org.

## License

MIT, see [LICENSE](LICENSE).
