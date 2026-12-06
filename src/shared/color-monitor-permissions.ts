import type { User } from "./types";
/** Production only, including operators and supervisors. Administrative and laboratory sectors are excluded. */
export function canAccessColorMonitor(user: Pick<User,"sectorCode"> | null | undefined): boolean {
  return user?.sectorCode === "PRODUCTION";
}
