// The Instagram registration form's deposit link: signed, so nobody can make one for another buyer.
import { signRef, verifyRef } from "./links";

export const depositToken = (code: string) => signRef(`dep:${code}`);

/** The buyer code inside a deposit link, or null if it was changed. */
export function codeFromToken(token: string | null | undefined): string | null {
  const ref = verifyRef(String(token || ""));
  return ref && ref.startsWith("dep:") ? ref.slice(4) : null;
}
