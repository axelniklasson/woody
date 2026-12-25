import { SV_HELP } from "./sv-help";
import { SV_SHELL } from "./sv-shell";
import { SV_VIEWS } from "./sv-views";

/** English text → Swedish. Split by area of the app; see the files for each. */
export const SV: Record<string, string> = { ...SV_SHELL, ...SV_VIEWS, ...SV_HELP };
