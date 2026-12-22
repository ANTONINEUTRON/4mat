use anchor_lang::prelude::*;

#[error_code]
pub enum GameError {
    #[msg("The match is not at the right stage for this.")]
    WrongStage,
    #[msg("You can't play against yourself.")]
    SamePlayer,
    #[msg("Unknown token.")]
    BadToken,
    #[msg("The token accounts don't match the stake.")]
    BadTokenAccounts,
    #[msg("The session key doesn't belong to this player and game.")]
    BadSession,
    #[msg("Use each of the four tokens exactly once.")]
    BadLayout,
    #[msg("That direction is closed or invalid.")]
    BadDirection,
    #[msg("Already locked in.")]
    AlreadyLocked,
    #[msg("Both players must lock in first.")]
    NotLocked,
    #[msg("The reveal must happen after both moves, not alongside them.")]
    TooSoon,
    #[msg("Time is up.")]
    TimeUp,
    #[msg("There is still time left.")]
    TimeLeft,
    #[msg("This account is not private yet.")]
    NotPrivate,
    #[msg("Already paid.")]
    AlreadyPaid,
    #[msg("Each direction needs at least $1, the stake can be at most $40, and both players stake the same total.")]
    BadStake,
}
