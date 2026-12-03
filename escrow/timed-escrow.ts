// timed-escrow.ts: lock Testnet XRP in a time-based escrow, fail a finish that is too early,
// finish one escrow after the time, and cancel a second escrow after it expires.
// Run with: XRPL_WS=wss://testnet.xrpl-labs.com npx tsx escrow/timed-escrow.ts
import {
  Client,
  Wallet,
  isoTimeToRippleTime,
  rippleTimeToISOTime,
  dropsToXrp,
  type SubmittableTransaction,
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

function rippleTimeFromNow(secondsAhead: number) {
  const when = new Date();
  when.setSeconds(when.getSeconds() + secondsAhead);
  return isoTimeToRippleTime(when.toISOString());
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
  const sequence = result.result.tx_json?.Sequence;
  console.log(`${label}: ${code}`);
  console.log(`  ${EXPLORER}${result.result.hash}`);
  if (sequence !== undefined) {
    console.log(`  Sequence: ${sequence}`);
  }
  return { code, hash: result.result.hash, sequence };
}

async function waitUntilLedgerAfter(client: Client, rippleTime: number, label: string) {
  console.log(`Waiting until validated ledger close is after ${label} (${rippleTimeToISOTime(rippleTime)})...`);
  for (;;) {
    const ledger = await withReconnect(
      client,
      () => client.request({ command: "ledger", ledger_index: "validated" }),
      "ledger close check",
    );
    const closeTime = ledger.result.ledger.close_time;
    if (typeof closeTime === "number" && closeTime > rippleTime) {
      console.log(`  Validated ledger closed at ${rippleTimeToISOTime(closeTime)}. Ready.`);
      return;
    }
    const wait = typeof closeTime === "number" ? Math.min(8, Math.max(1, rippleTime - closeTime)) : 5;
    console.log(`  Latest close ${typeof closeTime === "number" ? rippleTimeToISOTime(closeTime) : "unknown"}; waiting ${wait}s.`);
    await sleep(wait);
    // Public Testnet sockets often drop during a long idle wait, so reconnect first.
    try {
      await client.disconnect();
    } catch {
      // already down
    }
  }
}

async function listEscrows(client: Client, account: string, label: string) {
  const res = await withReconnect(
    client,
    () => client.request({
      command: "account_objects",
      account,
      type: "escrow",
      ledger_index: "validated",
    }),
    label,
  );
  const rows = res.result.account_objects.map((obj) => {
    const e = obj as {
      Destination?: string;
      Amount?: string;
      FinishAfter?: number;
      CancelAfter?: number;
    };
    return {
      destination: e.Destination,
      amount_xrp: e.Amount ? dropsToXrp(e.Amount) : undefined,
      finish_after: e.FinishAfter ? rippleTimeToISOTime(e.FinishAfter) : undefined,
      cancel_after: e.CancelAfter ? rippleTimeToISOTime(e.CancelAfter) : undefined,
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

  // 2. Escrow A: 10 XRP, finish after 25s, expire after 180s.
  const finishA = rippleTimeFromNow(25);
  const cancelA = rippleTimeFromNow(180);
  console.log(`Escrow A FinishAfter: ${rippleTimeToISOTime(finishA)}`);
  console.log(`Escrow A CancelAfter: ${rippleTimeToISOTime(cancelA)}`);

  const createdA = await submit(client, sender, {
    TransactionType: "EscrowCreate",
    Account: sender.address,
    Destination: recipient.address,
    Amount: "10000000", // 10 XRP, in drops
    FinishAfter: finishA,
    CancelAfter: cancelA,
  }, "EscrowCreate 10 XRP (escrow A)");

  if (createdA.sequence === undefined) {
    throw new Error("Escrow A sequence missing from EscrowCreate result");
  }
  console.log(`Sender balance after EscrowCreate A: ${await xrpBalance(client, sender.address)}`);
  await listEscrows(client, sender.address, "Sender escrows after creating A");

  // 3. Try to finish A before FinishAfter. This should fail.
  try {
    await submit(client, recipient, {
      TransactionType: "EscrowFinish",
      Account: recipient.address,
      Owner: sender.address,
      OfferSequence: createdA.sequence,
    }, "EscrowFinish A (too early)");
  } catch (err) {
    console.log("Early EscrowFinish was rejected:", (err as Error).message);
  }
  console.log(`Recipient balance after early finish attempt: ${await xrpBalance(client, recipient.address)}`);

  // 4. Wait until the last validated ledger closed after FinishAfter, then finish A.
  await waitUntilLedgerAfter(client, finishA, "FinishAfter for escrow A");
  await submit(client, recipient, {
    TransactionType: "EscrowFinish",
    Account: recipient.address,
    Owner: sender.address,
    OfferSequence: createdA.sequence,
  }, "EscrowFinish A (after FinishAfter)");
  console.log(`Sender balance after finishing A: ${await xrpBalance(client, sender.address)}`);
  console.log(`Recipient balance after finishing A: ${await xrpBalance(client, recipient.address)}`);
  await listEscrows(client, sender.address, "Sender escrows after finishing A");

  // 5. Escrow B: 5 XRP, a short window, then let it expire and cancel it.
  const finishB = rippleTimeFromNow(20);
  const cancelB = rippleTimeFromNow(45);
  console.log(`Escrow B FinishAfter: ${rippleTimeToISOTime(finishB)}`);
  console.log(`Escrow B CancelAfter: ${rippleTimeToISOTime(cancelB)}`);

  const createdB = await submit(client, sender, {
    TransactionType: "EscrowCreate",
    Account: sender.address,
    Destination: recipient.address,
    Amount: "5000000", // 5 XRP, in drops
    FinishAfter: finishB,
    CancelAfter: cancelB,
  }, "EscrowCreate 5 XRP (escrow B)");

  if (createdB.sequence === undefined) {
    throw new Error("Escrow B sequence missing from EscrowCreate result");
  }
  await listEscrows(client, sender.address, "Sender escrows after creating B");

  await waitUntilLedgerAfter(client, cancelB, "CancelAfter for escrow B");

  // 6. After CancelAfter, finish must fail. Cancel returns the 5 XRP to the sender.
  try {
    await submit(client, recipient, {
      TransactionType: "EscrowFinish",
      Account: recipient.address,
      Owner: sender.address,
      OfferSequence: createdB.sequence,
    }, "EscrowFinish B (after CancelAfter)");
  } catch (err) {
    console.log("Expired EscrowFinish was rejected:", (err as Error).message);
  }

  await submit(client, sender, {
    TransactionType: "EscrowCancel",
    Account: sender.address,
    Owner: sender.address,
    OfferSequence: createdB.sequence,
  }, "EscrowCancel B (after CancelAfter)");

  console.log(`Sender balance after canceling B: ${await xrpBalance(client, sender.address)}`);
  console.log(`Recipient balance after canceling B: ${await xrpBalance(client, recipient.address)}`);
  await listEscrows(client, sender.address, "Sender escrows after canceling B");

  await client.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
