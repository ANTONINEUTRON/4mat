use crate::rules::{self, Board, NONE};
use anchor_lang::prelude::*;

pub const CONFIG_SEED: &[u8] = b"config";
pub const VAULT_SEED: &[u8] = b"vault";
pub const MATCH_SEED: &[u8] = b"match";
pub const SECRET_SEED: &[u8] = b"secret";

/// MagicBlock's private (TEE) validator. Hardcoded so nobody can delegate a match to a validator that isn't private.
pub const PRIVATE_VALIDATOR: Pubkey = pubkey!("MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo");

/// Delegation and sign-in happen inside this window too, so it is longer than the 60s players see.
pub const HIDE_SECONDS: i64 = 120;
pub const TURN_SECONDS: i64 = 30;
/// Covers the previous turn's reveal animation.
pub const REVEAL_SECONDS: i64 = 5;
/// After this, a match that never reached the rollup can be called off.
pub const START_SECONDS: i64 = 300;

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub mints: [Pubkey; 4],
    /// Base units worth one dollar, per mint. Fixed test prices.
    pub per_dollar: [u64; 4],
    pub vault_bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy, PartialEq, Eq, Debug)]
pub enum Stage {
    /// Waiting for an opponent.
    Open,
    /// Both staked; waiting for VRF to pick the first Pointer.
    Drawing,
    /// Ready to move to the private rollup.
    Ready,
    /// In the rollup, hiding tokens.
    Hiding,
    Playing,
    /// Over. Stakes can be paid out once the account is back on Solana.
    Finished,
}

/// Public. Holds nothing that a player shouldn't see.
#[account]
#[derive(InitSpace)]
pub struct Match {
    pub id: u64,
    pub players: [Pubkey; 2],
    pub sessions: [Pubkey; 2],
    /// mints[player][slot] = index into Config::mints
    pub mints: [[u8; 4]; 2],
    pub stage: Stage,
    pub deadline: i64,
    pub turn: u8,
    pub pointer: u8,
    pub closed: [u8; 2],
    pub taken: [u8; 2],
    pub last_point: u8,
    pub last_look: u8,
    pub last_slot: u8,
    pub winner: u8,
    /// Loser's slots that go to the winner.
    pub winnings: u8,
    /// One bit per staked slot: player * 4 + slot.
    pub paid: u8,
    /// values[player][slot] = dollars staked in that slot. Kept last so earlier fields keep their offsets.
    pub values: [[u8; 4]; 2],
}

impl Match {
    pub fn board(&self) -> Board {
        Board { turn: self.turn, pointer: self.pointer, closed: self.closed, taken: self.taken, values: self.values }
    }
    pub fn set_board(&mut self, b: Board) {
        self.turn = b.turn;
        self.pointer = b.pointer;
        self.closed = b.closed;
        self.taken = b.taken;
    }
    /// winner = NONE means everything goes back.
    pub fn end(&mut self, winner: u8, winnings: u8) {
        self.stage = Stage::Finished;
        self.winner = winner;
        self.winnings = if winner == NONE { 0 } else { winnings };
    }
    pub fn forfeit(&mut self, quitter: u8) {
        self.end(rules::other(quitter), rules::forfeit_slots(self.taken, quitter, &self.values[quitter as usize]));
    }
    /// Who receives the token `owner` staked in `slot`.
    pub fn receives(&self, owner: u8, slot: u8) -> u8 {
        if self.winner != NONE && self.winner != owner && self.winnings & (1 << slot) != 0 {
            self.winner
        } else {
            owner
        }
    }
}

/// Private: in the rollup, only its player can read it. Carries copies of the turn state so that a
/// move never has to touch the public Match account.
#[account]
#[derive(InitSpace)]
pub struct Secret {
    pub game: Pubkey,
    pub wallet: Pubkey,
    pub session: Pubkey,
    pub index: u8,
    pub playing: bool,
    pub turn: u8,
    pub deadline: i64,
    /// Directions allowed this turn.
    pub open: u8,
    /// layout[direction] = slot
    pub layout: [u8; 4],
    pub dir: u8,
    pub dir_slot: u64,
}

impl Secret {
    pub fn new(game: Pubkey, wallet: Pubkey, session: Pubkey, index: u8) -> Self {
        Self { game, wallet, session, index, playing: false, turn: 0, deadline: 0, open: 0, layout: [NONE; 4], dir: NONE, dir_slot: 0 }
    }
    pub fn hidden(&self) -> bool {
        self.layout[0] != NONE
    }
    pub fn next_turn(&mut self, turn: u8, open: u8, deadline: i64) {
        self.playing = true;
        self.turn = turn;
        self.open = open;
        self.deadline = deadline;
        self.dir = NONE;
        self.dir_slot = 0;
    }
    /// Run before the account returns to Solana, where everything is public.
    pub fn wipe(&mut self) {
        self.playing = false;
        self.layout = [NONE; 4];
        self.dir = NONE;
        self.dir_slot = 0;
        self.open = 0;
    }
}
