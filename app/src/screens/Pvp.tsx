import "../chain/polyfill";
import { Keypair } from "@solana/web3.js";
import type { Wallet } from "@wallet-standard/base";
import BN from "bn.js";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { renderSVG } from "uqr";
import { base, matchPda, readConfig, readMatch, SESSION_TOP_UP, stageOf, stakeInstructions, tokenBalances, TxError, type MatchAccount } from "../chain/client";
import { ChainEngine } from "../chain/engine";
import { loadMatch, newId, playerOf, saveMatch, type SavedMatch } from "../chain/saved";
import { TOKENS } from "../chain/tokens";
import { approve, connect, listWallets, type Connected } from "../chain/wallet";
import { SLOT_VALUE, type Slot } from "../engine/rules";
import { useScene } from "../scene/store";
import { Coin } from "../ui/bits";
import { sfx } from "../ui/sound";

interface Props { invite: string | null; onReady: (e: ChainEngine) => void; onBack: () => void }

const resume = (saved: SavedMatch) =>
  new ChainEngine(playerOf(saved), saved.layout, (layout) => saveMatch({ ...saved, layout }), () => { if (loadMatch()?.id === saved.id) saveMatch(null); });
let connected: Connected | null = null; // survives a rematch

export default function Pvp({ invite, onReady, onBack }: Props) {
  const [engine, setEngine] = useState<ChainEngine | null>(() => { const s = loadMatch(); return s && resume(s); });
  useEffect(() => useScene.getState().set({ shot: "calm", hand: null, head: null }), []);
  if (engine) return <Waiting engine={engine} onReady={onReady} onBack={() => { engine.stop(); onBack(); }} onDrop={() => { engine.stop(); saveMatch(null); setEngine(null); }} />;
  return <Stake invite={invite} onBack={onBack} onStaked={(s) => setEngine(resume(s))} />;
}

const why = (e: unknown): string => {
  if (e instanceof TxError) {
    if (e.code === "SamePlayer") return "This is your own match. Send the link to someone else, or open it with another wallet.";
    if (e.code === "WrongStage") return "Someone has already joined this match.";
    if (e.code === "Timed out") return "The network didn’t confirm it in time. Wait a moment, then try again.";
    if (/Insufficient|"Custom":1\b|AccountNotFound/.test(e.code)) return "This wallet needs about 0.05 devnet SOL for deposits and fees. Get some free at faucet.solana.com.";
    return `Solana refused the stake (${e.code}). Nothing was taken.`;
  }
  const m = String((e as Error)?.message ?? e);
  return /reject|denied|cancel|declin/i.test(m) ? "You closed the wallet without approving. Nothing was staked." : `The wallet couldn’t finish: ${m}`;
};

function Stake({ invite, onBack, onStaked }: { invite: string | null; onBack: () => void; onStaked: (s: SavedMatch) => void }) {
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [who, setWho] = useState(connected);
  const [mints, setMints] = useState([0, 1, 2, 3]);
  const [busy, setBusy] = useState("");
  const [problem, setProblem] = useState("");
  const [theirs, setTheirs] = useState<MatchAccount | "gone" | null>(null);
  useEffect(() => listWallets(setWallets), []);
  useEffect(() => {
    if (invite) readMatch(base, matchPda(new BN(invite, 16))).then((m) => setTheirs(m && stageOf(m.match) === "open" ? m.match : "gone"), () => {});
  }, [invite]);

  const pick = async (w: Wallet) => {
    setProblem("");
    try { connected = await connect(w); setWho(connected); sfx.tap(); } catch (e) { setProblem(why(e)); }
  };
  const stake = async () => {
    if (!who) return;
    setProblem("");
    setBusy("Getting ready…");
    const session = Keypair.generate(), id = invite ? new BN(invite, 16) : newId();
    const saved: SavedMatch = { id: id.toString(16), seat: invite ? 1 : 0, wallet: who.address.toBase58(), session: [...session.secretKey], layout: null };
    try {
      const config = await readConfig();
      const [balances, sol, slot] = await Promise.all([tokenBalances(who.address, config), base.getBalance(who.address), base.getSlot()]);
      if (sol < SESSION_TOP_UP * 1.5) throw new TxError("Insufficient");
      const now = (await base.getBlockTime(slot).catch(() => null)) ?? Math.floor(Date.now() / 1000);
      const ixs = await stakeInstructions({ wallet: who.address, session: session.publicKey, id, join: !!invite, mints, config, balances, now });
      setBusy("Approve in your wallet…");
      saveMatch(saved); // before sending, so a stake can't be lost if the tab closes
      await approve(who, ixs, session);
      sfx.won();
      history.replaceState(null, "", location.pathname);
      onStaked(saved);
    } catch (e) {
      // It may still have landed even though we didn't hear back.
      const there = await readMatch(base, matchPda(id)).catch(() => null);
      if (there && there.match.sessions[saved.seat].equals(session.publicKey)) return onStaked(saved);
      saveMatch(null);
      setProblem(why(e));
      setBusy("");
    }
  };

  if (theirs === "gone") return (
    <main className="screen setup"><div className="panel">
      <h2>This match has gone</h2>
      <p>It was already joined or called off. Ask for a new link, or start your own.</p>
      <button className="button primary" onClick={() => { history.replaceState(null, "", location.pathname); location.reload(); }}>Start over</button>
    </div></main>
  );
  return (
    <main className="screen setup">
      <div className="panel">
        <h2>{invite ? "You’re challenged" : "Set your stake"}</h2>
        <p>{invite ? "Match their $11 to play. The winner keeps the tokens they take." : "You each stake $11 in four tokens. The winner keeps the tokens they take."}</p>
        <div className="stakes">
          {([0, 1, 2, 3] as Slot[]).map((s) => (
            <label key={s}>
              <Coin slot={s} size="small" />
              <span className="sr">Token for the ${SLOT_VALUE[s]} slot</span>
              <select value={mints[s]} disabled={!!busy} onChange={(e) => setMints(mints.map((m, i) => (i === s ? Number(e.target.value) : m)))}>
                {TOKENS.map((t, i) => <option key={t.symbol} value={i}>{((SLOT_VALUE[s] * t.perDollar) / 10 ** t.decimals).toLocaleString("en")} {t.symbol}</option>)}
              </select>
            </label>
          ))}
        </div>
        {theirs && <p className="quiet">They staked {theirs.mints[0].map((m) => TOKENS[m].symbol).join(", ")}.</p>}
        <p className="quiet">Devnet test tokens with no real value. We top you up if you’re short.</p>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {who ? (
          <>
            <button className="button primary" disabled={!!busy} onClick={stake}>{busy || (invite ? "Stake and join" : "Stake and invite")}</button>
            <p className="quiet">One approval covers the whole match, including payout. Unspent fees come back.</p>
          </>
        ) : wallets.length ? (
          wallets.map((w) => <button key={w.name} className="button wallet" onClick={() => pick(w)}><img src={w.icon} alt="" />{w.name}</button>)
        ) : (
          <p className="problem">No Solana wallet found. Open this page in Chrome on Android with a wallet app installed, or in a desktop browser with a wallet extension.</p>
        )}
        <button className="link" disabled={!!busy} onClick={onBack}>Back</button>
      </div>
    </main>
  );
}

function Waiting({ engine, onReady, onBack, onDrop }: { engine: ChainEngine; onReady: (e: ChainEngine) => void; onBack: () => void; onDrop: () => void }) {
  const v = useSyncExternalStore((f) => engine.subscribe(f), () => engine.view());
  const step = v.chain!.step, [copied, setCopied] = useState(false), [leaving, setLeaving] = useState(false);
  const link = `${location.origin}${location.pathname}#m=${engine.player.id.toString(16)}`;
  const qr = useMemo(() => renderSVG(link, { border: 2 }), [link]);
  // Hiding can start while the match is still moving to the private rollup.
  useEffect(() => { if (step !== "open" && step !== "loading" && step !== "lost") onReady(engine); }, [step]);

  const lost = v.chain!.problem;
  if (step === "loading" || step === "lost") return (
    <main className="screen setup"><div className="panel">
      <h2>{step === "lost" ? "You’re not in this match" : "Finding your match"}</h2>
      {lost ? <p className="problem" role="alert">{lost}</p> : <p>Checking Solana…</p>}
      {step === "lost" && <button className="button" onClick={onDrop}>Start over</button>}
      <button className="link" onClick={onBack}>Home</button>
    </div></main>
  );
  const share = async () => {
    if (navigator.share) return void navigator.share({ title: "4mat", text: "I hid four tokens. Come and take them.", url: link }).catch(() => {});
    await navigator.clipboard.writeText(link);
    setCopied(true);
  };
  const cancel = async () => {
    setLeaving(true);
    await engine.player.cancel().catch(() => setLeaving(false)); // the engine then pays the stake back
  };
  return (
    <main className="screen setup">
      <div className="panel invite">
        <h2>{leaving ? "Calling it off" : "Waiting for a rival"}</h2>
        {leaving ? <p>Your tokens are on their way back.</p> : <>
          <p>Your tokens are staked. Send this link to whoever dares.</p>
          <div className="qr" dangerouslySetInnerHTML={{ __html: qr }} role="img" aria-label="Invite link as a QR code" />
          <button className="button primary" onClick={share}>{copied ? "Link copied" : "Share invite link"}</button>
        </>}
        {lost && <p className="problem" role="alert">{lost}</p>}
        <button className="button" disabled={leaving} onClick={cancel}>Cancel and get my tokens back</button>
        <button className="link" onClick={onBack}>Home</button>
      </div>
    </main>
  );
}
