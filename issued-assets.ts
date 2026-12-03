// issued-assets.ts: issue a token on the XRPL Testnet and watch the trust line work.
// Run with: npx tsx issued-assets.ts
import { Client, Wallet, AccountSetAsfFlags, TrustSetFlags, type SubmittableTransaction } from "xrpl";

// Any public Testnet server works. Override with XRPL_WS if a port is blocked on your network.
const TESTNET = process.env.XRPL_WS ?? "wss://s.altnet.rippletest.net:51233";
const CURRENCY = "LRN"; // 3-letter currency code
const EXPLORER = "https://testnet.xrpl.org/transactions/";

async function submit(client: Client, wallet: Wallet, tx: SubmittableTransaction, label: string) {
  const result = await client.submitAndWait(tx, { autofill: true, wallet });
  const meta = result.result.meta;
  const code = typeof meta === "object" && meta ? meta.TransactionResult : "unknown";
  console.log(`${label}: ${code}`);
  console.log(`  ${EXPLORER}${result.result.hash}`);
  return code;
}

async function main() {
  const client = new Client(TESTNET);
  await client.connect();

  // 1. Two fresh Testnet accounts from the faucet. Seeds stay in memory only.
  const faucet = { faucetHost: "faucet.altnet.rippletest.net" };
  const { wallet: issuer } = await client.fundWallet(null, faucet);
  const { wallet: holder } = await client.fundWallet(null, faucet);
  console.log(`Issuer: ${issuer.address}`);
  console.log(`Holder: ${holder.address}`);

  // 2. Issuer turns on Default Ripple so its trust lines allow rippling.
  await submit(client, issuer, {
    TransactionType: "AccountSet",
    Account: issuer.address,
    SetFlag: AccountSetAsfFlags.asfDefaultRipple,
  }, "AccountSet asfDefaultRipple");

  // 3. Holder opens a trust line to the issuer: "I will hold up to 100 LRN from you."
  //    The holder also turns on No Ripple for its own side, as xrpl.org recommends for non-issuers.
  await submit(client, holder, {
    TransactionType: "TrustSet",
    Account: holder.address,
    Flags: TrustSetFlags.tfSetNoRipple,
    LimitAmount: { currency: CURRENCY, issuer: issuer.address, value: "100" },
  }, "TrustSet limit 100 LRN");

  // 4. Issuer sends 40 LRN. This creates the tokens.
  await submit(client, issuer, {
    TransactionType: "Payment",
    Account: issuer.address,
    Destination: holder.address,
    Amount: { currency: CURRENCY, issuer: issuer.address, value: "40" },
  }, "Payment 40 LRN");

  // 5. Read the trust line from both sides, plus the issuer's obligations.
  const holderLines = await client.request({ command: "account_lines", account: holder.address, ledger_index: "validated" });
  const issuerLines = await client.request({ command: "account_lines", account: issuer.address, ledger_index: "validated" });
  const gateway = await client.request({ command: "gateway_balances", account: issuer.address, ledger_index: "validated" });
  const show = (l: { account: string; balance: string; limit: string; limit_peer: string; currency: string; no_ripple?: boolean; no_ripple_peer?: boolean }) =>
    ({ peer: l.account, currency: l.currency, balance: l.balance, limit: l.limit, limit_peer: l.limit_peer, no_ripple: l.no_ripple ?? false, no_ripple_peer: l.no_ripple_peer ?? false });
  console.log("Holder account_lines:", JSON.stringify(holderLines.result.lines.map(show), null, 2));
  console.log("Issuer account_lines:", JSON.stringify(issuerLines.result.lines.map(show), null, 2));
  console.log("Issuer gateway_balances obligations:", JSON.stringify(gateway.result.obligations));

  // 6. Try to push the holder past the limit: 40 already held + 70 = 110 > 100.
  try {
    await submit(client, issuer, {
      TransactionType: "Payment",
      Account: issuer.address,
      Destination: holder.address,
      Amount: { currency: CURRENCY, issuer: issuer.address, value: "70" },
    }, "Payment 70 LRN (over the limit)");
  } catch (err) {
    console.log("Over-limit payment was rejected:", (err as Error).message);
  }

  const after = await client.request({ command: "account_lines", account: holder.address, ledger_index: "validated" });
  console.log(`Holder balance after the over-limit attempt: ${after.result.lines[0]?.balance} ${CURRENCY}`);

  await client.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
