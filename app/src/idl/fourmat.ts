/**
 * Program IDL in camelCase format in order to be used in JS/TS.
 *
 * Note that this is only a type helper and is not the actual IDL. The original
 * IDL can be found at `target/idl/fourmat.json`.
 */
export type Fourmat = {
  "address": "D6fPEtLxiovTSJMFpxvg6gai19zX3Xtq6R7MBc3vdMr3",
  "metadata": {
    "name": "fourmat",
    "version": "0.1.0",
    "spec": "0.1.0",
    "description": "4mat: a bluffing game with hidden moves"
  },
  "instructions": [
    {
      "name": "begin",
      "docs": [
        "Once both players have hidden their tokens, start the first turn."
      ],
      "discriminator": [
        35,
        150,
        31,
        42,
        98,
        141,
        116,
        108
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "game",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  116,
                  99,
                  104
                ]
              },
              {
                "kind": "account",
                "path": "game.id",
                "account": "match"
              }
            ]
          }
        },
        {
          "name": "secret0",
          "writable": true
        },
        {
          "name": "secret1",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "cancelMatch",
      "docs": [
        "Call off a match that nobody joined, or that never made it into the rollup. Stakes go back through `settle`."
      ],
      "discriminator": [
        142,
        136,
        247,
        45,
        92,
        112,
        180,
        83
      ],
      "accounts": [
        {
          "name": "signer",
          "signer": true
        },
        {
          "name": "game",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  116,
                  99,
                  104
                ]
              },
              {
                "kind": "account",
                "path": "game.id",
                "account": "match"
              }
            ]
          }
        }
      ],
      "args": []
    },
    {
      "name": "claimTimeout",
      "docs": [
        "Nobody can stall: one player missing forfeits, both missing is a draw, and an unfinished setup is void."
      ],
      "discriminator": [
        130,
        234,
        45,
        53,
        120,
        90,
        86,
        178
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "game",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  116,
                  99,
                  104
                ]
              },
              {
                "kind": "account",
                "path": "game.id",
                "account": "match"
              }
            ]
          }
        },
        {
          "name": "secret0",
          "writable": true
        },
        {
          "name": "secret1",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "createMatch",
      "docs": [
        "`mints[slot]` picks each slot's token and `values[slot]` its worth in dollars (the player's choice, see rules).",
        "Remaining accounts: [player's account, vault's account] per distinct mint, lowest index first."
      ],
      "discriminator": [
        107,
        2,
        184,
        145,
        70,
        142,
        17,
        165
      ],
      "accounts": [
        {
          "name": "player",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "game",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  116,
                  99,
                  104
                ]
              },
              {
                "kind": "arg",
                "path": "id"
              }
            ]
          }
        },
        {
          "name": "secret",
          "writable": true
        },
        {
          "name": "sessionToken"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "id",
          "type": "u64"
        },
        {
          "name": "mints",
          "type": {
            "array": [
              "u8",
              4
            ]
          }
        },
        {
          "name": "values",
          "type": {
            "array": [
              "u8",
              4
            ]
          }
        }
      ]
    },
    {
      "name": "delegateMatch",
      "discriminator": [
        30,
        116,
        9,
        69,
        147,
        61,
        133,
        238
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "bufferGame",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  117,
                  102,
                  102,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "game"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                179,
                191,
                140,
                37,
                229,
                106,
                186,
                204,
                13,
                191,
                35,
                126,
                221,
                86,
                227,
                61,
                65,
                178,
                47,
                165,
                27,
                168,
                121,
                16,
                151,
                230,
                50,
                32,
                24,
                249,
                90,
                220
              ]
            }
          }
        },
        {
          "name": "delegationRecordGame",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  101,
                  108,
                  101,
                  103,
                  97,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "game"
              }
            ],
            "program": {
              "kind": "account",
              "path": "delegationProgram"
            }
          }
        },
        {
          "name": "delegationMetadataGame",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  101,
                  108,
                  101,
                  103,
                  97,
                  116,
                  105,
                  111,
                  110,
                  45,
                  109,
                  101,
                  116,
                  97,
                  100,
                  97,
                  116,
                  97
                ]
              },
              {
                "kind": "account",
                "path": "game"
              }
            ],
            "program": {
              "kind": "account",
              "path": "delegationProgram"
            }
          }
        },
        {
          "name": "game",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  116,
                  99,
                  104
                ]
              },
              {
                "kind": "arg",
                "path": "id"
              }
            ]
          }
        },
        {
          "name": "secret0"
        },
        {
          "name": "secret1"
        },
        {
          "name": "ownerProgram",
          "address": "D6fPEtLxiovTSJMFpxvg6gai19zX3Xtq6R7MBc3vdMr3"
        },
        {
          "name": "delegationProgram",
          "address": "DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "id",
          "type": "u64"
        }
      ]
    },
    {
      "name": "delegateSecret",
      "docs": [
        "Both Secrets go first; `delegate_match` then closes the door behind them."
      ],
      "discriminator": [
        150,
        186,
        222,
        228,
        205,
        139,
        146,
        153
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "game",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  116,
                  99,
                  104
                ]
              },
              {
                "kind": "account",
                "path": "game.id",
                "account": "match"
              }
            ]
          }
        },
        {
          "name": "bufferSecret",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  98,
                  117,
                  102,
                  102,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "secret"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                179,
                191,
                140,
                37,
                229,
                106,
                186,
                204,
                13,
                191,
                35,
                126,
                221,
                86,
                227,
                61,
                65,
                178,
                47,
                165,
                27,
                168,
                121,
                16,
                151,
                230,
                50,
                32,
                24,
                249,
                90,
                220
              ]
            }
          }
        },
        {
          "name": "delegationRecordSecret",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  101,
                  108,
                  101,
                  103,
                  97,
                  116,
                  105,
                  111,
                  110
                ]
              },
              {
                "kind": "account",
                "path": "secret"
              }
            ],
            "program": {
              "kind": "account",
              "path": "delegationProgram"
            }
          }
        },
        {
          "name": "delegationMetadataSecret",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  100,
                  101,
                  108,
                  101,
                  103,
                  97,
                  116,
                  105,
                  111,
                  110,
                  45,
                  109,
                  101,
                  116,
                  97,
                  100,
                  97,
                  116,
                  97
                ]
              },
              {
                "kind": "account",
                "path": "secret"
              }
            ],
            "program": {
              "kind": "account",
              "path": "delegationProgram"
            }
          }
        },
        {
          "name": "secret",
          "writable": true
        },
        {
          "name": "ownerProgram",
          "address": "D6fPEtLxiovTSJMFpxvg6gai19zX3Xtq6R7MBc3vdMr3"
        },
        {
          "name": "delegationProgram",
          "address": "DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "index",
          "type": "u8"
        }
      ]
    },
    {
      "name": "faucet",
      "docs": [
        "Free test tokens, for anyone."
      ],
      "discriminator": [
        0,
        98,
        59,
        30,
        144,
        142,
        113,
        12
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "vault",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "mint",
          "writable": true
        },
        {
          "name": "wallet"
        },
        {
          "name": "to",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "account",
                "path": "wallet"
              },
              {
                "kind": "const",
                "value": [
                  6,
                  221,
                  246,
                  225,
                  215,
                  101,
                  161,
                  147,
                  217,
                  203,
                  225,
                  70,
                  206,
                  235,
                  121,
                  172,
                  28,
                  180,
                  133,
                  237,
                  95,
                  91,
                  55,
                  145,
                  58,
                  140,
                  245,
                  133,
                  126,
                  255,
                  0,
                  169
                ]
              },
              {
                "kind": "account",
                "path": "mint"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                140,
                151,
                37,
                143,
                78,
                36,
                137,
                241,
                187,
                61,
                16,
                41,
                20,
                142,
                13,
                131,
                11,
                90,
                19,
                153,
                218,
                255,
                16,
                132,
                4,
                142,
                123,
                216,
                219,
                233,
                248,
                89
              ]
            }
          }
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "associatedTokenProgram",
          "address": "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "mintIndex",
          "type": "u8"
        }
      ]
    },
    {
      "name": "finish",
      "docs": [
        "Send the result back to Solana. Secrets are wiped first: whatever is committed becomes public."
      ],
      "discriminator": [
        67,
        74,
        170,
        132,
        125,
        233,
        182,
        37
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "game",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  116,
                  99,
                  104
                ]
              },
              {
                "kind": "account",
                "path": "game.id",
                "account": "match"
              }
            ]
          }
        },
        {
          "name": "secret0",
          "writable": true
        },
        {
          "name": "secret1",
          "writable": true
        },
        {
          "name": "magicProgram",
          "address": "Magic11111111111111111111111111111111111111"
        },
        {
          "name": "magicContext",
          "writable": true,
          "address": "MagicContext1111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "hide",
      "discriminator": [
        174,
        155,
        104,
        251,
        192,
        201,
        92,
        117
      ],
      "accounts": [
        {
          "name": "signer",
          "writable": true,
          "signer": true
        },
        {
          "name": "secret",
          "writable": true
        },
        {
          "name": "permission"
        },
        {
          "name": "sessionToken",
          "optional": true
        }
      ],
      "args": [
        {
          "name": "layout",
          "type": {
            "array": [
              "u8",
              4
            ]
          }
        }
      ]
    },
    {
      "name": "initConfig",
      "docs": [
        "Once per deployment. Remaining accounts: the four test mints, whose mint authority is the vault PDA."
      ],
      "discriminator": [
        23,
        235,
        115,
        232,
        168,
        96,
        1,
        231
      ],
      "accounts": [
        {
          "name": "admin",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "vault",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "perDollar",
          "type": {
            "array": [
              "u64",
              4
            ]
          }
        }
      ]
    },
    {
      "name": "initSecretPermission",
      "docs": [
        "Makes a Secret readable by its own player only. Anyone may call it, because nobody can choose the readers."
      ],
      "discriminator": [
        119,
        255,
        46,
        25,
        227,
        234,
        106,
        24
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "secret",
          "writable": true
        },
        {
          "name": "permission",
          "writable": true
        },
        {
          "name": "permissionProgram",
          "address": "ACLseoPoyC3cBqoUtkbjZ4aDrkurZW86v19pXz2XQnp1"
        },
        {
          "name": "ephemeralVault",
          "writable": true,
          "address": "MagicVau1t999999999999999999999999999999999"
        },
        {
          "name": "magicProgram",
          "address": "Magic11111111111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "joinMatch",
      "docs": [
        "The same total as the first player, split however this player likes."
      ],
      "discriminator": [
        244,
        8,
        47,
        130,
        192,
        59,
        179,
        44
      ],
      "accounts": [
        {
          "name": "player",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "game",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  116,
                  99,
                  104
                ]
              },
              {
                "kind": "account",
                "path": "game.id",
                "account": "match"
              }
            ]
          }
        },
        {
          "name": "secret",
          "writable": true
        },
        {
          "name": "sessionToken"
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "mints",
          "type": {
            "array": [
              "u8",
              4
            ]
          }
        },
        {
          "name": "values",
          "type": {
            "array": [
              "u8",
              4
            ]
          }
        }
      ]
    },
    {
      "name": "lockMove",
      "docs": [
        "Lock this turn's direction: where to point, or where to look. Touches no public game account."
      ],
      "discriminator": [
        191,
        119,
        175,
        130,
        124,
        227,
        34,
        8
      ],
      "accounts": [
        {
          "name": "signer",
          "writable": true,
          "signer": true
        },
        {
          "name": "secret",
          "writable": true
        },
        {
          "name": "permission"
        },
        {
          "name": "sessionToken",
          "optional": true
        }
      ],
      "args": [
        {
          "name": "turn",
          "type": "u8"
        },
        {
          "name": "dir",
          "type": "u8"
        }
      ]
    },
    {
      "name": "processUndelegation",
      "discriminator": [
        196,
        28,
        41,
        206,
        48,
        37,
        51,
        167
      ],
      "accounts": [
        {
          "name": "baseAccount",
          "writable": true
        },
        {
          "name": "buffer",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  117,
                  110,
                  100,
                  101,
                  108,
                  101,
                  103,
                  97,
                  116,
                  101,
                  45,
                  98,
                  117,
                  102,
                  102,
                  101,
                  114
                ]
              },
              {
                "kind": "account",
                "path": "baseAccount"
              }
            ],
            "program": {
              "kind": "const",
              "value": [
                181,
                183,
                0,
                225,
                242,
                87,
                58,
                192,
                204,
                6,
                34,
                1,
                52,
                74,
                207,
                151,
                184,
                53,
                6,
                235,
                140,
                229,
                25,
                152,
                204,
                98,
                126,
                24,
                147,
                128,
                167,
                62
              ]
            }
          }
        },
        {
          "name": "payer",
          "writable": true
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": [
        {
          "name": "accountSeeds",
          "type": {
            "vec": "bytes"
          }
        }
      ]
    },
    {
      "name": "requestFirstPointer",
      "discriminator": [
        139,
        121,
        73,
        58,
        145,
        60,
        165,
        8
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "game",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  116,
                  99,
                  104
                ]
              },
              {
                "kind": "account",
                "path": "game.id",
                "account": "match"
              }
            ]
          }
        },
        {
          "name": "oracleQueue",
          "writable": true,
          "address": "Cuj97ggrhhidhbu39TijNVqE74xvKJ69gDervRUXAxGh"
        },
        {
          "name": "programIdentity",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  105,
                  100,
                  101,
                  110,
                  116,
                  105,
                  116,
                  121
                ]
              }
            ]
          }
        },
        {
          "name": "vrfProgram",
          "address": "Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz"
        },
        {
          "name": "slotHashes",
          "address": "SysvarS1otHashes111111111111111111111111111"
        },
        {
          "name": "systemProgram",
          "address": "11111111111111111111111111111111"
        }
      ],
      "args": []
    },
    {
      "name": "reveal",
      "docs": [
        "Compare the two moves and publish them.",
        "Must run in a later slot than both: otherwise the second player could simulate",
        "\"lock + reveal\" in each direction and pick the one they like."
      ],
      "discriminator": [
        9,
        35,
        59,
        190,
        167,
        249,
        76,
        115
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "game",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  116,
                  99,
                  104
                ]
              },
              {
                "kind": "account",
                "path": "game.id",
                "account": "match"
              }
            ]
          }
        },
        {
          "name": "secret0",
          "writable": true
        },
        {
          "name": "secret1",
          "writable": true
        }
      ],
      "args": []
    },
    {
      "name": "setFirstPointer",
      "docs": [
        "Called by the VRF oracle only; `#[vrf_callback]` checks its signature."
      ],
      "discriminator": [
        81,
        32,
        49,
        209,
        33,
        118,
        146,
        79
      ],
      "accounts": [
        {
          "name": "vrfProgramIdentity",
          "docs": [
            "Scoped VRF identity PDA, bound to this program. Its presence as a signer proves",
            "the callback was issued by the VRF program for this program."
          ],
          "signer": true,
          "address": "YAxuXpe9SPBESFsWTt2jwP8MrkBwuUQURN7om9uXUHY"
        },
        {
          "name": "game",
          "writable": true
        }
      ],
      "args": [
        {
          "name": "randomness",
          "type": {
            "array": [
              "u8",
              32
            ]
          }
        }
      ]
    },
    {
      "name": "settle",
      "docs": [
        "Pay out one staked token. Anyone can call it; the recipient is fixed by the result.",
        "While the match is in the rollup this fails, because the account isn't owned by this program."
      ],
      "discriminator": [
        175,
        42,
        185,
        87,
        144,
        131,
        102,
        212
      ],
      "accounts": [
        {
          "name": "payer",
          "writable": true,
          "signer": true
        },
        {
          "name": "config",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  99,
                  111,
                  110,
                  102,
                  105,
                  103
                ]
              }
            ]
          }
        },
        {
          "name": "vault",
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  118,
                  97,
                  117,
                  108,
                  116
                ]
              }
            ]
          }
        },
        {
          "name": "game",
          "writable": true,
          "pda": {
            "seeds": [
              {
                "kind": "const",
                "value": [
                  109,
                  97,
                  116,
                  99,
                  104
                ]
              },
              {
                "kind": "account",
                "path": "game.id",
                "account": "match"
              }
            ]
          }
        },
        {
          "name": "from",
          "writable": true
        },
        {
          "name": "to",
          "writable": true
        },
        {
          "name": "tokenProgram",
          "address": "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
        }
      ],
      "args": [
        {
          "name": "owner",
          "type": "u8"
        },
        {
          "name": "slot",
          "type": "u8"
        }
      ]
    }
  ],
  "accounts": [
    {
      "name": "config",
      "discriminator": [
        155,
        12,
        170,
        224,
        30,
        250,
        204,
        130
      ]
    },
    {
      "name": "match",
      "discriminator": [
        236,
        63,
        169,
        38,
        15,
        56,
        196,
        162
      ]
    },
    {
      "name": "secret",
      "discriminator": [
        17,
        168,
        51,
        21,
        155,
        143,
        2,
        68
      ]
    }
  ],
  "errors": [
    {
      "code": 6000,
      "name": "wrongStage",
      "msg": "The match is not at the right stage for this."
    },
    {
      "code": 6001,
      "name": "samePlayer",
      "msg": "You can't play against yourself."
    },
    {
      "code": 6002,
      "name": "badToken",
      "msg": "Unknown token."
    },
    {
      "code": 6003,
      "name": "badTokenAccounts",
      "msg": "The token accounts don't match the stake."
    },
    {
      "code": 6004,
      "name": "badSession",
      "msg": "The session key doesn't belong to this player and game."
    },
    {
      "code": 6005,
      "name": "badLayout",
      "msg": "Use each of the four tokens exactly once."
    },
    {
      "code": 6006,
      "name": "badDirection",
      "msg": "That direction is closed or invalid."
    },
    {
      "code": 6007,
      "name": "alreadyLocked",
      "msg": "Already locked in."
    },
    {
      "code": 6008,
      "name": "notLocked",
      "msg": "Both players must lock in first."
    },
    {
      "code": 6009,
      "name": "tooSoon",
      "msg": "The reveal must happen after both moves, not alongside them."
    },
    {
      "code": 6010,
      "name": "timeUp",
      "msg": "Time is up."
    },
    {
      "code": 6011,
      "name": "timeLeft",
      "msg": "There is still time left."
    },
    {
      "code": 6012,
      "name": "notPrivate",
      "msg": "This account is not private yet."
    },
    {
      "code": 6013,
      "name": "alreadyPaid",
      "msg": "Already paid."
    },
    {
      "code": 6014,
      "name": "badStake",
      "msg": "Each direction needs at least $1, the stake can be at most $40, and both players stake the same total."
    }
  ],
  "types": [
    {
      "name": "config",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "admin",
            "type": "pubkey"
          },
          {
            "name": "mints",
            "type": {
              "array": [
                "pubkey",
                4
              ]
            }
          },
          {
            "name": "perDollar",
            "docs": [
              "Base units worth one dollar, per mint. Fixed test prices."
            ],
            "type": {
              "array": [
                "u64",
                4
              ]
            }
          },
          {
            "name": "vaultBump",
            "type": "u8"
          }
        ]
      }
    },
    {
      "name": "match",
      "docs": [
        "Public. Holds nothing that a player shouldn't see."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "id",
            "type": "u64"
          },
          {
            "name": "players",
            "type": {
              "array": [
                "pubkey",
                2
              ]
            }
          },
          {
            "name": "sessions",
            "type": {
              "array": [
                "pubkey",
                2
              ]
            }
          },
          {
            "name": "mints",
            "docs": [
              "mints[player][slot] = index into Config::mints"
            ],
            "type": {
              "array": [
                {
                  "array": [
                    "u8",
                    4
                  ]
                },
                2
              ]
            }
          },
          {
            "name": "stage",
            "type": {
              "defined": {
                "name": "stage"
              }
            }
          },
          {
            "name": "deadline",
            "type": "i64"
          },
          {
            "name": "turn",
            "type": "u8"
          },
          {
            "name": "pointer",
            "type": "u8"
          },
          {
            "name": "closed",
            "type": {
              "array": [
                "u8",
                2
              ]
            }
          },
          {
            "name": "taken",
            "type": {
              "array": [
                "u8",
                2
              ]
            }
          },
          {
            "name": "lastPoint",
            "type": "u8"
          },
          {
            "name": "lastLook",
            "type": "u8"
          },
          {
            "name": "lastSlot",
            "type": "u8"
          },
          {
            "name": "winner",
            "type": "u8"
          },
          {
            "name": "winnings",
            "docs": [
              "Loser's slots that go to the winner."
            ],
            "type": "u8"
          },
          {
            "name": "paid",
            "docs": [
              "One bit per staked slot: player * 4 + slot."
            ],
            "type": "u8"
          },
          {
            "name": "values",
            "docs": [
              "values[player][slot] = dollars staked in that slot. Kept last so earlier fields keep their offsets."
            ],
            "type": {
              "array": [
                {
                  "array": [
                    "u8",
                    4
                  ]
                },
                2
              ]
            }
          }
        ]
      }
    },
    {
      "name": "secret",
      "docs": [
        "Private: in the rollup, only its player can read it. Carries copies of the turn state so that a",
        "move never has to touch the public Match account."
      ],
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "game",
            "type": "pubkey"
          },
          {
            "name": "wallet",
            "type": "pubkey"
          },
          {
            "name": "session",
            "type": "pubkey"
          },
          {
            "name": "index",
            "type": "u8"
          },
          {
            "name": "playing",
            "type": "bool"
          },
          {
            "name": "turn",
            "type": "u8"
          },
          {
            "name": "deadline",
            "type": "i64"
          },
          {
            "name": "open",
            "docs": [
              "Directions allowed this turn."
            ],
            "type": "u8"
          },
          {
            "name": "layout",
            "docs": [
              "layout[direction] = slot"
            ],
            "type": {
              "array": [
                "u8",
                4
              ]
            }
          },
          {
            "name": "dir",
            "type": "u8"
          },
          {
            "name": "dirSlot",
            "type": "u64"
          }
        ]
      }
    },
    {
      "name": "sessionTokenV2",
      "type": {
        "kind": "struct",
        "fields": [
          {
            "name": "authority",
            "type": "pubkey"
          },
          {
            "name": "targetProgram",
            "type": "pubkey"
          },
          {
            "name": "sessionSigner",
            "type": "pubkey"
          },
          {
            "name": "feePayer",
            "type": "pubkey"
          },
          {
            "name": "validUntil",
            "type": "i64"
          }
        ]
      }
    },
    {
      "name": "stage",
      "type": {
        "kind": "enum",
        "variants": [
          {
            "name": "open"
          },
          {
            "name": "drawing"
          },
          {
            "name": "ready"
          },
          {
            "name": "hiding"
          },
          {
            "name": "playing"
          },
          {
            "name": "finished"
          }
        ]
      }
    }
  ]
};
