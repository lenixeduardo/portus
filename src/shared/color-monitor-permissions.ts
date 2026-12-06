import type { User } from "./types";

/** Production operators and supervisory/administrative profiles (any sector). */
export function canAccessColorMonitor(user: Pick<User, "role" | "sectorCode"> | null | undefined): boolean {
  if (!user) return false;
  if (user.role === "master" || user.role === "supervisor") return true;
  return (user.role === "operator" || user.role === "admin") && user.sectorCode === "PRODUCTION";
}
