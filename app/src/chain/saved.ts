import { Keypair, PublicKey } from "@solana/web3.js";
import BN from "bn.js";
import type { Layout } from "../engine/rules";
import { Player, type Seat } from "./client";

/**
 * The match in progress, so a refresh or a closed tab can pick it up again. The session key in it can only play this
 * game for this wallet, expires in two hours, and holds a little devnet SOL for fees.
 */
export interface SavedMatch { id: string; seat: Seat; wallet: string; session: number[]; layout: Layout | null }
export const SAVED_KEY = "4mat-match"; // Home reads this too

export function loadMatch(): SavedMatch | null {
  try { return JSON.parse(localStorage.getItem(SAVED_KEY) ?? "null"); } catch { return null; }
}
export const saveMatch = (m: SavedMatch | null) =>
  m ? localStorage.setItem(SAVED_KEY, JSON.stringify(m)) : localStorage.removeItem(SAVED_KEY);

export const playerOf = (m: SavedMatch) =>
  new Player(new PublicKey(m.wallet), Keypair.fromSecretKey(Uint8Array.from(m.session)), new BN(m.id, 16), m.seat);
export const newId = () => new BN(crypto.getRandomValues(new Uint8Array(8)));
