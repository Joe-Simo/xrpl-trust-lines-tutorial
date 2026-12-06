// xrpl-checks.ts: create a Testnet Check, cash it, then create and cancel a second Check.
// Run with: XRPL_WS=wss://testnet.xrpl-labs.com npx tsx checks/xrpl-checks.ts
import {
  Client,
  Wallet,
  dropsToXrp,
  xrpToDrops,
  type SubmittableTransaction,
  type TransactionMetadata,
} from "xrpl";

try {
  (process.stdout as { _handle?: { setBlocking?: (v: boolean) => void } })._handle?.setBlocking?.(true);
} catch {
  // ignore
}

const TESTNET = process.env.XRPL_WS ?? "wss://s.altnet.rippletest.net:51233";
const EXPLORER = "https://testnet.xrpl.org/transactions/";

function sleep(seconds: number) {
  return new Promise((resolve) => setTimeout(resolve, seconds * 1000));
}

async function xrpBalance(client: Client, address: string) {
  const drops = await withReconnect(client, () => client.getXrpBalance(address), `balance ${address}`);
  return `${drops} XRP`;
}

async function ensureConnected(client: Client) {
  if (!client.isConnected()) {
    await client.connect();
  }
}

async function withReconnect<T>(client: Client, fn: () => Promise<T>, label: string): Promise<T> {
  let last: unknown;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      await ensureConnected(client);
      return await fn();
    } catch (err) {
      last = err;
      console.log(`${label} failed on attempt ${attempt}: ${(err as Error).name}. Reconnecting.`);
      try {
        await client.disconnect();
      } catch {
        // already down
      }
      await sleep(2);
    }
  }
  throw last;
}

function checkIdFromMeta(meta: TransactionMetadata | string | undefined): string {
  if (typeof meta !== "object" || meta === null) {
    throw new Error("Transaction metadata missing AffectedNodes");
  }
  for (const node of meta.AffectedNodes) {
    if ("CreatedNode" in node && node.CreatedNode.LedgerEntryType === "Check") {
      return node.CreatedNode.LedgerIndex;
    }
  }
  throw new Error("Check ID missing from transaction metadata");
}

async function submit(
  client: Client,
  wallet: Wallet,
  tx: SubmittableTransaction,
  label: string,
) {
  const result = await withReconnect(
    client,
    () => client.submitAndWait(tx, { autofill: true, wallet }),
    label,
  );
  const meta = result.result.meta;
  const code = typeof meta === "object" && meta ? meta.TransactionResult : "unknown";
  console.log(`${label}: ${code}`);
  console.log(`  ${EXPLORER}${result.result.hash}`);
  return { code, hash: result.result.hash, meta };
}

async function listChecks(client: Client, account: string, label: string) {
  const res = await withReconnect(
    client,
    () => client.request({
      command: "account_objects",
      account,
      type: "check",
      ledger_index: "validated",
    }),
    label,
  );
  const rows = res.result.account_objects.map((obj) => {
    const sendMax = "SendMax" in obj ? obj.SendMax : undefined;
    return {
      check_id: obj.index,
      sender: "Account" in obj ? obj.Account : undefined,
      destination: "Destination" in obj ? obj.Destination : undefined,
      send_max_xrp: typeof sendMax === "string" ? dropsToXrp(sendMax) : sendMax,
    };
  });
  console.log(`${label}: ${JSON.stringify(rows, null, 2)}`);
}

async function main() {
  const client = new Client(TESTNET, { timeout: 15000 });
  await client.connect();

  // 1. Two fresh Testnet accounts from the faucet. Seeds stay in memory only.
  const faucet = { faucetHost: "faucet.altnet.rippletest.net" };
  const { wallet: sender } = await withReconnect(client, () => client.fundWallet(null, faucet), "fund sender");
  const { wallet: recipient } = await withReconnect(client, () => client.fundWallet(null, faucet), "fund recipient");
  console.log(`Sender: ${sender.address}`);
  console.log(`Recipient: ${recipient.address}`);
  console.log(`Sender balance: ${await xrpBalance(client, sender.address)}`);
  console.log(`Recipient balance: ${await xrpBalance(client, recipient.address)}`);

  // 2. Check A: authorize the recipient to pull up to 15 XRP. Funds stay with the sender.
  const createdA = await submit(client, sender, {
    TransactionType: "CheckCreate",
    Account: sender.address,
    Destination: recipient.address,
    SendMax: xrpToDrops(15),
  }, "CheckCreate SendMax 15 XRP (check A)");

  const checkIdA = checkIdFromMeta(createdA.meta);
  console.log(`Check A ID: ${checkIdA}`);
  console.log(`Sender balance after CheckCreate A: ${await xrpBalance(client, sender.address)}`);
  console.log(`Recipient balance after CheckCreate A: ${await xrpBalance(client, recipient.address)}`);
  await listChecks(client, sender.address, "Sender checks after creating A");

  // 3. The recipient cashes 10 XRP, which is less than SendMax.
  await submit(client, recipient, {
    TransactionType: "CheckCash",
    Account: recipient.address,
    CheckID: checkIdA,
    Amount: xrpToDrops(10),
  }, "CheckCash A for 10 XRP");

  console.log(`Sender balance after cashing A: ${await xrpBalance(client, sender.address)}`);
  console.log(`Recipient balance after cashing A: ${await xrpBalance(client, recipient.address)}`);
  await listChecks(client, sender.address, "Sender checks after cashing A");

  // 4. Check B: create a second Check, then cancel it without moving funds.
  const createdB = await submit(client, sender, {
    TransactionType: "CheckCreate",
    Account: sender.address,
    Destination: recipient.address,
    SendMax: xrpToDrops(5),
  }, "CheckCreate SendMax 5 XRP (check B)");

  const checkIdB = checkIdFromMeta(createdB.meta);
  console.log(`Check B ID: ${checkIdB}`);
  await listChecks(client, sender.address, "Sender checks after creating B");

  await submit(client, sender, {
    TransactionType: "CheckCancel",
    Account: sender.address,
    CheckID: checkIdB,
  }, "CheckCancel B");

  console.log(`Sender balance after canceling B: ${await xrpBalance(client, sender.address)}`);
  console.log(`Recipient balance after canceling B: ${await xrpBalance(client, recipient.address)}`);
  await listChecks(client, sender.address, "Sender checks after canceling B");

  await client.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
