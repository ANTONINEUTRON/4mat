import { Buffer } from "buffer";
(globalThis as { Buffer?: unknown }).Buffer ??= Buffer; // Solana's libraries expect Node's global
