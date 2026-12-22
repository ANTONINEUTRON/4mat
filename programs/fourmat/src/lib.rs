//! 4mat. Stakes live on Solana in a program-owned vault. Layouts and moves live in per-player
//! Secret accounts inside MagicBlock's private rollup, and are compared there.

use anchor_lang::prelude::*;
use anchor_spl::associated_token::{get_associated_token_address, AssociatedToken};
use anchor_spl::token::{self, Mint, MintTo, Token, TokenAccount, Transfer};
use ephemeral_rollups_sdk::access_control::instructions::CreateEphemeralPermissionCpi;
use ephemeral_rollups_sdk::access_control::structs::{
    EphemeralMembersArgs, EphemeralPermission, Member, TX_BALANCES_FLAG, TX_LOGS_FLAG, TX_MESSAGE_FLAG,
};
use ephemeral_rollups_sdk::anchor::{commit, delegate, ephemeral, vrf, vrf_callback};
use ephemeral_rollups_sdk::consts::{EPHEMERAL_VAULT_ID, MAGIC_PROGRAM_ID, PERMISSION_PROGRAM_ID};
use ephemeral_rollups_sdk::cpi::DelegateConfig;
use ephemeral_rollups_sdk::ephem::MagicIntentBundleBuilder;
use ephemeral_rollups_sdk::vrf::{
    consts::{program_identity_pubkey, DEFAULT_QUEUE},
    instructions::{create_request_randomness_ix_const, RequestRandomnessParams},
    types::SerializableAccountMeta,
};
use session_keys::{session_auth_or, Session, SessionError, SessionTokenV2};

pub mod error;
pub mod rules;
pub mod state;

use error::GameError;
use rules::NONE;
use state::*;

declare_id!("D6fPEtLxiovTSJMFpxvg6gai19zX3Xtq6R7MBc3vdMr3");

/// Signs our VRF requests.
const PROGRAM_IDENTITY: Pubkey = program_identity_pubkey(&ID);

/// Dollars of each test token per faucet call.
const FAUCET_DOLLARS: u64 = 50;

#[ephemeral]
#[program]
pub mod fourmat {
    use super::*;

    // ---------- Solana: setup ----------

    /// Once per deployment. Remaining accounts: the four test mints, whose mint authority is the vault PDA.
    pub fn init_config(ctx: Context<InitConfig>, per_dollar: [u64; 4]) -> Result<()> {
        require!(ctx.remaining_accounts.len() == 4, GameError::BadToken);
        let vault = ctx.accounts.vault.key();
        let mut mints = [Pubkey::default(); 4];
        for (i, info) in ctx.remaining_accounts.iter().enumerate() {
            let mint: Account<Mint> = Account::try_from(info)?;
            require!(mint.mint_authority.contains(&vault), GameError::BadToken);
            require!(per_dollar[i] > 0 && !mints.contains(&info.key()), GameError::BadToken);
            mints[i] = info.key();
        }
        ctx.accounts.config.set_inner(Config {
            admin: ctx.accounts.admin.key(),
            mints,
            per_dollar,
            vault_bump: ctx.bumps.vault,
        });
        Ok(())
    }

    /// Free test tokens, for anyone.
    pub fn faucet(ctx: Context<Faucet>, mint_index: u8) -> Result<()> {
        let c = &ctx.accounts.config;
        let i = mint_index as usize;
        require!(i < 4 && c.mints[i] == ctx.accounts.mint.key(), GameError::BadToken);
        token::mint_to(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                MintTo {
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.to.to_account_info(),
                    authority: ctx.accounts.vault.to_account_info(),
                },
                &[&[VAULT_SEED, &[c.vault_bump]]],
            ),
            FAUCET_DOLLARS.checked_mul(c.per_dollar[i]).ok_or(GameError::BadToken)?,
        )
    }

    /// `mints[slot]` picks each slot's token and `values[slot]` its worth in dollars (the player's choice, see rules).
    /// Remaining accounts: [player's account, vault's account] per distinct mint, lowest index first.
    pub fn create_match<'info>(ctx: Context<'info, CreateMatch<'info>>, id: u64, mints: [u8; 4], values: [u8; 4]) -> Result<()> {
        require!(rules::is_stake(&values), GameError::BadStake);
        let session = session_for(&ctx.accounts.session_token, &ctx.accounts.player.key())?;
        stake(&ctx.accounts.config, &ctx.accounts.player, &ctx.accounts.token_program, &mints, &values, ctx.remaining_accounts)?;
        let key = ctx.accounts.game.key();
        let player = ctx.accounts.player.key();
        ctx.accounts.game.set_inner(Match {
            id,
            players: [player, Pubkey::default()],
            sessions: [session, Pubkey::default()],
            mints: [mints, [0; 4]],
            stage: Stage::Open,
            deadline: 0,
            turn: 0,
            pointer: NONE,
            closed: [0; 2],
            taken: [0; 2],
            last_point: NONE,
            last_look: NONE,
            last_slot: NONE,
            winner: NONE,
            winnings: 0,
            paid: 0,
            values: [values, [0; 4]],
        });
        ctx.accounts.secret.set_inner(Secret::new(key, player, session, 0));
        fund_permission(&ctx.accounts.player, &ctx.accounts.secret.to_account_info(), &ctx.accounts.system_program)
    }

    /// The same total as the first player, split however this player likes.
    pub fn join_match<'info>(ctx: Context<'info, JoinMatch<'info>>, mints: [u8; 4], values: [u8; 4]) -> Result<()> {
        let player = ctx.accounts.player.key();
        require!(ctx.accounts.game.stage == Stage::Open, GameError::WrongStage);
        require!(rules::is_stake(&values) && rules::total(&values) == rules::total(&ctx.accounts.game.values[0]), GameError::BadStake);
        require!(ctx.accounts.game.players[0] != player, GameError::SamePlayer);
        let session = session_for(&ctx.accounts.session_token, &player)?;
        require!(ctx.accounts.game.sessions[0] != session, GameError::BadSession);
        stake(&ctx.accounts.config, &ctx.accounts.player, &ctx.accounts.token_program, &mints, &values, ctx.remaining_accounts)?;
        let key = ctx.accounts.game.key();
        let g = &mut ctx.accounts.game;
        g.values[1] = values;
        g.players[1] = player;
        g.sessions[1] = session;
        g.mints[1] = mints;
        g.stage = Stage::Drawing;
        g.deadline = now()? + START_SECONDS;
        ctx.accounts.secret.set_inner(Secret::new(key, player, session, 1));
        fund_permission(&ctx.accounts.player, &ctx.accounts.secret.to_account_info(), &ctx.accounts.system_program)
    }

    /// Call off a match that nobody joined, or that never made it into the rollup. Stakes go back through `settle`.
    pub fn cancel_match(ctx: Context<CancelMatch>) -> Result<()> {
        let g = &mut ctx.accounts.game;
        let who = ctx.accounts.signer.key();
        let seat = (0..2).find(|i| g.players[*i] == who || g.sessions[*i] == who);
        match g.stage {
            Stage::Open => require!(seat == Some(0), GameError::WrongStage),
            Stage::Drawing | Stage::Ready => {
                require!(seat.is_some(), GameError::WrongStage);
                require!(now()? > g.deadline, GameError::TimeLeft);
            }
            _ => return err!(GameError::WrongStage),
        }
        if g.stage == Stage::Open {
            g.paid = 0b1111_0000; // the empty seat staked nothing
        }
        g.end(NONE, 0);
        Ok(())
    }

    // ---------- Solana: start ----------

    pub fn request_first_pointer(ctx: Context<RequestFirstPointer>) -> Result<()> {
        require!(ctx.accounts.game.stage == Stage::Drawing, GameError::WrongStage);
        let params = RequestRandomnessParams {
            payer: ctx.accounts.payer.key(),
            oracle_queue: ctx.accounts.oracle_queue.key(),
            callback_program_id: ID,
            callback_discriminator: instruction::SetFirstPointer::DISCRIMINATOR.to_vec(),
            caller_seed: ctx.accounts.game.key().to_bytes(),
            accounts_metas: Some(vec![SerializableAccountMeta {
                pubkey: ctx.accounts.game.key(),
                is_signer: false,
                is_writable: true,
            }]),
            ..Default::default()
        };
        let ix = create_request_randomness_ix_const(params, PROGRAM_IDENTITY);
        ctx.accounts.invoke_signed_vrf(&ctx.accounts.payer.to_account_info(), &ix)?;
        Ok(())
    }

    /// Called by the VRF oracle only; `#[vrf_callback]` checks its signature.
    pub fn set_first_pointer(ctx: Context<SetFirstPointer>, randomness: [u8; 32]) -> Result<()> {
        let g = &mut ctx.accounts.game;
        require!(g.stage == Stage::Drawing, GameError::WrongStage); // first answer wins
        g.pointer = randomness[0] & 1;
        g.stage = Stage::Ready;
        Ok(())
    }

    /// Both Secrets go first; `delegate_match` then closes the door behind them.
    pub fn delegate_secret(ctx: Context<DelegateSecret>, index: u8) -> Result<()> {
        let g = &ctx.accounts.game;
        require!(g.stage == Stage::Ready && index < 2, GameError::WrongStage);
        let game = g.key();
        edit(&ctx.accounts.secret, |s: &mut Secret| {
            s.deadline = now()? + HIDE_SECONDS;
            Ok(())
        })?;
        ctx.accounts.delegate_secret(&ctx.accounts.payer, &[SECRET_SEED, game.as_ref(), &[index]], private_rollup())?;
        Ok(())
    }

    pub fn delegate_match(ctx: Context<DelegateMatch>, id: u64) -> Result<()> {
        for s in [&ctx.accounts.secret0, &ctx.accounts.secret1] {
            require_keys_eq!(*s.owner, ephemeral_rollups_sdk::consts::DELEGATION_PROGRAM_ID, GameError::WrongStage);
        }
        edit(&ctx.accounts.game, |g: &mut Match| {
            require!(g.stage == Stage::Ready, GameError::WrongStage);
            g.stage = Stage::Hiding;
            g.deadline = now()? + HIDE_SECONDS;
            Ok(())
        })?;
        ctx.accounts.delegate_game(&ctx.accounts.payer, &[MATCH_SEED, &id.to_le_bytes()], private_rollup())?;
        Ok(())
    }

    // ---------- Private rollup ----------

    /// Makes a Secret readable by its own player only. Anyone may call it, because nobody can choose the readers.
    pub fn init_secret_permission(ctx: Context<InitSecretPermission>) -> Result<()> {
        if ctx.accounts.permission.lamports() > 0 {
            return Ok(());
        }
        let s = &ctx.accounts.secret;
        let member = |pubkey| Member { flags: TX_LOGS_FLAG | TX_MESSAGE_FLAG | TX_BALANCES_FLAG, pubkey };
        let (game, index) = (s.game, [s.index]);
        let args = EphemeralMembersArgs { is_private: true, members: vec![member(s.wallet), member(s.session)] };
        CreateEphemeralPermissionCpi {
            payer: s.to_account_info(),
            permissioned_account: s.to_account_info(),
            permission: ctx.accounts.permission.to_account_info(),
            vault: ctx.accounts.ephemeral_vault.to_account_info(),
            magic_program: ctx.accounts.magic_program.to_account_info(),
            permission_program: ctx.accounts.permission_program.to_account_info(),
            args,
        }
        .invoke_signed(&[&[SECRET_SEED, game.as_ref(), &index, &[ctx.bumps.secret]]])?;
        Ok(())
    }

    #[session_auth_or(ctx.accounts.secret.wallet == ctx.accounts.signer.key(), SessionError::InvalidToken)]
    pub fn hide(ctx: Context<Play>, layout: [u8; 4]) -> Result<()> {
        require_private(&ctx.accounts.permission, &ctx.accounts.secret)?;
        let s = &mut ctx.accounts.secret;
        require!(!s.hidden(), GameError::AlreadyLocked);
        require!(now()? <= s.deadline, GameError::TimeUp);
        require!(rules::is_layout(&layout), GameError::BadLayout);
        s.layout = layout;
        Ok(())
    }

    /// Once both players have hidden their tokens, start the first turn.
    pub fn begin(ctx: Context<Referee>) -> Result<()> {
        let r = ctx.accounts;
        require!(r.game.stage == Stage::Hiding, GameError::WrongStage);
        require!(r.secret0.hidden() && r.secret1.hidden(), GameError::NotLocked);
        r.game.stage = Stage::Playing;
        next_turn(r)
    }

    /// Lock this turn's direction: where to point, or where to look. Touches no public game account.
    #[session_auth_or(ctx.accounts.secret.wallet == ctx.accounts.signer.key(), SessionError::InvalidToken)]
    pub fn lock_move(ctx: Context<Play>, turn: u8, dir: u8) -> Result<()> {
        require_private(&ctx.accounts.permission, &ctx.accounts.secret)?;
        let clock = Clock::get()?;
        let s = &mut ctx.accounts.secret;
        require!(s.playing && s.turn == turn, GameError::WrongStage);
        require!(s.dir == NONE, GameError::AlreadyLocked);
        require!(clock.unix_timestamp <= s.deadline, GameError::TimeUp);
        require!(dir < 4 && s.open & (1 << dir) != 0, GameError::BadDirection);
        s.dir = dir;
        s.dir_slot = clock.slot;
        Ok(())
    }

    /// Compare the two moves and publish them.
    /// Must run in a later slot than both: otherwise the second player could simulate
    /// "lock + reveal" in each direction and pick the one they like.
    pub fn reveal(ctx: Context<Referee>) -> Result<()> {
        let r = ctx.accounts;
        require!(r.game.stage == Stage::Playing, GameError::WrongStage);
        require!(r.secret0.dir != NONE && r.secret1.dir != NONE, GameError::NotLocked);
        require!(Clock::get()?.slot > r.secret0.dir_slot.max(r.secret1.dir_slot), GameError::TooSoon);

        let mut board = r.game.board();
        let (pointer, looker) = if board.pointer == 0 { (&r.secret0, &r.secret1) } else { (&r.secret1, &r.secret0) };
        let (point, look) = (pointer.dir, looker.dir);
        let turn = rules::play_turn(&mut board, &looker.layout, point, look).ok_or(GameError::BadDirection)?;
        let g = &mut r.game;
        g.set_board(board);
        g.last_point = point;
        g.last_look = look;
        g.last_slot = turn.slot;
        if turn.over {
            let won = if turn.winner == NONE { 0 } else { board.taken[turn.winner as usize] };
            g.end(turn.winner, won);
            return Ok(());
        }
        next_turn(r)
    }

    /// Nobody can stall: one player missing forfeits, both missing is a draw, and an unfinished setup is void.
    pub fn claim_timeout(ctx: Context<Referee>) -> Result<()> {
        let r = ctx.accounts;
        require!(now()? > r.game.deadline, GameError::TimeLeft);
        let ready = match r.game.stage {
            Stage::Hiding => [r.secret0.hidden(), r.secret1.hidden()],
            Stage::Playing => [r.secret0.dir != NONE, r.secret1.dir != NONE],
            _ => return err!(GameError::WrongStage),
        };
        require!(ready != [true, true], GameError::TimeUp); // begin / reveal still applies
        match (r.game.stage, ready) {
            (Stage::Playing, [true, false]) => r.game.forfeit(1),
            (Stage::Playing, [false, true]) => r.game.forfeit(0),
            _ => r.game.end(NONE, 0),
        }
        Ok(())
    }

    /// Send the result back to Solana. Secrets are wiped first: whatever is committed becomes public.
    pub fn finish(ctx: Context<Finish>) -> Result<()> {
        let a = ctx.accounts;
        require!(a.game.stage == Stage::Finished, GameError::WrongStage);
        a.secret0.wipe();
        a.secret1.wipe();
        a.secret0.exit(&ID)?;
        a.secret1.exit(&ID)?;
        MagicIntentBundleBuilder::new(a.payer.to_account_info(), a.magic_context.to_account_info(), a.magic_program.to_account_info())
            .commit_and_undelegate(&[a.game.to_account_info(), a.secret0.to_account_info(), a.secret1.to_account_info()])
            .build_and_invoke()?;
        Ok(())
    }

    // ---------- Solana: end ----------

    /// Pay out one staked token. Anyone can call it; the recipient is fixed by the result.
    /// While the match is in the rollup this fails, because the account isn't owned by this program.
    pub fn settle(ctx: Context<Settle>, owner: u8, slot: u8) -> Result<()> {
        require!(owner < 2 && slot < 4, GameError::BadToken);
        let g = &mut ctx.accounts.game;
        require!(g.stage == Stage::Finished, GameError::WrongStage);
        let bit = 1u8 << (owner * 4 + slot);
        require!(g.paid & bit == 0, GameError::AlreadyPaid);
        g.paid |= bit;

        let c = &ctx.accounts.config;
        let m = g.mints[owner as usize][slot as usize] as usize;
        let recipient = g.players[g.receives(owner, slot) as usize];
        require_keys_eq!(ctx.accounts.from.key(), get_associated_token_address(&ctx.accounts.vault.key(), &c.mints[m]), GameError::BadTokenAccounts);
        require_keys_eq!(ctx.accounts.to.owner, recipient, GameError::BadTokenAccounts);
        #[allow(deprecated)]
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                Transfer {
                    from: ctx.accounts.from.to_account_info(),
                    to: ctx.accounts.to.to_account_info(),
                    authority: ctx.accounts.vault.to_account_info(),
                },
                &[&[VAULT_SEED, &[c.vault_bump]]],
            ),
            amount(c, m, g.values[owner as usize][slot as usize])?,
        )
    }
}

// ---------- helpers ----------

fn now() -> Result<i64> {
    Ok(Clock::get()?.unix_timestamp)
}

fn private_rollup() -> DelegateConfig {
    DelegateConfig { validator: Some(PRIVATE_VALIDATOR), ..Default::default() }
}

fn amount(c: &Config, mint: usize, dollars: u8) -> Result<u64> {
    c.per_dollar[mint].checked_mul(dollars as u64).ok_or(GameError::BadToken.into())
}

/// Change an account that is about to be delegated, and so is passed unchecked.
fn edit<T: AccountSerialize + AccountDeserialize>(info: &AccountInfo, f: impl FnOnce(&mut T) -> Result<()>) -> Result<()> {
    require_keys_eq!(*info.owner, ID, GameError::WrongStage);
    let mut data = info.try_borrow_mut_data()?;
    let mut value = T::try_deserialize(&mut &data[..])?;
    f(&mut value)?;
    value.try_serialize(&mut &mut data[..])
}

/// The session token must come from MagicBlock's program (checked by its type), for this wallet and this game.
fn session_for(t: &SessionTokenV2, player: &Pubkey) -> Result<Pubkey> {
    require!(t.authority == *player && t.target_program == ID && !t.is_expired()?, GameError::BadSession);
    Ok(t.session_signer)
}

fn fund_permission<'info>(from: &Signer<'info>, to: &AccountInfo<'info>, system: &Program<'info, System>) -> Result<()> {
    let lamports = ephemeral_rollups_sdk::ephemeral_accounts::rent(EphemeralPermission::size_of(2) as u32);
    anchor_lang::system_program::transfer(
        CpiContext::new(system.key(), anchor_lang::system_program::Transfer { from: from.to_account_info(), to: to.clone() }),
        lamports,
    )
}

fn stake<'info>(c: &Account<'info, Config>, player: &Signer<'info>, token_program: &Program<'info, Token>, mints: &[u8; 4], values: &[u8; 4], rest: &[AccountInfo<'info>]) -> Result<()> {
    let mut totals = [0u64; 4];
    for (slot, m) in mints.iter().enumerate() {
        let m = *m as usize;
        require!(m < 4, GameError::BadToken);
        totals[m] = totals[m].checked_add(amount(c, m, values[slot])?).ok_or(GameError::BadToken)?;
    }
    let vault = Pubkey::create_program_address(&[VAULT_SEED, &[c.vault_bump]], &ID).map_err(|_| GameError::BadTokenAccounts)?;
    let mut pairs = rest.chunks_exact(2);
    for m in (0..4).filter(|m| totals[*m] > 0) {
        let pair = pairs.next().ok_or(GameError::BadTokenAccounts)?;
        require_keys_eq!(pair[1].key(), get_associated_token_address(&vault, &c.mints[m]), GameError::BadTokenAccounts);
        #[allow(deprecated)]
        token::transfer(
            CpiContext::new(token_program.key(), Transfer { from: pair[0].clone(), to: pair[1].clone(), authority: player.to_account_info() }),
            totals[m],
        )?;
    }
    Ok(())
}

/// Refuse to store anything secret in an account that others could read.
fn require_private(permission: &AccountInfo, secret: &Account<Secret>) -> Result<()> {
    require_keys_eq!(*permission.owner, PERMISSION_PROGRAM_ID, GameError::NotPrivate);
    let data = permission.try_borrow_data()?;
    let p = EphemeralPermission::from_bytes(&data).map_err(|_| GameError::NotPrivate)?;
    require!(p.private && p.permissioned_account == secret.key(), GameError::NotPrivate);
    Ok(())
}

fn next_turn(r: &mut Referee) -> Result<()> {
    let g = &mut r.game;
    g.deadline = now()? + REVEAL_SECONDS + TURN_SECONDS;
    let open = rules::open_dirs(g.closed[rules::other(g.pointer) as usize]);
    r.secret0.next_turn(g.turn, open, g.deadline);
    r.secret1.next_turn(g.turn, open, g.deadline);
    Ok(())
}

// ---------- accounts ----------

#[derive(Accounts)]
pub struct InitConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, Config>,
    /// CHECK: PDA that owns the vault token accounts and the test mints.
    #[account(seeds = [VAULT_SEED], bump)]
    pub vault: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Faucet<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, Config>,
    /// CHECK: mint authority PDA.
    #[account(seeds = [VAULT_SEED], bump = config.vault_bump)]
    pub vault: UncheckedAccount<'info>,
    #[account(mut)]
    pub mint: Account<'info, Mint>,
    /// CHECK: any wallet may receive test tokens.
    pub wallet: UncheckedAccount<'info>,
    #[account(init_if_needed, payer = payer, associated_token::mint = mint, associated_token::authority = wallet)]
    pub to: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(id: u64)]
pub struct CreateMatch<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(init, payer = player, space = 8 + Match::INIT_SPACE, seeds = [MATCH_SEED, &id.to_le_bytes()], bump)]
    pub game: Box<Account<'info, Match>>,
    #[account(init, payer = player, space = 8 + Secret::INIT_SPACE, seeds = [SECRET_SEED, game.key().as_ref(), &[0]], bump)]
    pub secret: Box<Account<'info, Secret>>,
    pub session_token: Box<Account<'info, SessionTokenV2>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct JoinMatch<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MATCH_SEED, &game.id.to_le_bytes()], bump)]
    pub game: Box<Account<'info, Match>>,
    #[account(init, payer = player, space = 8 + Secret::INIT_SPACE, seeds = [SECRET_SEED, game.key().as_ref(), &[1]], bump)]
    pub secret: Box<Account<'info, Secret>>,
    pub session_token: Box<Account<'info, SessionTokenV2>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CancelMatch<'info> {
    pub signer: Signer<'info>,
    #[account(mut, seeds = [MATCH_SEED, &game.id.to_le_bytes()], bump)]
    pub game: Account<'info, Match>,
}

#[vrf]
#[derive(Accounts)]
pub struct RequestFirstPointer<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(seeds = [MATCH_SEED, &game.id.to_le_bytes()], bump)]
    pub game: Account<'info, Match>,
    /// CHECK: the Solana queue. The rollup's queue is a different account.
    #[account(mut, address = DEFAULT_QUEUE)]
    pub oracle_queue: UncheckedAccount<'info>,
}

#[vrf_callback]
#[derive(Accounts)]
pub struct SetFirstPointer<'info> {
    #[account(mut)]
    pub game: Account<'info, Match>,
}

#[delegate]
#[derive(Accounts)]
#[instruction(index: u8)]
pub struct DelegateSecret<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(seeds = [MATCH_SEED, &game.id.to_le_bytes()], bump)]
    pub game: Account<'info, Match>,
    /// CHECK: seeds checked here, contents in the handler.
    #[account(mut, del, seeds = [SECRET_SEED, game.key().as_ref(), &[index]], bump)]
    pub secret: UncheckedAccount<'info>,
}

#[delegate]
#[derive(Accounts)]
#[instruction(id: u64)]
pub struct DelegateMatch<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    /// CHECK: seeds checked here, contents in the handler.
    #[account(mut, del, seeds = [MATCH_SEED, &id.to_le_bytes()], bump)]
    pub game: UncheckedAccount<'info>,
    /// CHECK: owner checked in the handler.
    #[account(seeds = [SECRET_SEED, game.key().as_ref(), &[0]], bump)]
    pub secret0: UncheckedAccount<'info>,
    /// CHECK: owner checked in the handler.
    #[account(seeds = [SECRET_SEED, game.key().as_ref(), &[1]], bump)]
    pub secret1: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct InitSecretPermission<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [SECRET_SEED, secret.game.as_ref(), &[secret.index]], bump)]
    pub secret: Account<'info, Secret>,
    /// CHECK: derived and checked by the permission program.
    #[account(mut)]
    pub permission: UncheckedAccount<'info>,
    /// CHECK: fixed address.
    #[account(address = PERMISSION_PROGRAM_ID)]
    pub permission_program: UncheckedAccount<'info>,
    /// CHECK: fixed address.
    #[account(mut, address = EPHEMERAL_VAULT_ID)]
    pub ephemeral_vault: UncheckedAccount<'info>,
    /// CHECK: fixed address.
    #[account(address = MAGIC_PROGRAM_ID)]
    pub magic_program: UncheckedAccount<'info>,
}

/// A player acting on their own Secret, signed by their session key or their wallet.
#[derive(Accounts, Session)]
pub struct Play<'info> {
    #[account(mut)]
    pub signer: Signer<'info>,
    #[account(mut, seeds = [SECRET_SEED, secret.game.as_ref(), &[secret.index]], bump)]
    pub secret: Account<'info, Secret>,
    /// CHECK: owner and contents checked by `require_private`.
    pub permission: UncheckedAccount<'info>,
    #[session(signer = signer, authority = secret.wallet)]
    pub session_token: Option<Account<'info, SessionTokenV2>>,
}

/// Steps anyone may trigger, because the accounts decide the outcome.
#[derive(Accounts)]
pub struct Referee<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [MATCH_SEED, &game.id.to_le_bytes()], bump)]
    pub game: Box<Account<'info, Match>>,
    #[account(mut, seeds = [SECRET_SEED, game.key().as_ref(), &[0]], bump)]
    pub secret0: Box<Account<'info, Secret>>,
    #[account(mut, seeds = [SECRET_SEED, game.key().as_ref(), &[1]], bump)]
    pub secret1: Box<Account<'info, Secret>>,
}

#[commit]
#[derive(Accounts)]
pub struct Finish<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [MATCH_SEED, &game.id.to_le_bytes()], bump)]
    pub game: Box<Account<'info, Match>>,
    #[account(mut, seeds = [SECRET_SEED, game.key().as_ref(), &[0]], bump)]
    pub secret0: Box<Account<'info, Secret>>,
    #[account(mut, seeds = [SECRET_SEED, game.key().as_ref(), &[1]], bump)]
    pub secret1: Box<Account<'info, Secret>>,
}

#[derive(Accounts)]
pub struct Settle<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump)]
    pub config: Box<Account<'info, Config>>,
    /// CHECK: PDA that owns the vault token accounts.
    #[account(seeds = [VAULT_SEED], bump = config.vault_bump)]
    pub vault: UncheckedAccount<'info>,
    #[account(mut, seeds = [MATCH_SEED, &game.id.to_le_bytes()], bump)]
    pub game: Box<Account<'info, Match>>,
    #[account(mut)]
    pub from: Box<Account<'info, TokenAccount>>,
    #[account(mut)]
    pub to: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}
