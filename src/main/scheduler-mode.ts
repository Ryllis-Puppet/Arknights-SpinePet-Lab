export type SchedulerMode = "legacy" | "v2" | "v2.1";

interface SchedulerEnvironment {
  SPINEPET_SCHEDULER?: string;
  SPINEPET_SCHEDULER_V2?: string;
}

export function schedulerModeFromEnvironment(environment: SchedulerEnvironment): SchedulerMode {
  const requested = environment.SPINEPET_SCHEDULER;
  if (requested === "legacy" || requested === "v2" || requested === "v2.1") return requested;
  if (environment.SPINEPET_SCHEDULER_V2 === "1") return "v2";
  return "legacy";
}

export function schedulerQueryFromEnvironment(
  environment: SchedulerEnvironment,
): { scheduler: SchedulerMode } {
  return { scheduler: schedulerModeFromEnvironment(environment) };
}
