/** Is there room for more dev servers? */
import { readFile } from "node:fs/promises";
import { freemem, totalmem } from "node:os";
import { run } from "./exec.js";

/** `os.freemem()` leaves out memory that can be reclaimed, so ask the system. Unknown counts as fine. */
export async function lowOnMemory(): Promise<boolean> {
  if (process.env.CHROMO_TEST_LOW_MEMORY) return true;
  try {
    // macOS's own verdict: 1 is normal, 2 a warning, 4 critical.
    if (process.platform === "darwin") return Number((await run("/usr/sbin/sysctl", ["-n", "kern.memorystatus_vm_pressure_level"], { timeout: 3000 })).stdout) >= 2;
    if (process.platform === "linux") return (Number((await readFile("/proc/meminfo", "utf8")).match(/^MemAvailable:\s+(\d+)/m)?.[1]) * 1024) / totalmem() < 0.12;
    // Windows counts reclaimable memory as free.
    if (process.platform === "win32") return freemem() / totalmem() < 0.12;
  } catch { /* unknown */ }
  return false;
}
