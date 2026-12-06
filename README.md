# XRPL Education Month tutorials

Companion code for three DEV articles that are entries for the XRP Ledger Foundation's #XRPEducationMonth. All scripts run on the public XRPL **Testnet** (no real funds, no keys of yours).

- [How trust lines work on the XRP Ledger, in one TypeScript script](https://dev.to/joesimo/how-trust-lines-work-on-the-xrp-ledger-in-one-typescript-script-4bgg)
- [How time-based escrow works on the XRP Ledger, in one TypeScript script](https://dev.to/joesimo/how-time-based-escrow-works-on-the-xrp-ledger-in-one-typescript-script-4lal)
- How Checks work on the XRP Ledger, in one TypeScript script (draft, not published yet)

## Trust lines

`issued-assets.ts` issues a made-up Testnet token (`LRN`), opens a trust line, reads both sides, and hits the trust limit on purpose.

```bash
npm install
npm start
```

`sample-output.txt` is a real Testnet run, with links to each transaction on testnet.xrpl.org.

## Time-based escrow

`escrow/timed-escrow.ts` locks Testnet XRP in two escrows: one is finished after `FinishAfter`, and one is canceled after `CancelAfter`. It also tries both finishes at the wrong time, so you can see the ledger reject them.

```bash
XRPL_WS=wss://testnet.xrpl-labs.com npm run escrow
```

`escrow/sample-output.txt` is a real Testnet run from Dec 3, 2026.

## Checks

`checks/xrpl-checks.ts` creates a Check with `CheckCreate`, cashes it with `CheckCash` for less than `SendMax`, then creates and cancels a second Check with `CheckCancel`. Creating a Check does not lock the funds; they move only when the recipient cashes it.

```bash
XRPL_WS=wss://testnet.xrpl-labs.com npm run checks
```

`checks/sample-output.txt` is a real Testnet run from Dec 6, 2026.

## Testnet server

Needs Node 18 or newer. Any public Testnet WebSocket works. If the default (`wss://s.altnet.rippletest.net:51233`) is blocked or drops, set `XRPL_WS`:

```bash
XRPL_WS=wss://testnet.xrpl-labs.com npm start
XRPL_WS=wss://testnet.xrpl-labs.com npm run escrow
XRPL_WS=wss://testnet.xrpl-labs.com npm run checks
```

## Notes

This is educational code about how the ledger works. It is not financial advice and does not promote any token, project, exchange or wallet. `LRN` is a made-up currency code on the Testnet.

Facts were checked against [xrpl.org](https://xrpl.org/docs).

## AI use disclosure

I wrote this with help from AI tools. I ran every code sample on the XRPL Testnet and checked the facts against xrpl.org.

## License

MIT, see [LICENSE](LICENSE).
