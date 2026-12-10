/** 改计划开始日期会改变欠账和今日任务，保存前要让用户知道后果。日期均为 YYYY-MM-DD。 */
export function planStartChangeWarning(previous: string, next: string, today: string): string | null {
  if (!next || previous === next) return null;
  const effect = next > today
    ? `这是一个未来日期：在 ${next} 之前不会生成任务，今日页会显示没有任务。`
    : next > previous
      ? `${next} 之前未完成的任务将不再计入欠账。`
      : `从 ${next} 起没有训练的日子会计入欠账，并补排任务。`;
  return `计划开始日期将从 ${previous} 改为 ${next}。\n\n${effect}\n历史记录和掌握度不会删除。确定保存吗？`;
}
