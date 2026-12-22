//! Pure game rules, with no Solana types. app/src/engine/rules.ts must behave identically:
//! both are checked against shared/rules-cases.json.
//!
//! Directions: 0 up, 1 right, 2 down, 3 left. Each player stakes four slots; values[p][slot] is that slot's worth in
//! dollars, chosen by the player: at least MIN_SLOT each, at most MAX_TOTAL in all, and both players stake the same total.

pub const MIN_SLOT: u8 = 1;
pub const MAX_TOTAL: u64 = 40;
pub const MAX_TURNS: u8 = 10;
pub const HITS_TO_WIN: u32 = 2;
/// "No direction" / "no slot" / "no player".
pub const NONE: u8 = 255;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Board {
    pub turn: u8,
    pub pointer: u8,
    /// closed[p]: directions already taken on p's own board
    pub closed: [u8; 2],
    /// taken[p]: opponent slots captured by p
    pub taken: [u8; 2],
    /// values[p][slot]: dollars p staked in that slot
    pub values: [[u8; 4]; 2],
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Turn {
    pub slot: u8,
    pub over: bool,
    pub winner: u8,
}

pub fn other(p: u8) -> u8 {
    1 - p
}

/// Dollars in the slots of `mask`, valued by their owner's stake.
pub fn value(mask: u8, values: &[u8; 4]) -> u64 {
    (0..4).filter(|s| mask & (1 << s) != 0).map(|s| values[s] as u64).sum()
}

pub fn total(values: &[u8; 4]) -> u64 {
    values.iter().map(|v| *v as u64).sum()
}

/// Every slot holds at least MIN_SLOT, and the whole stake is at most MAX_TOTAL.
pub fn is_stake(values: &[u8; 4]) -> bool {
    values.iter().all(|v| *v >= MIN_SLOT) && total(values) <= MAX_TOTAL
}

pub fn open_dirs(closed: u8) -> u8 {
    !closed & 0b1111
}

/// Each slot used exactly once.
pub fn is_layout(l: &[u8; 4]) -> bool {
    l.iter().all(|s| *s < 4) && l.iter().fold(0u8, |m, s| m | 1 << s) == 0b1111
}

/// Returns None if a direction is invalid or closed.
pub fn play_turn(b: &mut Board, looker_layout: &[u8; 4], point: u8, look: u8) -> Option<Turn> {
    let looker = other(b.pointer);
    let open = open_dirs(b.closed[looker as usize]);
    if point > 3 || look > 3 || open & (1 << point) == 0 || open & (1 << look) == 0 {
        return None;
    }
    let hit = point == look;
    let pointer = b.pointer;
    let slot = if hit { looker_layout[look as usize] } else { NONE };
    if hit {
        b.closed[looker as usize] |= 1 << look;
        b.taken[pointer as usize] |= 1 << slot;
    } else {
        b.pointer = looker;
    }
    b.turn += 1;

    let (over, winner) = if b.taken[pointer as usize].count_ones() >= HITS_TO_WIN {
        (true, pointer)
    } else if b.turn >= MAX_TURNS {
        // What player 0 took is player 1's stake, and the other way round.
        let (a, c) = (value(b.taken[0], &b.values[1]), value(b.taken[1], &b.values[0]));
        (true, if a == c { NONE } else { (a < c) as u8 })
    } else {
        (false, NONE)
    };
    Some(Turn { slot, over, winner })
}

/// Slots the opponent keeps when `quitter` drops out: what they took, topped up to two with the quitter's most
/// valuable slots left (the lower slot first on a tie).
pub fn forfeit_slots(taken: [u8; 2], quitter: u8, quitter_values: &[u8; 4]) -> u8 {
    let mut keeps = taken[other(quitter) as usize];
    let mut order = [0u8, 1, 2, 3];
    order.sort_by(|a, b| quitter_values[*b as usize].cmp(&quitter_values[*a as usize]).then(a.cmp(b)));
    for s in order {
        if keeps.count_ones() >= HITS_TO_WIN {
            break;
        }
        keeps |= 1 << s;
    }
    keeps
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn cases() -> Value {
        serde_json::from_str(include_str!("../../../shared/rules-cases.json")).unwrap()
    }
    fn byte(v: &Value) -> u8 {
        v.as_i64().map(|n| if n < 0 { NONE } else { n as u8 }).unwrap()
    }
    fn mask(v: &Value) -> u8 {
        v.as_array().unwrap().iter().fold(0, |m, s| m | 1 << byte(s))
    }
    fn layout(v: &Value) -> [u8; 4] {
        std::array::from_fn(|i| byte(&v[i]))
    }
    /// Cases without values use the classic $5/$3/$2/$1.
    fn values(v: &Value) -> [[u8; 4]; 2] {
        if v.is_null() { [[5, 3, 2, 1]; 2] } else { [layout(&v[0]), layout(&v[1])] }
    }

    #[test]
    fn shared_cases() {
        for c in cases()["cases"].as_array().unwrap() {
            let name = c["name"].as_str().unwrap();
            let layouts = [layout(&c["layouts"][0]), layout(&c["layouts"][1])];
            let mut b = Board { turn: 0, pointer: byte(&c["first"]), closed: [0; 2], taken: [0; 2], values: values(&c["values"]) };
            let mut last = None;
            for t in c["turns"].as_array().unwrap() {
                let looker = other(b.pointer) as usize;
                last = play_turn(&mut b, &layouts[looker], byte(&t[0]), byte(&t[1]));
                assert!(last.is_some(), "{name}");
            }
            let last = last.unwrap();
            assert_eq!(b.pointer, byte(&c["pointer"]), "{name}");
            assert_eq!(b.closed, [byte(&c["closed"][0]), byte(&c["closed"][1])], "{name}");
            assert_eq!(last.over, c["over"].as_bool().unwrap(), "{name}");
            assert_eq!(last.winner, byte(&c["winner"]), "{name}");
            assert_eq!([value(b.taken[0], &b.values[1]), value(b.taken[1], &b.values[0])].map(|v| v as u8), [byte(&c["won"][0]), byte(&c["won"][1])], "{name}");
        }
    }

    #[test]
    fn shared_forfeits() {
        for f in cases()["forfeits"].as_array().unwrap() {
            let taken = [mask(&f["taken"][0]), mask(&f["taken"][1])];
            let quitter = byte(&f["quitter"]);
            let v = if f["values"].is_null() { [5, 3, 2, 1] } else { layout(&f["values"]) };
            assert_eq!(forfeit_slots(taken, quitter, &v), mask(&f["keeps"]), "{}", f["name"]);
        }
    }

    #[test]
    fn refuses_bad_input() {
        let mut b = Board { turn: 1, pointer: 0, closed: [0, 1], taken: [1, 0], values: [[5, 3, 2, 1]; 2] };
        let before = b;
        for (p, l) in [(0, 1), (1, 0), (4, 1), (1, NONE)] {
            assert_eq!(play_turn(&mut b, &[0, 1, 2, 3], p, l), None);
        }
        assert_eq!(b, before);
        assert!(is_layout(&[3, 1, 0, 2]));
        for l in [[0, 0, 1, 2], [0, 1, 2, 4], [NONE; 4]] {
            assert!(!is_layout(&l));
        }
        assert!(is_stake(&[1, 1, 1, 1]) && is_stake(&[37, 1, 1, 1]) && is_stake(&[10, 10, 10, 10]));
        for v in [[0, 1, 1, 1], [38, 1, 1, 1], [255, 255, 255, 255]] {
            assert!(!is_stake(&v));
        }
    }
}
