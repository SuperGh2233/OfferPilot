import type { CloudTrainingSnapshot } from "@/lib/supabase/training";

/** 只含训练资料与训练记录；AI Key 单独存放，不在其中。 */
export function buildTrainingExport(snapshot: CloudTrainingSnapshot, exportedAt: Date) {
  // 文件名用用户时区的日期；en-CA 的格式就是 YYYY-MM-DD
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: snapshot.profile.timeZone }).format(exportedAt);
  return {
    fileName: `offerpilot-${date}.json`,
    content: JSON.stringify(
      {
        format: "offerpilot-training",
        version: 1,
        exportedAt: exportedAt.toISOString(),
        profile: snapshot.profile,
        algorithm: snapshot.algorithm,
        knowledge: snapshot.knowledge,
      },
      null,
      2,
    ),
  };
}
