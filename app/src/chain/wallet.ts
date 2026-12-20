import { getWallets } from "@wallet-standard/app";
import type { Wallet, WalletAccount } from "@wallet-standard/base";
import { Connection, PublicKey, Transaction, type Keypair, type TransactionInstruction } from "@solana/web3.js";
import {
  createDefaultAuthorizationCache, createDefaultChainSelector, createDefaultWalletNotFoundHandler, registerMwa,
} from "@solana-mobile/wallet-standard-mobile";
import bs58 from "bs58";
import { base, submit, TxError } from "./client";

const CHAIN = "solana:devnet";
type Feature<I, O> = (...inputs: I[]) => Promise<readonly O[]>;
interface Features {
  "standard:connect": { connect: (i?: { silent?: boolean }) => Promise<{ accounts: readonly WalletAccount[] }> };
  "solana:signTransaction"?: { signTransaction: Feature<{ account: WalletAccount; transaction: Uint8Array; chain: string }, { signedTransaction: Uint8Array }> };
  "solana:signAndSendTransaction"?: { signAndSendTransaction: Feature<{ account: WalletAccount; transaction: Uint8Array; chain: string }, { signature: Uint8Array }> };
}
const features = (w: Wallet) => w.features as unknown as Features;

let registered = false;
/** Wallets that can sign on Solana. On Android Chrome this includes the phone's wallet apps. */
export function listWallets(onChange: (w: Wallet[]) => void): () => void {
  if (!registered) {
    registered = true;
    registerMwa({
      appIdentity: { name: "4mat", uri: location.origin, icon: "icon.svg" }, authorizationCache: createDefaultAuthorizationCache(),
      chains: [CHAIN], chainSelector: createDefaultChainSelector(), onWalletNotFound: createDefaultWalletNotFoundHandler(),
    });
  }
  const { get, on } = getWallets();
  const tell = () => onChange(get().filter((w) => w.chains.some((c) => c.startsWith("solana:")) && "standard:connect" in w.features &&
    ("solana:signTransaction" in w.features || "solana:signAndSendTransaction" in w.features)));
  tell();
  const offs = [on("register", tell), on("unregister", tell)];
  return () => offs.forEach((f) => f());
}

export interface Connected { wallet: Wallet; account: WalletAccount; address: PublicKey }
export async function connect(wallet: Wallet): Promise<Connected> {
  const { accounts } = await features(wallet)["standard:connect"].connect();
  const account = accounts[0] ?? wallet.accounts[0];
  if (!account) throw new Error("The wallet didn’t share an account");
  return { wallet, account, address: new PublicKey(account.publicKey) };
}

/** Ask the wallet to approve, with the session key's signature already in place. Returns the signature. */
export async function approve(c: Connected, ixs: TransactionInstruction[], session: Keypair, conn: Connection = base): Promise<string> {
  const tx = new Transaction().add(...ixs);
  tx.feePayer = c.address;
  tx.recentBlockhash = (await conn.getLatestBlockhash("confirmed")).blockhash;
  // Catch a refusal (too little SOL, match already taken) before bothering the player with a prompt.
  const sim = await conn.simulateTransaction(tx);
  if (sim.value.err) throw new TxError(sim.value.err);
  tx.partialSign(session);
  const input = { account: c.account, chain: CHAIN, transaction: new Uint8Array(tx.serialize({ requireAllSignatures: false })) };
  const f = features(c.wallet);
  if (f["solana:signTransaction"]) {
    const [{ signedTransaction }] = await f["solana:signTransaction"].signTransaction(input);
    return submit(conn, signedTransaction);
  }
  const [{ signature }] = await f["solana:signAndSendTransaction"]!.signAndSendTransaction(input);
  const id = bs58.encode(signature);
  for (let i = 0; i < 40; i++) {
    const s = (await conn.getSignatureStatuses([id])).value[0];
    if (s?.err) throw new TxError(s.err, id);
    if (s?.confirmationStatus && s.confirmationStatus !== "processed") return id;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new TxError("Timed out", id);
}
