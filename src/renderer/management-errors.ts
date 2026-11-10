export function managementErrorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (/product:portrait|fetch failed|ENOTFOUND|EAI_AGAIN|timeout|超时/i.test(text)) return "立绘暂时无法下载，请检查网络后重试。";
  return "操作未完成，请重试。";
}
export function managementRejectionMessage(reason?: string): string {
  return ({
    "busy":"正在处理上一个操作，请稍后再试。",
    "invalid-candidate":"查找结果已更新，请重新选择干员。",
    "special-active":"正在播放特殊动作，请稍后再试。",
    "interact-active":"正在完成互动，请稍后再试。",
    "drag-active":"请先结束拖动，再切换时装。",
    "prepare-failed":"目标资源未能通过校验，原干员继续驻留。请重新安装目标时装。",
    "activation-failed":"目标干员启动失败，请重试或重新安装该时装。",
    "rollback-failed":"桌宠恢复失败，请重新选择干员启动。",
    "unsupported-product-model":"该模型暂不支持驻留，请选择已安装的基建模型。",
    "exiting":"终端正在退出，请稍后重新打开。",
  } as Record<string,string>)[reason ?? ""] ?? "操作未完成，请重试。";
}
export function managementSessionErrorMessage(code: string): string {
  return ({
    ACTIVATION_FAILED: "桌宠未能启动，请重试或重新安装该时装。",
    SWITCH_FAILED: "切换未完成，已恢复原干员。请重试或重新安装目标时装。",
    ROLLBACK_FAILED: "桌宠恢复失败，请重新选择干员启动。",
    SETTINGS_WRITE_FAILED: "未能保存最近使用的干员，当前桌宠仍可继续使用。",
  } as Record<string,string>)[code] ?? "操作未完成，请重试。";
}
