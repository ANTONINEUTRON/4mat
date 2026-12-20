/** The four devnet test tokens, in the order the program stores them. Prices are fixed and made up. */
export const TOKENS = [
  { symbol: "tUSDC", decimals: 6, perDollar: 1_000_000 },
  { symbol: "tSOL", decimals: 6, perDollar: 5_000 },
  { symbol: "tJUP", decimals: 6, perDollar: 2_000_000 },
  { symbol: "tBONK", decimals: 6, perDollar: 50_000_000_000 },
] as const;
