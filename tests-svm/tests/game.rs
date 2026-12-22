//! Plays whole matches in-process: Solana and the private rollup together, with real session keys and VRF.

use anchor_lang::{prelude::Pubkey, system_program, AccountDeserialize, Id, InstructionData, ToAccountMetas};
use anchor_spl::{associated_token::{get_associated_token_address, AssociatedToken}, token::{Token, TokenAccount}};
use ephemeral_rollups_sdk::{
    access_control::structs::EphemeralPermission,
    anchor::{DelegationProgram, MagicProgram},
    consts::{EPHEMERAL_VAULT_ID, MAGIC_CONTEXT_ID, MAGIC_PROGRAM_ID, PERMISSION_PROGRAM_ID},
    pda::{
        delegate_buffer_pda_from_delegated_account_and_owner_program as buffer_pda,
        delegation_metadata_pda_from_delegated_account as metadata_pda, delegation_record_pda_from_delegated_account as record_pda,
    },
    vrf::consts::{DEFAULT_QUEUE, VRF_PROGRAM_ID},
};
use fourmat::{accounts as acc, instruction as data, rules::NONE, state::*, ID};
use magicsvm::{MagicSVM, TransactionTarget::{self, Base, Ephemeral}};
use session_keys::SessionTokenV2;
use solana_address::Address;
use solana_clock::Clock;
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_message::Message;
use solana_signer::Signer;
use solana_transaction::Transaction;

const SOL: u64 = 1_000_000_000;
const PER_DOLLAR: [u64; 4] = [1_000, 20_000, 3_000, 700];
const GAME_ID: u64 = 77;

fn a(p: Pubkey) -> Address { Address::new_from_array(p.to_bytes()) }
fn p(x: &Address) -> Pubkey { Pubkey::new_from_array(x.to_bytes()) }
fn pda(seeds: &[&[u8]]) -> Pubkey { Pubkey::find_program_address(seeds, &ID).0 }
fn raw(program: Pubkey, d: impl InstructionData, accounts: impl ToAccountMetas) -> Instruction {
    Instruction {
        program_id: a(program),
        accounts: accounts.to_account_metas(None).into_iter()
            .map(|m| AccountMeta { pubkey: a(m.pubkey), is_signer: m.is_signer, is_writable: m.is_writable }).collect(),
        data: d.data(),
    }
}
fn ix(d: impl InstructionData, accounts: impl ToAccountMetas) -> Instruction { raw(ID, d, accounts) }

struct Player { wallet: Keypair, session: Keypair, token: Pubkey }
struct Game { svm: MagicSVM, mints: [Pubkey; 4], players: [Player; 2], game: Pubkey, secrets: [Pubkey; 2], vault: Pubkey, config: Pubkey }
type Res = Result<(), String>;

impl Game {
    fn new() -> Self {
        let mut svm = MagicSVM::new();
        let here = env!("CARGO_MANIFEST_DIR");
        svm.add_program_from_file(a(ID), format!("{here}/../target/deploy/fourmat.so")).unwrap();
        svm.add_program_from_file(a(session_keys::ID), format!("{here}/fixtures/session-keys.so")).unwrap();
        let mut clock: Clock = svm.get_sysvar();
        clock.unix_timestamp = 1_800_000_000;
        svm.set_sysvar(&clock);
        let (vault, config) = (pda(&[VAULT_SEED]), pda(&[CONFIG_SEED]));
        let mints = [1u8, 2, 3, 4].map(|n| Pubkey::new_from_array([n + 40; 32]));
        for m in mints {
            let mut d = vec![0u8; 82];
            d[0] = 1;
            d[4..36].copy_from_slice(vault.as_ref());
            d[44] = 6;
            d[45] = 1;
            svm.set_account(a(m), solana_account::Account { lamports: SOL, data: d, owner: a(Token::id()), executable: false, rent_epoch: 0 }).unwrap();
        }
        let game = pda(&[MATCH_SEED, &GAME_ID.to_le_bytes()]);
        let secrets = [0u8, 1].map(|i| pda(&[SECRET_SEED, game.as_ref(), &[i]]));
        let players = [0, 1].map(|_| {
            let (wallet, session) = (Keypair::new(), Keypair::new());
            svm.airdrop(&wallet.pubkey(), 10 * SOL).unwrap();
            let token = Pubkey::find_program_address(
                &[SessionTokenV2::SEED_PREFIX.as_bytes(), ID.as_ref(), p(&session.pubkey()).as_ref(), p(&wallet.pubkey()).as_ref()], &session_keys::ID).0;
            Player { wallet, session, token }
        });
        let mut g = Game { svm, mints, players, game, secrets, vault, config };
        let admin = Keypair::new();
        g.svm.airdrop(&admin.pubkey(), 10 * SOL).unwrap();
        let mut init = ix(data::InitConfig { per_dollar: PER_DOLLAR }, acc::InitConfig { admin: p(&admin.pubkey()), config, vault, system_program: system_program::ID });
        init.accounts.extend(mints.map(|m| AccountMeta::new_readonly(a(m), false)));
        g.send(Base, &[&admin], vec![init]).unwrap();
        for to in [p(&g.wallet(0).pubkey()), p(&g.wallet(1).pubkey()), vault] {
            for (i, mint) in mints.into_iter().enumerate() {
                let f = ix(data::Faucet { mint_index: i as u8 }, acc::Faucet {
                    payer: p(&admin.pubkey()), config, vault, mint, wallet: to, to: get_associated_token_address(&to, &mint),
                    token_program: Token::id(), associated_token_program: AssociatedToken::id(), system_program: system_program::ID,
                });
                g.send(Base, &[&admin], vec![f]).unwrap();
            }
        }
        g
    }

    fn wallet(&self, i: usize) -> Keypair { self.players[i].wallet.insecure_clone() }
    fn session(&self, i: usize) -> Keypair { self.players[i].session.insecure_clone() }

    fn send(&mut self, t: TransactionTarget, signers: &[&Keypair], ixs: Vec<Instruction>) -> Res {
        let tx = Transaction::new(signers, Message::new(&ixs, Some(&signers[0].pubkey())), self.svm.latest_blockhash_for(t));
        let r = self.svm.send_transaction_to(t, tx).map(|_| ()).map_err(|e| format!("{:?} {:?}", e.err, e.meta.logs));
        self.svm.expire_blockhash_for(t);
        r
    }
    fn pass(&mut self, seconds: i64) {
        let mut c: Clock = self.svm.get_sysvar();
        self.svm.warp_to_slot(c.slot + 2);
        c = self.svm.get_sysvar();
        c.unix_timestamp += seconds;
        self.svm.set_sysvar(&c);
    }
    fn balance(&self, owner: Pubkey, mint: usize) -> u64 {
        let d = self.svm.get_account(&a(get_associated_token_address(&owner, &self.mints[mint]))).unwrap().data;
        TokenAccount::try_deserialize(&mut &d[..]).unwrap().amount
    }
    fn dollars(&self, i: usize) -> Vec<u64> { let w = p(&self.players[i].wallet.pubkey()); (0..4).map(|m| self.balance(w, m) / PER_DOLLAR[m]).collect() }
    fn state(&self) -> Match { Match::try_deserialize(&mut &self.svm.get_account_for(Ephemeral, &a(self.game)).unwrap().data[..]).unwrap() }

    /// Session and stake in one transaction, i.e. one wallet approval.
    fn stake(&mut self, i: usize, mints: [u8; 4], session_seconds: i64) -> Res {
        self.stake_values(i, mints, [5, 3, 2, 1], session_seconds)
    }
    fn stake_values(&mut self, i: usize, mints: [u8; 4], values: [u8; 4], session_seconds: i64) -> Res {
        let (w, s, token) = (self.wallet(i), self.session(i), self.players[i].token);
        let player = p(&w.pubkey());
        let now = self.svm.get_sysvar::<Clock>().unix_timestamp;
        let open = raw(session_keys::ID, session_keys::instruction::CreateSessionV2 { top_up: Some(true), valid_until: Some(now + session_seconds), lamports: Some(SOL / 10) },
            session_keys::accounts::CreateSessionTokenV2 { session_token: token, session_signer: p(&s.pubkey()), fee_payer: player, authority: player, target_program: ID, system_program: system_program::ID });
        let (config, game, secret, token_program) = (self.config, self.game, self.secrets[i], Token::id());
        let mut st = if i == 0 {
            ix(data::CreateMatch { id: GAME_ID, mints, values }, acc::CreateMatch { player, config, game, secret, session_token: token, token_program, system_program: system_program::ID })
        } else {
            ix(data::JoinMatch { mints, values }, acc::JoinMatch { player, config, game, secret, session_token: token, token_program, system_program: system_program::ID })
        };
        for m in (0..4).filter(|m| mints.contains(&(*m as u8))) {
            for o in [player, self.vault] { st.accounts.push(AccountMeta::new(a(get_associated_token_address(&o, &self.mints[m])), false)); }
        }
        self.send(Base, &[&w, &s], vec![open, st])
    }
    fn draw(&mut self) -> Res {
        let s = self.session(0);
        let id = |program: &Pubkey, seeds: &[&[u8]]| Pubkey::find_program_address(seeds, program).0;
        let r = ix(data::RequestFirstPointer {}, acc::RequestFirstPointer {
            payer: p(&s.pubkey()), game: self.game, oracle_queue: DEFAULT_QUEUE, program_identity: id(&ID, &[b"identity"]), vrf_program: VRF_PROGRAM_ID,
            slot_hashes: anchor_lang::prelude::pubkey!("SysvarS1otHashes111111111111111111111111111"), system_program: system_program::ID,
        });
        self.send(Base, &[&s], vec![r])?;
        self.pass(0);
        Ok(())
    }
    fn delegate(&mut self) -> Res {
        let s = self.session(1);
        let payer = p(&s.pubkey());
        for i in 0..2 {
            let x = self.secrets[i];
            let d = ix(data::DelegateSecret { index: i as u8 }, acc::DelegateSecret {
                payer, game: self.game, secret: x, buffer_secret: buffer_pda(&x, &ID), delegation_record_secret: record_pda(&x), delegation_metadata_secret: metadata_pda(&x),
                owner_program: ID, delegation_program: DelegationProgram::id(), system_program: system_program::ID,
            });
            self.send(Base, &[&s], vec![d])?;
        }
        let x = self.game;
        let d = ix(data::DelegateMatch { id: GAME_ID }, acc::DelegateMatch {
            payer, game: x, secret0: self.secrets[0], secret1: self.secrets[1], buffer_game: buffer_pda(&x, &ID), delegation_record_game: record_pda(&x), delegation_metadata_game: metadata_pda(&x),
            owner_program: ID, delegation_program: DelegationProgram::id(), system_program: system_program::ID,
        });
        self.send(Base, &[&s], vec![d])
    }
    fn lock_down(&mut self, i: usize) -> Res {
        let s = self.session(i);
        let x = ix(data::InitSecretPermission {}, acc::InitSecretPermission {
            payer: p(&s.pubkey()), secret: self.secrets[i], permission: EphemeralPermission::find_pda(&self.secrets[i]).0,
            permission_program: PERMISSION_PROGRAM_ID, ephemeral_vault: EPHEMERAL_VAULT_ID, magic_program: MAGIC_PROGRAM_ID,
        });
        self.send(Ephemeral, &[&s], vec![x])
    }
    fn play(&self, i: usize, signer: &Keypair) -> acc::Play {
        acc::Play { signer: p(&signer.pubkey()), secret: self.secrets[i], permission: EphemeralPermission::find_pda(&self.secrets[i]).0, session_token: Some(self.players[i].token) }
    }
    fn hide(&mut self, i: usize, layout: [u8; 4]) -> Res {
        let s = self.session(i);
        let x = ix(data::Hide { layout }, self.play(i, &s));
        self.send(Ephemeral, &[&s], vec![x])
    }
    fn move_ix(&self, i: usize, signer: &Keypair, dir: u8) -> Instruction { ix(data::LockMove { turn: self.state().turn, dir }, self.play(i, signer)) }
    fn lock(&mut self, i: usize, dir: u8) -> Res {
        let s = self.session(i);
        let x = self.move_ix(i, &s, dir);
        self.send(Ephemeral, &[&s], vec![x])
    }
    fn referee(&self, payer: &Keypair, d: impl InstructionData) -> Instruction {
        ix(d, acc::Referee { payer: p(&payer.pubkey()), game: self.game, secret0: self.secrets[0], secret1: self.secrets[1] })
    }
    fn call(&mut self, d: impl InstructionData) -> Res {
        let s = self.session(0);
        let x = self.referee(&s, d);
        self.send(Ephemeral, &[&s], vec![x])
    }
    fn turn(&mut self, point: u8, look: u8) {
        let ptr = self.state().pointer as usize;
        self.lock(ptr, point).unwrap();
        self.lock(1 - ptr, look).unwrap();
        self.pass(1);
        self.call(data::Reveal {}).unwrap();
    }
    fn finish(&mut self) -> Res {
        let s = self.session(1);
        let x = ix(data::Finish {}, acc::Finish { payer: p(&s.pubkey()), game: self.game, secret0: self.secrets[0], secret1: self.secrets[1], magic_program: MagicProgram::id(), magic_context: MAGIC_CONTEXT_ID });
        self.send(Ephemeral, &[&s], vec![x])?;
        // Returning an account closes its delegation records on the real chain. MagicSVM leaves them, then treats the next
        // write to the account as a fresh delegation.
        for k in [self.game, self.secrets[0], self.secrets[1]] {
            for r in [metadata_pda(&k), record_pda(&k)] { self.svm.set_account(a(r), Default::default()).unwrap(); }
        }
        Ok(())
    }
    fn settle_one(&mut self, owner: u8, slot: u8, to: usize) -> Res {
        let s = self.session(0);
        let d = self.svm.get_account(&a(self.game)).unwrap().data;
        let mint = Match::try_deserialize(&mut &d[..]).map(|m| m.mints[owner as usize][slot as usize]).unwrap_or(0) as usize;
        let x = ix(data::Settle { owner, slot }, acc::Settle {
            payer: p(&s.pubkey()), config: self.config, vault: self.vault, game: self.game, from: get_associated_token_address(&self.vault, &self.mints[mint]),
            to: get_associated_token_address(&p(&self.players[to].wallet.pubkey()), &self.mints[mint]), token_program: Token::id(),
        });
        self.send(Base, &[&s], vec![x])
    }
    fn settle_all(&mut self) {
        let d = self.svm.get_account(&a(self.game)).unwrap().data;
        let m = Match::try_deserialize(&mut &d[..]).unwrap();
        for o in 0..2u8 { for s in 0..4u8 {
            if m.paid & (1 << (o * 4 + s)) == 0 {
                let to = m.receives(o, s) as usize;
                assert!(self.settle_one(o, s, 1 - to).is_err(), "paid the wrong player");
                self.settle_one(o, s, to).unwrap();
            }
        } }
        assert!(self.settle_one(0, 0, 0).is_err() && self.settle_one(1, 3, 1).is_err(), "paid twice");
    }
    /// Staked, drawn, delegated and private. P0 stakes mint 0 only; P1 uses all four.
    fn staked() -> Self {
        let mut g = Self::new();
        g.stake(0, [0, 0, 0, 0], 3600).unwrap();
        g.stake(1, [0, 1, 2, 3], 3600).unwrap();
        g.draw().unwrap();
        g.delegate().unwrap();
        g.lock_down(0).unwrap();
        g.lock_down(1).unwrap();
        g
    }
    fn playing() -> Self {
        let mut g = Self::staked();
        g.hide(0, [0, 1, 2, 3]).unwrap();
        g.hide(1, [3, 2, 1, 0]).unwrap();
        g.call(data::Begin {}).unwrap();
        g
    }
    fn reads(&mut self, viewer: Option<Address>, account: Pubkey) -> bool {
        self.svm.set_authorized_user(viewer);
        self.svm.get_account_for(Ephemeral, &a(account)).is_some()
    }
}

fn fails(r: Res, why: &str) {
    let e = r.expect_err(&format!("should have failed: {why}"));
    assert!(e.contains(why), "expected {why}, got {e}");
}

#[test]
fn full_match_to_settlement() {
    let mut g = Game::playing();
    let first = g.state().pointer as usize;
    assert!(first < 2);
    g.turn(0, 1); // miss, swap
    assert_eq!(g.state().pointer as usize, 1 - first);
    g.turn(2, 2); // hit
    let m = g.state();
    assert_eq!((m.pointer as usize, m.closed[first], m.last_slot), (1 - first, 4, [2, 1][first]));
    fails(g.lock(first, 2), "BadDirection");
    g.turn(0, 0); // second hit ends it
    let m = g.state();
    assert_eq!((m.stage, m.winner as usize, m.winnings.count_ones()), (Stage::Finished, 1 - first, 2));
    fails(g.lock(0, 1), "WrongStage");
    assert!(g.settle_one(0, 0, 0).is_err(), "settled while still in the rollup");

    g.finish().unwrap();
    for s in g.secrets {
        let d = g.svm.get_account(&a(s)).unwrap();
        assert_eq!(d.owner, a(ID));
        let s = Secret::try_deserialize(&mut &d.data[..]).unwrap();
        assert_eq!((s.layout, s.dir), ([NONE; 4], NONE), "secrets must be wiped before they become public");
    }
    g.settle_all();
    let (mine, theirs) = (g.dollars(0), g.dollars(1));
    for m in 0..4 { assert_eq!(mine[m] + theirs[m], 100, "tokens created or lost"); assert_eq!(g.balance(g.vault, m), 50 * PER_DOLLAR[m]); }
    // Loser hid [$5,$3,$2,$1] or [$1,$2,$3,$5] as up,right,down,left and lost "down" then "up".
    let won: u64 = g.dollars(1 - first).iter().sum::<u64>() - 200;
    assert_eq!(won, [2 + 5, 3 + 1][first]);
}

#[test]
fn secrets_are_private() {
    let mut g = Game::playing();
    let (s, w, secrets) = ([0, 1].map(|i| g.session(i).pubkey()), [0, 1].map(|i| g.wallet(i).pubkey()), g.secrets);
    for i in 0..2 {
        assert!(g.reads(Some(s[i]), secrets[i]) && g.reads(Some(w[i]), secrets[i]), "a player reads their own");
        for other in [Some(s[1 - i]), Some(w[1 - i]), Some(Keypair::new().pubkey()), None] {
            assert!(!g.reads(other, secrets[i]), "someone else read a secret");
        }
    }
}

#[test]
fn nothing_secret_is_stored_before_the_account_is_private() {
    let mut g = Game::new();
    g.stake(0, [0; 4], 3600).unwrap();
    g.stake(1, [1; 4], 3600).unwrap();
    g.draw().unwrap();
    g.delegate().unwrap();
    fails(g.hide(0, [0, 1, 2, 3]), "NotPrivate");
}

#[test]
fn cheating_is_refused() {
    let mut g = Game::staked();
    fails(g.hide(0, [0, 0, 1, 2]), "BadLayout");
    fails(g.call(data::Begin {}), "NotLocked");
    g.hide(0, [0, 1, 2, 3]).unwrap();
    fails(g.hide(0, [3, 2, 1, 0]), "AlreadyLocked");
    g.hide(1, [3, 2, 1, 0]).unwrap();
    g.call(data::Begin {}).unwrap();

    // Moving for the other player, with or without their session token.
    let s0 = g.session(0);
    let mut x = g.move_ix(1, &s0, 0);
    assert!(g.send(Ephemeral, &[&s0], vec![x]).is_err());
    let mut accounts = g.play(1, &s0);
    accounts.session_token = None;
    x = ix(data::LockMove { turn: 0, dir: 0 }, accounts);
    assert!(g.send(Ephemeral, &[&s0], vec![x]).is_err());

    g.lock(1, 0).unwrap();
    fails(g.lock(1, 1), "AlreadyLocked");
    fails(g.call(data::Reveal {}), "NotLocked");
    // Second player previewing the result: lock and reveal in one transaction.
    let both = vec![g.move_ix(0, &s0, 0), g.referee(&s0, data::Reveal {})];
    fails(g.send(Ephemeral, &[&s0], both), "TooSoon");
    fails(g.call(data::ClaimTimeout {}), "TimeLeft");
    fails(g.finish(), "WrongStage");
    g.lock(0, 0).unwrap();
    g.pass(1);
    g.call(data::Reveal {}).unwrap();
}

#[test]
fn quitting_costs_the_best_two() {
    let mut g = Game::playing();
    g.lock(0, 0).unwrap();
    g.pass(36);
    fails(g.lock(1, 0), "TimeUp");
    g.call(data::ClaimTimeout {}).unwrap();
    g.finish().unwrap();
    g.settle_all();
    assert_eq!(g.dollars(1), [45, 47, 50, 50]);
    assert_eq!(g.dollars(0), [55, 53, 50, 50]);
}

#[test]
fn both_quitting_is_a_draw() {
    let mut g = Game::playing();
    g.pass(36);
    g.call(data::ClaimTimeout {}).unwrap();
    g.finish().unwrap();
    g.settle_all();
    assert_eq!((g.dollars(0), g.dollars(1)), (vec![50; 4], vec![50; 4]));
}

#[test]
fn not_hiding_voids_the_match() {
    let mut g = Game::staked();
    g.hide(0, [0, 1, 2, 3]).unwrap();
    g.pass(121);
    g.call(data::ClaimTimeout {}).unwrap();
    g.finish().unwrap();
    g.settle_all();
    assert_eq!((g.dollars(0), g.dollars(1)), (vec![50; 4], vec![50; 4]));
}

#[test]
fn cancelling() {
    let cancel = |g: &mut Game, i: usize| {
        let s = g.session(i);
        let x = ix(data::CancelMatch {}, acc::CancelMatch { signer: p(&s.pubkey()), game: g.game });
        g.send(Base, &[&s], vec![x])
    };
    let mut g = Game::new();
    g.stake(0, [0, 1, 2, 3], 3600).unwrap();
    cancel(&mut g, 0).unwrap();
    assert!(g.stake(1, [0; 4], 3600).is_err(), "joined a cancelled match");
    for s in 0..4 { g.settle_one(0, s, 0).unwrap(); }
    assert!(g.settle_one(1, 0, 1).is_err(), "paid out a stake nobody made");
    assert_eq!(g.dollars(0), [50; 4]);

    let mut g = Game::new();
    g.stake(0, [0; 4], 3600).unwrap();
    g.stake(1, [0; 4], 3600).unwrap();
    fails(cancel(&mut g, 1), "TimeLeft");
    g.pass(301);
    cancel(&mut g, 1).unwrap();
    g.settle_all();
    assert_eq!((g.dollars(0), g.dollars(1)), (vec![50; 4], vec![50; 4]));
}

#[test]
fn expired_session_keys_stop_working() {
    let mut g = Game::new();
    g.stake(0, [0; 4], 60).unwrap();
    g.stake(1, [0; 4], 3600).unwrap();
    g.draw().unwrap();
    g.delegate().unwrap();
    g.lock_down(0).unwrap();
    g.pass(61);
    assert!(g.hide(0, [0, 1, 2, 3]).is_err());
    // The wallet itself still can.
    let w = g.wallet(0);
    let mut accounts = g.play(0, &w);
    accounts.session_token = None;
    let x = ix(data::Hide { layout: [0, 1, 2, 3] }, accounts);
    g.send(Ephemeral, &[&w], vec![x]).unwrap();
}

#[test]
fn players_choose_their_values() {
    let mut g = Game::new();
    fails(g.stake_values(0, [0; 4], [0, 1, 1, 1], 3600), "BadStake");
    fails(g.stake_values(0, [0; 4], [38, 1, 1, 1], 3600), "BadStake");
    g.stake_values(0, [0; 4], [20, 10, 5, 5], 3600).unwrap();
    fails(g.stake_values(1, [0, 1, 2, 3], [10, 10, 10, 9], 3600), "BadStake"); // $39, not the same total
    fails(g.stake_values(1, [0, 1, 2, 3], [0, 10, 10, 20], 3600), "BadStake"); // an empty direction
    g.stake_values(1, [0, 1, 2, 3], [1, 1, 1, 37], 3600).unwrap();
    assert_eq!(g.state().values, [[20, 10, 5, 5], [1, 1, 1, 37]]);
    g.draw().unwrap();
    g.delegate().unwrap();
    g.lock_down(0).unwrap();
    g.lock_down(1).unwrap();
    g.hide(0, [0, 1, 2, 3]).unwrap();
    g.hide(1, [3, 2, 1, 0]).unwrap();
    g.call(data::Begin {}).unwrap();
    let first = g.state().pointer as usize;
    g.turn(0, 0);
    g.turn(1, 1);
    let m = g.state();
    assert_eq!((m.stage, m.winner as usize), (Stage::Finished, first));
    g.finish().unwrap();
    g.settle_all();
    // P0 takes P1's up and right: $37 + $1. P1 takes P0's up and right: $20 + $10.
    let won: u64 = g.dollars(first).iter().sum::<u64>() - 200;
    assert_eq!(won, [38, 30][first]);
    let (mine, theirs) = (g.dollars(0), g.dollars(1));
    for m in 0..4 { assert_eq!(mine[m] + theirs[m], 100, "tokens created or lost"); }
}
